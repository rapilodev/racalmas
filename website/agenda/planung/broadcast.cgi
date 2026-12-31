#!/usr/bin/perl

use strict;
use warnings;

use Encode();
use JSON();
use Data::Dumper;
$Data::Dumper::Sortkeys = 1;
use Session::Token();
use Encode::Locale();
use File::Basename qw(basename);
use Scalar::Util qw(blessed);
use Try::Tiny qw(try catch finally);

use params();
use config();
use entry();
use log();
use template();
use db();
use auth();
use uac();

use time();
use markup();
use creole_markdown();
use project();
use studios();
use events();
use series();
use event_status();
use playout();
use audio_recordings();
use series_dates();
use series_events();
use event_fields();
use user_stats();
use localization();
use eventOps();
use images();
use takeovers();

binmode STDOUT, ":encoding(UTF-8)";
my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict',
    post => [ 'save', 'delete', 'create_event', 'create_event_from_schedule' ] });

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    my $out = $session->{header} // '';
    $params->{action} //= 'edit';
    if ($params->{action} =~ m/^(edit|show_new_event|show_new_event_from_schedule)$/) {
        $out .= uac::page_header($config, $session, $request, 'event-header.html');
    }
    return $out . show_event($config, $request) if $params->{action} eq 'edit';
    return $out . show_new_event($config, $request) if ($params->{action} eq 'show_new_event')
        || ($params->{action} eq 'show_new_event_from_schedule');
    return $out . create_event($config, $request)if ($params->{action} eq 'create_event')
        || ($params->{action} eq 'create_event_from_schedule');
    return $out . list_events($config, $request) if $params->{action} eq 'list';
    return $out . get_json($config, $request) if $params->{action} eq 'get_json';
    return $out . delete_event($config, $request) if $params->{action} eq 'delete';
    return $out . save_event($config, $request) if $params->{action} eq 'save';
    return $out . download($config, $request) if $params->{action} eq 'download';
    return $out . download_audio($config, $request) if $params->{action} eq 'download_audio';
    ActionError->throw(error => "invalid action");
}

