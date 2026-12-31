package studio_timeslot_dates;

use strict;
use warnings;
no warnings 'redefine';

use time();

# schedule dates for calcms_studio_schedule
# table:   calcms_studio_timeslot_dates
# columns: id, studio_id, start(datetime), end(datetime)
# TODO: delete column schedule_id

sub get_columns ($){
    my ($config) = @_;

    my $dbh = db::connect($config);
    return db::get_columns_hash($dbh, 'calcms_studio_timeslot_dates');
}

# get all studio_timeslot_dates for studio_id within given time range
# calculate start_date, end_date, weeday, day from start and end(datetime)
sub get ($$){
    my ($config, $condition) = @_;

    my $date_range_include = 0;
    $date_range_include = 1 if (defined $condition->{date_range_include}) && ($condition->{date_range_include} == 1);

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

    if ((defined $condition->{schedule_id}) && ($condition->{schedule_id} ne '')) {
        push @conditions,  'schedule_id=?';
        push @bind_values, $condition->{schedule_id};
    }

    # from and till range from an event should beween start and end of the studio's permission
    if ((defined $condition->{start}) && ($condition->{start} ne '')) {
        push @conditions,  'start<=?';
        push @bind_values, $condition->{start};
    }

    if ((defined $condition->{end}) && ($condition->{end} ne '')) {
        push @conditions,  'end>=?';
        push @bind_values, $condition->{end};
    }

    # check only a given date date range (without time)
    if ((defined $condition->{from}) && ($condition->{from} ne '')) {
        if ($date_range_include == 1) {
            push @conditions,  'end_date>=?';
            push @bind_values, $condition->{from};
        } else {
            push @conditions,  'start_date>=?';
            push @bind_values, $condition->{from};
        }
    }

    if ((defined $condition->{till}) && ($condition->{till} ne '')) {
        if ($date_range_include == 1) {
            push @conditions,  'start_date<=?';
            push @bind_values, $condition->{till};
        } else {
            push @conditions,  'end_date<=?';
            push @bind_values, $condition->{till};
        }
    }

    my $conditions = '';
    $conditions = " where " . join(" and ", @conditions) if (@conditions > 0);

    my $query = qq{
        select     date(start)        start_date
                ,date(end)          end_date
                ,dayname(start)     start_weekday
                ,dayname(end)         end_weekday
                ,start_date         day
                ,start
                ,end
                ,schedule_id
                ,studio_id

        from     calcms_studio_timeslot_dates
        $conditions
        order by start
    };

    my $entries = db::get($dbh, $query, \@bind_values);
    for my $entry (@$entries) {
        $entry->{start_weekday} = substr($entry->{start_weekday}, 0, 2);
        $entry->{end_weekday}   = substr($entry->{end_weekday},   0, 2);
    }

    return $entries;
}

