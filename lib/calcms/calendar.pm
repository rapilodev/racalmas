package calendar;

use strict;
use warnings;
use time();
no warnings 'redefine';

use Data::Dumper;

use template();
use events();

our @EXPORT_OK = qw(init get_cached_or_render get render get_calendar_weeks configure_cache);

sub init() {
}

sub get_cached_or_render($$) {
    my ($config, $request) = @_;
    my $parms = $request->{params}->{checked};
    my $calendar = calendar::get($config, $request);
    return calendar::render($config, $request, $calendar);
}

sub get($$) {
    my ($config, $request) = @_;

    my $params = $request->{params}->{checked};
    my $language = $config->{date}->{language} || 'en';

    my $date      = $params->{date}      || '';
    my $template  = $params->{template}  || '';
    my $from_time = $params->{from_time} || '';
    my $till_time = $params->{till_time} || '';

    # der laufende Sendetag: vor day_starting_hour ist es noch der Vortag
    my $today = time::get_event_date($config);

    my $weekday_names       = time::weekday_names($language);
    my $weekday_short_names = time::weekday_names_short($language);
    my $week_label          = {};
    my $c                   = 0;
    for my $weekday (@$weekday_short_names) {
        $week_label->{$weekday} = $weekday_names->[$c] || '';
        $c++;
    }

    $template =~ s/\'//gi;
    $from_time =~ s/\'//gi;
    $till_time =~ s/\'//gi;

    #put "clear all" filter into final results
    my $day_result   = {};
    my $clear_filter = $day_result;

    #put "week day" filter into final results
    my $days = [];
    $c = 0;
    for my $weekday (@$weekday_short_names) {
        my $day_result = {
            label              => $week_label->{$weekday},
            weekday            => $c + 1,
            weekday_parameter  => 'weekday=' . $c,
            weekday_short_name => $weekday_short_names->[$c] || '',
            weekday_name       => $weekday_names->[$c] || '',
            description        => qq{alle $week_label->{$weekday}-Termine anzeigen},
        };
        push @$days, $day_result;
        $c++;
    }

    #weeks and days array
    my $weekAndDayResults = [];

    #weekday array
    my $weekdayResults = $days;

    #week array
    my $weekResults = [];

    #info hash by timedate
    my $dateInfo = {};

    #generate content for each day in a week in a month in a year
    #get today
    my $start_date = '';
    my $end_date   = '';
    if (my ($year, $month) = time::find_month($date)) {
        ($start_date, $end_date) = time::month_range($year, $month);
    } else {
        $start_date = $params->{start_date};
        $end_date   = $params->{end_date};
    }

    my $previous_month = $start_date;
    if (my ($year, $month) = time::find_month($previous_month)) {
        $month = $month - 1;
        $month = '0' . $month if (length($month) < 2);
        if ($month lt '01') {
            $year -= 1;
            $month = '12';
        }
        $previous_month = time::array_to_date($year, $month, 1);
        $previous_month = $params->{start_date} if ($previous_month lt $params->{start_date});
    }

    my $next_month = $end_date;
    if (my ($year, $month) = time::find_month($next_month)) {
        $month = $month + 1;
        $month = '0' . $month if (length($month) < 2);
        if ($month gt '12') {
            $year += 1;
            $month = '01';
        }
        $next_month = time::array_to_date($year, $month, 1);
        $next_month = $params->{end_date} if ($next_month gt $params->{end_date});
    }

    my $start_year  = undef;
    my $start_month = undef;
    ($start_year, $start_month) = time::find_month($start_date);
    my $monthNames       = time::month_names_short($language);
    my $start_month_name = $monthNames->[ $start_month - 1 ];
    my $start_month_name_long = time::month_names($language)->[ $start_month - 1 ];

    if ($params->{month_only} eq '1') {
        return {
            next_month       => $next_month,
            previous_month   => $previous_month,
            start_year       => $start_year,
            start_month      => $start_month,
            start_month_name => $start_month_name
        };
    }

    my $years = calendar::get_calendar_weeks($config, $start_date, $end_date);

    my $dbh = db::connect($config, $request);

    my $used_days = events::get_by_date_range(
        $dbh, $config,
        $start_date,
        $end_date,
        {
            exclude_projects  => 1,
            exclude_locations => 1,
        }
    );
    my $used_day = { map { $_->{start_date} => 1 } @$used_days };

    for my $year (sort { $a <=> $b } keys %$years) {
        my $months = $years->{$year};

        for my $month (sort { $a <=> $b } keys %$months) {
            my $weeks = $months->{$month};

            my $weekCounter = 1;
            for my $week (@$weeks) {
                my $dayResults = [];

                my $week_end   = undef;
                my $week_start = undef;

                my $week_of_year = undef;
                my $woy_year     = undef;

                for my $date (@$week) {
                    my ($year, $month, $day) = time::split_date($date);
                    my $weekday    = 0;
                    my $day_result = undef;

                    ($week_of_year, $woy_year) = time::week_of_year($date)
                      unless defined $week_of_year;

                    $day_result = {
                        date           => $date,
                        date_parameter => 'date=' . $date,
                        day            => $day,
                        day_number     => int($day),
                        year           => $year,
                        month          => $month,
                    };
                    $day_result->{time} = $from_time if defined $from_time;

                    $day_result->{class} .= ' calcms_today' if $date eq $today;
                    $day_result->{class} .= ' selected'     if defined $used_day->{$date};
                    $day_result->{class} .= " week_$weekCounter";
                    $day_result->{class} .= " other_month" if ($weekCounter < 2) && ($day gt "15");
                    $day_result->{class} .= " other_month" if ($weekCounter > 3) && ($day lt "15");
                    $day_result->{class} =~ s/^\s+//g;

                    $week_start = $day unless defined $week_start;
                    $week_end = $day;

                    $day_result->{weekday_name}       = $weekday_names->[$weekday];
                    $day_result->{weekday_short_name} = $weekday_short_names->[$weekday];
                    $day_result->{weekday}            = $weekday + 1;

                    $dateInfo->{ $day_result->{date} } = $day_result->{weekday} if defined $day_result->{date};

                    push @$dayResults, $day_result;
                    $weekday++;

                }    #end for days

                #week filter
                my $start_date = $week->[0];
                my $end_date   = $week->[-1];

                my $week_result = {
                    from_date    => $start_date,
                    till_date    => $end_date,
                    week_start   => $week_start,
                    week_end     => $week_end,
                    week_month   => sprintf("%2d", $month),
                    week_year    => $year,
                    week_of_year => $week_of_year,
                };

                $week_result->{class} .= ' selected'
                  if ((defined $params->{from_date}) && ($start_date eq $params->{from_date}))
                  || ((defined $params->{till_date}) && ($end_date eq $params->{till_date}));
                $week_result->{class} .= " week_$weekCounter";
                $week_result->{class} =~ s/^\s+//g;

                push @$weekResults, $week_result;

                push @$weekAndDayResults,
                  {
                    days => $dayResults,
                    week => [$week_result]
                  };
                $weekCounter++;

            }    #end week

        }    #end month

    }    #end year

    for my $weekday (@$weekdayResults) {
        $weekday->{start_date} = $start_date;
        # das Ende eines Zeitraums zaehlt nicht mehr mit, der letzte Tag soll aber dabei sein
        $weekday->{end_date}   = time::add_days_to_date($end_date, 1);
    }

    return {
        week_and_days    => $weekAndDayResults,
        weekdays         => $weekdayResults,
        weeks            => $weekResults,
        days             => $dateInfo,
        next_month       => $next_month,
        previous_month   => $previous_month,
        start_date       => $start_date,
        end_date         => $end_date,
        start_month_name => $start_month_name,
        start_month_name_long => $start_month_name_long,
        start_month      => $start_month,
        start_year       => $start_year,
        base_url         => $config->{locations}->{base_url},
        widget_render_url=> $config->{locations}->{widget_render_url},
        controllers      => $config->{controllers},
    };

}

