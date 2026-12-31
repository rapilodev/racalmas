package series_dates;

use strict;
use warnings;
no warnings 'redefine';

use Data::Dumper;

use time();
use db();
use event_fields();
use log();
use studio_timeslot_dates();
use series_schedule();

# schedule dates for series_schedule
# table:   calcms_series_dates
# columns: id, studio_id, series_id, start(datetime), end(datetime)
# TODO: delete column schedule_id
our @EXPORT_OK = qw(get_columns get insert plan overview count_outside update update_studio delete get_dates get_series);

sub get_columns ($) {
    my ($config) = @_;

    my $dbh = db::connect($config);
    return db::get_columns_hash($dbh, 'calcms_series_dates');
}

# get all series_dates for studio_id and series_id within given time range
# calculate start_date, end_date, weeday, day from start and end(datetime)
sub get ($;$) {
    my ($config, $condition) = @_;

    my $dbh = db::connect($config);

    my @conditions  = ();
    my @bind_values = ();

    if ((defined $condition->{project_id}) && ($condition->{project_id} ne '')) {
        push @conditions,  'project_id=?';
        push @bind_values, $condition->{project_id};
    }
    if ((defined $condition->{studio_id}) && ($condition->{studio_id} ne '')) {
        push @conditions,  'studio_id=?';
        push @bind_values, $condition->{studio_id};
    }

    if ((defined $condition->{series_id}) && ($condition->{series_id} ne '')) {
        push @conditions,  'series_id=?';
        push @bind_values, $condition->{series_id};
    }

    if ((defined $condition->{start_at}) && ($condition->{start_at} ne '')) {
        push @conditions,  'start=?';
        push @bind_values, $condition->{start_at};
    }

    if ((defined $condition->{from}) && ($condition->{from} ne '')) {
        push @conditions,  'start_date>=?';
        push @bind_values, $condition->{from};
    }

    if ((defined $condition->{till}) && ($condition->{till} ne '')) {
        push @conditions,  'end_date<?';
        push @bind_values, $condition->{till};
    }

    if ((defined $condition->{schedule_id}) && ($condition->{schedule_id} ne '')) {
        push @conditions,  'id=?';
        push @bind_values, $condition->{schedule_id};
    }

    if ((defined $condition->{exclude}) && ($condition->{exclude} ne '')) {
        push @conditions,  'exclude=?';
        push @bind_values, $condition->{exclude};
    }

    my $conditions = '';
    $conditions = " where " . join(" and ", @conditions) if (@conditions > 0);

    my $query = qq{
        select     date(start) start_date
                ,date(end)   end_date
                ,dayname(start)     weekday
                ,start_date         day
                ,start
                ,end
                ,id                 schedule_id
                ,series_id
                ,studio_id
                ,project_id
                ,exclude

        from     calcms_series_dates
        $conditions
        order by start
    };

    my $entries = db::get($dbh, $query, \@bind_values);
    for my $entry (@$entries) {
        $entry->{weekday} = substr($entry->{weekday}, 0, 2);
    }

    return $entries;
}

#check if event is scheduled (on permission check)
sub is_event_scheduled($$) {
    my ($request, $options) = @_;

    for ('project_id', 'studio_id', 'series_id', 'start_at') {
        ParamError->throw(error => "missing $_") unless defined $options->{$_}
    };

    my $config    = $request->{config};
    my $schedules = series_dates::get(
        $config,
        {
            project_id => $options->{project_id},
            studio_id  => $options->{studio_id},
            series_id  => $options->{series_id},
            start_at   => $options->{start_at}
        }
    );
    return 0 if scalar @$schedules != 1;
    return 1;
}

