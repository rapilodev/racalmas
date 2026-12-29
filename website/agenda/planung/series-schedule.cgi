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
use event_fields();
use takeovers();
use localization();
binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict', post => [ 'save_schedule', 'delete_schedule', 'apply_takeovers' ]});

# Planung einer Sendereihe: Sendepläne (Formulare: js/schedule-form.js) und die daraus berechneten Plantermine.
# Weitere Seiten der Sendereihe: Navigation templates/series-nav.html.
#
# GET  series-schedule.cgi?series_id=..                  Seite; mit start, duration, exclude und
#                                                        show_hint_to_add_schedule=1 öffnet sich "Sendeplan hinzufügen"
#                                                        vorausgefüllt (Links aus Kalender und Sendung)
# GET  series-schedule.cgi?action=get_dates&series_id=..  JSON: alle Termine der Sendepläne mit Plan, Status und Sendung
#                                                        (series_dates::overview), auch außerhalb der Studiozeiten
# GET  series-schedule.cgi?action=preview_schedule       wie save_schedule, speichert nichts: Termine des Plans
# POST series-schedule.cgi action=save_schedule          schedule_id (leer: neuer Plan), start, duration, period_type,
#                                                        frequency | weekday, week_of_month, month, nextDay, end, exclude;
#                                                        liegen alle kommenden Termine außerhalb der Studiozeiten: Fehler;
#                                                        einige: { status: 'confirm_outside' }, speichern mit confirm_outside=1
# POST series-schedule.cgi action=delete_schedule        schedule_id
# POST series-schedule.cgi action=plan_takeovers         next_days: Vorschau des Abgleichs der Übernahmen (lib/calcms/takeovers.pm)
# POST series-schedule.cgi action=apply_takeovers        next_days, keys (Termine "schedule@start"), force
#
# Übernahme: ein Sendeplan mit source_project_id/_studio_id/_series_id (und source_max_days) übernimmt zu
# jedem Termin die letzte Erstsendung der Quelle (Inhalt, Audio; kein Playout-Status).
#
# Rechte: read_series (Seite), update_schedule (speichern), delete_schedule (löschen, Ausnahmen für Einzeltermine),
#         Übernahmen zusätzlich die Rechte aus takeovers.pm in Quelle und Ziel
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    my $action = $params->{action} || 'show';

    return uac::json(uac::dispatch($request, {
        get_dates       => \&get_dates,
        preview_schedule => \&preview_schedule,
        save_schedule   => \&save_schedule,
        delete_schedule => \&delete_schedule,
        plan_takeovers  => \&plan_takeovers,
        apply_takeovers => \&apply_takeovers,
    }, $config)) if $action ne 'show';

    return uac::page_header($config, $session, $request, 'series-header.html', 'series-schedule-header.html')
        . show_schedule($config, $request);
}

sub series_entry {
    my ($config, $params) = @_;
    uac::raise('AssignError', 'error_series_unassigned')
        unless project::is_series_assigned($config, $params) == 1;
    my $series = series::get($config, { uac::set($params, 'project_id', 'studio_id', 'series_id') });
    uac::raise('AssignError', 'error_series_unassigned') unless @$series == 1;
    return $series->[0];
}

