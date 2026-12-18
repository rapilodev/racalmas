#!/usr/bin/perl

# Arbeitszeiten eines Studios (Dienste, Technik, Putzen …): Pläne mit Wiederholung wie bei Sendereihen,
# daraus berechnete Termine (calcms_work_dates) erscheinen im Kalender.
#
# Aktionen
#   show             Seite (Standard): Reiter Planung und Termine; schedule_id hebt einen Plan hervor
#   get_dates        JSON: kommende Termine (vergangene stehen im Kalender), Tabelle füllt js/schedule-dates.js
#   save_schedule    JSON: Plan anlegen oder ändern, Termine neu berechnen
#   delete_schedule  JSON: Plan löschen, Termine neu berechnen
#
# Rechte: read_schedule (ansehen), update_schedule (anlegen/ändern), delete_schedule (löschen)

use strict;
use warnings;
no warnings 'redefine';

use params();
use config();
use entry();
use template();
use auth();
use uac();
use time();
use work_schedule();
use work_dates();
use localization();

binmode STDOUT, ":utf8";

our @PERIOD_TYPES = ('single', 'days', 'week_of_month');

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict', post => [ 'save_schedule', 'delete_schedule' ]});

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    for my $param ('project_id', 'studio_id') {
        ParamError->throw(error => "missing $param") unless $params->{$param};
    }

    my $action = $params->{action} || 'show';
    return save_schedule($config, $request)   if $action eq 'save_schedule';
    return delete_schedule($config, $request) if $action eq 'delete_schedule';
    return get_dates($config, $request)       if $action eq 'get_dates';

    my $out = uac::page_header($config, $session, $request, 'default.html', 'worktime-header.html');
    return $out . show_work_schedule($config, $request);
}

# Plan anlegen/ändern und alle Termine dieses Plans neu berechnen
sub save_schedule {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'update_schedule');

    ParamError->throw(error => 'missing start') unless $params->{start};
    ParamError->throw(error => 'no period type selected') unless $params->{period_type};

    my $entry = {
        project_id  => $params->{project_id},
        studio_id   => $params->{studio_id},
        start       => $params->{start},
        period_type => $params->{period_type},
        exclude     => $params->{exclude} ? 1 : 0,
        duration    => $params->{duration},
        title       => $params->{title} // '',
        type        => $params->{type} || 'service',
        month       => $params->{month} || 1,
    };

    ParamError->throw(error => 'duration must be between 1 and 1440 minutes')
        unless ($entry->{duration} // 0) >= 1 && $entry->{duration} <= 1440;

    if ($entry->{period_type} ne 'single') {
        $entry->{end} = $params->{end} if $params->{end};
        ParamError->throw(error => 'start date should be before end date')
            if $entry->{end} && $entry->{end} le time::date_part($entry->{start});
    }
    if ($entry->{period_type} eq 'days') {
        ParamError->throw(error => 'missing frequency') unless $params->{frequency};
        $entry->{frequency} = $params->{frequency};
    }
    if ($entry->{period_type} eq 'week_of_month') {
        for my $attr ('weekday', 'week_of_month') {
            ParamError->throw(error => "missing $attr") unless $params->{$attr};
            $entry->{$attr} = $params->{$attr};
        }
    }

    local $config->{access}->{write} = 1;
    my $status;
    if ($params->{schedule_id}) {
        my $existing = work_schedule::get($config, {
            uac::set($params, 'project_id', 'studio_id', 'schedule_id') });
        ExistError->throw(error => 'schedule not found') unless @$existing;
        $entry->{schedule_id} = $params->{schedule_id};
        work_schedule::update($config, $entry);
        $status = 'schedule saved';
    } else {
        $entry->{schedule_id} = work_schedule::insert($config, $entry);
        $status = 'schedule added';
    }
    # Termine (calcms_work_dates) neu berechnen; Zeitfenster werden dort geprüft
    my $updates = work_dates::update($config, $entry);

    return uac::json({
        status      => $status,
        schedule_id => $entry->{schedule_id},
        updates     => $updates // 0,
    });
}