#get all series for given studio_id, time range and search
sub get_series($;$) {
    my ($config, $condition) = @_;

    my $date_range_include = 0;
    $date_range_include = 1
      if (defined $condition->{date_range_include}) && ($condition->{date_range_include} == 1);

    my $dbh = db::connect($config);

    my @conditions  = ();
    my @bind_values = ();

    push @conditions, 'd.series_id=s.id';

    #    push @conditions, 'd.studio_id=s.studio_id';

    if ((defined $condition->{project_id}) && ($condition->{project_id} ne '')) {
        push @conditions,  'd.project_id=?';
        push @bind_values, $condition->{project_id};
    }

    if ((defined $condition->{studio_id}) && ($condition->{studio_id} ne '')) {
        push @conditions,  'd.studio_id=?';
        push @bind_values, $condition->{studio_id};
    }

    if ((defined $condition->{series_id}) && ($condition->{series_id} ne '')) {
        push @conditions,  'd.series_id=?';
        push @bind_values, $condition->{series_id};
    }

    if ((defined $condition->{start_at}) && ($condition->{start_at} ne '')) {
        push @conditions,  'd.start=?';
        push @bind_values, $condition->{start_at};
    }

    if ((defined $condition->{from}) && ($condition->{from} ne '')) {
        if ($date_range_include == 1) {
            push @conditions,  'd.end_date>=?';
            push @bind_values, $condition->{from};
        } else {
            push @conditions,  'd.start_date>=?';
            push @bind_values, $condition->{from};
        }
    }

    if ((defined $condition->{till}) && ($condition->{till} ne '')) {
        if ($date_range_include == 1) {
            push @conditions,  'd.start_date<=?';
            push @bind_values, $condition->{till};
        } else {
            push @conditions,  'd.end_date<?';
            push @bind_values, $condition->{till};
        }
    }

    if ((defined $condition->{schedule_id}) && ($condition->{schedule_id} ne '')) {
        push @conditions,  'd.id=?';
        push @bind_values, $condition->{schedule_id};
    }

    if ((defined $condition->{exclude}) && ($condition->{exclude} ne '')) {
        push @conditions,  'd.exclude=?';
        push @bind_values, $condition->{exclude};
    }

    my $search_cond = '';
    if ((defined $condition->{search}) && ($condition->{search} ne '')) {
        my $search = lc $condition->{search};
        $search =~ s/[^a-z0-9\_\.\-\:\!öäüßÖÄÜ \&]/%/;
        $search =~ s/\%+/\%/;
        $search =~ s/^[\%\s]+//;
        $search =~ s/[\%\s]+$//;
        if ($search ne '') {
            $search = '%' . $search . '%';
            my @attr = ('s.title', 's.series_name', 's.excerpt', 's.content');
            push @conditions, "(" . join(" or ", map { 'lower(' . $_ . ') like ?' } @attr) . ")";
            for my $attr (@attr) {
                push @bind_values, $search;
            }
        }
    }

    my $conditions = '';
    $conditions = " where " . join(" and ", @conditions) if (@conditions > 0);

    my $query = qq{
        select     date(d.start)         start_date
                ,date(d.end)         end_date
                ,dayname(d.start)     weekday
                ,d.start_date       day
                ,d.start
                ,d.end
                ,d.id                 schedule_id
                ,d.series_id
                ,d.series_schedule_id
                ,d.exclude
                ,d.studio_id
                ,d.project_id
                ,s.series_name
                ,s.title
                ,s.has_single_events
                ,s.image              series_image
                ,ss.period_type        -- Rhythmus des Sendeplans (Kalender: scheduleRhythm in js/datetime.js)
                ,ss.frequency
                ,ss.week_of_month
                ,ss.weekday            schedule_weekday
                ,ss.month              schedule_month
        from     calcms_series s, calcms_series_dates d
        left join calcms_series_schedule ss on ss.id = d.series_schedule_id
        $conditions
        order by start
    };

    my $entries = db::get($dbh, $query, \@bind_values);

    for my $entry (@$entries) {
        $entry->{weekday} = substr($entry->{weekday}, 0, 2);
    }

    # add series schedule
    $entries = series_dates::addSeriesScheduleAttributes($config, $entries);

    return $entries;
}

sub addSeriesScheduleAttributes ($$) {
    my ($config, $entries) = @_;

    # get series schedule ids used at entries
    my $scheduleIds = { map { $_->{series_schedule_id} => 1 } @$entries };
    my @scheduleIds = keys %$scheduleIds;
    return $entries if scalar(@scheduleIds) == 0;

    # get schedules with schedule ids
    my $schedules = series_schedule::get(
        $config,
        {
            schedule_ids => \@scheduleIds
        }
    );

    # get schedules by id
    my $scheduleById = {};
    for my $schedule (@$schedules) {
        $scheduleById->{ $schedule->{schedule_id} } = $schedule;
    }

    for my $entry (@$entries) {
        $entry->{frequency}   = $scheduleById->{ $entry->{series_schedule_id} }->{frequency};
        $entry->{period_type} = $scheduleById->{ $entry->{series_schedule_id} }->{period_type};
    }

    return $entries;
}

