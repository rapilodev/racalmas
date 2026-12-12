#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use params();
use config();
use entry();
use time();
use template();
use auth();
use uac();
use project();
use studios();
use series();
use series_dates();
use series_schedule();
use localization();
binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

# Planung einer Sendereihe: Sendepläne (Formulare: js/schedule-form.js) und die daraus berechneten Plantermine.
# Weitere Seiten der Sendereihe: Navigation templates/series-nav.html.
#
# GET  series-schedule.cgi?series_id=..                  Seite; mit start, duration, exclude und
#                                                        show_hint_to_add_schedule=1 öffnet sich "Sendeplan hinzufügen"
#                                                        vorausgefüllt (Links aus Kalender und Sendung)
# POST series-schedule.cgi action=save_schedule          schedule_id (leer: neuer Plan), start, duration, period_type,
#                                                        frequency | weekday, week_of_month, month, nextDay, end, exclude
# POST series-schedule.cgi action=delete_schedule        schedule_id
#
# Rechte: read_series (Seite), update_schedule (speichern), delete_schedule (löschen, Ausnahmen für Einzeltermine)
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    my $action = $params->{action} || 'show';

    return uac::json(uac::dispatch($request, {
        save_schedule   => \&save_schedule,
        delete_schedule => \&delete_schedule,
    }, $config)) if $action ne 'show';

    return uac::page_header($config, $session, $request, 'series-header.html', 'series-schedule-header.html')
        . show_schedule($config, $request);
}

sub series_entry {
    my ($config, $params) = @_;
    AssignError->throw(error => 'series is not assigned to project!')
        unless project::is_series_assigned($config, $params) == 1;
    my $series = series::get($config, { uac::set($params, 'project_id', 'studio_id', 'series_id') });
    AssignError->throw(error => 'series not assigned to studio') unless @$series == 1;
    return $series->[0];
}

