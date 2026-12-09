package calendar_table;

use strict;
use warnings;
no warnings 'redefine';

use Data::Dumper;
use Date::Calc();
use events();
use series();

sub getCalendar {
    my ($config, $params, $language) = @_;

    my $from_date = getFromDate($config, $params);
    my $till_date = getTillDate($config, $params);
    my $range     = $params->{range};

    my $previous = '';
    my $next     = '';
    if ($range eq 'month') {
        $previous =
            time::get_datetime($from_date, $config->{date}->{time_zone})
            ->subtract(months => 1)->set_day(1)->date();
        $next = time::get_datetime($from_date, $config->{date}->{time_zone})
            ->add(months => 1)->set_day(1)->date();
    } else {
        $previous = time::get_datetime($from_date, $config->{date}->{time_zone})
            ->subtract(days => $range)->date();
        $next =
            time::get_datetime($from_date, $config->{date}->{time_zone})
            ->add(days => $range)->date();
    }
    my ($year, $month, $day) = split(/\-/, $from_date);
    my $monthName = time::getMonthNamesShort($language)->[ $month - 1 ] || '';

    return {
        from_date     => $from_date,
        till_date     => $till_date,
        next_date     => $next,
        previous_date => $previous,
        month         => $monthName,
        year          => $year
    };

}

sub getFromDate {
    my ($config, $params) = @_;

    if ($params->{from_date} ne '') {
        return $params->{from_date};
    }
    my $date = $params->{date};
    if ($date eq '') {
        $date =
            DateTime->now(time_zone => $config->{date}->{time_zone})->date();
    }

    if ($params->{range} eq '28') {

        #get start of 4 week period
        $date = time::get_datetime($date, $config->{date}->{time_zone})
            ->truncate(to => 'week')->ymd();
    }
    if ($params->{range} eq 'month') {

        #get first day of month
        return time::get_datetime($date, $config->{date}->{time_zone})
            ->set_day(1)->date();
    }

    #get date
    return time::get_datetime($date, $config->{date}->{time_zone})->date();
}

sub getTillDate {
    my ($config, $params) = @_;

    if ($params->{till_date} ne '') {
        return $params->{till_date};
    }
    my $date = $params->{date} || '';
    if ($date eq '') {
        $date =
            DateTime->now(time_zone => $config->{date}->{time_zone})->date();
    }
    if ($params->{range} eq '28') {
        $date = time::get_datetime($date, $config->{date}->{time_zone})
            ->truncate(to => 'week')->ymd();
    }
    if ($params->{range} eq 'month') {

        #get last day of month
        return time::get_datetime($date, $config->{date}->{time_zone})
            ->set_day(1)->add(months => 1)->subtract(days => 1)->date();
    }

    #add range to date
    return time::get_datetime($date, $config->{date}->{time_zone})
        ->add(days => $params->{range})->date();
}

sub getTime {
    my ($time) = @_;
    if ($time =~ /^(\d\d)\:(\d\d)/) {
        return ($1, $2);
    }
    return (-1, -1);
}

sub getSeries {
    my ($config, $permissions, $params, $cal_options) = @_;

    my $project_id = $params->{project_id};
    my $studio_id  = $params->{studio_id};

    my $series = series::get(
        $config,
        {
            project_id => $project_id,
            studio_id  => $studio_id
        }
   );

    my $out = '';
    if (($params->{studio_id} ne '') && ($params->{studio_id} ne '-1')) {
        $out .= q{<div id="event_no_series" style="display:none">};
        $out .= get_assign_events_to_series_form($series, $params)
            if ((defined $permissions->{assign_series_events})
            && ($permissions->{assign_series_events} eq '1'));
        $out .= get_create_series_form($params)
            if ((defined $permissions->{create_series})
            && ($permissions->{create_series} eq '1'));
        $out .= q{</div>};
    }

    $out .= q{
        <div id="no_studio_selected" style="display:none">
            } . $params->{loc}->{label_no_studio_selected} . q{
        </div>
    };
    return $out;
}