# Termine aller Sendeplaene einer Sendereihe berechnen, ohne etwas zu speichern. Grundlage fuer die gespeicherten
# Plantermine (update), die Vorschau eines Plans und den Reiter "Termine" (overview).
# $options: schedules (statt der gespeicherten Plaene), coverage (studio_timeslot_dates::coverage, sonst gelesen),
#           all => 1 (auch Termine bereits abgelaufener Intervalle)
# -> { timeslot_end, dates => [ { start, end, series_schedule_id, exclude, outside ('' | time | end),
#      stored    => 1: Plantermin, der gespeichert wird (je Beginn hoechstens einer, innerhalb der Studiozeiten),
#      duplicate => 1: ein anderer Plan hat denselben Beginn,
#      excluded  => 1: faellt durch eine Ausnahme aus,
#      hit       => 1: Ausnahme, die einen Termin trifft } ] }, nach Beginn sortiert
sub plan($$;$) {
    my ($config, $scope, $options) = @_;
    $options //= {};
    for ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "missing $_") unless defined $scope->{$_}
    };
    my $schedules = $options->{schedules} // series_schedule::get($config,
        { map { $_ => $scope->{$_} } qw(project_id studio_id series_id) });
    my $coverage = $options->{coverage} // studio_timeslot_dates::coverage($config,
        { map { $_ => $scope->{$_} } qw(project_id studio_id) });

    my @dates;
    my %last = (0 => {}, 1 => {});    # je Art (Termin, Ausnahme) der letzte Plan mit diesem Beginn
    for my $exclude (0, 1) {
        for my $schedule (@$schedules) {
            for my $date (@{ get_schedule_dates($schedule, { exclude => $exclude, all => $options->{all} }) // [] }) {
                $date->{exclude} = $exclude;
                $date->{outside} = $coverage->{check}->($date->{start}, $date->{end});
                my $before = $last{$exclude}->{ $date->{start} };
                $before->{duplicate} = 1 if $before;
                $last{$exclude}->{ $date->{start} } = $date;
                push @dates, $date;
            }
        }
    }
    for my $date (@dates) {
        if ($date->{exclude}) {
            $date->{hit} = 1 if $last{0}->{ $date->{start} };
        } elsif ($last{1}->{ $date->{start} }) {
            $date->{excluded} = 1;
        }
        $date->{stored} = 1 unless $date->{duplicate} || $date->{excluded} || $date->{outside} ne '';
    }
    return {
        timeslot_end => $coverage->{end},
        dates        => [ sort { $a->{start} cmp $b->{start} || $a->{exclude} <=> $b->{exclude} } @dates ],
    };
}

# kommende Termine eines Plans, die stattfinden sollen: { upcoming, outside, after_end (davon nach der letzten Studiozeit) }
sub count_outside($) {
    my ($dates) = @_;
    my $now = time::time_to_datetime();
    my @upcoming = grep { !$_->{exclude} && !$_->{duplicate} && !$_->{excluded} && $_->{end} ge $now } @$dates;
    return {
        upcoming  => scalar @upcoming,
        outside   => scalar(grep { $_->{outside} ne '' } @upcoming),
        after_end => scalar(grep { $_->{outside} eq 'end' } @upcoming),
    };
}

