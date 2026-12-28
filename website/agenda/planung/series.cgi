#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use URI::Escape();
use Encode();
use Scalar::Util qw(blessed);
use Try::Tiny qw(try catch finally);

use utf8();
use params();
use config();
use entry();
use time();
use log();
use template();
use auth();
use uac();
use project();
use studios();
use events();
use series();
use markup();
use creole_markdown();
use localization();
use series_events();
use event_fields();
use user_stats();
use event_history();
use takeovers();
binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict', post => [ 'save_series', 'create_series', 'create_takeover_series', 'delete_series', 'assign_event', 'unassign_event', 'reassign_event', 'set_rebuild_episodes' ]});

# Sendereihen eines Studios: Liste, Vorlage (Ansicht/Bearbeitung), Sendungen zuordnen.
# Weitere Seiten einer Sendereihe (Navigation: templates/series-nav.html):
#   Planung: series-schedule.cgi   Sendungen: list-events.cgi?series_id=..
#   Redaktion (Mitglieder): series-members.cgi
#
# Rechte:
#   read_series             Liste, Ansicht, Vorschau der Folgennummern
#   create_series           anlegen        update_series_template  Vorlage (Titel, Texte, Bild ...) speichern
#   delete_series           loeschen       update_series           Folgennummern neu vergeben
#   update_schedule         Sendepläne verlängern (Liste der Sendereihen, extend-schedules.cgi)
#   assign_series_events    Sendungen zuordnen, entfernen, umhaengen

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    my $out = $session->{header} // '';
    $config->{access}->{write} = 0;

    #process header
    $params->{action} ||= 'list_series';
    if ($params->{action} =~ m/^(show_series|list_series)$/ && !params::is_json()) {
        $out .= uac::page_header($config, $session, $request, 'series-header.html');

        my $header_template = {
            'show_series' => 'show-series-header.html',
            'list_series' => 'list-series-header.html',
        }->{$params->{action}};
        $out .= template::process($config, template::check($config, $header_template), {})
            if defined $header_template;
    }
    my %actions = (
        show_series => \&show_series,
        list_series => \&list_series,
        save_series => \&save_series,
        create_series => \&save_series,
        create_takeover_series => \&create_takeover_series,
        delete_series => \&delete_series,
        assign_event => \&assign_event,
        unassign_event => \&unassign_event,
        reassign_event => \&reassign_event,
        preview_rebuild_episodes => \&preview_rebuild_episodes,
        set_rebuild_episodes => \&set_rebuild_episodes,
    );
    return $out . uac::dispatch($request, \%actions, $config);
}

#todo: check if assigned to studio
sub delete_series {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    uac::require_permission($request, 'delete_series');

    my $entry = {};
    for my $attr ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "missing $attr to delete series")
            unless defined $params->{$attr};
        $entry->{$attr} = $params->{$attr};
    }

    ParamError->throw(error => "series is not assigned to project")
        unless project::is_series_assigned($config, $entry) == 1;

    local $config->{access}->{write} = 1;
    # 'deleted' oder 'unassigned' (Reihe bleibt fuer andere Projekte/Studios erhalten)
    my $result = series::delete($config, $entry) // 'deleted';
    user_stats::increase($config, 'delete_series', {
        uac::set($entry, 'project_id', 'studio_id', 'series_id'),
        user => $params->{presets}->{user}
    });

    return uac::json({
        "entry" => { uac::set($params, 'project_id', 'studio_id', 'series_id') },
        "status" => "series deleted",
        "result" => $result,
    });
}