sub getJavascript {
    my ($config, $permissions, $params, $cal_options) = @_;

    my $startOfDay = ($cal_options->{min_hour} // 0) % 24;

    my $out = q{
        <script>
            var region='} . $params->{loc}->{region} . q{';
            var startOfDay=} . $startOfDay . q{;
            var label_events='} . $params->{loc}->{label_events} . q{';
            var label_schedule='} . $params->{loc}->{label_schedule} . q{';
            var label_worktime='} . $params->{loc}->{label_worktime} . q{';
            var label_playout='} . $params->{loc}->{label_playout} . q{';
            var label_pin='} . $params->{loc}->{label_pin} . q{';
        </script>
    };
    return $out;
}

sub get_event {
    my ($params, $event, $ypos, $yoffset, $yzoom) = @_;

    $event->{project_id} = '-1' unless defined $event->{project_id};
    $event->{studio_id}  = '-1' unless defined $event->{studio_id};
    $event->{series_id}  = '-1' unless defined $event->{series_id};
    $event->{event_id}   = '-1' unless defined $event->{event_id};

    my $id =
          'event_'
        . $event->{project_id} . '_'
        . $event->{studio_id} . '_'
        . $event->{series_id} . '_'
        . $event->{event_id};
    $id = 'grid_'
        . $event->{project_id} . '_'
        . $event->{studio_id} . '_'
        . $event->{series_id}
        if defined $event->{grid};
    $id = 'work_'
        . $event->{project_id} . '_'
        . $event->{studio_id} . '_'
        . $event->{schedule_id}
        if defined $event->{work};
    $id = 'play_' . $event->{project_id} . '_' . $event->{studio_id}
        if defined $event->{play};

    my @class     = ($event->{class} || ());
    my $showIcons = 0;
    if (grep m/(event|schedule)/, @class) {
        push @class, 'creole' if (grep /event/, @class) && $event->{content_format} ne 'markdown';
        push @class, 'scheduled' if defined $event->{scheduled};
        push @class,  'no_series' if (grep 'event', @class) && $event->{series_id} eq '-1';
        push @class,  "error x$event->{error}" if defined $event->{error};

        for my $filter(
            'rerun', 'archived',           'playout', 'published',
            'live',  'disable_event_sync', 'draft'
        ) {
            push @class,  $filter if defined $event->{$filter} && $event->{$filter} eq '1';
        }
        push @class, 'preproduced'
            unless defined $event->{'live'} && $event->{'live'} eq '1';
        push @class, 'no_playout'
            unless defined $event->{'playout'} && $event->{'playout'} eq '1';
        push @class, 'no_rerun'
            unless defined $event->{'rerun'} && $event->{'rerun'} eq '1';
        $showIcons = 1;
    }

    my $ystart = $event->{ystart} - $yoffset;
    my $yend   = $event->{yend} - $yoffset;

    $ystart = int($ystart * $yzoom);
    $yend   = int($yend * $yzoom);
    my $height = $yend - $ystart + 1;

    $height = ($ypos > 0) ? qq{height:$height} . 'px;' : '';
    my $content = '<div class="header">' . ($event->{content} // '') .'</div>';

    if (grep /schedule/, @class) {
        my $frequency = getFrequency($event);
        $content .= "<br>($frequency)" if defined $frequency;
    }

    my @attr = '';
    if (grep /play/, @class) {
        push  @attr, ' rms="' . $event->{rms_image} . '"' if defined $event->{rms_image};
        push  @attr, ' start="' . $event->{start} . '"' if defined $event->{start};
    }

    $content .= '<br>uploading <progress max="10" ></progress> ' if defined $event->{upload};
    #$content .= q{<div class="scrollable">};
    #$content .= q{<div class="excerpt">} . $event->{excerpt} . q{</div>}
    #    if defined $event->{excerpt};
    #$content .= q{<div class="excerpt">} . $event->{html_topic} . q{</div>}
    #    if defined $event->{topic};
    #$content .= q{</div>};

    if ($showIcons) {
        my $attr = { map {$_ => undef} @class };
        my $file =
            $event->{file}
            ? 'playout: ' . $event->{file} =~ s/\'/\&apos;/gr
            : 'playout';
        my $playoutClass    = qq{<sprite-icon name="play"></sprite-icon>};
        my $processingClass = qq{<sprite-icon name="processing"></sprite-icon>};
        my $preparedClass   = qq{<sprite-icon name="prepare"></sprite-icon>};
        my @icons           = ();
        if (exists $attr->{event}) {
            my $playout = '';
            if (exists $attr->{upload_status}) {
                $playout = $processingClass if length $attr->{upload_status};
                $playout = $preparedClass   if $attr->{upload_status} eq 'uploaded';
            }
            $playout = $playoutClass if exists $attr->{playout};
            push @icons, qq{<span class="header">$event->{series_name}</span>};
            push  @icons, '<sprite-icon name="mic" title="live"></sprite-icon>'
                if exists($attr->{live}) && exists($attr->{no_rerun});
            push  @icons, '<sprite-icon name="mic-off" title="preproduced"></sprite-icon>'
                if exists($attr->{preproduced}) && exists($attr->{no_rerun});
            push  @icons, '<sprite-icon name="replay" title="rerun"></sprite-icon>'
                if exists $attr->{rerun};
            push  @icons, qq{<sprite-icon name="play" title="$file" onmouseenter="console.log('$file');"></sprite-icon>}
                if $playout;
            push  @icons, '<sprite-icon name="archive" title="archived"></sprite-icon>'
                if exists $attr->{archived};
            push @icons, qq{<img class="icon" src="$event->{series_icon_url}">};
        }
        my $icons = join '', @icons;
        $content = qq{
            <div class="icons">$icons</div>
            <div class="text" style="$height">$content</div>
        };
    }

    my $time = (grep m/time/, @class) ? qq{ time="$event->{time}"} : '';
    my $date = (grep m/date/, @class) ? qq{ date="$event->{date}"} : '';

    return sprintf(
        q{<div class="%s" id="%s" style="%s top:%spx;"%s%s %s>%s</div>},
        join(" ",@class), $id, $height, $ystart, $time, $date, join("", @attr), $content
    );
}

sub getSeriesEvents {
    my ($config, $request, $options, $params) = @_;
    #get events by series id
    if (defined $request->{params}->{checked}->{series_id}) {
        my $events = series::get_events($request->{config}, $options);
        return $events;
    }

    #get events(directly from database to get the ones, not assigned, yet)
    delete $options->{studio_id};
    delete $options->{project_id};
    $options->{recordings} = 1;

    my $request2 = {
        params => {
            checked => events::check_params($config, $options)
        },
        config      => $request->{config},
        permissions => $request->{permissions}
    };
    $request2->{params}->{checked}->{published} = 'all';
    $request2->{params}->{checked}->{phase} = 'all';
    $request2->{params}->{checked}->{draft}     = '1' if $params->{list} == 1;

    my $events = events::get($config, $request2);
    series::add_series_ids_to_events($request->{config}, $events);

    my $studios = studios::get(
        $request->{config},
        {
            project_id => $options->{project_id}
        }
    );
    my $studio_id_by_location = {};
    for my $studio(@$studios) {
        $studio_id_by_location->{ $studio->{location} } = $studio->{id};
    }

    for my $event(@$events) {
        $event->{project_id} = $options->{project_id}
            unless defined $event->{project_id};
        $event->{studio_id} = $studio_id_by_location->{ $event->{location} }
            unless defined $event->{studio_id};
    }
    return $events;
}

return 1;
