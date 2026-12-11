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
use series_dates();
use markup();
use localization();
use series_schedule();
use series_events();
use user_stats();
use event_history();
use DateTime();
binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

# Sendereihen eines Studios: Liste, Ansicht/Bearbeitung, Sendeplaene, Mitglieder, Sendungen zuordnen.
#
# Rechte:
#   read_series             Liste, Ansicht, Vorschau der Folgennummern
#   create_series           anlegen        update_series_template  Vorlage (Titel, Texte, Bild ...) speichern
#   delete_series           loeschen       update_series           Folgennummern neu vergeben
#   update_schedule / delete_schedule      Sendeplaene
#   assign_series_member / remove_series_member                    Mitglieder
#   assign_series_events    Sendungen zuordnen, entfernen, umhaengen

sub allowed {
    my ($request, $permission) = @_;
    return (($request->{permissions}->{$permission} // '') eq '1') ? 1 : 0;
}

sub require_permission {
    my ($request, $permission) = @_;
    PermissionError->throw(error => "missing permission to $permission") unless allowed($request, $permission);
}

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    my $out = $session->{header} // '';
    $config->{access}->{write} = 0;

    #process header
    $params->{action} ||= 'list_series';
    if ($params->{action} =~ m/^(show_series|list_series)$/ && !params::is_json()) {
        my $headerParams
            = uac::set_template_permissions($request->{permissions}, $params);
        $headerParams->{loc} = localization::get($config,
            {user => $session->{user}, file => 'menu.po'}
        );
        $out .= template::process($config,
            template::check($config, 'series-header.html'), $headerParams
        );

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
        save_schedule => \&save_schedule,
        delete_schedule => \&delete_schedule,
        list_members => \&list_members,
        set_members => \&set_members,
        save_series => \&save_series,
        create_series => \&save_series,
        delete_series => \&delete_series,
        assign_event => \&assign_event,
        unassign_event => \&unassign_event,
        reassign_event => \&reassign_event,
        preview_rebuild_episodes => \&preview_rebuild_episodes,
        set_rebuild_episodes => \&set_rebuild_episodes,
    );
    my $action = $actions{$params->{action}};

    return $out . $action->($config, $request) if defined $action;
    ActionError->throw(error => "invalid action <$params->{action}>");
}

#insert or update a schedule and update all schedule dates
sub save_schedule {
    my ($config, $request) = @_;

    my $params = $request->{params}->{checked};

    my $permissions = $request->{permissions};
    require_permission($request, 'update_schedule');

    ParamError->throw(error => "missing $_") for
        uac::missing($params, 'project_id', 'studio_id', 'series_id', 'start');

    my $entry = {map {$_ => $params->{$_}} grep {defined $params->{$_}} (
        'project_id', 'studio_id', 'series_id',     'start',
        'duration',   'exclude',   'period_type',   'end',
        'frequency',  'weekday',   'week_of_month', 'month',
        'nextDay'
    )};

    AssignError->throw(error => 'series is not assigned to project!')
        unless project::is_series_assigned($config, $entry) == 1;

    ParamError->throw(error => 'no period type selected!')
        unless $entry->{period_type} =~ m/^(single|days|week_of_month)$/;

    $entry->{exclude} = (($entry->{exclude} // '') eq '1') ? 1 : 0;
    $entry->{nextDay} = (($entry->{nextDay} // '') eq '1') ? 1 : 0;

    # Dauer in Minuten: hoechstens ein Tag
    ParamError->throw(error => 'duration must be between 1 and 1440 minutes')
        if defined $entry->{duration} && ($entry->{duration} < 1 || $entry->{duration} > 1440);
    DateTimeError->throw(error => 'start date should be before end date!')
        if ($entry->{end} // '') ne '' && $entry->{end} le $entry->{start};
    # wiederholte Termine brauchen ihre Angaben
    if ($entry->{period_type} ne 'single') {
        ParamError->throw(error => 'missing frequency (days)')
            if $entry->{period_type} eq 'days' && !($entry->{frequency} // 0);
        ParamError->throw(error => 'missing weekday or week of month')
            if $entry->{period_type} eq 'week_of_month' && (!defined $entry->{weekday} || !defined $entry->{week_of_month});
    }

    #TODO: check if schedule is in studio_timeslots

    #on adding a single exclude schedule, remove any existing single schedules with same date
    if (($entry->{period_type} eq 'single') && ($entry->{exclude} eq '1')) {
        require_permission($request, 'delete_schedule');

        #get single schedules
        my $schedules = series_schedule::get($config, {
            uac::set($entry, 'project_id', 'studio_id', 'series_id', 'start'),
            period_type => 'single',
            exclude     => 0
        });
        if (scalar(@$schedules) > 0) {
            local $config->{access}->{write} = 1;
            for my $schedule (@$schedules) {
                series_schedule::delete($config, $schedule);
            }
            my $updates = series_dates::update($config, $entry);
            return uac::json({
                "entry" => {uac::set($params, 'project_id', 'studio_id', 'series_id'),},
                "status" => "schedule deleted"
            });
        }
    }

    local $config->{access}->{write} = 1;
    if (defined $params->{schedule_id}) {
        $entry->{schedule_id} = $params->{schedule_id};
        series_schedule::update($config, $entry);

        #timeslots are checked inside
        my $updates = series_dates::update($config, $entry);

        return uac::json({
            "entry" => {uac::set($params, 'project_id', 'studio_id', 'series_id'),},
            "status" => "schedule saved"
        });
    } else {
        series_schedule::insert($config, $entry);

        #timeslots are checked inside
        my $updates = series_dates::update($config, $entry);

        return uac::json({
            "entry" => {uac::set($params, 'project_id', 'studio_id', 'series_id'),},
            "status" => "schedule added"
        });
    }
}

sub delete_schedule {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};
    require_permission($request, 'delete_schedule');

    my $entry = {};
    for my $attr ('project_id', 'studio_id', 'series_id', 'schedule_id') {
        ParamError->throw(error => "missing $attr")
            unless defined $params->{$attr};
        $entry->{$attr} = $params->{$attr};
    }

    AssignError->throw(error => 'series is not assigned to project!')
        unless project::is_series_assigned($config, $entry) == 1;

    local $config->{access}->{write} = 1;
    $entry->{schedule_id} = $params->{schedule_id};
    series_schedule::delete($config, $entry);
    series_dates::update($config, $entry);

    return uac::json({
        "entry" =>{ uac::set($params, 'project_id', 'studio_id', 'series_id'), },
        "status" => "schedule deleted"
    });
}

#todo: check if assigned to studio
sub delete_series {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};
    require_permission($request, 'delete_series');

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

sub save_series {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};
    my $columns     = series::get_columns($config);

    ParamError->throw(error => "save_series: missing $_")
        for uac::missing($params, 'project_id', 'studio_id');
    ParamError->throw(error => "please set at least series name!")
        if ($params->{title} // '') eq '' && ($params->{series_name} // '') eq '';

    # fill series entry
    my $entry = {map {$_ => $params->{$_}||''} grep {exists $columns->{$_}} keys %$params };
    $entry->{$_} = $params->{$_} || '' for qw(project_id studio_id series_id);
    $entry->{$_} = $params->{$_} // 0 for qw(live count_episodes predecessor_id);

    # Vorgaenger: eine andere Sendereihe desselben Projekts und Studios
    if ($entry->{predecessor_id}) {
        ParamError->throw(error => sprintf("Predecessor %s must be different from series id %s.",
            $entry->{predecessor_id}, $entry->{series_id})) if $entry->{predecessor_id} eq $entry->{series_id};
        # ein bereits gespeicherter Vorgaenger (evtl. aus anderem Studio) bleibt erlaubt
        my ($stored) = $entry->{series_id}
            ? @{ series::get($config, { uac::set($entry, 'project_id', 'studio_id', 'series_id') }) } : ();
        ExistError->throw(error => "predecessor $entry->{predecessor_id} not found in this studio")
            unless ($stored && ($stored->{predecessor_id} // '') eq $entry->{predecessor_id})
                || @{ series::get($config, { project_id => $entry->{project_id}, studio_id => $entry->{studio_id},
                                             series_id => $entry->{predecessor_id} }) };
    }

    # Wiki-Sprache ist nicht mehr im Formular: gespeichertes Format der Reihe verwenden
    my $content_format = $entry->{content_format};
    if (!defined $content_format && $entry->{series_id}) {
        my ($current) = @{ series::get($config, { uac::set($entry, 'project_id', 'studio_id', 'series_id') }) };
        $content_format = $current->{content_format} if $current;
    }
    if (($content_format // '') eq "markdown") {
        $entry->{html_content} = markup::markdown_to_html($entry->{content});
    } else {
        $entry->{html_content} = markup::creole_to_html($entry->{content});
        $entry->{html_content} =~ s/([^\>])\n+([^\<])/$1<br\/><br\/>$2/g;
    }

    $entry->{modified_at} = time::time_to_datetime(time());
    $entry->{modified_by} = $request->{user};

    # make sure name is not used anywhere else
    my $series_ids = series::get($config, {
        uac::set($entry, 'project_id', 'studio_id', 'series_name', 'title')
    });

    if ($params->{action} eq 'create_series') {
        require_permission($request, 'create_series');
        AssignError->throw(error => 'series is already assigned to project!')
            if project::is_series_assigned($config, $entry) == 1;
        InsertError->throw(error => 'insert, entry already exists')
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
        require_permission($request, 'update_series_template');
        ParamError->throw(error => 'update. missing parameter series_id')
            unless (defined $params->{series_id})
            && ($params->{series_id} ne '');
        AssignError->throw(error => 'series is not assigned to project!')
            unless project::is_series_assigned($config, $entry) == 1;

        UpdateError->throw(error =>
            qq{update due to series already exists multiple times with name "$entry->{series_name}" and title "$entry->{title}"}
        ) if scalar(@$series_ids) > 1;
        PermissionError->throw(error =>
            'update due to series id does not match to existing entry'
        ) if (scalar(@$series_ids) == 1)
            && ($series_ids->[0]->{series_id} ne $params->{series_id});

        my ($stored) = @{ series::get($config, { uac::set($entry, 'project_id', 'studio_id', 'series_id') }) };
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
    my $permissions = $request->{permissions};
    require_permission($request, 'assign_series_events');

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
    AssignError->throw(error => 'event location does not match studio')
        unless ($event->{location}//'') eq ($studio->{location}//'');
    my $elsewhere = db::get(db::connect($config),
        'select 1 from calcms_series_events where event_id=? and (project_id<>? or studio_id<>?)',
        [$entry->{event_id}, $entry->{project_id}, $entry->{studio_id}]);
    AssignError->throw(error => 'event is assigned to another studio') if @$elsewhere;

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
    my $permissions = $request->{permissions};
    require_permission($request, 'assign_series_events');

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
    my $permissions = $request->{permissions};
    require_permission($request, 'assign_series_events');

    for my $attr ('project_id', 'studio_id', 'series_id', 'new_series_id', 'event_id') {
        ParamError->throw(error => "missing $attr at reassign_event") unless defined $params->{$attr};
    }

    my $old_series_id = $params->{series_id};
    my $new_series_id = $params->{new_series_id};
    ParamError->throw(error => 'new series is the same as the old one') if $old_series_id == $new_series_id;
    # erst pruefen, dass die Sendung in der alten Reihe ist, sonst haengt sie danach an zwei Reihen
    ExistError->throw(error => "event $params->{event_id} is not assigned to series $old_series_id")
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

# Kandidaten: Nutzer mit Rechten in diesem Studio, dazu die aktuellen Mitglieder (auch ohne Rechte, damit man sie entfernen kann)
sub series_member_data {
    my ($config, $params) = @_;
    my %ids = map { $_ => $params->{$_} } qw(project_id studio_id series_id);
    my $members = series::get_users($config, \%ids);
    my $studio  = uac::get_users_by_studio($config, { project_id => $ids{project_id}, studio_id => $ids{studio_id} }) // [];
    my %member = map { (0 + $_->{id}) => 1 } @$members;
    my %in_studio = map { (0 + $_->{id}) => 1 } @$studio;
    my %user = map { (0 + $_->{id}) => $_ } @$studio, @$members;
    return (\%user, \%member, \%in_studio);
}

sub check_series_members_request {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    ParamError->throw(error => "missing $_") for uac::missing($params, 'project_id', 'studio_id', 'series_id');
    AssignError->throw(error => 'series is not assigned to project!')
        unless project::is_series_assigned($config, $params) == 1;
}

sub list_members {
    my ($config, $request) = @_;
    my $permissions = $request->{permissions};
    PermissionError->throw(error => 'Missing permission to read_series')
        unless ($permissions->{read_series} // '') eq '1';
    check_series_members_request($config, $request);

    my ($user, $member, $in_studio) = series_member_data($config, $request->{params}->{checked});
    my @users = map { +{
            id        => 0 + $_,
            name      => $user->{$_}->{name} // '',
            full_name => $user->{$_}->{full_name} // '',
            member    => $member->{$_} ? 1 : 0,
            in_studio => $in_studio->{$_} ? 1 : 0,
        } }
        sort { lc($user->{$a}->{full_name} || $user->{$a}->{name} // '') cmp lc($user->{$b}->{full_name} || $user->{$b}->{name} // '') }
        keys %$user;
    return uac::json({
        users => \@users,
        can   => {
            add    => (($permissions->{assign_series_member} // '') eq '1') ? 1 : 0,
            remove => (($permissions->{remove_series_member} // '') eq '1') ? 1 : 0,
        },
    });
}

# setzt die Mitglieder (user_ids=1,2,3); Hinzufuegen braucht assign_series_member, Entfernen remove_series_member
sub set_members {
    my ($config, $request) = @_;
    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};
    check_series_members_request($config, $request);
    ParamError->throw(error => 'missing user_ids') unless defined $params->{user_ids};

    my ($user, $member, $in_studio) = series_member_data($config, $params);
    my ($add, $remove) = entry::diff_ids([ keys %$member ], $params->{user_ids});

    PermissionError->throw(error => 'Missing permission to assign_series_member')
        if @$add && ($permissions->{assign_series_member} // '') ne '1';
    PermissionError->throw(error => 'Missing permission to remove_series_member')
        if @$remove && ($permissions->{remove_series_member} // '') ne '1';
    for my $id (@$add) {
        AssignError->throw(error => 'user is not a member of this studio') unless $in_studio->{$id};
    }

    local $config->{access}->{write} = 1;
    my %ids = map { $_ => $params->{$_} } qw(project_id studio_id series_id);
    series::remove_user($config, { %ids, user_id => $_ }) for @$remove;
    series::add_user($config, { %ids, user_id => $_, user => $request->{user} }) for @$add;
    return uac::json({ status => 'members saved', added => scalar @$add, removed => scalar @$remove });
}

sub list_series {
    my ($config, $request) = @_;

    my $params = $request->{params}->{checked};
    my $permissions = $request->{permissions};
    require_permission($request, 'read_series');

    # Gruppen: aktiv (geplant oder letzte Sendung <= 30 Tage), ohne Sendungen, Archiv
    my $series = series::get_event_age($config, { uac::set($params, 'project_id', 'studio_id') });
    my %groups = (active => [], empty => [], archive => []);
    for my $serie (@$series) {
        next unless $serie->{series_id};
        for my $key ('next_start', 'last_start') {
            $serie->{$key} = substr($serie->{$key}, 0, 16) if defined $serie->{$key};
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

    $params->{loc} = localization::get($config,
        { user => $params->{presets}->{user}, file => 'all,series.po' });
    return template::process($config, $params->{template}, $params);
}

sub show_series {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};
    require_permission($request, 'read_series');

    for my $param ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "missing $param")
            unless defined $params->{$param};
    }
    AssignError->throw(error => 'series is not assigned to project!')
        unless project::is_series_assigned($config, $params) == 1;

    #this will be updated later (especially allow_update_events)
    for my $permission (keys %{ $request->{permissions} }) {
        $params->{'allow'}->{$permission} = $request->{permissions}->{$permission};
    }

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

    # Nutzer dieses Studios
    my $studio_users = [ sort { lc($a->{full_name} || $a->{name} // '') cmp lc($b->{full_name} || $b->{name} // '') }
        map { +{ %$_, user_id => $_->{id} } }
        @{ uac::get_users_by_studio($config, { uac::set($params, 'project_id', 'studio_id') }) // [] } ];
    # Mitglieder bearbeiten: wer hinzufuegen oder entfernen darf
    $params->{allow}->{edit_members} = 1 if allowed($request, 'assign_series_member') || allowed($request, 'remove_series_member');

    # Sendungen: letzte 3 Monate bis 6 Monate voraus (vollstaendige Liste: list-events.cgi)
    my $now  = DateTime->now(time_zone => $config->{date}->{time_zone});
    my $from = $now->clone->subtract(months => 3)->datetime();
    my $till = $now->clone->add(months => 6)->datetime();

    #add name of current studio
    my $studio = $studio_by_id->{ $serie->{studio_id} };
    $serie->{studio} = $studio->{name};
    my $location = $studio->{location};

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

    #add users
    $serie->{series_users} = series::get_users($config, {
        uac::set($serie, 'project_id', 'studio_id', 'series_id')
    });
    $serie->{show_hint_to_add_users} = 1 if @{ $serie->{series_users} } == 0;

    #add events
    $serie->{events} = series::get_events(
        $config, {
            uac::set($serie, 'project_id', 'studio_id', 'series_id'),
            from_date => $from,
            till_date => $till,
            location  => $location,
            limit     => 100,
            phase     => 'all',
            published => 'all'
        }
    );
    @{ $serie->{events} } = reverse @{ $serie->{events} };
    # vergangen / naechste Sendung markieren
    my $now_str = $now->strftime('%Y-%m-%d %H:%M:%S');
    my $next_found = 0;
    for my $event (@{ $serie->{events} }) {
        if (($event->{end} // $event->{start} // '') lt $now_str) {
            $event->{is_past} = 1;
        } elsif (!$next_found++) {
            $event->{is_next} = 1;
        }
    }
    # Reihenfolge: kommende zuerst (aufsteigend), danach vergangene (neueste zuerst)
    my @coming = grep { !$_->{is_past} } @{ $serie->{events} };
    my @past   = reverse grep { $_->{is_past} } @{ $serie->{events} };
    $past[0]->{first_past} = 1 if @past && @coming;
    $serie->{events} = [ @coming, @past ];
    $serie->{count_events} = scalar @{ $serie->{events} };
    $serie->{events_from}  = substr($from, 0, 10);
    $serie->{events_till}  = substr($till, 0, 10);

    $params->{allow}->{update_event} = 1;
    try {
        series_events::check_permission(
            $request, {
                permission => 'update_event_of_series,update_event_of_others',
                check_for => [ 'studio', 'user', 'series' ],
                uac::set($serie, 'project_id', 'studio_id', 'series_id')
            }
        );
    } catch {
        $params->{allow}->{update_event} = 0;
    };

    $serie->{studio_users} = $studio_users;

    if (($serie->{content_format} // '') eq 'markdown') {
        $serie->{html_content} = markup::markdown_to_html($serie->{content});
    } else {
        $serie->{html_content} = markup::creole_to_html($serie->{content});
        $serie->{html_content} =~ s/([^\>])\n+([^\<])/$1<br\/><br\/>$2/g;
    }

    for my $user (@{ $serie->{series_users} }) {
        $user->{user_id} = $user->{id};
    }

    #add schedules
    my $schedules = series_schedule::get($config, {
        uac::set($serie, 'project_id', 'studio_id', 'series_id')
    });

    #remove seconds from dates
    for my $schedule (@$schedules) {
        $schedule->{start} =~ s/(\d\d\:\d\d)\:\d\d/$1/ if defined $schedule->{start};
        $schedule->{end} =~ s/(\d\d\:\d\d)\:\d\d/$1/   if defined $schedule->{end};

        #detect schedule type
        if (($schedule->{period_type} // '') eq '') {
            $schedule->{period_type} = 'week_of_month';
            $schedule->{period_type} = 'days' unless ($schedule->{week_of_month} // '') =~ /\d/;
            $schedule->{period_type} = 'single' unless ($schedule->{end} // '') =~ /\d/;
        }
        $schedule->{ 'period_type_' . $schedule->{period_type} } = 1;
    }

    $serie->{schedule}  = $schedules;
    $serie->{start}     = $params->{start};
    $serie->{end}       = $params->{end};
    $serie->{frequency} = $params->{frequency};
    $serie->{duration}  = $serie->{default_duration};
    my $duration = $params->{duration} || '';
    $serie->{duration} = $params->{duration} if $duration ne '';

    $serie->{start} =~ s/(\d\d\:\d\d)\:\d\d/$1/ if defined $serie->{start};
    $serie->{end} =~ s/(\d\d\:\d\d)\:\d\d/$1/   if defined $serie->{end};

    #add series dates
    my $series_dates = series_dates::get($config, {
        uac::set($serie, 'project_id', 'studio_id', 'series_id')
    });

    #remove seconds from dates
    for my $date (@$series_dates) {
        $date->{start} =~ s/(\d\d\:\d\d)\:\d\d/$1/;
        $date->{end}   =~ s/(\d\d\:\d\d)\:\d\d/$1/;
    }
    $serie->{series_dates} = $series_dates;

    $serie->{count_series_dates} = scalar @$series_dates;
    $serie->{show_hint_to_add_schedule} = $params->{show_hint_to_add_schedule};

    # Vorlage fuer "Sendeplan hinzufuegen" (gleiches Formular wie bestehende Plaene)
    $serie->{new_schedule} = {
        is_new   => 1,
        start    => $serie->{start},
        end      => $serie->{end},
        frequency => $serie->{frequency},
        duration => $serie->{duration},
        period_type_single => 1,
        show_hint_to_add_schedule => $serie->{show_hint_to_add_schedule},
    };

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

    if ((defined $params->{setImage}) && ($params->{setImage} ne ($serie->{image} // ''))) {
        $serie->{image}          = $params->{setImage};
        $serie->{own_image}      = $params->{setImage};
        $params->{forced_change} = 1;
    }

    #copy series to params
    for my $key (keys %$serie) {
        $params->{$key} = $serie->{$key};
    }

    for my $value ('markdown', 'creole'){
        $params->{"content_format_$value"}=1 if ($params->{content_format}//'') eq $value;
    }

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
    my $permissions = $request->{permissions};
    require_permission($request, 'update_series');

    for my $param ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "missing $param")
            unless defined $params->{$param};
    }

    AssignError->throw(error => 'series is not assigned to project!')
        unless project::is_series_assigned($config, $params) == 1;

    #this will be updated later (especially allow_update_events)
    for my $permission (keys %{ $request->{permissions} }) {
        $params->{'allow'}->{$permission} = $request->{permissions}->{$permission};
    }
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
    my $permissions = $request->{permissions};
    require_permission($request, 'read_series');

    for my $param ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "missing $param")
            unless defined $params->{$param};
    }

    AssignError->throw(error => 'series is not assigned to project!')
        unless project::is_series_assigned($config, $params) == 1;

    #this will be updated later (especially allow_update_events)
    for my $permission (keys %{ $request->{permissions} }) {
        $params->{'allow'}->{$permission} = $request->{permissions}->{$permission};
    }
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

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};

    $checked->{action} = entry::element_of(
        $params->{action},
        [ qw(show_series list_series
            create_series delete_series save_series
            save_schedule delete_schedule
            list_members set_members
            assign_event unassign_event reassign_event
            preview_rebuild_episodes
            set_rebuild_episodes
        ) ]
    );

    $checked->{exclude} = 0;
    entry::set_numbers($checked, $params, [
        'id',            'project_id',
        'studio_id',     'default_studio_id',
        'user_id',       'new_series_id',
        'series_id',     'schedule_id',
        'exclude',       'show_hint_to_add_schedule',
        'event_id',      'weekday',
        'week_of_month', 'month',
        'nextDay',       'predecessor_id'
    ]);

    if (defined $checked->{series_id}) {
        $checked->{template} = template::check($config, $params->{template}, 'edit-series');
    } else {
        $checked->{template} = template::check($config, $params->{template}, 'list-series');
    }

    if ((defined $checked->{action}) && ($checked->{action} eq 'save_schedule')) {

        #set defaults
        $checked->{create_events}  = 0;
        $checked->{publish_events} = 0;
    }

    # Mitglieder: user_ids=1,2,3 (leer = alle entfernen)
    $checked->{user_ids} = entry::id_set($params->{user_ids});

    entry::set_numbers($checked, $params, [
        'frequency',      'duration', 'default_duration', 'create_events',
        'publish_events', 'live',     'count_episodes'
    ]);

    #scalars
    $checked->{period_type} = entry::element_of($params->{period_type}, [ 'single', 'days', 'week_of_month' ]);

    entry::set_strings($checked, $params, [
        'series_name',        'title',
        'excerpt',            'content',
        'topic',              'image',
        'image_label',        'assign_event_series_name',
        'assign_event_title', 'comment',
        'podcast_url',        'archive_url',
        'setImage',           'content_format'
    ]);

    for my $attr ('start') {
        if ((defined $params->{$attr})
            && ($params->{$attr} =~ /(\d\d\d\d\-\d\d\-\d\d[ T]\d\d\:\d\d)/))
        {
            $checked->{$attr} = $1 . ':00';
        }
    }

    for my $attr ('end') {
        if ((defined $params->{$attr}) && ($params->{$attr} =~ /(\d\d\d\d\-\d\d\-\d\d)/)) {
            $checked->{$attr} = $1;
        }
    }
    return $checked;
}