sub render($$$) {
    my ($config, $request, $calendar) = @_;
    my $parms = $request->{params}->{checked};
    my $template_parameters = $calendar;
    $template_parameters->{base_url}         = $config->{locations}->{base_url};
    $template_parameters->{widget_render_url}= $config->{locations}->{widget_render_url};
    return template::process($config, $parms->{template}, $template_parameters);
}

sub get_calendar_weeks($$$) {
    my ($config, $start, $end) = @_;

    my ($start_year, $start_month) = map { int } time::split_date($start);
    my ($end_year,   $end_month)   = map { int } time::split_date($end);

    my $years = {};
    for my $year ($start_year .. $end_year) {
        my $months = {};
        for my $month ($start_month .. $end_month) {

            #get week arrays of days of the month
            my $weeks = getWeeksOfMonth($year, $month);
            $months->{$month} = $weeks;
        }
        $years->{$year} = $months;
    }
    return $years;
}

# Kalenderblatt eines Monats: 6 Wochen (Montag bis Sonntag) ab dem Montag der Woche des Monatsersten,
# als [ [ YYYY-MM-DD, ... ], ... ]
sub getWeeksOfMonth($$) {
    my ($year, $month) = @_;
    my $day   = time::week_start(time::array_to_date($year, $month, 1));
    my @weeks = ();
    for (1 .. 6) {
        my @days = ();
        for (1 .. 7) {
            push @days, $day;
            $day = time::add_days_to_date($day, 1);
        }
        push @weeks, \@days;
    }
    return \@weeks;
}

