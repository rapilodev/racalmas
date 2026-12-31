#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use params();
use config();
use entry();
use log();
use time();
use template();
use auth();
use uac();
use project();
use studios();
use studio_timeslot_schedule();
use studio_timeslot_dates();
use series_dates();
use localization();

binmode STDOUT, ":utf8";

# vor uac::init festlegen: main läuft beim Aufruf von uac::init
our @PERIOD_TYPES = ('days', 'week_of_month');

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict', post => [ 'save_schedule', 'delete_schedule' ]});

# Studiozeiten: wann in welchem Studio gesendet werden kann. Pläne mit Wiederholung wie die Sendepläne
# der Sendereihen (Formular: js/schedule-form.js), je Plan ein Studio; die Termine werden daraus berechnet.
#
# GET  studio-timeslots.cgi                                Seite: Pläne je Studio und Termine
# GET  studio-timeslots.cgi?action=get_dates&year=2027    JSON: Termine eines Jahres (Tabelle füllt js/schedule-dates.js)
# POST studio-timeslots.cgi action=save_schedule           schedule_id (leer: neuer Plan), sid (Studio des Zeitfensters), start,
#                                                          end_time (HH:MM; nicht nach Beginn: nächster Tag), period_type,
#                                                          frequency (days) bzw. weekday, week_of_month, month (week_of_month),
#                                                          end (wiederholen bis)
# POST studio-timeslots.cgi action=delete_schedule         schedule_id
#
# Speichern und Löschen berechnen auch die Sendetermine der Sendereihen dieses Studios neu (series_dates::update_studio).
#
# Pläne eines Studios, das nicht (mehr) zum Projekt gehört, werden nur angezeigt und dürfen mit dem Recht im
# aktuellen Studio gelöscht werden.
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    my $action = $params->{action} || 'show';

    return uac::json(uac::dispatch($request, {
        get_dates       => \&get_dates,
        save_schedule   => \&save_schedule,
        delete_schedule => \&delete_schedule,
    }, $config)) if $action ne 'show';

    my $out = uac::page_header($config, $session, $request, 'default.html', 'studio-timeslots-header.html');
    return $out . show_schedules($config, $request);
}

# Studio gehört zum Projekt?
sub in_project {
    my ($config, $request, $studio_id) = @_;
    return scalar @{ studios::get($config, { project_id => $request->{params}->{checked}->{project_id}, studio_id => $studio_id }) };
}

# Recht im Zielstudio (und beim Ändern im bisherigen Studio)
sub assert_studio {
    my ($config, $request, $studio_id) = @_;
    uac::assert_permission($config, $request->{user}, $request->{params}->{checked}->{project_id},
        $studio_id, 'update_studio_timeslot_schedule');
}

sub old_schedule {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    return studio_timeslot_schedule::get($config,
        { project_id => $params->{project_id}, schedule_id => $params->{schedule_id} })->[0]
        // uac::raise('ExistError', 'error_schedule_not_found');
}

# Plan anlegen oder ändern, Termine neu berechnen
sub save_schedule {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'update_studio_timeslot_schedule');

    ParamError->throw(error => "missing $_")
        for uac::missing($params, 'project_id', 'studio_id', 'sid', 'period_type');
    for my $field ('start', 'end_time', 'end') {
        uac::raise('ParamError', "error_${field}_missing") unless defined $params->{$field};
    }
    uac::raise('ParamError', 'error_frequency_missing')
        if $params->{period_type} eq 'days' && !($params->{frequency} // 0);
    uac::raise('ParamError', 'error_weekday_missing')
        if $params->{period_type} eq 'week_of_month' && (!$params->{weekday} || !$params->{week_of_month});

    assert_studio($config, $request, $params->{sid});
    my $old = $params->{schedule_id} ? old_schedule($config, $request) : undef;
    assert_studio($config, $request, $old->{studio_id}) if $old;

    # Ende der ersten Studiozeit: Uhrzeit am Tag des Beginns, nicht nach dem Beginn -> nächster Tag
    my $slot = { start => $params->{start}, end => time::join_datetime(time::date_part($params->{start}), "$params->{end_time}:00") };
    $slot->{end} = time::join_datetime(time::add_days_to_date(time::date_part($params->{start}), 1), "$params->{end_time}:00")
        if $slot->{end} le $slot->{start};
    uac::raise('ParamError', 'error_end_before_start')
        if $params->{end} lt time::date_part($slot->{end});

    my $entry = {
        project_id  => $params->{project_id},
        studio_id   => $params->{sid},
        start       => $slot->{start},
        end         => $slot->{end},
        end_date    => $params->{end},
        period_type => $params->{period_type},
        frequency   => undef,
        weekday     => undef,
        week_of_month => undef,
        month       => undef,
    };
    if ($params->{period_type} eq 'days') {
        $entry->{frequency} = $params->{frequency};
    } else {
        $entry->{$_} = $params->{$_} for 'weekday', 'week_of_month';
        $entry->{month} = $params->{month} || 1;
    }

    local $config->{access}->{write} = 1;
    if ($params->{schedule_id}) {
        $entry->{schedule_id} = $params->{schedule_id};
        studio_timeslot_schedule::update($config, $entry);
        $entry->{schedule_id} = $params->{schedule_id};
        my $updates = studio_timeslot_dates::update($config, $entry);
        return { status => 'schedule saved', schedule_id => $params->{schedule_id}, updates => $updates,
            series_dates => update_series_dates($config, $params->{project_id}, $params->{sid}, $old->{studio_id}) };
    }
    my $id = studio_timeslot_schedule::insert($config, $entry);
    my $updates = studio_timeslot_dates::update($config, { %$entry, schedule_id => $id });
    return { status => 'schedule added', schedule_id => $id, updates => $updates,
        series_dates => update_series_dates($config, $params->{project_id}, $params->{sid}) };
}