# Angaben eines Sendeplans aus dem Formular lesen und prüfen (speichern und Vorschau)
sub schedule_entry {
    my ($config, $params) = @_;
    ParamError->throw(error => "missing $_") for uac::missing($params, 'project_id', 'studio_id', 'series_id');
    uac::raise('ParamError', 'error_start_missing') unless defined $params->{start};

    my $entry = { map { $_ => $params->{$_} } grep { defined $params->{$_} } (
        'project_id', 'studio_id', 'series_id',     'start',
        'duration',   'exclude',   'period_type',   'end',
        'frequency',  'weekday',   'week_of_month', 'month',
        'nextDay'
    ) };

    uac::raise('AssignError', 'error_series_unassigned')
        unless project::is_series_assigned($config, $entry) == 1;
    ParamError->throw(error => 'no period type selected!')
        unless ($entry->{period_type} // '') =~ m/^(single|days|week_of_month)$/;

    $entry->{exclude} = (($entry->{exclude} // '') eq '1') ? 1 : 0;
    $entry->{nextDay} = (($entry->{nextDay} // '') eq '1') ? 1 : 0;

    # eine Sendung dauert höchstens einen Tag
    uac::raise('ParamError', 'error_duration_range', 1, 1440)
        if defined $entry->{duration} && ($entry->{duration} < 1 || $entry->{duration} > 1440);
    uac::raise('DateTimeError', 'error_end_before_start')
        if ($entry->{end} // '') ne '' && $entry->{end} le $entry->{start};
    # wiederholte Termine brauchen ihre Angaben
    if ($entry->{period_type} ne 'single') {
        uac::raise('ParamError', 'error_frequency_missing')
            if $entry->{period_type} eq 'days' && !($entry->{frequency} // 0);
        uac::raise('ParamError', 'error_weekday_missing')
            if $entry->{period_type} eq 'week_of_month' && (!defined $entry->{weekday} || !defined $entry->{week_of_month});
    }
    return $entry;
}

# Sendepläne der Sendereihe, wie sie mit dem Plan $entry aussähen (schedule_id 0: neuer Plan)
sub schedules_with {
    my ($config, $params, $entry) = @_;
    my $id = $params->{schedule_id} // 0;
    return [
        (grep { $_->{schedule_id} != $id } @{ series_schedule::get($config, { uac::set($params, 'project_id', 'studio_id', 'series_id') }) }),
        { %$entry, schedule_id => $id },
    ];
}

# Termine eines noch nicht gespeicherten Plans
sub preview_schedule {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'read_series');
    my $entry = schedule_entry($config, $params);
    series_entry($config, $params);
    my $plan = series_dates::overview($config, $entry, { schedules => schedules_with($config, $params, $entry) });
    my $id = $params->{schedule_id} // 0;
    return dates_json({ %$plan, dates => [ grep { $_->{series_schedule_id} == $id } @{ $plan->{dates} } ] });
}

# Kommende Termine müssen innerhalb der Studiozeiten liegen: alle außerhalb -> Fehler, einige -> Rückfrage.
# Liefert undef, wenn gespeichert werden darf.
sub check_timeslots {
    my ($config, $request, $entry) = @_;
    my $params = $request->{params}->{checked};
    return undef if $entry->{exclude};
    my $id    = $params->{schedule_id} // 0;
    my $plan  = series_dates::plan($config, $entry, { schedules => schedules_with($config, $params, $entry) });
    my $count = series_dates::count_outside([ grep { $_->{series_schedule_id} == $id } @{ $plan->{dates} } ]);
    return undef unless $count->{outside};
    if ($count->{outside} == $count->{upcoming}) {
        uac::fail(localization::for_request($config, $request, 'series.po'),
            $count->{after_end} == $count->{outside} ? 'error_schedule_after_timeslots' : 'error_schedule_outside');
    }
    return undef if $params->{confirm_outside};
    return { status => 'confirm_outside', %$count, timeslot_end => $plan->{timeslot_end} };
}

# Sendeplan anlegen oder ändern, Plantermine neu berechnen
sub save_schedule {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'update_schedule');
    my $entry = schedule_entry($config, $params);

    # Übernahme: Quelle prüfen (Zuordnung, Rechte in Quelle und Ziel); Ausnahmen haben keine Quelle
    if (!$entry->{exclude} && ($params->{source_series_id} // '') ne '') {
        $entry->{$_} = $params->{$_} for qw(source_project_id source_studio_id source_series_id);
        $entry->{source_max_days} = $params->{source_max_days} || 14;
        uac::raise('ParamError', 'error_source_days_range', 1, 365)
            if $entry->{source_max_days} < 1 || $entry->{source_max_days} > 365;
        takeovers::check_source($config, $request->{user}, $entry);
    } else {
        $entry->{$_} = undef for qw(source_project_id source_studio_id source_series_id);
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

    my $confirm = check_timeslots($config, $request, $entry);
    return $confirm if $confirm;

    local $config->{access}->{write} = 1;
    if (defined $params->{schedule_id}) {
        $entry->{schedule_id} = $params->{schedule_id};
        series_schedule::update($config, $entry);
        series_dates::update($config, $entry);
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
    uac::raise('AssignError', 'error_series_unassigned')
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
    $params->{hide_episode} = event_fields::get_hidden($config, $params->{project_id}, $params->{studio_id})->{episode};

    $params->{loc} = localization::get($config,
        { user => $params->{presets}->{user}, file => 'all,series.po,extend-schedules.po' });

    my $schedules = series_schedule::get($config, { uac::set($params, 'project_id', 'studio_id', 'series_id') });
    for my $schedule (@$schedules) {
        if ($schedule->{source_series_id}) {
            $schedule->{source_label} = takeovers::source_label($config, $schedule, $params->{loc}->{single_events});
            $params->{has_takeovers} = 1;
        }
        $schedule->{start} = time::strip_seconds($schedule->{start});
        $schedule->{end}   = time::strip_seconds($schedule->{end});
        # alte Einträge ohne Art: aus den Angaben ableiten
        if (($schedule->{period_type} // '') eq '') {
            $schedule->{period_type} = 'week_of_month';
            $schedule->{period_type} = 'days'   unless ($schedule->{week_of_month} // '') =~ /\d/;
            $schedule->{period_type} = 'single' unless ($schedule->{end} // '') =~ /\d/;
        }
        $schedule->{ 'period_type_' . $schedule->{period_type} } = 1;
        # Filter "Zukünftige" / "Vergangene" (js/schedule-tools.js): letzter Tag des Plans
        $schedule->{filter_end} = $schedule->{period_type} eq 'single'
            ? time::date_part($schedule->{start} // '') : ($schedule->{end} // '');
    }
    $params->{schedule}       = $schedules;
    $params->{count_schedule} = scalar @$schedules;

    # Vorlage für den Dialog "Sendeplan hinzufügen"; vorausgefüllt aus Kalender oder Sendung
    $params->{new_schedule} = {
        is_new             => 1,
        # Sendereihe als Übernahme angelegt: neue Pläne übernehmen voreingestellt von deren Quelle
        (map { $_ => $serie->{$_} } qw(source_project_id source_studio_id source_series_id)),
        source_max_days    => 14,
        source_label       => takeovers::source_label($config, $serie, $params->{loc}->{single_events}),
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

    return template::process($config, $params->{template}, $params);
}

# Termine aller Sendepläne der Sendereihe; schedules: Angaben zur Beschriftung der Pläne (js/schedule-tools.js describeSchedule)
sub get_dates {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'read_series');
    ParamError->throw(error => "missing $_") for uac::missing($params, 'project_id', 'studio_id', 'series_id');
    series_entry($config, $params);

    my $scope = { uac::set($params, 'project_id', 'studio_id', 'series_id') };
    my $schedules = series_schedule::get($config, $scope);
    return {
        %{ dates_json(series_dates::overview($config, $scope, { schedules => $schedules })) },
        schedules => [ map { { uac::set($_, 'schedule_id', 'start', 'period_type', 'frequency', 'week_of_month', 'weekday', 'month', 'exclude') } } @$schedules ],
    };
}

sub dates_json {
    my ($plan) = @_;
    return {
        timeslot_end => $plan->{timeslot_end},
        dates => [ map { my $date = $_; +{
            schedule_id => $date->{series_schedule_id},
            start       => time::strip_seconds($date->{start}),
            end         => time::strip_seconds($date->{end}),
            past        => $date->{past} ? 1 : 0,
            (map { $_ => $date->{$_} } grep { defined $date->{$_} && $date->{$_} ne '' }
                qw(status outside event_id event_series_id event_title)),
        } } @{ $plan->{dates} } ],
    };
}

# Übernahmen der Sendereihe: Zeitraum ab jetzt, days Tage voraus
sub takeover_context {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    ParamError->throw(error => "missing $_") for uac::missing($params, 'project_id', 'studio_id', 'series_id');
    series_entry($config, $params);
    my $days = $params->{next_days} || 14;
    ParamError->throw(error => 'days must be between 1 and 92') if $days < 1 || $days > 92;
    return {
        uac::set($params, 'project_id', 'studio_id', 'series_id'),
        from => time::time_to_datetime(),
        till => time::datetime_in_days($days),
    };
}

# Vorschau: je Termin Quelle, Aktion, Audio; fehlende Rechte des Nutzers je Quelle
sub plan_takeovers {
    my ($config, $request) = @_;
    uac::require_permission($request, 'read_series');
    my $c = takeover_context($config, $request);
    my $items = takeovers::plan($config, $c);
    my %missing;
    for my $date (@{ takeovers::get_dates($config, $c) }) {
        my $key = "$date->{source_project_id}_$date->{source_studio_id}";
        $missing{$key} //= [ takeovers::missing_permissions($config, $request->{user}, $c,
            { project_id => $date->{source_project_id}, studio_id => $date->{source_studio_id} }) ];
    }
    return { items => $items, missing_permissions => [ map { @$_ } values %missing ] };
}

sub apply_takeovers {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, @takeovers::TARGET_PERMISSIONS);
    my $c = takeover_context($config, $request);
    $c->{keys}  = [ grep { length } split /,/, $params->{keys} // '' ];
    $c->{force} = $params->{force} ? 1 : 0;
    local $config->{access}->{write} = 1;
    return takeovers::apply($config, $request, $c);
}

sub check_params {
    my ($config, $params) = @_;
    entry::alias($params, days => 'next_days');
    my $checked = {};
    $checked->{template} = template::check($config, $params->{template}, 'series-schedule');
    $checked->{action}   = entry::element_of($params->{action},
        [ 'show', 'get_dates', 'preview_schedule', 'save_schedule', 'delete_schedule', 'plan_takeovers', 'apply_takeovers' ]);
    $checked->{exclude}  = 0;
    entry::set_numbers($checked, $params, [
        'project_id', 'studio_id', 'series_id', 'schedule_id',
        'exclude', 'show_hint_to_add_schedule', 'weekday', 'week_of_month', 'month', 'nextDay',
        'frequency', 'duration', 'confirm_outside',
        'source_project_id', 'source_studio_id', 'source_series_id', 'source_max_days', 'next_days', 'force'
    ]);
    # Auswahl im Abgleich: "schedule_id@YYYY-MM-DD HH:MM:SS", durch Komma getrennt
    $checked->{keys} = join ',', grep { /^\d+\@(.*)$/ && defined time::is_datetime($1) } split /,/, $params->{keys} // '';
    $checked->{period_type} = entry::element_of($params->{period_type}, [ 'single', 'days', 'week_of_month' ]);
    if (defined(my $start = time::find_datetime_minute($params->{start}))) {
        $checked->{start} = $start;
    }
    $checked->{end} = time::find_date($params->{end}) if defined time::find_date($params->{end});
    return $checked;
}
