#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use utf8;

use JSON;
use Data::Dumper;
use URI::Escape();
use Scalar::Util qw(blessed);
use Try::Tiny;
use Exception::Class qw(
  ActionError AppError AssignError AuthError ConfigError DatabaseError
  DateTimeError  DbError EventError EventExistError ExistError InsertError
  InvalidIdError LocalizationError  LoginError ParamError PermissionError
  ProjectError SeriesError SessionError StudioError  TimeCalcError UacError
  UpdateError UserError
);

use params();
use config();
use entry();
use time();
use log();
use template();
use auth();
use uac();
use calendar_table();
use localization();
use user_settings();
use user_day_start();
use events();
use series();
use event_fields();
use series_dates();
use user_settings();
use project();
use studios();
use event_status();
use playout();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    return list_events($config, $request, $session);
}

sub get_series_events {
    my ($config, $request, $params) = @_;
    my $project_id = $params->{project_id};
    my $studio_id  = $params->{studio_id};
    my $options    = {
        project_id => $params->{project_id},
        archive    => 'all',
        series_id => $params->{series_id},
        template => 'no'
    };
    if ($studio_id ne '-1') {
        $options->{studio_id} = $studio_id;
        my $location = $params->{presets}->{studio}->{location};
        $options->{location} = $location if $location =~ /\S/;
    }

    if ($project_id ne '-1') {
        $options->{project_id} = $project_id;
        my $project = $params->{presets}->{project}->{name};
        $options->{project} = $project if $project =~ /\S/;
    }
    my $events = calendar_table::getSeriesEvents($config, $request, $options, $params);
    return $events;
}

sub get_series_dates {
    my ($config, $request, $params) = @_;
    my $options = {
        project_id => $params->{project_id},
        studio_id  => $params->{studio_id},
        series_id  => $params->{series_id},
        exclude    => 0
    };
    my $series_dates = series_dates::get_series($config, $options);
    $_->{schedule} = 1 for @$series_dates;
    return $series_dates;
}