# Sendereihe in Meldungen: Name - Titel
sub series_label { return join ' - ', grep { ($_ // '') ne '' } @{ $_[0] }{qw(series_name title)} }

# Pflichtangaben der Vorlage: sie werden in jede neue Sendung kopiert (Browser: required in edit-series.html).
# Gilt nicht fuer Einzelsendungen, die keine gemeinsamen Texte haben
sub check_template {
    my ($config, $request, $entry, $hidden) = @_;
    my @missing = grep { !$hidden->{$_} && ($entry->{$_} // '') !~ /\S/ } qw(series_name title excerpt content) or return;
    my $loc = localization::for_request($config, $request, 'series.po');
    my %label = (series_name => 'template_series', map { $_ => "template_$_" } qw(title excerpt content));
    uac::raise('ParamError', 'error_template_incomplete', join(', ', map { $loc->{ $label{$_} } } @missing));
}

sub save_series {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    my $columns     = series::get_columns($config);

    ParamError->throw(error => "save_series: missing $_")
        for uac::missing($params, 'project_id', 'studio_id');
    uac::raise('ParamError', 'error_series_name_missing')
        if ($params->{title} // '') eq '' && ($params->{series_name} // '') eq '';
    # eine Sendung dauert höchstens 24 Stunden (wie die Sendepläne, save_schedule)
    uac::raise('ParamError', 'error_duration_range', 1, 1440)
        if ($params->{default_duration} // '') ne '' && ($params->{default_duration} < 1 || $params->{default_duration} > 1440);

    # fill series entry
    my $entry = {map {$_ => $params->{$_}||''} grep {exists $columns->{$_}} keys %$params };
    $entry->{$_} = $params->{$_} || '' for qw(project_id studio_id series_id);
    $entry->{$_} = $params->{$_} // 0 for qw(live count_episodes predecessor_id);

    # Vorgaenger: eine andere Sendereihe desselben Projekts und Studios
    if ($entry->{predecessor_id}) {
        uac::raise('ParamError', 'error_predecessor_self') if $entry->{predecessor_id} eq $entry->{series_id};
        # ein bereits gespeicherter Vorgaenger (evtl. aus anderem Studio) bleibt erlaubt
        my ($stored) = $entry->{series_id}
            ? @{ series::get($config, { uac::set($entry, 'project_id', 'studio_id', 'series_id') }) } : ();
        uac::raise('ExistError', 'error_predecessor_not_found')
            unless ($stored && ($stored->{predecessor_id} // '') eq $entry->{predecessor_id})
                || @{ series::get($config, { project_id => $entry->{project_id}, studio_id => $entry->{studio_id},
                                             series_id => $entry->{predecessor_id} }) };
    }

    # Vom Studio ausgeblendete Felder stehen nicht im Formular: nicht ueberschreiben. Das Bild der Reihe ist
    # kein Sendungsfeld und bleibt immer bearbeitbar
    my $hidden = event_fields::get_hidden($config, $entry->{project_id}, $entry->{studio_id});
    delete $entry->{$_} for grep { $hidden->{$_} } qw(excerpt topic podcast_url archive_url);
    if ($hidden->{episode}) {
        my ($current) = $entry->{series_id}
            ? @{ series::get($config, { uac::set($entry, 'project_id', 'studio_id', 'series_id') }) } : ();
        $entry->{count_episodes} = $current ? $current->{count_episodes} // 0 : 0;
    }
    # noch nicht umgewandelte Themen mit umwandeln, sonst passt das Format der Reihe nicht mehr dazu
    if ($hidden->{topic} && $entry->{series_id}) {
        my ($current) = @{ series::get($config, { uac::set($entry, 'project_id', 'studio_id', 'series_id') }) };
        if ($current && ($current->{content_format} // '') ne 'markdown') {
            $entry->{topic} = creole_markdown::convert_entry(
                { topic => $current->{topic} }, $current->{content_format})->{topic};
        }
    }

    # Neue Reihen sind Markdown; Creole-Texte bestehender werden beim Speichern umgewandelt (wie broadcast.cgi).
    # Das Formular sendet immer markdown; ohne Angabe (Schnittstelle) gilt das gespeicherte Format der Reihe
    my $content_format = $entry->{content_format} || 'markdown';
    if (!$entry->{content_format} && $entry->{series_id}) {
        my ($current) = @{ series::get($config, { uac::set($entry, 'project_id', 'studio_id', 'series_id') }) };
        $content_format = $current->{content_format} if $current;
        $entry->{topic} //= $current->{topic} if $current && !$hidden->{topic};
    }
    creole_markdown::convert_entry($entry, $content_format);
    $entry->{html_content} = markup::markdown_to_html($entry->{content});

    $entry->{modified_at} = time::time_to_datetime(time());
    $entry->{modified_by} = $request->{user};

    # make sure name is not used anywhere else
    my $series_ids = series::get($config, {
        uac::set($entry, 'project_id', 'studio_id', 'series_name', 'title')
    });

    if ($params->{action} eq 'create_series') {
        uac::require_permission($request, 'create_series');
        AssignError->throw(error => 'series is already assigned to project!')
            if project::is_series_assigned($config, $entry) == 1;
        uac::raise('InsertError', 'error_series_exists', series_label($entry))
            if scalar(@$series_ids) > 0;

        local $config->{access}->{write} = 1;
        my $series_id = series::insert($config, $entry);
        $entry->{series_id} = $series_id;
        InsertError->throw(error => 'could not insert series') unless defined $series_id;

        user_stats::increase($config, 'create_series', {
            uac::set($entry, 'project_id', 'studio_id', 'series_id'),
            user => $params->{presets}->{user}
        });
        return uac::json({
            "entry" => {uac::set($entry, 'project_id', 'studio_id', 'series_id')},
            "status" => "series created"
        });
    } elsif ($params->{action} eq 'save_series') {

        # Titel, Texte, Bild usw. sind die Vorlage der Sendereihe (wie in der Oberflaeche)
        uac::require_permission($request, 'update_series_template');
        ParamError->throw(error => 'update. missing parameter series_id')
            unless (defined $params->{series_id})
            && ($params->{series_id} ne '');
        uac::raise('AssignError', 'error_series_unassigned')
            unless project::is_series_assigned($config, $entry) == 1;

        uac::raise('UpdateError', 'error_series_exists', series_label($entry)) if scalar(@$series_ids) > 1;
        uac::raise('UserError', 'error_series_exists', series_label($entry)) if (scalar(@$series_ids) == 1)
            && ($series_ids->[0]->{series_id} ne $params->{series_id});

        my ($stored) = @{ series::get($config, { uac::set($entry, 'project_id', 'studio_id', 'series_id') }) };
        check_template($config, $request, $entry, $hidden) unless $stored->{has_single_events};
        local $config->{access}->{write} = 1;
        series::update($config, $entry);

        # Bild der Reihe in die Sendungen uebernehmen - nur wenn es sich geaendert hat
        # (schreibt sonst bei jedem Speichern alle Sendungen der Reihe neu)
        series_events::update_series_images($config, {
            uac::set($entry, 'project_id', 'studio_id', 'series_id'),
            series_image => $params->{image}
        }) if defined $params->{image} && ($stored->{image} // '') ne $params->{image};

        user_stats::increase($config, 'update_series', {
            uac::set($entry, 'project_id', 'studio_id', 'series_id'),
            user => $params->{presets}->{user}
        });

        return uac::json({
            "entry" => { uac::set($entry, 'project_id', 'studio_id', 'series_id'), },
            "status" => "series saved"
        });
    }
    ActionError->throw(error => "Invalid save action");
}

sub assign_event {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    uac::require_permission($request, 'assign_series_events');

    my $entry = {};
    for my $attr ('project_id', 'studio_id', 'series_id', 'event_id') {
        ParamError->throw(error => "missing $attr at assign_event")
            unless defined $params->{$attr};
        $entry->{$attr} = $params->{$attr};
    }

    # check if event exists,
    # this has to use events::get, since it cannot check for series_id
    my $request2 = {
        params => {
            checked => events::check_params(
                $config,
                {   event_id => $entry->{event_id},
                    template => 'no',
                    limit    => 1,
                    phase    => 'all',
                }
            )
        },
        config      => $request->{config},
        permissions => $request->{permissions}
    };
    $request2->{params}->{checked}->{published} = 'all';

    my $events = events::get($config, $request2);
    EventExistError->throw(error =>
            "no event found for event_id=$entry->{event_id}, archive=all")
        if scalar(@$events) != 1;
    my $event = $events->[0];

    # is event in studio
    my $studio = studios::get($config, {uac::set($entry,'project_id','studio_id')})->[0]
        or ExistError->throw(error => 'unknown studio');
    uac::raise('AssignError', 'error_event_other_studio')
        unless ($event->{location}//'') eq ($studio->{location}//'');
    my $elsewhere = db::get(db::connect($config),
        'select 1 from calcms_series_events where event_id=? and (project_id<>? or studio_id<>?)',
        [$entry->{event_id}, $entry->{project_id}, $entry->{studio_id}]);
    uac::raise('AssignError', 'error_event_other_studio') if @$elsewhere;

    #is series assigned to studio
    my $result = series_events::check_permission(
        $request,
        {   permission => 'assign_series_events',
            check_for  => [ 'studio', 'user', 'series', 'studio_timeslots' ],
            uac::set($entry, 'project_id', 'studio_id', 'series_id', 'event_id'),
            start => $event->{start_datetime},
            end   => $event->{end_datetime}
        }
    );

    local $config->{access}->{write} = 1;
    series::assign_event($config, {
        uac::set($entry, 'project_id', 'studio_id', 'series_id', 'event_id'),
    });

    my $series = series::get($config, {
        uac::set($entry, 'project_id', 'studio_id', 'series_id')
    });

    SeriesError->throw(
        error => sprintf(
            "no series title found for studio %s, series %s, event %s",
            $entry->{studio_id}, $entry->{series_id}, $entry->{event_id}
        )
    ) if @$series != 1;

    my $serie = $series->[0];

    #set event's series name to value from series
    my $series_name = $serie->{series_name} || '';
    if ($series_name ne '') {

     # prepend series_name from event to title on adding to single_events series
        my $title = $event->{title};
        if (($serie->{has_single_events} // '') eq '1') {
            $title = $event->{series_name} . ' - ' . $title
                if ($event->{series_name} // '') ne '';
        }

        # save event content
        series_events::save_content(
            $config,
            {   studio_id   => $entry->{studio_id},
                id          => $entry->{event_id},    #TODO: id=> event_id
                series_name => $series_name,
                title       => $title,
                episode     => $event->{episode},
                rerun       => $event->{rerun},
        }
        );

        # add to history
        $event->{project_id}  = $entry->{project_id};
        $event->{studio_id}   = $entry->{studio_id};
        $event->{series_id}   = $entry->{series_id};
        $event->{event_id}    = $entry->{event_id};
        $event->{series_name} = $series_name;
        $event->{title}       = $title;
        $event->{user}        = $params->{presets}->{user};
        event_history::insert($config, $event);
    }
    return uac::json({
        "entry" => { uac::set($entry, 'project_id', 'studio_id', 'series_id'), },
        "status" => "event assigned"
    });
}

sub unassign_event {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    uac::require_permission($request, 'assign_series_events');

    my $entry = {};
    for my $attr ('project_id', 'studio_id', 'series_id', 'event_id') {
        ParamError->throw(error => "unassign_event: $attr not given at")
            unless defined $params->{$attr};
        $entry->{$attr} = $params->{$attr};
    }

    #check if event exists
    my $event = series::get_event($config, {
        uac::set($entry, 'project_id', 'studio_id', 'series_id', 'event_id')
    });
    ExistError->throw(
        error => sprintf(
            "event %s not found for project_id=%s, studio_id=%s, series_id=%s",
            $entry->{event_id},  $entry->{project_id},
            $entry->{studio_id}, $entry->{series_id}
        )
    ) unless defined $event;

    #is series assigned to studio
    series_events::check_permission(
        $request,
        {   permission => 'assign_series_events',
            check_for  => [ 'studio', 'user', 'series', 'studio_timeslots' ],
            uac::set(
                $entry, 'project_id', 'studio_id', 'series_id',
                'event_id'
            ),
            start => $event->{start_datetime},
            end   => $event->{end_datetime}
        }
    );

    local $config->{access}->{write} = 1;
    series::unassign_event($config, {
        uac::set($entry, 'project_id', 'studio_id', 'series_id', 'event_id')
    });

    return uac::json({
       "entry" => {uac::set($entry, 'project_id', 'studio_id', 'series_id', 'event_id'),},
        "status" => "event unassigned"
    });

    }

# assign event to new series id and remove from old series id
sub reassign_event {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    uac::require_permission($request, 'assign_series_events');

    for my $attr ('project_id', 'studio_id', 'series_id', 'new_series_id', 'event_id') {
        ParamError->throw(error => "missing $attr at reassign_event") unless defined $params->{$attr};
    }

    my $old_series_id = $params->{series_id};
    my $new_series_id = $params->{new_series_id};
    uac::raise('ParamError', 'error_same_series') if $old_series_id == $new_series_id;
    # erst pruefen, dass die Sendung in der alten Reihe ist, sonst haengt sie danach an zwei Reihen
    uac::raise('ExistError', 'error_event_not_found')
        unless defined series::get_event($config, { uac::set($params, 'project_id', 'studio_id', 'series_id', 'event_id') });

    {
        local $request->{params}->{checked}->{series_id} = $new_series_id;
        assign_event($config, $request);
    }

    unassign_event($config, $request);

    return uac::json({
        "entry" => {
            uac::set($params, 'project_id', 'studio_id', 'event_id'),
            series_id => $new_series_id,
        },
        "status" => "event reassigned"
    });
}

# ---- Mitglieder einer Sendereihe (gleiches Verfahren wie Rollen eines Nutzers, Studios eines Projekts)

sub list_series {
    my ($config, $request) = @_;

    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'read_series');

    # Gruppen: aktiv (geplant oder letzte Sendung <= 30 Tage), ohne Sendungen, Archiv
    my $series = series::get_event_age($config, { uac::set($params, 'project_id', 'studio_id') });
    my %groups = (active => [], empty => [], archive => []);
    for my $serie (@$series) {
        next unless $serie->{series_id};
        for my $key ('next_start', 'last_start') {
            $serie->{$key} = time::strip_seconds($serie->{$key});
        }
        my $group
            = $serie->{has_single_events}   ? 'active'
            : $serie->{next_start}          ? 'active'
            : !$serie->{event_count}        ? 'empty'
            : $serie->{days_over} <= 30     ? 'active'
            :                                 'archive';
        $serie->{is_planned} = 1 if $serie->{next_start};
        push @{ $groups{$group} }, $serie;
    }
    for my $group (keys %groups) {
        my @sorted = sort {
            ($b->{has_single_events} // 0) <=> ($a->{has_single_events} // 0)
                || lc($a->{series_name} // '') cmp lc($b->{series_name} // '')
        } @{ $groups{$group} };
        $params->{"series_$group"} = \@sorted;
        $params->{"count_$group"}  = scalar @sorted;
    }
    $params->{count_all} = scalar map { @$_ } values %groups;
    # Gesamtliste (z. B. fuer template=series-names.html)
    $params->{series} = [ sort { lc($a->{series_name} // '') cmp lc($b->{series_name} // '') } map { @$_ } values %groups ];

    $params->{image} =
      studios::getImageById($config, { project_id => $params->{project_id}, studio_id => $params->{studio_id} })
      if ((!defined $params->{image}) || ($params->{image} eq ''));
    $params->{image} = project::getImageById($config, { project_id => $params->{project_id} })
      if ((!defined $params->{image}) || ($params->{image} eq ''));

    # Seitenleiste: Sendereihe importieren (create_takeover_series), nur mit allen Rechten, die der Server dort prüft
    $params->{can_import_series} = 1
        unless grep { !uac::allowed($request, $_) } 'create_series', @takeovers::TARGET_PERMISSIONS;
    # Seitenleiste: Sendepläne dieses Studios verlängern (schedule-tools.html)
    $params->{extend_kind} = uac::allowed($request, 'update_schedule') ? 'series' : '';
    $params->{loc} = localization::get($config,
        { user => $params->{presets}->{user}, file => 'all,series.po,extend-schedules.po' });
    return template::process($config, $params->{template}, $params);
}

sub show_series {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    uac::require_permission($request, 'read_series');

    for my $param ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "missing $param")
            unless defined $params->{$param};
    }
    uac::raise('AssignError', 'error_series_unassigned')
        unless project::is_series_assigned($config, $params) == 1;

    #this will be updated later (especially allow_update_events)
    uac::set_template_permissions($request->{permissions}, $params);

    #list of all studios by id
    my $studios = studios::get($config, {
        uac::set($params, 'project_id', 'studio_id')
    });
    my $studio_by_id = {};
    for my $studio (@$studios) {
        $studio_by_id->{ $studio->{id} } = $studio;
    }

    #get series
    my $series_conditions = {
        uac::set($params, 'project_id', 'studio_id', 'series_id')
    };

    my $series = series::get($config, $series_conditions);

    ExistError->throw(error => "too much series found for studio '"
            . $studio_by_id->{ $params->{studio_id} }->{name} . "'")
        if @$series > 1;

    AssignError->throw(error => "selected series not assigned to studio '"
            . $studio_by_id->{ $params->{studio_id} }->{name} . "'")
        if @$series == 0;
    my $serie = $series->[0];

    AssignError->throw(
        error => sprintf(
            qq{show: Predecessor %s must be different from series id %s.},
            $serie->{predecessor_id},
            $serie->{series_id}
        )
    ) if ($serie->{predecessor_id} // '') eq $serie->{series_id};

    #add name of current studio
    my $studio = $studio_by_id->{ $serie->{studio_id} };
    $serie->{studio} = $studio->{name};

    # eigenes Bild der Reihe (Formularwert); angezeigt wird ersatzweise das Bild von Studio/Projekt
    $serie->{own_image} = $serie->{image} // '';
    # set default image from studio
    $serie->{image} = studios::getImageById($config, {
        uac::set($params, 'project_id', 'studio_id')
    }) if (!defined $serie->{image}) || ($serie->{image} eq '');
    $serie->{image}
        = project::getImageById($config,
            { project_id => $params->{project_id} })
        if (!defined $serie->{image}) || ($serie->{image} eq '');

    # der Editor zeigt immer Markdown, auch bei noch nicht umgewandelten Reihen
    creole_markdown::convert_entry($serie, $serie->{content_format});
    $serie->{html_content} = markup::markdown_to_html($serie->{content});

    # Vorgaenger: Auswahl aus den Reihen dieses Studios (statt ID eintippen)
    $serie->{predecessor_options} = [
        map { +{ id => $_->{series_id}, name => join(' - ', grep { $_ } $_->{series_name}, $_->{title}),
                 selected => (($serie->{predecessor_id} // '') eq $_->{series_id}) ? 1 : 0 } }
        sort { lc($a->{series_name} // '') cmp lc($b->{series_name} // '') }
        grep { $_->{series_id} ne $serie->{series_id} && !$_->{has_single_events} }
        @{ series::get($config, { uac::set($params, 'project_id', 'studio_id') }) }
    ];
    # gespeicherter Vorgaenger ausserhalb der Liste: erhalten statt beim Speichern verlieren
    push @{ $serie->{predecessor_options} }, { id => $serie->{predecessor_id}, name => "#$serie->{predecessor_id}", selected => 1 }
        if $serie->{predecessor_id} && !grep { $_->{selected} } @{ $serie->{predecessor_options} };

    if ((defined $params->{set_image}) && ($params->{set_image} ne ($serie->{image} // ''))) {
        $serie->{image}          = $params->{set_image};
        $serie->{own_image}      = $params->{set_image};
        $params->{forced_change} = 1;
    }

    # vom Studio ausgeblendete Felder: nicht anzeigen (das Bild der Reihe bleibt)
    my $hidden = event_fields::get_hidden($config, $params->{project_id}, $params->{studio_id});
    delete $hidden->{image};
    event_fields::strip($serie, $hidden);
    $params->{"hide_$_"} = 1 for keys %$hidden;

    #copy series to params
    for my $key (keys %$serie) {
        $params->{$key} = $serie->{$key};
    }

    $params->{series_page_template} = 1;    # Navigation (series-nav.html)
    $params->{loc} = localization::get($config, {
        user => $params->{presets}->{user},
        file => 'all,series.po'
    });
    return template::process($config, $params->{template}, $params);
}

sub set_rebuild_episodes {
    my ($config, $request) = @_;
#    warn $request;
    my $params      = $request->{params}->{checked};
    uac::require_permission($request, 'update_series');

    for my $param ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "missing $param")
            unless defined $params->{$param};
    }

    uac::raise('AssignError', 'error_series_unassigned')
        unless project::is_series_assigned($config, $params) == 1;

    #this will be updated later (especially allow_update_events)
    uac::set_template_permissions($request->{permissions}, $params);
    my $events = series::get_rebuild_episodes($config, {
        uac::set($params, 'project_id', 'studio_id', 'series_id')
    });

    my $updates = 0;
    for my $event (@$events) {
        next if $event->{project_id} ne $params->{project_id};
        next if $event->{studio_id} ne $params->{studio_id};
        next if ($event->{old_episode} // '') eq ($event->{episode} // '');
        series_events::set_episode($config, {
            uac::set($event, 'id', 'episode')
        });
        $updates++;
    }
    return uac::json({
        "entry" => {
            uac::set($params, 'project_id', 'studio_id', 'series_id'),
        },
        "status" => "episodes rebuilt",
        "updates" => $updates,
    });
}

sub preview_rebuild_episodes {
    my ($config, $request) = @_;
    my $params      = $request->{params}->{checked};
    uac::require_permission($request, 'read_series');

    for my $param ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "missing $param")
            unless defined $params->{$param};
    }

    uac::raise('AssignError', 'error_series_unassigned')
        unless project::is_series_assigned($config, $params) == 1;

    #this will be updated later (especially allow_update_events)
    uac::set_template_permissions($request->{permissions}, $params);
    my $events = series::get_rebuild_episodes($config, {
        uac::set($params, 'project_id', 'studio_id', 'series_id')
    });

    my $events_by_id = {};
    for my $event (@$events) {
        $events_by_id->{ $event->{id} } = $event;
    }

    my $prev        = undef;
    my $max_episode = 0;
    my $changes     = 0;
    my $errors      = 0;
    for my $event (@$events) {
        $max_episode = $event->{episode} if ($event->{episode} // 0) > $max_episode;
        my $e1 = $event->{old_episode} // '';
        my $e2 = $event->{episode}     // '';
        my $o1 = $prev->{old_episode}  // '';
        my $o2 = $prev->{episode}      // '';
        if ($e1 eq $e2) {
            $event->{class} = 'ok';
        } else {
            $changes++;
            $event->{class} = 'warn';
        }
        if ($e1 and $e2 and $o1 and $o2 and (($e2 - $o2) != ($e1 - $o1))) {
            $event->{class} = "error" if $e1 ne $e2;
            $prev->{class} = "error" if defined $prev and $o1 ne $o2;
            $errors++;
        }
        if (($event->{episode} // 0) < $max_episode and !$event->{recurrence}) {
            $event->{class} = "error";
            $errors++;
        }
        $event->{recurrence_start} = $events_by_id->{ $event->{recurrence} }->{start};
        #$event->{recurrence} = '-' unless $event->{recurrence};
        $prev = $event;
    }
    my @cols = qw(id start series_name title old_episode episode
        recurrence recurrence_start project_name studio_name class);
    return uac::json {
        uac::set($params, 'project_id', 'studio_id', 'series_id'),
        result => { changes => $changes, conflicts => $errors, total => $changes + $errors },
        cols   => \@cols,
        rows   => [ map { my $event = $_; +{ map { $_ => $event->{$_} } @cols } } @$events]
    };
}

# POST series.cgi action=create_takeover_series  source_project_id, source_studio_id, source_series_id
#      [series_name, title]
# Neue Sendereihe im aktuellen Studio als Übernahme einer anderen: die Vorlage der Quelle wird einmalig kopiert,
# danach pflegt jedes Studio seine Sendereihe selbst. Die Quelle bleibt gespeichert; neue Sendepläne der
# Sendereihe übernehmen voreingestellt von ihr (series-schedule.cgi, lib/calcms/takeovers.pm).
# Rechte: create_series und die Übernahme-Rechte in Quelle und Ziel.
sub create_takeover_series {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'create_series');
    ParamError->throw(error => "missing $_") for
        uac::missing($params, 'project_id', 'studio_id', 'source_project_id', 'source_studio_id', 'source_series_id');

    my $entry = { uac::set($params, 'project_id', 'studio_id', 'source_project_id', 'source_studio_id', 'source_series_id') };
    takeovers::check_source($config, $request->{user}, $entry);
    my ($source) = @{ series::get($config, {
        project_id => $entry->{source_project_id},
        studio_id  => $entry->{source_studio_id},
        series_id  => $entry->{source_series_id},
    }) };
    ExistError->throw(error => 'source series not found') unless $source;
    my $loc = localization::for_request($config, $request, 'series.po');
    uac::fail($loc, 'error_import_single_events') if $source->{has_single_events};

    # Vorlage der Quelle (nicht: Zuordnung, Vorgänger, Einzelsendungen, Zeitstempel)
    for my $attr (qw(series_name title excerpt content html_content topic program image category
                     default_duration live archive_url podcast_url count_episodes content_format)) {
        $entry->{$attr} = $source->{$attr} if defined $source->{$attr};
    }
    creole_markdown::convert_entry($entry, $entry->{content_format});
    $entry->{html_content} = markup::markdown_to_html($entry->{content});
    for my $attr ('series_name', 'title') {
        $entry->{$attr} = $params->{$attr} if ($params->{$attr} // '') ne '';
    }
    ParamError->throw(error => 'missing series_name') unless ($entry->{series_name} // '') ne '';
    $entry->{modified_by} = $request->{user};

    uac::raise('InsertError', 'error_series_exists', series_label($entry))
        if @{ series::get($config, { uac::set($entry, 'project_id', 'studio_id', 'series_name', 'title') }) };

    local $config->{access}->{write} = 1;
    my $series_id = series::insert($config, $entry);
    InsertError->throw(error => 'could not insert series') unless defined $series_id;
    $entry->{series_id} = $series_id;

    user_stats::increase($config, 'create_series', {
        uac::set($entry, 'project_id', 'studio_id', 'series_id'),
        user => $request->{user}
    });
    return uac::json({
        entry  => { uac::set($entry, 'project_id', 'studio_id', 'series_id') },
        status => 'series created',
    });
}

sub check_params {
    my ($config, $params) = @_;
    entry::alias($params, setImage => 'set_image');
    my $checked = {};

    $checked->{action} = entry::element_of(
        $params->{action},
        [ qw(show_series list_series
            create_series create_takeover_series delete_series save_series
            assign_event unassign_event reassign_event
            preview_rebuild_episodes
            set_rebuild_episodes
        ) ]
    );

    entry::set_numbers($checked, $params, [
        'project_id',     'studio_id',
        'series_id',      'new_series_id',  'event_id',
        'predecessor_id', 'default_duration', 'live', 'count_episodes',
        'source_project_id', 'source_studio_id', 'source_series_id'
    ]);

    if (defined $checked->{series_id}) {
        $checked->{template} = template::check($config, $params->{template}, 'edit-series');
    } else {
        $checked->{template} = template::check($config, $params->{template}, 'list-series');
    }

    # Felder der Vorlage (Spalten von calcms_series)
    entry::set_strings($checked, $params, [
        'series_name',        'title',
        'excerpt',            'content',
        'topic',              'image',
        'assign_event_series_name',
        'assign_event_title', 'comment',
        'podcast_url',        'archive_url',
        'set_image',          'content_format'
    ]);
    return $checked;
}