#show existing event for edit
sub show_event {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};

    for my $attr ('project_id', 'studio_id', 'series_id', 'event_id') {
        ParamError->throw(error => "missing $attr to show event")
            unless defined $params->{$attr};
    }

    # Bearbeiten -> Editor (edit-event.html); nur Leserecht -> Ansicht (show-event.html)
    my $can_update = can_update_event($request, $params);
    assert_read_event($config, $request, $params) unless $can_update;
    # nur fuer das Template; die Rechte des Requests nicht veraendern
    $permissions = { %$permissions, update_event => $can_update };

    my $event = series::get_event(
        $config,
        { uac::set($params, 'project_id', 'studio_id', 'series_id', 'event_id') }
    );
    unless (defined $event) {
        uac::raise('ExistError', 'error_event_not_found');
    }

    my $max_age =
          $permissions->{update_event_after_week} ? 9999999
        : $permissions->{update_event_after_day} ? 7
        : 1;
    my $editLock = (series::is_event_older_than_days(
        $config,
        {
            uac::set($params, 'project_id', 'studio_id', 'series_id', 'event_id'),
            max_age => $max_age
        }
    ));

    # for rerun, deprecated
    if (defined $params->{source_event_id}) {
        uac::assert_event_access($config, $request->{user}, $params->{source_event_id});
        my $event2 = series::get_event(
            $config,
            {
                allow_any => 1,
                event_id => $params->{source_event_id},
                draft    => 0,
            }
        );
        if (defined $event2) {
            for my $attr (
                'title',              'user_title',
                'excerpt',            'user_excerpt',
                'content',            'topic',
                'image',              'image_label',
                'series_image',       'series_image_label',
                'live',               'podcast_url',
                'content_format'
           )
            {
                $event->{$attr} = $event2->{$attr};
            }
            $event->{recurrence} = eventOps::getRecurrenceBaseId($event2);
            $event->{rerun}      = 1;
        }
    }

    $event->{rerun} = 1 if ($event->{rerun} // '') =~ /[a-z]/;
    $event->{series_id} = $params->{series_id};

    $params->{audio_json} = JSON->new->canonical->utf8(0)->encode(get_audio($config, $params, $event));
    $params->{first_event} = get_first_event($config, $event);
    $event->{duration} = events::get_duration_min($config, $event);
    $event->{durations} = duration_options($event->{duration});
    $event->{start} = time::strip_seconds($event->{start});
    $event->{end}   = time::strip_seconds($event->{end});

    if ((defined $params->{set_image}) and ($params->{set_image} ne ($event->{image} // ''))) {
        $event->{image}          = $params->{set_image};
        $params->{forced_change} = 1;
    }

    # get event series
    my $series = series::get(
        $config,
        { uac::set($params, 'project_id', 'studio_id', 'series_id') }
    );
    if (scalar(@$series) == 1) {
        $event->{has_single_events} = $series->[0]->{has_single_events};
    }

    $event->{episode} = '' unless $event->{episode};
    my $users = series::get_users(
        $config,
        { uac::set($params, 'project_id', 'studio_id', 'series_id') }
    );
    $params->{series_users} = $users;

    $params->{series_users_email_list} = join(',', grep { $_ } map { $_->{email} } @$users);
    $params->{series_user_names} =
      join(' und ', map { (split(/\s+/, $_->{full_name} || $_->{name} // ''))[0] // '' } @$users);

    uac::set_template_permissions($permissions, $params);

    # der Editor zeigt immer Markdown, auch bei noch nicht umgewandelten Sendungen
    creole_markdown::convert_entry($event, $event->{content_format});
    for my $key (sort keys %$event) {
        $params->{$key} = $event->{$key};
    }
    $params->{user} = $params->{presets}->{user};

    # vom Studio ausgeblendete Felder: weder anzeigen noch ins Formular (Speichern laesst sie unveraendert)
    my $hidden = event_fields::get_hidden($config, $params->{project_id}, $params->{studio_id});
    event_fields::strip($params, $hidden);
    $params->{"hide_$_"} = 1 for keys %$hidden;

    # nur lesen (kein Recht zum Bearbeiten oder Sendung zu alt, update_event_after_day/_week):
    # Ansicht statt Editor, alle Schreibrechte im Template entfernen
    my $view = !$can_update || $editLock == 1;
    if ($view) {
        for my $key (keys %{ $params->{allow} }) {
            next if $key =~ /create_download/;
            delete $params->{allow}->{$key} if $key =~ /^(update|delete|create|assign|upload)/;
        }
        $params->{edit_lock} = 1 if $editLock == 1 && $can_update;
        # Thema und Beschreibung formatiert wie im Programm
        for my $field ('topic', 'content') {
            my $text = $params->{$field} // '';
            $params->{"${field}_html"} = $text eq '' ? '' : markup::markdown_to_html($text);
        }
    }

    $params->{loc} =
        localization::get($config,
        { user => $params->{presets}->{user}, file => 'all,broadcast,image' });

    # Übernahme (lib/calcms/takeovers.pm): Hinweis auf die Quelle; Speichern beendet den automatischen Abgleich
    if (my $takeover = takeovers::get($config, { event_id => $params->{event_id} })->[0]) {
        my $source = eval { series::get_event($config, { allow_any => 1, event_id => $takeover->{source_event_id} }) } // {};
        $params->{takeover_source_start} = $source->{start};
        $params->{takeover_source_title} = $source->{title};
        $params->{takeover_locked}       = $takeover->{locked};
    }
    $params->{series_page_events} = 1;    # Navigation (series-nav.html): die Sendung gehört zu "Sendungen"
    events::set_page_head($params, $params) if $view;
    $params->{tab_title} = events::get_tab_title($params) if $view;      # Browser-Tab; den Editor-Titel setzt js/edit-event.js
    set_next_episode($config, $params) unless $view;
    return template::process($config, template::check($config, $view ? 'show-event' : 'edit-event'),
        $params);
}

# Audio einer Sendung fuer Editor und Leseansicht (js/playout.js renderEventAudio):
# hochgeladene Dateien, neueste zuerst, und der Eintrag im Playout
sub get_audio {
    my ($config, $params, $event) = @_;
    my $ids = { uac::set($params, 'project_id', 'studio_id') };
    my $now = time::time_to_datetime();
    my $recordings = audio_recordings::get($config, { %$ids, event_id => $params->{event_id} });
    my ($play) = @{ playout::get_scheduled($config, { %$ids, start_at => $event->{start} }) };
    return {
        event => {
            uac::set($event, qw(live playout upload_status start end)),
            event_id      => $params->{event_id},
            duration      => 60 * (events::get_duration_min($config, $event) // 0),
            over          => ($event->{end} // '') lt $now ? 1 : 0,
            audio_missing => event_status::audio_missing($event, $now),
        },
        recordings => [ map { { uac::set($_, qw(active path created_by created_at audioDuration rmsLeft rmsRight)) } } @$recordings ],
        play => $play,
    };
}

# Erstsendung einer Wiederholung (Tooltip am Badge "Wiederholung")
sub get_first_event {
    my ($config, $event) = @_;
    return undef unless ($event->{recurrence} // '') =~ /^[1-9]\d*$/;
    my $first = eval { series::get_event($config, { allow_any => 1, event_id => $event->{recurrence} }) } or return undef;
    return { uac::set($first, 'title', 'start') };
}

# Vorschlag für das Folgenfeld im Editor (datalist in edit-event.html, js/edit-event.js zeigt ihn bei leerem Feld):
# nächste freie Nummer der Sendereihe ohne diese Sendung - auch wenn das Feld gefüllt ist, man kann es leeren
sub set_next_episode {
    my ($config, $params) = @_;
    return if $params->{has_single_events} || !$params->{series_id};
    my $next = series::get_next_episode($config, { always => 1, exclude_event_id => $params->{event_id},
        uac::set($params, 'project_id', 'studio_id', 'series_id') });
    $params->{next_episode} = $next if $next;
}

# darf der Nutzer die Sendung bearbeiten? (Studio, Sendereihe, Redaktion oder update_event_of_others)
sub can_update_event {
    my ($request, $params) = @_;
    return eval {
        series_events::check_permission($request, {
            permission => 'update_event_of_series,update_event_of_others',
            check_for  => [ 'studio', 'user', 'series', 'events' ],
            uac::set($params, 'project_id', 'studio_id', 'series_id', 'event_id'),
        });
        1;
    } ? 1 : 0;
}

# Lesen: read_event im Studio, die Sendung gehoert zur Sendereihe des Studios.
# Lesende sehen alles, was zur Sendung gehoert, und aendern nichts.
sub assert_read_event {
    my ($config, $request, $params) = @_;
    my $loc = localization::for_request($config, $request, 'broadcast');
    uac::deny($loc, 'error_read_event') unless uac::allowed($request, 'read_event');
    uac::deny($loc, 'error_event_not_in_series')
        unless series_events::is_event_assigned($config, { uac::set($params, 'project_id', 'studio_id', 'series_id', 'event_id') });
    return 1;
}

# GET broadcast.cgi?action=list&from_date=YYYY-MM-DD[&from_time=HH:MM]&till_date=YYYY-MM-DD[&till_time=HH:MM][&details=1]
# Sendungen des aktuellen Studios, die sich mit [from, till) überschneiden
sub list_events {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'read_series');
    ParamError->throw(error => "missing $_") for grep { !$params->{$_} } qw(from_date till_date);

    my ($from_date, $from_time) = ($params->{from_date}, $params->{from_time} // '00:00');
    my ($till_date, $till_time) = ($params->{till_date}, $params->{till_time} // '00:00');
    my $details  = $params->{details} ? 1 : 0;
    # Ohne ID des Studios gaebe es keinen Filter und der Kalender zeigte die Sendungen aller Studios
    uac::fail(localization::for_request($config, $request, 'broadcast'), 'error_location_missing')
        unless studios::has_location($request->{studio});

    my $options = {
        from_date => $from_date, from_time => $from_time,
        till_date => $till_date, till_time => $till_time,
        date_range_include => 1, phase => 'all', template => 'no', limit => 500,
        excerpt     => $details ? 'summary' : 'none',
        description => $details ? 'text'    : 'none',
        project     => $request->{project}->{name},
        location    => $request->{studio}->{location},
    };

    my $request2 = {
        params => { checked => events::check_params($config, $options) },
        config => $config, permissions => $request->{permissions},
    };
    $request2->{params}->{checked}->{published} = 'all';
    $request2->{params}->{checked}->{draft}     = 'all';      # der Kalender zeigt Entwuerfe blass
    $request2->{params}->{checked}->{stop_nav}  = 1;
    my $events = events::get($config, $request2);
    series::add_series_ids_to_events($config, $events);

    my @keep = qw(event_id project_id studio_id series_id start end series_name title user_title
        full_title_no_series episode rerun live playout archived published draft upload_status
        content_format recurrence recurrence_count comment_count series_icon_url location
        excerpt user_excerpt modified_by modified_at);
    my $now = time::time_to_datetime();
    my @items = map {
        my $e = $_;
        my $i = { map { $_ => $e->{$_} } @keep };
        $i->{project_id} //= $request->{project_id};
        $i->{studio_id}  //= $request->{studio_id};
        $i->{topic} = substr($e->{topic} // '', 0, 400) if $details;
        $i->{audio_missing} = event_status::audio_missing($e, $now);
        $i;
    } @$events;
    return uac::json({ items => \@items });
}

sub get_json {
    my ($config, $request) = @_;
    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};

    for my $attr ('project_id', 'studio_id', 'series_id', 'event_id') {
        unless (defined $params->{$attr}) {
            ParamError->throw(error => "missing " . $attr . " to show event");
    }
    }

    # project_id/studio_id/series_id are the validated TARGET context,
    # the event to read comes from source_* (copy from another studio/project)
    my $src = {
        project_id => $params->{source_project_id} // $params->{project_id},
        studio_id  => $params->{source_studio_id}  // $params->{studio_id},
        series_id  => $params->{source_series_id}  // $params->{series_id},
        event_id   => $params->{event_id},
    };
    my $foreign = $src->{project_id} != $params->{project_id} || $src->{studio_id} != $params->{studio_id};
    if ($foreign) {
        uac::assert_permission($config, $request->{user}, $src->{project_id}, $src->{studio_id}, 'read_event');
        AssignError->throw(error => 'event is not assigned to the given series')
            unless series_events::is_event_assigned($config, $src);
    } else {
        # Daten lesen (z. B. Vorlage fuer eine Wiederholung): Leserecht genuegt
        assert_read_event($config, $request, $src);
    }
    my $event = series::get_event($config, {%$src});
    unless (defined $event) {
        uac::raise('ExistError', 'error_event_not_found');
    }
    uac::raise('ParamError', 'error_draft_foreign') if $foreign && $event->{draft};

    $event->{rerun} = 1 if ($event->{rerun} // '') =~ /[a-z]/;
    $event->{series_id} = $src->{series_id};
    creole_markdown::convert_entry($event, $event->{content_format});
    $event->{start} = time::strip_seconds($event->{start});
    $event->{end}   = time::strip_seconds($event->{end});

    # get event series
    my $series = series::get($config, {%$src{qw(project_id studio_id series_id)}});

    if (scalar @$series == 1) {
        my $serie = $series->[0];
        $event->{has_single_events} = $serie->{has_single_events};
        if ($event->{has_single_events} eq '1') {
            $event->{has_single_events} = 1;
            $event->{series_name}       = undef;
            $event->{episode}           = undef;
        }
    }

    $event->{duration} = events::get_duration_min($config, $event);

    # for rerun
    if ($params->{get_rerun} == 1) {
        $event->{recurrence} = eventOps::getRecurrenceBaseId($event);
        for my $key ('live', 'published', 'playout', 'archived', 'draft'){
            $event->{$key} = 0;
        }
        $event->{rerun} = 1;
    }
    event_fields::strip($event, event_fields::get_hidden($config, $src->{project_id}, $src->{studio_id}));
    # "Wiederholung von": die Folge gehoert zur Wiederholung, auch wenn das Studio der Quelle das Feld ausblendet
    if ($params->{get_rerun} == 1 && !event_fields::get_hidden($config, $params->{project_id}, $params->{studio_id})->{episode}) {
        $event->{episode} = eventOps::getEpisode($config, $event->{event_id}) || '';
    }
    return uac::json($event);
}

#show new event from schedule
sub show_new_event {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};

    if ($params->{action} eq 'show_new_event') {
        $params->{show_new_event} = 1;
        uac::require_permission($request, 'create_event');
    } elsif ($params->{action} eq 'show_new_event_from_schedule') {
        $params->{show_new_event_from_schedule} = 1;
        uac::require_permission($request, 'create_event_from_schedule');
    } else {
        ActionError->throw(error => "invalid action");
    }

    uac::assert_event_access($config, $request->{user}, $params->{source_event_id})
        if defined $params->{source_event_id};
    my $event = eventOps::getNewEvent($config, $params, $params->{action});

    #copy event to template params
    for my $key (keys %$event) {
        $params->{$key} = $event->{$key};
    }

    # vom Studio ausgeblendete Felder nicht anzeigen (gespeichert bleiben die Vorgaben der Sendereihe)
    my $hidden = event_fields::get_hidden($config, $params->{project_id}, $params->{studio_id});
    event_fields::strip($params, $hidden);
    $params->{"hide_$_"} = 1 for keys %$hidden;

    #add duration selectbox
    $params->{durations} = duration_options($event->{duration});

    #check user permissions and then:
    # nur fuer das Template; die Rechte des Requests nicht veraendern
    $permissions = { %$permissions, update_event => 1 };

    #set permissions to template
    uac::set_template_permissions($permissions, $params);

    $params->{loc} =
        localization::get($config,
        { user => $params->{presets}->{user}, file => 'all,broadcast,comment,image' });
    $params->{series_page_events} = 1;    # Navigation (series-nav.html): die Sendung gehört zu "Sendungen"
    set_next_episode($config, $params);
    return template::process($config, template::check($config, 'edit-event'),
        $params);
}

sub delete_event {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};

    my $event = {};
    for my $attr ('project_id', 'studio_id', 'series_id', 'event_id') {
        ParamError->throw(error => "missing " . $attr)
            unless defined $params->{$attr};
        $event->{$attr} = $params->{$attr};
    }

    series_events::check_permission(
        $request,
        {
            permission => 'delete_event',
            check_for  => [ 'studio', 'user', 'series', 'events', 'event_age' ],
            uac::set($event, 'project_id', 'studio_id', 'series_id', 'event_id')
        }
    );
    local $config->{access}->{write} = 1;

    #set user to be added to history
    $event->{user} = $params->{presets}->{user};
    series_events::delete_event($config, $event);

    user_stats::increase($config, 'delete_events', {
        uac::set($event, 'project_id', 'studio_id', 'series_id', 'user')
    });
    return uac::json(
        {
            "entry" => {
            uac::set($event, 'project_id', 'studio_id', 'series_id', 'event_id')
            },
            "status" => "deleted"
        }
    );
}

#save existing event
sub save_event {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};

    for my $attr ('project_id', 'studio_id', 'series_id', 'event_id') {
        ParamError->throw(error => "missing " . $attr . " to show event")
            unless defined $params->{$attr};
    }

    # vor jeder Aenderung; ohne Recht auf die Zeit wird die Dauer nicht gespeichert
    assert_duration($params) if uac::allowed($request, 'update_event_time');

    my $start = $params->{start_date};
    my $end = time::add_minutes_to_datetime($params->{start_date}, $params->{duration});

    #check permissions
    my $options = {
        permission => 'update_event_of_series,update_event_of_others',
        check_for  => [ 'studio', 'user', 'series', 'events', 'studio_timeslots', 'event_age' ],
        uac::set($params, 'project_id', 'studio_id', 'series_id', 'event_id'),
        draft      => $params->{draft},
        start      => $start,
        end        => $end,
    };

    series_events::check_permission($request, $options);

    #changed columns depending on permissions
    my $entry = { id => $params->{event_id} };

    my $found = 0;

    my $hidden = event_fields::get_hidden($config, $params->{project_id}, $params->{studio_id});

    #content fields
    for my $key (
        'content',            'topic',       'title',        'excerpt',
        'episode',            'image',       'series_image', 'image_label',
        'series_image_label', 'podcast_url', 'archive_url'
    ) {
        if (uac::allowed($request, 'update_event_field_' . $key)) {
            next if $hidden->{$key};
            next unless defined $params->{$key};
            $entry->{$key} = $params->{$key};
            $found++;
        }
    }

    #user extension fields
    for my $key ('title', 'excerpt') {
        if (uac::allowed($request, 'update_event_field_' . $key . '_extension')) {
            next if $hidden->{ 'user_' . $key };
            next unless defined $params->{ 'user_' . $key };
            $entry->{ 'user_' . $key } = $params->{ 'user_' . $key };
            $found++;
        }
    }

    #status field
    # nicht playout: das setzt der Abgleich mit dem Playout (playout::sync, playout.cgi)
    for my $key ('live', 'published', 'archived', 'rerun', 'draft') {
        if (uac::allowed($request, 'update_event_status_' . $key)) {
            $entry->{$key} = $params->{$key} || 0;
            $found++;
        }
    }

    # "Wiederholung von": Quelle und deren Folge festhalten
    # unabhaengig von Feldrechten und ausgeblendeten Feldern: eine Wiederholung behaelt immer Quelle und Folge
    if ($params->{source_event_id}) {
        eventOps::setSource($config, $request->{user}, $entry, $params->{source_event_id});
        $found++;
    }

    $entry->{modified_by} = $params->{presets}->{user};

    #get event from database (for history)
    my $event = series::get_event(
        $config,
        {
            uac::set($params, 'project_id', 'studio_id', 'series_id', 'event_id')
        }
    );
    unless (defined $event) {
        uac::raise('ExistError', 'error_event_not_found');
    }

    # set series image
    my $series = series::get(
        $config,
        {
            project_id => $params->{project_id},
            studio_id  => $params->{studio_id},
            series_id  => $params->{series_id},
        }
    );
    my $serie = $series->[0];
    unless (defined $serie) {
        ExistError->throw(error => "series not found");
        return;
    }
    $entry->{image} = $serie->{series_image}
        if !$hidden->{image} && !$serie->{image} && $serie->{series_image};
    $entry->{image}        = images::normalizeName($entry->{image});
    $entry->{series_image} = images::normalizeName($serie->{series_image});

    local $config->{access}->{write} = 1;

    # Gespeichert wird nur Markdown. Format der gesendeten Texte: aus dem Formular, sonst das gespeicherte.
    # Bei alten Sendungen auch das Feld umwandeln, das nicht mitgeschickt wurde (fehlendes Recht).
    if (defined $entry->{content} || defined $entry->{topic}) {
        creole_markdown::convert_entry($entry, $params->{content_format} || $event->{content_format});
        my $stored = creole_markdown::convert_entry({ uac::set($event, 'content', 'topic') }, $event->{content_format});
        for my $field ('content', 'topic') {
            $entry->{$field} //= $stored->{$field} if ($event->{content_format} // '') ne 'markdown' && defined $stored->{$field};
        }
    }

    #update content
    if ($found > 0) {
        $entry = series_events::save_content($config, $entry);
        takeovers::lock_event($config, $params->{event_id});     # von Hand geändert: kein automatischer Abgleich mehr
        for my $key (keys %$entry) {
            $event->{$key} = $entry->{$key};
        }
    }

    #update time
    if (uac::allowed($request, 'update_event_time')) {
        my $entry = {
            id         => $params->{event_id},
            start_date => $params->{start_date},
            duration   => $params->{duration},
        };
        $entry = series_events::save_event_time($config, $entry);
        for my $key (keys %$entry) {
            $event->{$key} = $entry->{$key};
        }
    }

    $event->{project_id} = $params->{project_id};
    $event->{studio_id}  = $params->{studio_id};
    $event->{series_id}  = $params->{series_id};
    $event->{event_id}   = $params->{event_id};
    $event->{user}       = $params->{presets}->{user};

    #update recurrences
    series::update_recurring_events($config, $event);

    #update history
    event_history::insert($config, $event);

    user_stats::increase($config, 'update_events',{
        uac::set($event, 'project_id', 'studio_id', 'series_id', 'user')
    });
    my $audio_copied = attach_source_audio($request,
        { uac::set($params, 'project_id', 'studio_id', 'series_id', 'event_id') }, $params->{source_event_id});
    $config->{access}->{write} = 0;
    return uac::json(
        {
            "audio_copied" => $audio_copied,
            "entry" => {
                project_id => $event->{project_id},
                studio_id  => $event->{studio_id},
                series_id  => $event->{series_id},
                event_id   => $params->{event_id}
            },
            "status" => "saved"
        }
    );
}

# Wiederholung eingefuegt: Audio mitgeben; ein Fehler darf das Speichern nicht scheitern lassen
sub attach_source_audio {
    my ($request, $target, $source_event_id) = @_;
    return 0 unless $source_event_id;
    my $copied = eval { takeovers::attach_audio($request, $target, $source_event_id) };
    print STDERR "attach audio of rerun failed: $@\n" if $@;
    return $copied ? 1 : 0;
}

# Auswahl der Dauern; eine abweichende Dauer der Sendung (z. B. 25 Stunden über die Zeitumstellung) bleibt waehlbar,
# sonst naehme das Formular beim Speichern still die erste
sub duration_options {
    my ($duration) = @_;
    my $current = defined $duration ? sprintf('%.0f', $duration) : undef;
    my %values = map { $_ => 1 } @{ time::durations() }, grep { defined } $current;
    return [ map { {
        value    => $_,
        name     => ($_ < 0 ? '-' : '') . time::array_to_time_hm(int(abs($_) / 60), abs($_) % 60),
        selected => defined $current && $_ == $current,
    } } sort { $a <=> $b } keys %values ];
}

# Eine Sendung dauert mindestens eine Minute
sub assert_duration {
    my ($params) = @_;
    uac::raise('ParamError', 'error_duration_range', 1, 1440)
        unless ($params->{duration} // '') =~ /\A\d+\z/ && $params->{duration} > 0;
}

sub create_event {
    my ($config, $request) = @_;

    my $params = $request->{params}->{checked};
    assert_duration($params);
    my $event  = $request->{params}->{checked};
    my $action = $params->{action};
    my $event_id = eventOps::createEvent($request, $event, $action);
    EventError->throw(error => "cannot create event") unless $event_id;
    my $audio_copied = attach_source_audio($request, { uac::set($event, 'project_id', 'studio_id', 'series_id'), event_id => $event_id },
        $event->{source_event_id});
    return uac::json(
        {
            "audio_copied" => $audio_copied,
            "entry" => {
                uac::set($event, 'project_id', 'studio_id', 'series_id'),
                event_id   => $event_id
            },
            "status" => "created"
        }
    );
}

sub get_download_event {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};

    assert_read_event($config, $request, $params);

    my $request2 = {
        params => {
            checked => events::check_params(
                $config,
                {
                    event_id => $params->{event_id},
                    template => 'no',
                    limit    => 1,
                }
            )
        },
        config      => $request->{config},
        permissions => $request->{permissions}
    };

    $request2->{params}->{checked}->{published} = 'all';
    $request2->{params}->{checked}->{phase} = 'all';
    my $events = events::get($config, $request2);
    my $event  = $events->[0];
    return $event;
}

# Download-Link zum Mitschnitt anlegen (create_download); die Sendung lesen genuegt sonst
sub download {
    my ($config, $request) = @_;
    uac::require_permission($request, 'create_download');

    my $event = get_download_event($config, $request);
    my $datetime = $event->{start_datetime};
    if (defined(my $stamp = time::datetime_to_file_stamp($datetime))) {
        ($datetime = $stamp) =~ s/ /\\ /;    # Leerzeichen fuer glob schuetzen
    } else {
        print STDERR "broadcast.cgi::download no valid datetime found $datetime\n";
        return;
    }
    my $archive_dir = $config->{locations}->{local_archive_dir};
    my $archive_url = $config->{locations}->{local_archive_url};
    my @files = glob($archive_dir . '/' . $datetime . '*.mp3');

    if (@files > 0) {
        my $file = $files[0];
        my $key = 'shared-' . Session::Token->new->get;

        #decode filename
        $file = Encode::decode("UTF-8", $file);
        symlink($file, "$archive_dir/$key.mp3") or die "Link konnte nicht erstellt werden: $!";
        my $url = "$archive_url/$key.mp3";
        $request->{params}->{checked}->{download} = ''
          . qq{<a href="$url" style="color:#39a1f4;" download="$event->{series_name}#$event->{episode}.mp3">}
          . q{Download: }
          . $event->{start_date_name} . ", "
          . $event->{start_time} . " - "
          . $event->{full_title}
          . qq{</a>\n}
          . qq{<pre>$url</pre>\n}
          . qq{\nDer Link wird nach 7 Tagen geloescht.};
    }
}

sub download_audio {
    my ($config, $request) = @_;

    my $event = get_download_event($config, $request);
    my $datetime = $event->{start_datetime};
    if (defined(my $stamp = time::datetime_to_file_stamp($datetime))) {
        ($datetime = $stamp) =~ s/ /\\ /;    # Leerzeichen fuer glob schuetzen
    } else {
        print STDERR "broadcast.cgi::download no valid datetime found $datetime\n";
        return;
    }
    my $archive_dir = $config->{locations}->{local_archive_dir};
    print STDERR "archive_dir: " . $archive_dir . "\n";
    print STDERR "broadcast.cgi::download look for : $archive_dir/$datetime*.mp3\n";
    my @files = glob($archive_dir . '/' . $datetime . '*.mp3');
    if (@files > 0) {
        my $file = $files[0];
        $file = Encode::decode("UTF-8", $file);
        print qq{Content-Disposition: attachment; filename="}.basename($file).qq{"\n};
        print qq{Content-Type: audio/mpeg\n\n};
        binmode STDOUT;
        open my $fh, '<:raw', $file;
        while (<$fh>) {
            print $_;
        }
        close $fh;
    }
}

sub check_params {
    my ($config, $params) = @_;
    # start: Startzeitpunkt der Sendung (frueher start_date)
    entry::alias($params, start_date => 'start', setImage => 'set_image');
    # Zeitraum der Liste: from_date/from_time, till_date/till_time (frueher from/till als "Datum Uhrzeit")
    for my $old ('from', 'till') {
        my $value = delete $params->{$old} // next;
        my ($date, $time) = time::split_datetime($value);
        $params->{"${old}_date"} //= $date;
        $params->{"${old}_time"} //= $time;
    }

    my $checked  = {};
    $checked->{template} = template::check($config, $params->{template}, 'edit-event');

    entry::set_numbers($checked, $params, [
        'project_id', 'studio_id', 'series_id', 'event_id', 'source_event_id',
        'episode', 'source_project_id', 'source_studio_id', 'source_series_id'
    ]);

    entry::set_numbers($checked, $params, [ 'duration' ]);
    # leeres Folgenfeld im Editor: Folge löschen (0 speichert series_events::save_content als NULL)
    $checked->{episode} = 0 if defined $params->{episode} && $params->{episode} =~ /^\s*$/;

    entry::set_bools($checked, $params, [
        'live',  'published', 'archived',
        'rerun', 'draft',     'get_rerun', 'details'
    ]);

    entry::set_strings($checked, $params, [
        'series_name',  'title',        'excerpt',    'content',
        'topic',        'image',        'series_image', 'user_title', 'user_excerpt',
        'podcast_url',  'archive_url',  'set_image',  'content_format'
    ]);

    # Startzeitpunkt, intern weiter start_date ("YYYY-MM-DD HH:MM:00")
    # eine Uhrzeit in der fehlenden Stunde der Zeitumstellung rückt an deren Ende (02:30 -> 03:00)
    if (defined(my $start = time::datetime_minute_prefix($params->{start}))) {
        $checked->{start_date} = time::existing_datetime($start);
    }

    # Zeitraum der Liste
    for my $attr ('from_date', 'till_date') {
        $checked->{$attr} = time::is_date($params->{$attr});
    }
    for my $attr ('from_time', 'till_time') {
        $checked->{$attr} = time::time_hm_prefix($params->{$attr});
    }

    $checked->{action} = entry::element_of($params->{action},
        [ 'save', 'delete', 'download', 'download_audio', 'show_new_event',
          'show_new_event_from_schedule', 'create_event', 'create_event_from_schedule',
          'get_json', 'edit', 'list' ]
    ) // '';

    return $checked;
}