sub check_params($$) {
    my ($config, $params) = @_;

    #get start and stop from projects
    my $range      = project::get_date_range($config);
    my $start_date = $range->{start_date};
    my $end_date   = $range->{end_date};

    for my $name (qw(date from_date till_date)) {
        my $value = $params->{$name} // '';
        events::invalid_params("invalid $name")
          unless $value =~ /\A(?:today|tomorrow|yesterday)?\z/ || time::parse_date($value);
    }
    events::invalid_params('invalid time')
      unless ($params->{time} // '') =~ /\A(?:now|future)?\z/ || time::parse_time($params->{time});

    #switch off limiting end date by project
    my $open_end = 0;
    if ((defined $params->{'open_end'}) && ($params->{'open_end'} =~ /(\d+)/)) {
        $open_end = $1;
        $end_date = time::datetime_in_days(365);
    }

    my $month_only = $params->{month_only} || '';

    #filter for date
    my $date = time::check_date($params->{date});

    # ohne Angabe der laufende Sendetag; die Wortformen zaehlen von ihm aus
    my %offset = ('' => 0, today => 0, tomorrow => 1, yesterday => -1);
    if (exists $offset{$date}) {
        $date = time::add_days_to_date(time::get_event_date($config), $offset{$date});
    }

    $date = $start_date if ($date lt $start_date);
    $date = $end_date   if ($date gt $end_date);

    my %range;
    for my $name (qw(from_date till_date)) {
        my $value = $params->{$name} // '';
        if (($value ne '') && exists $offset{$value}) {
            $value = time::add_days_to_date(time::get_event_date($config), $offset{$value});
        }
        $value = time::parse_date($value) // '';
        $range{$name} = $value;
    }
    my ($from_date, $till_date) = @range{qw(from_date till_date)};
    events::invalid_params('from_date is after till_date') if $from_date ne '' && $till_date ne '' && $from_date gt $till_date;

    # auf den Zeitraum der Projekte begrenzen; ohne Angabe bleibt es beim Beginn
    for my $value ($from_date, $till_date) {
        $value = $start_date if ($value lt $start_date);
        $value = $end_date   if ($value gt $end_date);
    }

    my $template = eval { template::check($config, $params->{template}, 'calendar.html') };
    unless (defined $template) {
        die $@ unless ($params->{template} // '') ne '';
        events::invalid_params('invalid template');
    }

    return {
        template   => $template,
        date       => $date,
        from_date  => $from_date,
        till_date  => $till_date,
        month_only => $month_only,
        open_end   => $open_end,
        start_date => $start_date,
        end_date   => $end_date
    };
}

#do not delete last line!
1;
