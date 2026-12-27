#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use params();
use config();
use entry();
use uac();
use time();
use localization();
use schedule_extension();

binmode STDOUT, ":utf8";

# vor uac::init festlegen: main läuft beim Aufruf von uac::init
our $MAX_YEARS = 10;    # neues Enddatum höchstens so viele Jahre nach dem alten

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict', post => [ 'extend' ]});

# Pläne verlängern: alle Studiozeiten bzw. alle Sendepläne mit demselben Enddatum auf ein neues Enddatum setzen
# und die Termine neu berechnen (Dialog aus js/schedule-tools.js).
#
# kind=timeslots  Studiozeiten aller Studios des Projekts, in denen update_studio_timeslot_schedule besteht
# kind=series     Sendepläne des gewählten Studios (update_schedule)
#
# GET  extend-schedules.cgi?kind=..&action=end_dates              die letzten 50 Enddaten mit Anzahl;
#                                                                 bei series auch das Ende der Studiozeiten des Studios
# GET  extend-schedules.cgi?kind=..&action=preview&end=2026-12-31 betroffene Pläne
# POST extend-schedules.cgi kind=.. action=extend end=2026-12-31 new_end=2027-12-31 schedule_ids=1,2
# immer mit project_id, studio_id
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    ParamError->throw(error => 'missing kind') unless $params->{kind};
    uac::require_permission($request, $params->{kind} eq 'series' ? 'update_schedule' : 'update_studio_timeslot_schedule');
    return uac::json(uac::dispatch($request, {
        end_dates => \&end_dates,
        preview   => \&preview,
        extend    => \&extend,
    }, $config));
}

sub get_loc { return localization::for_request($_[0], $_[1], 'extend-schedules.po') }

# Studios, deren Pläne verlängert werden dürfen
sub scope {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    return { project_id => $params->{project_id}, studios => [ $params->{studio_id} ] } if $params->{kind} eq 'series';
    my @ids = map { $_->{studio}->{id} }
        grep { $_->{project}->{project_id} eq $params->{project_id} }
        @{ uac::get_accessible_studios($config, $request->{user}, 'update_studio_timeslot_schedule') };
    return { project_id => $params->{project_id}, studios => \@ids };
}

sub end_dates {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    my $scope  = scope($config, $request);
    my $result = { kind => $params->{kind}, end_dates => schedule_extension::end_dates($config, $params->{kind}, $scope, 50) };
    $result->{timeslot_end} = schedule_extension::timeslot_end($config, $scope) if $params->{kind} eq 'series';
    return $result;
}

sub preview {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::fail(get_loc($config, $request), 'extend_error_end') unless $params->{end};
    return { schedules => schedule_extension::find($config, $params->{kind}, scope($config, $request), $params->{end}) };
}

sub extend {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    my $loc    = get_loc($config, $request);
    uac::fail($loc, 'extend_error_end') unless $params->{end};
    uac::fail($loc, 'extend_error_new_end') unless $params->{new_end};
    uac::fail($loc, 'extend_error_new_end_before') unless $params->{new_end} gt $params->{end};
    uac::fail($loc, 'extend_error_new_end_too_far', $MAX_YEARS)
        if $params->{new_end} gt time::add_days_to_date($params->{end}, 366 * $MAX_YEARS);
    uac::fail($loc, 'extend_error_nothing_selected') unless @{ $params->{schedule_ids} };

    my $result = schedule_extension::extend($config, $params->{kind}, scope($config, $request),
        $params->{end}, $params->{new_end}, $params->{schedule_ids});
    return { status => 'extended', kind => $params->{kind}, %$result };
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};
    $checked->{action} = entry::element_of($params->{action}, ['end_dates', 'preview', 'extend']);
    $checked->{kind}   = entry::element_of($params->{kind}, ['timeslots', 'series']);
    entry::set_numbers($checked, $params, [ 'project_id', 'studio_id', ]);
    for my $key ('end', 'new_end') {
        $checked->{$key} = time::is_date($params->{$key}) if defined time::is_date($params->{$key});
    }
    $checked->{schedule_ids} = [ grep { /^\d+$/ } split /,/, ($params->{schedule_ids} // '') ];
    return $checked;
}