sub get_search_events {
    my ($config, $request, $params)  = @_;

    my $options = {
        search => $params->{search},
        template => 'html',
        phase => 'all',
        active_recording => 1,
    };
    my $request2 = {
        params => {
            checked => events::check_params($config, $options)
        },
        config      => $request->{config},
        permissions => $request->{permissions}
    };
    $request2->{params}->{checked}->{published} = 'all';
    $request2->{params}->{checked}->{draft} = 'all';;
    my $events = events::get($config, $request2);
    series::add_series_ids_to_events($request->{config}, $events);

    # search runs over all events: keep only those the user may read
    my $accessible = uac::get_accessible_studios($config, $request->{user}, 'read_event');
    my %ok  = map { join("_",$_->{project}->{project_id},$_->{studio}->{id}) => 1 } @$accessible;
    my %loc = map { ($_->{studio}->{location} // '') => 1 } @$accessible;
    @$events = grep {
        defined $_->{project_id} && defined $_->{studio_id}
            ? $ok{join("_", $_->{project_id}, $_->{studio_id})}
            : $loc{ $_->{location} // '' }
    } @$events;

    my $studios = studios::get(
        $request->{config},
        { project_id => $options->{project_id} }
    );
    my $studio_id_by_location = {};
    for my $studio (@$studios) {
        $studio_id_by_location->{ $studio->{location} } = $studio->{id};
    }

    for my $event (@$events) {
        $event->{project_id} = $options->{project_id} unless defined $event->{project_id};
        $event->{studio_id} = $studio_id_by_location->{ $event->{location} }
          unless defined $event->{studio_id};
    }

    return $events;
}

# Liste der Sendungen (Serie oder Suche) plus Planungstermine der Serie.
# GET list-events.cgi?project_id&studio_id&series_id=..   (Serie)
# GET list-events.cgi?project_id&studio_id&search=..      (Suche)
# ohne JSON-Anfrage (Accept: application/json oder json=1): nur die Seite; die Tabelle wird im Browser aus dem JSON aufgebaut (js/list-events.js).
#   Mit series_id gehört die Seite zur Sendereihe (Navigation templates/series-nav.html).
sub list_events {
    my ($config, $request, $session) = @_;

    my $params      = $request->{params}->{checked};
    uac::require_permission($request, 'read_series');

    return get_items_json($config, $request, $params) if params::is_json();

    # Sendungen einer Sendereihe: Navigation der Sendereihe (series-nav.html) und Titel
    if ($params->{series_id}) {
        my $serie = series::get($config, { uac::set($params, 'project_id', 'studio_id', 'series_id') })->[0];
        if ($serie) {
            $params->{$_} = $serie->{$_} for qw(series_name title has_single_events);
            $params->{series_page_events} = 1;
        }
    }
    # Spalten und Filter des Nutzers (gelten in jedem Browser, user_settings.pm)
    # Spalte Folge nur, wenn das Studio das Feld nutzt
    $params->{hide_episode} = event_fields::get_hidden($config, $params->{project_id}, $params->{studio_id})->{episode};
    $params->{event_list_prefs} = JSON->new->canonical->encode(user_settings::get_pref($config, $request->{user}, 'event_list'));

    # Seite; die Tabelle baut js/list-events.js aus dem JSON (list-events.cgi?json=1)
    return uac::page_header($config, $session, $request, { loc => 'all.po,menu.po,calendar.po,series.po,list-events.po' }, 'list-events.html');
}

sub get_items_json {
    my ($config, $request, $params) = @_;

    # Felder, die der Browser fuer die Liste braucht (leere Werte werden weggelassen)
    my @keys = qw(
        project_id studio_id series_id event_id start end
        series_name title user_title episode recurrence_count
        rerun live draft playout archived published
        upload_status file content_format scheduled error schedule audio_missing play
    );

    my $events;
    my @series_dates = ();
    if ($params->{search}) {
        $events = get_search_events($config, $request, $params);
    } elsif ($params->{series_id}) {
        $events = get_series_events($config, $request, $params);
        my %event_dates = map { $_->{start} => 1 } @$events;
        @series_dates = grep { !exists $event_dates{$_->{start}} }
            @{ get_series_dates($config, $request, $params) };
    } else {
        ActionError->throw(error => "invalid action");
    }

    # Audio fehlt (vorproduziert, kommend, nicht im Playout): Regel nur in event_status.pm
    my $now = time::time_to_datetime();
    $_->{audio_missing} = event_status::audio_missing($_, $now) || undef for @$events;
    add_playout($config, $params, $events);
    my @items = map {
        my $e = $_;
        $e->{project_id} //= $params->{project_id};
        $e->{studio_id}  //= $params->{studio_id};
        +{ map { $_ => $e->{$_} } grep { defined $e->{$_} && $e->{$_} ne '' } @keys };
    } (@$events, @series_dates);

    return uac::json({ items => \@items });
}

# Playout-Eintrag je Sendung (wie die Tagesansicht des Kalenders: calendar-content.cgi?part=playout),
# zugeordnet ueber den Beginn; nur Sendungen des gewaehlten Projekts/Studios (Suche: andere bleiben ohne)
sub add_playout {
    my ($config, $params, $events) = @_;
    # Felder hier in der Funktion: Code auf Dateiebene nach "print uac::init(...)" laeuft erst nach der Anfrage
    my @keys = qw(
        project_id studio_id start end duration event_duration file errors channels
        format format_version format_profile format_settings stream_size bitrate bitrate_mode
        sampling_rate writing_library rms_left rms_right rms_image modified_at updated_at
    );
    my ($project_id, $studio_id) = @$params{qw(project_id studio_id)};
    return unless @$events && ($project_id // -1) ne '-1' && ($studio_id // -1) ne '-1';

    my @starts = sort grep { defined && $_ ne '' } map { $_->{start} } @$events;
    return unless @starts;
    my $from = time::date_prefix($starts[0]);
    my $till = time::date_prefix($starts[-1]);
    return unless $from && $till;

    my $entries = playout::get_scheduled($config, {
        project_id => $project_id, studio_id => $studio_id,
        from => $from, till => $till, date_range_include => 1,
    });
    my %by_start;
    for my $p (@$entries) {
        $p->{rms_image} = URI::Escape::uri_unescape($p->{rms_image}) if defined $p->{rms_image};
        $by_start{ $p->{start} } = { map { $_ => $p->{$_} } grep { defined $p->{$_} && $p->{$_} ne '' } @keys };
    }
    for my $e (@$events) {
        next if ($e->{project_id} // $project_id) ne $project_id || ($e->{studio_id} // $studio_id) ne $studio_id;
        my $play = $by_start{ $e->{start} // '' } or next;
        $e->{play} = $play;
    }
}

sub check_params {
    my ($config, $params) = @_;

    my $checked  = {user => $config->{user}};

    $checked->{list} = 0;
    entry::set_numbers($checked, $params, ['project_id', 'studio_id', 'series_id']);

    entry::set_strings(
        $checked, $params,
        ['search']
    );
    $checked->{action} = entry::element_of(
        $params->{action},
        ['search', 'list']
    );

    return $checked;
}