#get all studio_timeslot_schedules for studio_id and update studio_timeslot_dates
sub update {
    my ($config, $entry) = @_;
    for ('project_id', 'studio_id', 'schedule_id') {
        ParamError->throw(error => "studio_timeslots:update: missing $_") unless defined $entry->{$_}
    };

    my $dbh = db::connect($config);

    #delete all dates for schedule id
    studio_timeslot_dates::delete($config, $entry);

    my $day_start = $config->{date}->{day_starting_hour};

    #get the schedule with schedule id ordered by date
    my $schedules = studio_timeslot_schedule::get($config,
        {schedule_id => $entry->{schedule_id}}
    );

    #add scheduled dates
    my $i     = 0;
    my $dates = {};
    for my $schedule (@$schedules) {
        my $dateList;
        if ($schedule->{period_type} eq 'days') {
            #calculate dates from start to end_date
            $dateList = get_dates($schedule->{start}, $schedule->{end}, $schedule->{end_date}, $schedule->{frequency});
        } elsif ($schedule->{period_type} eq 'week_of_month') {
            $dateList = get_week_of_month_dates(
                $schedule->{start},   $schedule->{end},   $schedule->{end_date},
                $schedule->{week_of_month}, $schedule->{weekday}, $schedule->{month},
                $schedule->{nextDay}
            );
        }

        # eine Zeit in der fehlenden Stunde rückt an deren Ende, sonst läge die Nacht außerhalb der Studiozeit
        for my $date (@{ time::existing_dates($dateList) }) {
            $date->{project_id}  = $schedule->{project_id};
            $date->{studio_id}   = $schedule->{studio_id};
            $date->{schedule_id} = $schedule->{schedule_id};
            $dates->{$date->{start} . $date->{studio_id}} = $date;
        }
    }

    # Termine, die ein anderer Plan desselben Studios schon belegt (überlappende Pläne), nicht doppelt anlegen:
    # der Primärschlüssel (project_id, studio_id, start, end) erlaubt jeden Termin nur einmal
    my @keys = sort keys %$dates;
    my %taken;
    if (@keys) {
        my ($first, $last) = ($dates->{ $keys[0] }, $dates->{ $keys[-1] });
        $taken{"$_->{studio_id} $_->{start} $_->{end}"} = 1 for @{ db::get($dbh, q{
            select studio_id, start, end from calcms_studio_timeslot_dates
            where project_id=? and studio_id=? and start between ? and ?
        }, [ $first->{project_id}, $first->{studio_id}, $first->{start}, $last->{start} ]) };
    }

    for my $date (@keys) {
        my $timeslot_date = $dates->{$date};
        next if $taken{"$timeslot_date->{studio_id} $timeslot_date->{start} $timeslot_date->{end}"};
        my $entry = {
            project_id  => $timeslot_date->{project_id},
            studio_id   => $timeslot_date->{studio_id},
            schedule_id => $timeslot_date->{schedule_id},
            start       => $timeslot_date->{start},
            end         => $timeslot_date->{end},
        };
        $entry->{start_date} = time::program_date($entry->{start}, $day_start);
        $entry->{end_date}   = time::program_date($entry->{end},   $day_start);
        db::insert($dbh, 'calcms_studio_timeslot_dates', $entry);
        $i++;
    }
    return $i;
}

# calculate all start/end datetimes between start_date and stop_date with a frequency(days)
# returns list of hashs with start and end
sub get_dates {
    my ($start_datetime, $end_datetime, $stop_date, $frequency) = @_;
                                                    #days

    my $start = time::normalize_datetime($start_datetime);
    my $end   = time::normalize_datetime($end_datetime);
    my ($start_date, $start_time) = time::split_datetime($start);
    my ($end_date,   $end_time)   = time::split_datetime($end);
    $stop_date = time::normalize_date($stop_date);

    my $dates = [];
    return $dates if $end le $start;
    return $dates if $stop_date lt $end_date;

    my $j = time::days_between($start_date, $stop_date);
    return $dates if $j < 0;

    # split full time events into single days
    if ($frequency < 1) {

        #start day
        push @$dates, { start => $start, end => time::join_datetime(time::add_days_to_date($start_date, 1)) };
        my $c = 0;
        for (my $i = 1 ; $i < $j ; $i++) {
            push @$dates, {
                start => time::join_datetime(time::add_days_to_date($start_date, $i)),
                end   => time::join_datetime(time::add_days_to_date($start_date, $i + 1)),
            };
            last if $c > 10000;
            $c++;
        }

        #end day
        push @$dates, { start => time::join_datetime($end_date), end => $end } if $end_time ne '00:00:00';
        return $dates;
    }

    # multiple time events: add frequency to start and end date
    my $c = 0;
    for (my $i = 0 ; $i <= $j ; $i += $frequency) {
        push @$dates, {
            start => time::join_datetime(time::add_days_to_date($start_date, $i), $start_time),
            end   => time::join_datetime(time::add_days_to_date($end_date,   $i), $end_time),
        };
        last if $c > 10000;
        $c++;
    }
    return $dates;
}

# based on series_dates but with (start, end) instead of (start, duration)
sub get_week_of_month_dates ($$$$$$$) {
    my ($start, $end, $end_date, $week, $weekday, $frequency, $nextDay) = @_;
    #datetime, datetime, date, every nth week of month, weekday [1..7], every 1st,2nd,3th time, add 24 hours to start, (for night hours at last weekday of month)

    return undef if $start eq '';
    return undef if $end eq '';
    return undef if $end_date eq '';
    return undef if $week eq '';
    return undef if $weekday eq '';
    return undef if $frequency eq '';
    return undef if $frequency == 0;

    return time::nth_weekday_dates($start, $end_date, $week, $weekday, $frequency, $nextDay,
        time::get_wallclock_duration_sec($start, $end));    # Länge nach der Uhr, auch bei Start am Umstellungstag
}