sub delete_schedule {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'delete_schedule');
    ParamError->throw(error => 'missing schedule_id') unless $params->{schedule_id};

    my $entry = { uac::set($params, 'project_id', 'studio_id', 'schedule_id') };
    my $existing = work_schedule::get($config, $entry);
    ExistError->throw(error => 'schedule not found') unless @$existing;

    local $config->{access}->{write} = 1;
    work_schedule::delete($config, $entry);
    work_dates::update($config, $entry);
    return uac::json({ status => 'schedule deleted', schedule_id => $entry->{schedule_id} });
}

sub show_work_schedule {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'read_schedule');

    my $schedules = work_schedule::get($config, { uac::set($params, 'project_id', 'studio_id') });
    for my $schedule (@$schedules) {
        for my $key ('start', 'end') {
            $schedule->{$key} = time::strip_seconds($schedule->{$key});
        }
        # Art aus alten Einträgen ohne period_type ableiten
        my $type = $schedule->{period_type} // '';
        unless (grep { $_ eq $type } @PERIOD_TYPES) {
            $type = !(($schedule->{end} // '') =~ /\d/)            ? 'single'
                  : (($schedule->{week_of_month} // '') =~ /\d/)    ? 'week_of_month'
                  :                                                   'days';
        }
        $schedule->{period_type} = $type;
        $schedule->{"period_type_$type"} = 1;
        $schedule->{selected} = 1 if ($params->{schedule_id} // '') eq $schedule->{schedule_id};
    }
    @$schedules = sort { ($a->{start} // '') cmp ($b->{start} // '') } @$schedules;
    $params->{schedule}       = $schedules;
    $params->{count_schedule} = scalar @$schedules;

    # Vorlage für "Plan hinzufügen"
    $params->{new_schedule} = { is_new => 1, period_type_single => 1, duration => 60, type => 'service' };

    $params->{loc} = localization::get($config, { user => $params->{presets}->{user}, file => 'all,work-time.po' });
    return template::process($config, $params->{template}, $params);
}

# kommende Termine (vergangene stehen im Kalender)
sub get_dates {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'read_schedule');

    my $dates = work_dates::get($config, {
        uac::set($params, 'project_id', 'studio_id'),
        from => time::time_to_date(time()),
    });
    return uac::json({ dates => [ map { {
        schedule_id => $_->{schedule_id},
        start       => time::strip_seconds($_->{start}),
        end         => time::strip_seconds($_->{end}),
        title       => $_->{title},
        type        => $_->{type},
        exclude     => $_->{exclude} ? 1 : 0,
    } } @$dates ] });
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};

    $checked->{action} = entry::element_of($params->{action}, ['show', 'get_dates', 'save_schedule', 'delete_schedule']);
    entry::set_numbers($checked, $params, [
        'project_id', 'studio_id', 'schedule_id', 'weekday', 'week_of_month', 'month',
        'frequency', 'duration'
    ]);
    $checked->{exclude}     = ($params->{exclude} // '') eq '1' ? 1 : 0;
    $checked->{period_type} = entry::element_of($params->{period_type}, \@PERIOD_TYPES);
    entry::set_strings($checked, $params, ['type', 'title']);
    $checked->{title} = substr($checked->{title}, 0, 200) if defined $checked->{title};
    $checked->{type}  = substr($checked->{type}, 0, 32)   if defined $checked->{type};

    if (defined(my $start = time::find_datetime_hm($params->{start}))) {
        my ($date, $time) = time::split_datetime($start);
        $checked->{start} = "$date $time:00";
    }
    $checked->{end} = time::find_date($params->{end}) if defined time::find_date($params->{end});

    $checked->{template} = template::check($config, $params->{template}, 'edit-work-time');
    return $checked;
}
