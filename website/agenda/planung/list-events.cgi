#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use utf8;

use JSON;
use Data::Dumper;
use URI::Escape();
use DateTime();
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
use series_dates();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    $params->{expires} = $session->{expires};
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
# GET list-events.cgi?json=1&project_id&studio_id&series_id=..   (Serie)
# GET list-events.cgi?json=1&project_id&studio_id&search=..      (Suche)
# ohne json=1: nur die Seite; die Tabelle wird im Browser aus dem JSON aufgebaut (js/list-events.js)
sub list_events {
    my ($config, $request, $session) = @_;

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions} || {};
    PermissionError->throw(error => 'Missing permission to read_series')
      unless $permissions->{read_series};

    return get_items_json($config, $request, $params) if $params->{json};

    my $headerParams = uac::set_template_permissions($request->{permissions}, $params);
    $headerParams->{loc} = localization::get($config, { user => $session->{user}, file => 'menu.po,calendar.po' });
    my $out = template::process($config,
        template::check($config, 'list-events.html'),
        $headerParams
    );
    $out .= user_settings::getColorCss($config, {user => $params->{presets}->{user}});

    $params->{loc} = localization::get($config,
        {user => $params->{presets}->{user}, file => 'menu.po,all.po,calendar.po'});
    $out .= localization::getJavascript($params->{loc});
    $out .= qq{<div id="event_list" class="table-scroll scrollable"></div>};
    $out .= qq{</main></body></html>};
    return $out;
}

sub get_items_json {
    my ($config, $request, $params) = @_;

    # Felder, die der Browser fuer die Liste braucht (leere Werte werden weggelassen)
    my @keys = qw(
        project_id studio_id series_id event_id start end
        series_name title user_title episode recurrence_count
        rerun live draft playout archived published
        upload_status file content_format scheduled error schedule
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

    my @items = map {
        my $e = $_;
        $e->{project_id} //= $params->{project_id};
        $e->{studio_id}  //= $params->{studio_id};
        +{ map { $_ => $e->{$_} } grep { defined $e->{$_} && $e->{$_} ne '' } @keys };
    } (@$events, @series_dates);

    return uac::json({ items => \@items });
}

sub check_params {
    my ($config, $params) = @_;

    my $checked  = {user => $config->{user}};

    #numeric values
    $checked->{list}     = 0;
    $checked->{open_end} = 1;
    entry::set_numbers($checked, $params,
        ['id', 'project_id', 'studio_id', 'default_studio_id', 'series_id', 'json']);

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