# Termine wie plan, zusaetzlich mit past, status und Sendung (event_id, event_title; bei busy event_series_id):
#   event           Sendung der Sendereihe ueberschneidet den Termin
#   open            kommend, noch keine Sendung
#   busy            kommend, eine Sendung einer anderen Sendereihe des Studios belegt die Zeit
#   none            vergangen, ohne Sendung
#   outside         ausserhalb der Studiozeiten (kein Plantermin)
#   excluded        faellt durch eine Ausnahme aus
#   duplicate       ein anderer Plan hat denselben Beginn
#   exclude, exclude_unused   Ausnahme, die einen bzw. keinen Termin trifft
sub overview($$;$) {
    my ($config, $scope, $options) = @_;
    my $plan  = plan($config, $scope, { %{ $options // {} }, all => 1 });
    my $dates = $plan->{dates};
    return $plan unless @$dates;

    my $now = time::time_to_datetime();
    my $dbh = db::connect($config);
    my $sql = q{
        select e.id, e.start, e.end, e.title, e.user_title, e.series_name, se.series_id
        from   calcms_series_events se
        inner  join calcms_events e on e.id = se.event_id
        where  se.project_id = ? and se.studio_id = ? and %s
        order  by e.start
    };
    my @studio = @{$scope}{qw(project_id studio_id)};
    my $hidden = event_fields::get_hidden($config, @studio);
    my $till = (sort map { $_->{end} } @$dates)[-1];
    _match_events($dates, 'event', db::get($dbh, sprintf($sql, 'se.series_id = ?'), [ @studio, $scope->{series_id} ]));
    _match_events($dates, 'busy',  db::get($dbh, sprintf($sql, 'se.series_id <> ? and e.end > ? and e.start < ?'),
        [ @studio, $scope->{series_id}, $now, $till ]));

    for my $date (@$dates) {
        $date->{past} = $date->{end} lt $now ? 1 : 0;
        $date->{status} =
              $date->{exclude}         ? ($date->{hit} ? 'exclude' : 'exclude_unused')
            : $date->{duplicate}       ? 'duplicate'
            : $date->{excluded}        ? 'excluded'
            : $date->{event}           ? 'event'
            : $date->{outside} ne ''   ? 'outside'
            : $date->{past}            ? 'none'
            : $date->{busy}            ? 'busy'
            :                            'open';
        my $event = $date->{exclude} ? undef : $date->{event} // ($date->{status} eq 'busy' ? $date->{busy} : undef);
        delete @{$date}{qw(event busy)};
        next unless $event;
        $date->{event_id}        = $event->{id};
        $date->{event_series_id} = $event->{series_id};
        event_fields::strip($event, $hidden);
        $date->{event_title}     = join ' - ', grep { ($_ // '') ne '' } @{$event}{qw(series_name title user_title)};
    }
    return $plan;
}

# erste Sendung, die den Termin ueberschneidet (gleicher Beginn bevorzugt), unter $key am Termin eintragen.
# Termine und Sendungen sind nach Beginn sortiert.
sub _match_events($$$) {
    my ($dates, $key, $events) = @_;
    my $first = 0;
    for my $date (@$dates) {
        $first++ while $first < @$events && $events->[$first]->{end} le $date->{start};
        for (my $i = $first; $i < @$events && $events->[$i]->{start} lt $date->{end}; $i++) {
            my $event = $events->[$i];
            next if $event->{end} le $date->{start};
            $date->{$key} //= $event;
            next unless $event->{start} eq $date->{start};
            $date->{$key} = $event;
            last;
        }
    }
}

# gespeicherte Plantermine einer Sendereihe im Studio an die Sendeplaene angleichen; nur Unterschiede werden geschrieben
# $options: coverage (siehe plan)
# -> kommende Termine: { added, removed, outside (nicht angelegt, weil ausserhalb der Studiozeiten) }
sub update($$;$) {
    my ($config, $entry, $options) = @_;

    my $plan = plan($config, $entry, $options);
    my $day_start = $config->{date}->{day_starting_hour};
    my @scope   = qw(project_id studio_id series_id);
    my @columns = qw(start end start_date end_date exclude series_schedule_id);
    my %new;
    for my $date (grep { $_->{stored} } @{ $plan->{dates} }) {
        $date->{start_date} = time::program_date($date->{start}, $day_start);
        $date->{end_date}   = time::program_date($date->{end},   $day_start);
        $new{ join '|', @{$date}{@columns} } = $date;
    }

    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    my $now = time::time_to_datetime();
    my (%starts, @delete);
    my $old = db::get($dbh, 'select id, ' . join(', ', map { "`$_`" } @columns)
        . ' from calcms_series_dates where project_id=? and studio_id=? and series_id=?', [ @{$entry}{@scope} ]);
    for my $row (@$old) {
        # gezaehlt werden Termine, die stattfinden, ueber Beginn und Ende (nicht: anderer Plan, gleicher Termin)
        $starts{"$row->{start} $row->{end}"}-- if !$row->{exclude} && $row->{end} ge $now;
        push @delete, $row->{id} unless delete $new{ join '|', @{$row}{@columns} };
    }
    for my $date (grep { $_->{stored} && !$_->{exclude} && $_->{end} ge $now } @{ $plan->{dates} }) {
        $starts{"$date->{start} $date->{end}"}++;
    }

    while (my @ids = splice @delete, 0, 500) {
        db::put($dbh, 'delete from calcms_series_dates where id in (' . join(',', ('?') x @ids) . ')', \@ids);
    }
    my @insert = map { $new{$_} } sort keys %new;
    while (my @rows = splice @insert, 0, 500) {
        my $values = '(' . join(',', ('?') x (@scope + @columns)) . ')';
        db::put($dbh, 'insert into calcms_series_dates (' . join(', ', map { "`$_`" } @scope, @columns) . ') values '
            . join(',', ($values) x @rows), [ map { (@{$entry}{@scope}, @{$_}{@columns}) } @rows ]);
    }
    return {
        added   => scalar(grep { $_ > 0 } values %starts),
        removed => scalar(grep { $_ < 0 } values %starts),
        outside => count_outside($plan->{dates})->{outside},
    };
}

# Studiozeiten eines Studios geaendert: Plantermine aller Sendereihen neu berechnen, deren Sendeplaene noch laufen.
# Es aendern sich nur Plantermine (calcms_series_dates), keine Sendungen.
# -> kommende Termine: { added, removed, outside, series_count (Sendereihen mit Aenderungen) }
sub update_studio($$) {
    my ($config, $scope) = @_;
    for ('project_id', 'studio_id') {
        ParamError->throw(error => "missing $_") unless defined $scope->{$_}
    };
    my $today = time::time_to_date();
    my $series = db::get(db::connect($config), q{
        select distinct series_id from calcms_series_schedule
        where  project_id=? and studio_id=? and (`end` >= ? or start >= ?)
        order  by series_id
    }, [ @{$scope}{qw(project_id studio_id)}, $today, $today ]);

    my $coverage = studio_timeslot_dates::coverage($config, { map { $_ => $scope->{$_} } qw(project_id studio_id) });
    my $result = { added => 0, removed => 0, outside => 0, series_count => 0 };
    for my $row (@$series) {
        my $changes = update($config, { %$scope, series_id => $row->{series_id} }, { coverage => $coverage });
        $result->{$_} += $changes->{$_} for qw(added removed outside);
        $result->{series_count}++ if $changes->{added} || $changes->{removed};
    }
    return $result;
}

sub get_schedule_dates($$) {
    my ($schedule, $options) = @_;

    my $is_exclude = $options->{exclude} || 0;
    my $dates = [];
    return $dates if ($is_exclude eq '1') && ($schedule->{exclude} ne '1');
    return $dates if ($is_exclude eq '0') && ($schedule->{exclude} eq '1');

    if ($schedule->{period_type} eq 'single') {
        $dates = get_single_date($schedule->{start}, $schedule->{duration});
    } elsif ($schedule->{period_type} eq 'days') {
        $dates = get_dates($schedule->{start}, $schedule->{end}, $schedule->{duration}, $schedule->{frequency}, $options->{all});
    } elsif ($schedule->{period_type} eq 'week_of_month') {
        $dates = get_week_of_month_dates(
            $schedule->{start},   $schedule->{end},   $schedule->{duration}, $schedule->{week_of_month},
            $schedule->{weekday}, $schedule->{month}, $schedule->{nextDay}
        );
    } else {
        print STDERR "unknown schedule period_type\n";
    }

    # Termine, die in der fehlenden Stunde der Zeitumstellung beginnen, entfallen
    @$dates = grep { !time::is_skipped_datetime($_->{start}) } @{ $dates // [] };

    # set series schedule id
    for my $date (@$dates) {
        $date->{series_schedule_id} = $schedule->{schedule_id};
    }
    return $dates;
}

sub get_week_of_month_dates ($$$$$$$) {
    my ($start, $end, $duration, $week, $weekday, $frequency, $nextDay) = @_;
    #datetime, datetime, minutes, every nth week of month, weekday [1..7], every 1st,2nd,3th time, add 24 hours to start, (for night hours at last weekday of month)

    return undef if grep { ($_ // '') eq '' } ($start, $end, $duration, $week, $weekday, $frequency);
    return undef if $frequency == 0;

    # Dauer in Minuten, ganzzahlig wie bisher
    return time::nth_weekday_dates($start, $end, $week, $weekday, $frequency, $nextDay, int($duration) * 60);
}

#add duration to a single date
# ein Termin aus Beginn und Dauer (Minuten); Implementierung in time.pm
sub get_single_date ($$) { return time::single_date($_[0], $_[1]) }

#calculate all dates between start_datetime and end_date with duration(minutes) and frequency(days)
# abgelaufene Intervalle liefern nur mit $all Termine
sub get_dates($$$$;$) {
    my ($start_datetime, $end_date, $duration, $frequency, $all) = @_;
    # in minutes, in days

    return undef if ($duration // '') eq '';
    return undef if (($frequency // '') eq '') || (($end_date // '') eq '');

    my $today = time::time_to_date();
    return [] if $end_date lt $today && !$all;
    return [] if $frequency < 1;

    # wie bisher höchstens 10002 Termine
    return time::interval_dates($start_datetime, $end_date, $duration, $frequency, 10002);
}

#remove all series_dates for studio_id and series_id
sub delete ($$) {
    my ($config, $entry) = @_;

    for ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "missing $_") unless defined $entry->{$_}
    };

    my $query = qq{
        delete
        from calcms_series_dates
        where project_id=? and studio_id=? and series_id=?
    };
    my $bind_values = [ $entry->{project_id}, $entry->{studio_id}, $entry->{series_id} ];

    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    db::put($dbh, $query, $bind_values);
}

# Plantermine mit Beginn in [from, till), für die noch keine Sendung angelegt ist. Ein Termin gilt als belegt, wenn im selben
# Projekt/Studio eine Sendung den Zeitraum überschneidet (e.start < sd.end und e.end > sd.start).
# Zwei Abfragen statt NOT EXISTS: Die Überschneidung in einer korrelierten Unterabfrage kann MariaDB nicht über
# einen Index begrenzen und prüft je Termin alle Sendungen des Studios (Minuten bei vielen Sendungen).
# Hier werden die Sendungen des Zeitraums einmal gelesen und in Perl abgeglichen.
sub getDatesWithoutEvent ($$) {
    my ($config, $options) = @_;

    for ('project_id', 'studio_id', 'from', 'till') {
        ParamError->throw(error => "missing $_") unless defined $options->{$_}
    };

    my $dbh = db::connect($config);
    my $cond = $options->{series_id} ? 'and sd.series_id = ?' : '';
    my $dates = db::get($dbh, qq{
        SELECT sd.*
        FROM calcms_series_dates sd
        where sd.exclude != 1
        and sd.project_id = ?
        and sd.studio_id  = ?
        $cond
        and sd.start     >= ?
        and sd.start      < ?
        order by sd.start, sd.series_id, sd.id
    }, [
        $options->{project_id}, $options->{studio_id},
        $options->{series_id} ? $options->{series_id} : (),
        $options->{from}, $options->{till}
    ]);
    # auch früher gespeicherte Termine in der fehlenden Stunde nicht anbieten
    @$dates = grep { !time::is_skipped_datetime($_->{start}) } @$dates;
    return $dates unless @$dates;

    # Sendungen, die den Zeitraum der Termine berühren; der letzte Termin kann nach "till" enden
    my ($last_end) = reverse sort map { $_->{end} } @$dates;
    my $events = db::get($dbh, q{
        select e.start, e.end
        from calcms_series_events se
        inner join calcms_events e on e.id = se.event_id
        where se.project_id = ?
        and   se.studio_id  = ?
        and   e.start < ?
        and   e.end   > ?
        order by e.start
    }, [ $options->{project_id}, $options->{studio_id}, $last_end, $options->{from} ]);
    return $dates unless @$events;

    # belegt, wenn das späteste Ende aller Sendungen, die vor dem Terminende beginnen, nach dem Terminbeginn liegt.
    # Termine nach Ende sortiert durchgehen, Sendungen nach Beginn (Zeitangaben 'YYYY-MM-DD HH:MM:SS' vergleichbar)
    my ($i, $max_end) = (0, '');
    my %busy;
    for my $date (sort { $a->{end} cmp $b->{end} } @$dates) {
        while ($i < @$events && $events->[$i]->{start} lt $date->{end}) {
            $max_end = $events->[$i]->{end} if $events->[$i]->{end} gt $max_end;
            $i++;
        }
        $busy{$date} = 1 if $max_end gt $date->{start};
    }
    return [ grep { !$busy{$_} } @$dates ];
}

#do not delete last line!
1;