# Sendetermine entstehen nur innerhalb der Studiozeiten: nach jeder Änderung für die betroffenen Studios neu berechnen
# (nur Plantermine, angelegte Sendungen bleiben). -> kommende Termine { added, removed, outside, series_count }
sub update_series_dates {
    my ($config, $project_id, @studio_ids) = @_;
    my $result = {};
    my %done;
    for my $studio_id (grep { !$done{$_}++ } @studio_ids) {
        my $changes = series_dates::update_studio($config, { project_id => $project_id, studio_id => $studio_id });
        $result->{$_} += $changes->{$_} for keys %$changes;
    }
    return $result;
}

sub delete_schedule {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'update_studio_timeslot_schedule');
    ParamError->throw(error => "missing $_") for uac::missing($params, 'project_id', 'studio_id', 'schedule_id');

    my $old = old_schedule($config, $request);
    assert_studio($config, $request, $old->{studio_id}) if in_project($config, $request, $old->{studio_id});

    local $config->{access}->{write} = 1;
    my $entry = { project_id => $params->{project_id}, studio_id => $old->{studio_id}, schedule_id => $params->{schedule_id} };
    studio_timeslot_schedule::delete($config, $entry);
    studio_timeslot_dates::delete($config, $entry);
    return { status => 'schedule deleted', schedule_id => $params->{schedule_id},
        series_dates => update_series_dates($config, $params->{project_id}, $old->{studio_id}) };
}