# Sendeplan anlegen oder ändern, Plantermine neu berechnen
sub save_schedule {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'update_schedule');

    ParamError->throw(error => "missing $_") for
        uac::missing($params, 'project_id', 'studio_id', 'series_id', 'start');

    my $entry = { map { $_ => $params->{$_} } grep { defined $params->{$_} } (
        'project_id', 'studio_id', 'series_id',     'start',
        'duration',   'exclude',   'period_type',   'end',
        'frequency',  'weekday',   'week_of_month', 'month',
        'nextDay'
    ) };

    AssignError->throw(error => 'series is not assigned to project!')
        unless project::is_series_assigned($config, $entry) == 1;
    ParamError->throw(error => 'no period type selected!')
        unless ($entry->{period_type} // '') =~ m/^(single|days|week_of_month)$/;

    $entry->{exclude} = (($entry->{exclude} // '') eq '1') ? 1 : 0;
    $entry->{nextDay} = (($entry->{nextDay} // '') eq '1') ? 1 : 0;

    # eine Sendung dauert höchstens einen Tag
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

    # Ausnahme für einen Einzeltermin: bestehende Einzeltermine am selben Zeitpunkt entfernen statt Ausnahme anlegen
    if ($entry->{period_type} eq 'single' && $entry->{exclude} eq '1') {
        uac::require_permission($request, 'delete_schedule');
        my $schedules = series_schedule::get($config, {
            uac::set($entry, 'project_id', 'studio_id', 'series_id', 'start'),
            period_type => 'single',
            exclude     => 0
        });
        if (@$schedules) {
            local $config->{access}->{write} = 1;
            series_schedule::delete($config, $_) for @$schedules;
            series_dates::update($config, $entry);
            return { entry => { uac::set($params, 'project_id', 'studio_id', 'series_id') }, status => 'schedule deleted' };
        }
    }

    local $config->{access}->{write} = 1;
    if (defined $params->{schedule_id}) {
        $entry->{schedule_id} = $params->{schedule_id};
        series_schedule::update($config, $entry);
        series_dates::update($config, $entry);    # Studiozeiten werden darin geprüft
        return { entry => { uac::set($params, 'project_id', 'studio_id', 'series_id') }, status => 'schedule saved' };
    }
    series_schedule::insert($config, $entry);
    series_dates::update($config, $entry);
    return { entry => { uac::set($params, 'project_id', 'studio_id', 'series_id') }, status => 'schedule added' };
}

sub delete_schedule {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'delete_schedule');
    ParamError->throw(error => "missing $_") for
        uac::missing($params, 'project_id', 'studio_id', 'series_id', 'schedule_id');

    my $entry = { uac::set($params, 'project_id', 'studio_id', 'series_id', 'schedule_id') };
    AssignError->throw(error => 'series is not assigned to project!')
        unless project::is_series_assigned($config, $entry) == 1;

    local $config->{access}->{write} = 1;
    series_schedule::delete($config, $entry);
    series_dates::update($config, $entry);
    return { entry => { uac::set($params, 'project_id', 'studio_id', 'series_id') }, status => 'schedule deleted' };
}

# Seite: Sendepläne und Plantermine
sub show_schedule {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'read_series');
    ParamError->throw(error => "missing $_") for uac::missing($params, 'project_id', 'studio_id', 'series_id');

    my $serie = series_entry($config, $params);
    $params->{$_} = $serie->{$_} for qw(series_name title has_single_events default_duration);

    my $schedules = series_schedule::get($config, { uac::set($params, 'project_id', 'studio_id', 'series_id') });
    for my $schedule (@$schedules) {
        $schedule->{start} = time::strip_seconds($schedule->{start});
        $schedule->{end}   = time::strip_seconds($schedule->{end});
        # alte Einträge ohne Art: aus den Angaben ableiten
        if (($schedule->{period_type} // '') eq '') {
            $schedule->{period_type} = 'week_of_month';
            $schedule->{period_type} = 'days'   unless ($schedule->{week_of_month} // '') =~ /\d/;
            $schedule->{period_type} = 'single' unless ($schedule->{end} // '') =~ /\d/;
        }
        $schedule->{ 'period_type_' . $schedule->{period_type} } = 1;
        # Filter "vergangene ausblenden" (js/schedule-tools.js): letzter Tag des Plans
        $schedule->{filter_end} = $schedule->{period_type} eq 'single'
            ? substr($schedule->{start} // '', 0, 10) : ($schedule->{end} // '');
    }
    $params->{schedule}       = $schedules;
    $params->{count_schedule} = scalar @$schedules;

    my $dates = series_dates::get($config, { uac::set($params, 'project_id', 'studio_id', 'series_id') });
    for my $date (@$dates) {
        $date->{start} = time::strip_seconds($date->{start});
        $date->{end}   = time::strip_seconds($date->{end});
    }
    $params->{series_dates}       = $dates;
    $params->{count_series_dates} = scalar @$dates;

    # Vorlage für den Dialog "Sendeplan hinzufügen"; vorausgefüllt aus Kalender oder Sendung
    $params->{new_schedule} = {
        is_new             => 1,
        start              => time::strip_seconds($params->{start}),
        end                => $params->{end},
        frequency          => $params->{frequency},
        duration           => $params->{duration} || $serie->{default_duration},
        exclude            => $params->{exclude},
        period_type_single => 1,
        show_hint_to_add_schedule => $params->{show_hint_to_add_schedule},
    };
    $params->{open_add} = $params->{show_hint_to_add_schedule} ? 1 : 0;

    # Seitenleiste (schedule-tools.html): Sendepläne sortieren und filtern; "Sendepläne verlängern" betrifft
    # alle Sendereihen des Studios und steht daher in der Liste der Sendereihen (series.cgi?action=list_series)
    $params->{schedule_list} = 1;
    $params->{series_page_schedule} = 1;    # Navigation (series-nav.html)

    $params->{loc} = localization::get($config,
        { user => $params->{presets}->{user}, file => 'all,series.po,extend-schedules.po' });
    return template::process($config, $params->{template}, $params);
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};
    $checked->{template} = template::check($config, $params->{template}, 'series-schedule');
    $checked->{action}   = entry::element_of($params->{action}, [ 'show', 'save_schedule', 'delete_schedule' ]);
    $checked->{exclude}  = 0;
    entry::set_numbers($checked, $params, [
        'project_id', 'studio_id', 'default_studio_id', 'series_id', 'schedule_id',
        'exclude', 'show_hint_to_add_schedule', 'weekday', 'week_of_month', 'month', 'nextDay',
        'frequency', 'duration'
    ]);
    $checked->{period_type} = entry::element_of($params->{period_type}, [ 'single', 'days', 'week_of_month' ]);
    if (($params->{start} // '') =~ /(\d\d\d\d\-\d\d\-\d\d[ T]\d\d\:\d\d)/) {
        ($checked->{start} = "$1:00") =~ s/T/ /;
    }
    if (($params->{end} // '') =~ /(\d\d\d\d\-\d\d\-\d\d)/) {
        $checked->{end} = $1;
    }
    return $checked;
}
