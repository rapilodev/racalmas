package aggregator;

use strict;
use warnings;
use time();
no warnings 'redefine';

use events ();
use comments ();
use calendar ();
use project ();

our @EXPORT_OK = qw(get_cache configure_cache put_cache get_list check_params);

sub get_list($$) {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};

    #customize prefiltered request parameters
    # date nur ergaenzen, wenn die Anfrage den Zeitraum nicht selbst bestimmt
    my $original = $request->{params}->{original};
    if ($params->{event_id} ne '') {
        delete $original->{date};
    } elsif (!grep { ($original->{$_} // '') ne '' } qw(from_date till_date time running_at weekday last_days next_days)) {
        $original->{date} = $request->{params}->{checked}->{date};
    }
    if ($params->{event_id} ne '') {
        $request->{params}->{original}->{description} = 'html';
        $request->{params}->{original}->{template} = 'event_details.html';
    } else {
        $request->{params}->{original}->{description} = 'none';
        $request->{params}->{original}->{template} = 'event_list.html';
    }
    $request->{params}->{checked} = events::check_params($config, $request->{params}->{original});

    my $content = '';
    my $results = events::get($config, $request);
    $content = events::render($config, $request, $results);

    my $url = $config->{controllers}->{events} . '/' . $params->{from_date} . '/' . $params->{till_date};

    #count most projects
    my $used_projects = {};
    for my $result (@$results) {
        my $project = $result->{project_title} || '';
        $used_projects->{$project}++;
    }
    my @used_projects = reverse sort { $used_projects->{$a} <=> $used_projects->{$b} } (keys %$used_projects);
    my $most_used_project = $used_projects[0];

    return {
        day            => $results->[0]->{day},
        start_datetime => $results->[0]->{start_datetime},
        event_id       => $results->[0]->{event_id},
        program        => $results->[0]->{program},
        project_title  => $most_used_project,
        series_name    => $results->[0]->{series_name},
        title          => $results->[0]->{title},
        content        => $content,
        results        => $results,
        url            => $url,
    };
}

sub get_menu($$$$) {
    my ($config, $request, $date, $results) = @_;

    my $params = $request->{params}->{checked};

    #load details only on demand
    if ($params->{event_id} ne '') {
        $request->{params}->{original}->{template} = 'event_menu.html';
        $request->{params}->{original}->{event_id} = undef;
        $request->{params}->{original}->{date}     = $date;
        $request->{params}->{original}->{excerpt}  = 'none';
        $request->{params}->{original}->{description}  = 'none';
        $request->{params}->{checked} = events::check_params($config, $request->{params}->{original});
        $results = events::get($config, $request);
    } else {
        $request->{params}->{checked}->{template} = template::check($config, 'event_menu.html');
        $request->{params}->{original}->{excerpt}  = 'none';
        $request->{params}->{original}->{description}  = 'none';
    }

    #events menu
    my $output = events::render($config, $request, $results);
    return { content => $output };
}

sub get_calendar($$$) {
    my ($config, $request, $date) = @_;

    my $params = $request->{params}->{checked};

    $request->{params}->{original}->{template} = 'calendar.html';
    $request->{params}->{original}->{date} = $date if defined $date;
    $request->{params}->{checked} = calendar::check_params($config, $request->{params}->{original});
    $params = $request->{params}->{checked};

    #set query string for caching
    my $options = [];
    push @$options, 'date=' . $params->{date}           if $params->{date} ne '';
    push @$options, 'from_date=' . $params->{from_date} if $params->{from_date} ne '';
    push @$options, 'till_date=' . $params->{till_date} if $params->{till_date} ne '';
    $ENV{QUERY_STRING} = '' . join("&", @$options);

    return { content => calendar::get_cached_or_render($config, $request) };
}

sub get_newest_comments($$) {
    my ($config, $request) = @_;

    my $params = {
        template => 'comments_newest.html',
        limit    => 10,
        type     => 'list',
        show_max => 3
    };
    $request = {
        url    => $ENV{QUERY_STRING},
        params => {
            original => $params,
            checked  => comments::check_params($config, $params),
        },
        config     => $config,
        connection => $request->{connection}
    };
    return { content => comments::get_cached_or_render($config, $request) };
}

# Parameter, die nur die Programmseite kennt
sub check_navigation_params($) {
    my ($params) = @_;
    my $given = sub { return ($params->{ $_[0] } // '') ne '' };

    my @neighbours = grep { $given->($_) } qw(previous_series next_series);
    events::invalid_params('previous_series cannot be combined with next_series') if @neighbours > 1;
    for my $name (@neighbours) {
        events::invalid_params("invalid $name") unless $params->{$name} =~ /\A\d+\z/;
        for my $other (qw(event_id date from_date till_date month weekday time today)) {
            events::invalid_params("$name cannot be combined with $other") if $given->($other);
        }
    }

    return unless $given->('today');
    events::invalid_params('invalid today') unless $params->{today} =~ /\A[01]\z/;
    return unless $params->{today};
    events::invalid_params('today cannot be combined with date')
      if $given->('date') && $params->{date} ne 'today';
    for my $other (qw(from_date till_date month event_id)) {
        events::invalid_params("today cannot be combined with $other") if $given->($other);
    }
}

sub check_params($$) {
    my ($config, $params) = @_;

    # erst die Anfrage selbst pruefen, bevor unten date, from_date usw. ergaenzt werden
    my $request = events::check_params($config, $params);
    check_navigation_params($params);

    #get start and stop from projects
    my $range      = project::get_date_range($config);
    my $start_date = $range->{start_date};
    my $end_date   = $range->{end_date};

    # ohne Angabe und bei "today" der laufende Sendetag: vor day_starting_hour ist es noch der Vortag;
    # "tomorrow" und "yesterday" zählen von ihm aus
    my $today = time::get_event_date($config);
    # events::check_params hat die Werte oben geprüft; leer = nicht angegeben
    my $read_date = sub { return time::parse_date(time::resolve_day($_[0] // '', $today)) // '' };
    my $date = $read_date->($params->{date}) || $today;

    $date = $start_date if $date lt $start_date;
    $date = $end_date   if $date gt $end_date;

    if ((defined $params->{today}) && ($params->{today} eq '1')) { # TODO: date=today, month=current
        $date = $today;
        $params->{date} = $date;
    }

    # Monat als Zeitraum (events::check_params hat ihn umgerechnet)
    if (($params->{month} // '') ne '') {
        ($params->{from_date}, $params->{till_date}) = @{$request}{qw(from_date till_date)};
        delete $params->{month};
    }

    my $from_date = $read_date->($params->{from_date});
    my $till_date = $read_date->($params->{till_date});

    my $previous_series = $params->{previous_series} || '';
    if (($previous_series) && ($previous_series =~ /(\d+)/)) {
        $params->{event_id} = events::get_previous_event_of_series(
            undef, $config,
            {
                event_id          => $1,
                exclude_projects  => 1,
                exclude_locations => 1,
            }
        ) // $1;
    }

    my $next_series = $params->{next_series} || '';
    if (($next_series) && ($next_series =~ /(\d+)/)) {
        $params->{event_id} = events::get_next_event_of_series(
            undef, $config,
            {
                event_id          => $1,
                exclude_projects  => 1,
                exclude_locations => 1,
            }
        ) // $1;
    }

    my $event_id = $params->{event_id} || '';
    unless ($event_id eq '') {
        if ($event_id =~ /(\d+)/) {
            $event_id = $1;
        } else {
            log::error($config, "invalid event_id");
        }
    }

    #set query string for caching
    if ((!exists $ENV{QUERY_STRING}) || ($ENV{QUERY_STRING} eq '')) {
        my $options = [];
        push @$options, 'date=' . $date           if $date ne '';
        push @$options, 'from_date=' . $from_date if $from_date ne '';
        push @$options, 'till_date=' . $till_date if $till_date ne '';
        push @$options, 'event_id=' . $event_id   if $event_id ne '';
        $ENV{QUERY_STRING} = '' . join("&", @$options);
    }

    return {
        date      => $date,
        from_date => $from_date,
        till_date => $till_date,
        event_id  => $event_id,
        ro    => $params->{ro}//'' ? 1 : 0
    };
}

#do not delete last line!
1;