# Pläne aller Studios des Projekts, je Studio eine Gruppe; ändern nur in Studios mit Recht
sub show_schedules {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'read_studio_timeslot_schedule');
    ParamError->throw(error => "missing $_") for uac::missing($params, 'project_id', 'studio_id');

    my $project_id = $params->{project_id};
    my $studios    = studios::get($config, { project_id => $project_id });
    my %studio_by_id = map { $_->{id} => $_ } @$studios;
    my %editable = map { $_->{studio}->{id} => 1 }
        grep { $_->{project}->{project_id} eq $project_id }
        @{ uac::get_accessible_studios($config, $request->{user}, 'update_studio_timeslot_schedule') };
    my @editable_studios = grep { $editable{ $_->{id} } } @$studios;

    my $can_update = uac::allowed($request, 'update_studio_timeslot_schedule');
    my %groups;
    for my $schedule (@{ studio_timeslot_schedule::get($config, { project_id => $project_id }) }) {
        my $sid = $schedule->{studio_id};
        # Studio nicht (mehr) im Projekt: Name aus allen Studios, nur anzeigen und löschen
        my $orphan = $studio_by_id{$sid} ? 0 : 1;
        $studio_by_id{$sid} //= studios::get($config, { studio_id => $sid })->[0] // { id => $sid, name => "#$sid" };
        $schedule->{end_time} = time::time_part($schedule->{end} // '');
        $schedule->{start}    = time::strip_seconds($schedule->{start});
        $schedule->{end}      = $schedule->{end_date};    # Formular: "end" = wiederholen bis
        my $type = $schedule->{period_type} // '';
        $type = 'days' unless grep { $_ eq $type } @PERIOD_TYPES;
        $schedule->{period_type}         = $type;
        $schedule->{"period_type_$type"} = 1;
        $schedule->{can_edit}   = (!$orphan && $editable{$sid}) ? 1 : 0;
        $schedule->{orphan}     = $orphan;
        $schedule->{can_delete} = $schedule->{can_edit} || ($orphan && $can_update) ? 1 : 0;
        # Studio-Auswahl: Studios mit Recht; das eigene Studio auch ohne Recht (Formular ist dann gesperrt)
        $schedule->{studios} = [
            map { { id => $_->{id}, name => $_->{name}, selected => ($_->{id} eq $sid ? 1 : 0) } }
            ($schedule->{can_edit} ? @editable_studios : $studio_by_id{$sid})
        ];
        my $group = $groups{$sid} //= {
            studio_id => $sid,
            name      => $studio_by_id{$sid}->{name} // "#$sid",
            orphan    => $orphan,
            current   => ($sid eq $params->{studio_id}) ? 1 : 0,
            schedules => [],
        };
        push @{ $group->{schedules} }, $schedule;
    }
    # aktuelles Studio zuerst, dann nach Namen, Studios außerhalb des Projekts zuletzt
    my @groups = sort { $a->{orphan} <=> $b->{orphan} || $b->{current} <=> $a->{current} || lc $a->{name} cmp lc $b->{name} }
        values %groups;
    $_->{count} = scalar @{ $_->{schedules} } for @groups;
    $params->{studio_groups}  = \@groups;
    $params->{count_schedule} = scalar map { @{ $_->{schedules} } } @groups;

    # Vorlage für den Dialog "Studiozeit hinzufügen": aktuelles Studio, wöchentlich
    $params->{new_schedule} = {
        is_new => 1, can_edit => 1, can_delete => 0, period_type_days => 1, period_type => 'days', frequency => 7,
        studios => [ map { { id => $_->{id}, name => $_->{name}, selected => ($_->{id} eq $params->{studio_id} ? 1 : 0) } }
                     @editable_studios ],
    };
    $params->{can_add} = @editable_studios ? 1 : 0;
    # Seitenleiste (schedule-tools.html): Studiozeiten aller Studios mit Recht verlängern, sortieren, filtern
    $params->{schedule_list}    = 1;
    $params->{extend_kind}      = @editable_studios ? 'timeslots' : '';
    $params->{extend_timeslots} = 1;

    # Jahre für die Termine
    my $year = time::current_year();
    $params->{years} = [ map { { year => $_, selected => ($_ == $params->{year} ? 1 : 0) } } ($year - 5 .. $year + 5) ];

    $params->{loc} = localization::get($config,
        { user => $params->{presets}->{user}, file => 'all,studio-timeslots,extend-schedules' });
    return template::process($config, $params->{template}, $params);
}

# Termine eines Jahres (Reiter "Termine")
sub get_dates {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'read_studio_timeslot_schedule');
    ParamError->throw(error => "missing $_") for uac::missing($params, 'project_id', 'studio_id');

    my $dates = studio_timeslot_dates::get($config, {
        project_id => $params->{project_id},
        from       => "$params->{year}-01-01",
        till       => "$params->{year}-12-31",
    });
    my %studio_by_id = map { $_->{id} => $_ } @{ studios::get($config, { project_id => $params->{project_id} }) };
    return { dates => [ map { {
        studio_id   => $_->{studio_id},
        studio_name => $studio_by_id{ $_->{studio_id} }->{name} // "#$_->{studio_id}",
        start       => time::strip_seconds($_->{start}),
        end         => time::strip_seconds($_->{end}),
    } } @$dates ] };
}

sub check_params {
    my ($config, $params) = @_;
    # sid: Studio, dem das Zeitfenster gehoert; year: angezeigtes Jahr
    entry::alias($params, schedule_studio_id => 'sid', show_date => 'year');
    my $checked = {};
    $checked->{template} = template::check($config, $params->{template}, 'studio-timeslots');
    $checked->{action} = entry::element_of($params->{action}, ['show', 'get_dates', 'save_schedule', 'delete_schedule']);

    entry::set_numbers($checked, $params, [
        'project_id', 'studio_id', 'schedule_id', 'sid',
        'frequency', 'weekday', 'week_of_month', 'month'
    ]);
    $checked->{period_type} = entry::element_of($params->{period_type}, \@PERIOD_TYPES);

    $checked->{year} = time::is_year($params->{year}) // time::current_year();

    if (defined(my $start = time::find_datetime_minute($params->{start}))) {
        $checked->{start} = $start;
    }
    $checked->{end_time} = time::valid_time_hm_prefix($params->{end_time}) if defined time::valid_time_hm_prefix($params->{end_time});
    $checked->{end} = time::find_date($params->{end}) if defined time::find_date($params->{end});
    return $checked;
}