#remove all studio_timeslot_dates for studio_id and schedule_id
sub delete {
    my ($config, $entry) = @_;

    for ('project_id', 'studio_id', 'schedule_id') {
        ParamError->throw(error => "studio_timeslots:delete: missing $_") unless defined $entry->{$_}
    };

    my $dbh = db::connect($config);

    my $query = qq{
        delete
        from calcms_studio_timeslot_dates
        where schedule_id=?
    };
    my $bind_values = [ $entry->{schedule_id} ];

    return db::put($dbh, $query, $bind_values);
}

# Studiozeiten eines Studios als Pruefer fuer viele Zeitraeume (einmal gelesen statt eine Abfrage je Termin).
# $condition: studio_id, optional project_id, from und till (nur Studiozeiten, die diesen Zeitraum beruehren)
# -> { end => spaetestes Ende (undef ohne Studiozeiten), check => sub ($start, $end) }
# check liefert '' innerhalb der Studiozeiten, sonst 'end' (nach der letzten Studiozeit bzw. ohne Studiozeiten)
# oder 'time' (Uhrzeit ausserhalb). Innerhalb heisst: eine Studiozeit deckt den Zeitraum ab, oder zwei, die
# um Mitternacht aneinander anschliessen.
sub coverage {
    my ($config, $condition) = @_;
    ParamError->throw(error => "studio_timeslots:coverage: missing studio_id") unless defined $condition->{studio_id};

    my @conditions  = ('studio_id=?');
    my @bind_values = ($condition->{studio_id});
    for (['project_id', 'project_id=?'], ['till', 'start<=?'], ['from', 'end>=?']) {
        my ($key, $sql) = @$_;
        next unless ($condition->{$key} // '') ne '';
        push @conditions,  $sql;
        push @bind_values, $condition->{$key};
    }
    my $slots = db::get(db::connect($config),
        'select start, end from calcms_studio_timeslot_dates where ' . join(' and ', @conditions) . ' order by start',
        \@bind_values);

    # je Studiozeit das spaeteste Ende aller bis dahin begonnenen; Studiozeiten, die um Mitternacht enden bzw. beginnen
    my (@starts, @max_end, %ending, %starting);
    for my $slot (@$slots) {
        my ($start, $end) = @{$slot}{qw(start end)};
        push @starts, $start;
        push @max_end, @max_end && $max_end[-1] gt $end ? $max_end[-1] : $end;
        $ending{$end}     = $start if !defined $ending{$end}     || $start lt $ending{$end};
        $starting{$start} = $end   if !defined $starting{$start} || $end gt $starting{$start};
    }

    return {
        end   => $max_end[-1],
        check => sub {
            my ($start, $end) = @_;
            # letzte Studiozeit, die spaetestens mit dem Termin beginnt (binaere Suche)
            my ($low, $high) = (0, scalar @starts);
            while ($low < $high) {
                my $middle = int(($low + $high) / 2);
                if ($starts[$middle] le $start) { $low = $middle + 1 } else { $high = $middle }
            }
            return '' if $low > 0 && $max_end[$low - 1] ge $end;
            my $midnight = time::join_datetime(time::date_part($end));
            return '' if $start lt $midnight
                && defined $ending{$midnight}   && $ending{$midnight}   le $start
                && defined $starting{$midnight} && $starting{$midnight} ge $end;
            return !@max_end || $start ge $max_end[-1] ? 'end' : 'time';
        },
    };
}

# time based filter to check if studio is assigned to an studio at a given time range
# return 1 if there is a schedule date starting before start and ending after end
sub can_studio_edit_events {
    my ($config, $condition) = @_;

    for ('studio_id', 'start', 'end') {
        ParamError->throw(error => "studio_timeslots:can_studio_edit_events: missing $_") unless defined $condition->{$_}
    };
    my ($start, $end) = map { time::normalize_datetime($condition->{$_}) } qw(start end);
    my $coverage = coverage($config, {
        project_id => $condition->{project_id}, studio_id => $condition->{studio_id}, from => $start, till => $end
    });
    return $coverage->{check}->($start, $end) eq '' ? 1 : 0;
}

#do not delete last line!
1;
