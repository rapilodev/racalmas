package events;

use strict;
use warnings;
no warnings 'redefine';

use Data::Dumper;
$Data::Dumper::Sortkeys=1;
use Session::Token();
use Encode();
use Storable 'dclone';
use DBI();
use template();
use config();
use time();
use db();

use markup();
use log();
use project();
use studios();
use event_fields();

our @EXPORT_OK = qw(
  init
  get_cached_or_render
  get
  modify_results
  get_query
  render
  get_running_event_id
  delete
  check_params
  configure_cache
  get_duration_min
  calc_dates
  get_keys
  add_recordings
);

sub init {
}

sub get_cached_or_render($$) {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    my $results = events::get($config, $request);
    return events::render($config, $request, $results);
}

# IDs der vorherigen und naechsten oeffentlichen Sendung (fuer die Navigation der Sendungsseite)
sub get_prev_event_id($$$) {
    my ($dbh, $config, $event) = @_;
    return get_neighbour_id($dbh, $config, 'start < ?', $event->{start}, 'start desc');
}

sub get_next_event_id($$$) {
    my ($dbh, $config, $event) = @_;
    return get_neighbour_id($dbh, $config, 'start >= ?', $event->{end}, 'start');
}

# IDs der vorherigen und naechsten oeffentlichen Sendung derselben Sendereihe
sub add_series_neighbours($$$) {
    my ($dbh, $config, $event) = @_;
    my $options = { event_id => $event->{event_id}, exclude_projects => 1, exclude_locations => 1 };
    $event->{prev_series_event_id} = get_previous_event_of_series($dbh, $config, $options);
    $event->{next_series_event_id} = get_next_event_of_series($dbh, $config, $options);
}

sub get_neighbour_id($$$$$) {
    my ($dbh, $config, $condition, $datetime, $order) = @_;

    my $conditions  = [ $condition, 'published = 1', 'draft = 0' ];
    my $bind_values = [ $datetime ];
    setDefaultEventConditions($config, $conditions, $bind_values, { exclude_projects => 1, exclude_locations => 1 });
    $conditions = join(' and ', @$conditions);

    my $events = db::get($dbh, qq{
        select   id
        from     calcms_events
        where    $conditions
        order by $order
        limit    1
    }, $bind_values);
    return @$events ? $events->[0]->{id} : undef;
}

sub setDefaultEventConditions ($$$$);

sub get($$) {
    my ($config, $request) = @_;
    my $dbh = db::connect($config, $request);
    (my $query, my $bind_values) = events::get_query($dbh, $config, $request);
    my $results = db::get($dbh, $$query, $bind_values);
    $results = events::add_recordings($dbh, $config, $request, $results) if $request->{params}->{checked}->{all_recordings};
    # Felder, die das Studio ausgeblendet hat, erscheinen nicht im Programm
    local $request->{hidden_by_event} = event_fields::strip_events($dbh, $results);
    $results = events::modify_results($dbh, $config, $request, $results);

    # get prev and next event
    if (@$results==1
        and !$request->{params}->{checked}->{stop_nav}
        and  my $event_id = $request->{params}->{original}->{event_id}
    ){
        my $event = $results->[0];
        $event->{prev_event_id} = get_prev_event_id($dbh, $config, $event);
        $event->{next_event_id} = get_next_event_id($dbh, $config, $event);
        add_series_neighbours($dbh, $config, $event) if $event->{series_name};
    }

    return $results;
}

# Adressen des Sendereihen-Bilds (series_thumb_url, series_icon_url, series_image_url) zu series_image
sub add_series_image_urls($$) {
    my ($config, $entry) = @_;
    my $image = $entry->{series_image};
    return unless defined $image;
    my $conf      = $config->{locations};
    my $basic_url = ($conf->{local_media_url} // '') . '/images/';
    $entry->{series_thumb_url} = ($conf->{thumbs_url} // $basic_url) . $image;
    $entry->{series_icon_url}  = ($conf->{icons_url}  // $basic_url) . $image;
    $entry->{series_image_url} = ($conf->{images_url} // $basic_url) . $image;
}

sub modify_results ($$$$) {
    my ($dbh, $config, $request, $results) = @_;
    my $params = $request->{params}->{checked};
    my $projects         = {};
    my $studios          = {};
    # je Anfrage nur einmal abfragen ($config wird je Anfrage neu gelesen)
    my $running_event_id = @$results ? ($config->{request_cache}->{running_event_id} //= events::get_running_event_id(
        $dbh, $config,
        {   exclude_projects  => $params->{exclude_projects},
            # wer nach einem Ort fragt, bekommt auch einen sonst ausgeschlossenen
            exclude_locations => ($params->{location} // '') eq '' ? $params->{exclude_locations} : 0,
        })) : 0;
    if (@$results) {
        $results->[0]->{__first__} = 1;
        $results->[-1]->{__last__} = 1;
    }

    my $previous_result = { start_date => '' };
    my $hidden_by_event = $request->{hidden_by_event} // {};
    my $counter = 1;
    my $is_ics = $params->{template} =~ /\.ics$/;
    my $is_atom = $params->{template} =~ /\.atom\.xml/;
    my $is_rss_xml = $params->{template} =~ /\.rss\.xml/;
    my $time_zone = $config->{date}->{time_zone};

    for my $result (@$results) {
        if (defined $params->{template}) {
            if ($is_ics) {
                markup::plain_to_ical($result, qw(content title user_title excerpt user_excerpt series_name));
                # Zeitstempel in UTC
                for my $field (qw(modified_at created_at)) {
                    my $utc = ($result->{$field} // '') =~ /[1-9]/
                        ? time::datetime_to_utc_datetime($result->{$field}, $time_zone) : undef;
                    ($result->{$field . '_ical'} = $utc // $result->{modified_at_ical} // '') =~ s/[:-]//g;
                }
                $result->{created_at} = time::datetime_to_rfc5545($result->{created_at});
                $result->{modified_at} = time::datetime_to_rfc5545($result->{modified_at});

            } elsif ($is_atom) {
                $result->{excerpt} ||= "lass dich ueberraschen";
                $result->{created_at} = time::datetime_to_utc_datetime($result->{created_at}, $time_zone);
                $result->{modified_at} = time::datetime_to_utc_datetime($result->{modified_at}, $time_zone);
            } elsif ($is_rss_xml) {
                $result->{excerpt} ||= "lass dich ueberraschen";
                $result->{modified_at} = time::datetime_to_rfc822($result->{modified_at});
                $result->{created_at} =
                  $result->{created_at} =~ /[1-9]/
                  ? time::datetime_to_rfc822($result->{created_at})
                  : $result->{modified_at};
            }
        }
        $result->{series_name} ||= '';
        $result->{series_name} = '' if $result->{series_name} eq '_single_';
        $result->{rerun} //= '';
        $result->{title} ||= '';
        if ($result->{title} =~ /\#([1-9]\d*)([a-z])?\s*$/) {
            $result->{episode} //= $1;
            $result->{rerun} = $2 || '' unless $result->{rerun} =~ /\d/;
            $result->{title} =~ s/\#\d+[a-z]?\s*$//;
            $result->{title} =~ s/\s+$//;
        }
        $result->{episode} = undef
            if ($hidden_by_event->{ $result->{event_id} // $result->{id} // '' } // {})->{episode};
        $result->{rerun} = '' if ($result->{rerun} eq '0');

        if (defined $result->{recurrence_count} && $result->{recurrence_count} > 0) {
            $result->{recurrence_count_alpha} = markup::base26($result->{recurrence_count} + 1);
            $result->{recurrence_id} = $result->{recurrence};
        } else {
            $result->{recurrence_count_alpha} = '';
            $result->{recurrence_count}       = '';
        }

        # set title keys
        my $keys = get_keys($result);
        @{$result}{keys %$keys} = values %$keys;
        $result = calc_dates($config, $result, $params);
        add_first_last_of_day($result, $previous_result);
        get_listen_key($config, $result) unless $params->{set_no_listen_keys};

        $result->{event_uri} = join('-', grep { $_ ne '' } $result->{program} // '', $result->{series_name} // '', $result->{title} // '');
        $result->{event_uri} =~ s/\#/Nr./g;
        $result->{event_uri} =~ s/\&/und/g;
        $result->{event_uri} =~ s/\//\%2f/g;
        $result->{event_uri} =~ s/[?]//g;

        $result->{rds_title} = $result->{event_uri};
        $result->{rds_title} =~ s/[^a-zA-Z0-9\-]/\_/gi;
        $result->{rds_title} =~ s/\_{2,99}/\_/gi;
        $result->{rds_title} = substr($result->{rds_title}, 0, 63);

        #$result->{event_id}=$result->{id};

        $result->{base_url}         = $request->{base_url};
        $result->{base_domain}      = $config->{locations}->{base_domain};
        $result->{static_files_url} = $config->{locations}->{static_files_url};
        $result->{source_base_url}  = $config->{locations}->{source_base_url};
        $result->{local_base_url}   = $config->{locations}->{local_base_url};
        $result->{widget_render_url}= $config->{locations}->{widget_render_url};

        $result->{is_running} = 1 if $running_event_id
            && $result->{event_id}
            && $running_event_id eq $result->{event_id};

        if (defined $result->{comment_count}){
            $result->{one_comment} = 1 if $result->{comment_count} == 1;
            $result->{no_comment}  = 1 if $result->{comment_count} == 0;
        }

        {
            my $url   = $config->{locations}->{local_media_url} // '';
            my $conf  = $config->{locations};
            my $basic_url = "$url/images/";

            if (defined $result->{image}) {
                my $image = $result->{image};
                $result->{thumb_url} = ($conf->{thumbs_url} // $basic_url) . $image;
                $result->{icon_url}  = ($conf->{icons_url}  // $basic_url) . $image;
                $result->{image_url} = ($conf->{images_url} // $basic_url) . $image;
            }

            add_series_image_urls($config, $result);
        }

        $result->{location_css} = $result->{location} || '';
        $result->{location_css} = lc($result->{location_css});
        $result->{location_css} =~ s/\.//g;
        $result->{location_css} =~ s/\s//g;
        $result->{ 'location_label_' . $result->{location_css} } = 1;

        # add project by name
        my $project_name = $result->{project};
        if (defined $project_name) {
            unless (defined $projects->{$project_name}) {
                my $results = project::get_cached($config, { name => $project_name });
                $projects->{$project_name} = $results->[0] || {};
            }
            my $project = $projects->{$project_name};
            for my $key (keys %$project) {
                $result->{ 'project_' . $key } = $project->{$key};
            }
        } else {
            printf STDERR "events::get - unknown project for event %s\n", $result->{id} // "undef";
        }

        #if project_id is set add columns from project (cached)
        my $project_id = $result->{project_id};
        if (defined $project_id) {
            unless (defined $projects->{$project_id}) {
                my $results = project::get_cached($config, { project_id => $project_id });
                $projects->{$project_id} = $results->[0] || {};
            }
            my $project = $projects->{$project_id};
            for my $key (keys %$project) {
                $result->{ 'project_' . $key } = $project->{$key};
            }
        }

        #if studio_id is set add columns from studio (cached)
        my $studio_id = $result->{studio_id};
        if (defined $studio_id) {
            unless (defined $studios->{$studio_id}) {
                my $results = studios::get($config, { studio_id => $studio_id });
                $studios->{$studio_id} = $results->[0] || {};
            }
            my $studio = $studios->{$studio_id};
            for my $key (keys %$studio) {
                $result->{ 'studio_' . $key } = $studio->{$key};
            }
        }

        for my $name (keys %{ $config->{mapping}->{events} }) {
            if (defined $result->{$name} && defined $config->{mapping}->{events}->{$name}) {
                my $val = $config->{mapping}->{events}->{$name}->{$result->{$name}};
                $result->{ $name . '_mapped' } = $val if $val;
            }
        }
        markup::plain_to_ical($result, qw(full_title location_mapped project_title)) if $is_ics;
        $previous_result = $result;

        $result->{ 'counter_' . $counter } = 1;
        $counter++;

        if (($params->{excerpt}//'') eq 'summary') {
            for my $field (qw(excerpt user_excerpt)) {
                $result->{$field} = substr($result->{$field}, 0, 250) . '...'
                    if length $result->{$field} > 250;
            }
        }

        if (($params->{description}//'') eq 'html') {
            for my $field (qw(content topic)) {
                $result->{"html_$field"} = events::format($result, $field) if defined $result->{$field};
            }
        }

        #detect if images are in content or topic field
        my $image_in_text = 0;
        $image_in_text = 1
          if (defined $result->{content})
          && ($result->{content} =~ /<img /);
        $image_in_text = 1
          if (defined $result->{topic})
          && ($result->{topic} =~ /<img /);
        $result->{no_image_in_text} = 1 if $image_in_text == 0;

        if (defined $params->{template} && (
                $params->{template} =~ /event_perl\.txt$/
             or $params->{template} =~ /event_file_export\.txt$/)
        ) {
            $result->{$_} =~ s/\|/\\\|/g for (grep {defined $result->{$_}} keys %$result);
        }

    }    # end for results
    add_recurrence_dates($config, $results);
    return $results;
}

sub format {
    my ($event, $field) = @_;
    if (($event->{content_format}//'') eq 'markdown'){
        $event->{$field} =  markup::markdown_to_html($event->{$field});
    } else {
        $event->{$field} = markup::fix_line_ends($event->{$field});
        $event->{$field} = markup::creole_to_html($event->{$field});
    }
    return $event->{$field};
}

sub add_recurrence_dates {
    my ($config, $results) = @_;

    # get unique list of recurrence ids from results
    my $recurrence_dates = {};
    for my $result (@$results) {
        next unless defined $result->{recurrence};
        next if $result->{recurrence} == 0;
        $recurrence_dates->{ $result->{recurrence} } = 0;
    }

    my @event_ids = keys %$recurrence_dates;
    return if @event_ids == 0;

    # query start date of recurrences
    my $conditions  = [];
    my $bind_values = [];
    for my $id (@event_ids) {
        push @$conditions,  '?';
        push @$bind_values, $id;
    }
    $conditions = join(',', @$conditions);

    my $query = qq{
        select id event_id, start
        from   calcms_events
        where  id in ($conditions)
    };
    my $dbh = db::connect($config);
    my $events = db::get($dbh, $query, $bind_values);

    # store start dates by recurrence id
    for my $event (@$events) {
        $recurrence_dates->{ $event->{event_id} } = $event->{start};
    }

    # set start dates to results
    my $language = $config->{date}->{language} || 'en';
    for my $result (@$results) {
        next unless defined $result->{recurrence};
        next if $result->{recurrence} == 0;
        my $rdate = $recurrence_dates->{ $result->{recurrence} };
        my $time_zone = $config->{date}->{time_zone};
        my $locale = time::get_locale($config->{date}->{language} || 'en');
        $result->{time_zone} = $time_zone;
        if ($rdate) {
            my $dt = time::format_datetime_parts($rdate, $time_zone, $locale);
            $result->{recurrence_date} = $dt->{datetime};
            $result->{recurrence_date_name} = $dt->{date_name};
            $result->{recurrence_date_long} = time::date_long($rdate, $config->{date}->{language});
            $result->{recurrence_time_name} = $dt->{time_hm};
            $result->{recurrence_weekday_name} = $dt->{weekday_long};
            $result->{recurrence_weekday_short_name} = $dt->{weekday_short};
        }
    }
}

sub calc_dates {
    my ($config, $result, $params) = @_;

    $params ||= {};
    my $time_zone = $config->{date}->{time_zone};
    my $locale = time::get_locale($config->{date}->{language} || 'en');
    $result->{time_zone} = $time_zone;
    my $start = time::format_datetime_parts($result->{start}, $time_zone, $locale);
    $result->{start_datetime} = $start->{datetime};
    $result->{start_epoch} = $start->{epoch};
    $result->{start_datetime_utc} = $start->{rfc3339};
    $result->{dtstart} = $start->{iso8601_basic};

    my $end = time::format_datetime_parts($result->{end}, $time_zone, $locale);
    $result->{end_datetime} = $end->{datetime};
    $result->{end_epoch} = $end->{epoch};
    $result->{end_datetime_utc} = $end->{rfc3339};
    $result->{dtend} = $end->{iso8601_basic};

    $result->{start_year} = $start->{year};
    $result->{start_month} = $start->{month};
    $result->{start_day} = $start->{day};
    $result->{start_hour} = $start->{hour};
    $result->{start_minute} = $start->{minute};
    $result->{start_second} = $start->{second};

    $result->{day} = time::program_date($result->{start}, 6);

    $result->{start_date} = $start->{date};
    $result->{start_date_name} = $start->{date_name};
    $result->{start_date_long} = time::date_long($result->{start}, $config->{date}->{language});
    $result->{start_time} = $start->{'time'};
    $result->{start_time_name} = $start->{'time_hm'};

    $result->{end_date} = $end->{date};
    $result->{end_date_name} = $end->{date_name};
    $result->{end_time} = $end->{'time'};
    $result->{end_time_name} = $end->{'time_hm'};

    $result->{weekday} = $start->{dow_iso};
    $result->{weekday_name} = $start->{weekday_long};
    $result->{weekday_short_name} = $start->{weekday_short};
    return $result;
}

sub add_first_last_of_day($$){
    my ($entry, $prev) = @_;
    if ($entry->{start_date} && ($entry->{start_date} ne ($prev->{start_date}//''))) {
        $entry->{is_first_of_day} = 1;
        $prev->{is_last_of_day} = 1 if defined $prev->{start_date};
    }
}

sub get_listen_key($$){
    my ($config, $event) =@_;

    my $time_zone = $config->{date}->{time_zone};
    my $over_since = time() - time::datetime_to_epoch($event->{start_datetime}, $time_zone);

    return if $over_since < 0;
    return if $over_since > 7*24*60*60;

    my $archive_dir = $config->{locations}->{local_archive_dir};
    my $archive_url = $config->{locations}->{listen_url};
    return $event->{listen_url} = $archive_url . '/' . $event->{listen_key} if
        defined $event->{listen_key} && -l $archive_dir .'/'. $event->{listen_key};
    set_listen_key($config, $event) unless $event->{listen_key};
}

sub set_listen_key{
    my ($config, $event) =@_;
    my $archive_dir = $config->{locations}->{local_archive_dir};
    my $archive_url = $config->{locations}->{listen_url};
    my $datetime = $event->{start_datetime};
    if (defined(my $stamp = time::datetime_to_file_stamp($datetime))) {
        ($datetime = $stamp) =~ s/ /\\ /;    # Leerzeichen fuer glob schuetzen
    } else {
        print STDERR "update_recording_link: no valid datetime found $datetime\n";
        return;
    }
    my @files = glob($archive_dir . '/' . $datetime . '*.mp3');
    return if @files <= 0;

    my $key = Session::Token->new->get . ".mp3";

    my $audio_file = Encode::decode("UTF-8", $files[0]);
    my $link = $archive_dir . '/' . $key;
    symlink $audio_file, $link or die "cannot create $link, $!";
    $event->{listen_url} = $archive_url . '/' . $key;
    $event->{listen_key} = $key;

    return undef unless defined $event->{event_id};
    return undef unless defined $event->{listen_key};
    my $bindValues = [ $event->{listen_key}, $event->{event_id} ];

    my $query = qq{
        update calcms_events
        set listen_key=?
        where id=?;
    };
    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    my $recordings = db::put($dbh, $query, $bindValues);
}

sub set_upload_status($$){
    my ($config, $event) = @_;

    for ('event_id', 'upload_status') {
        ParamError->throw(error => "missing $_") unless defined $event->{$_}
    };

    my $bindValues = [ $event->{upload_status}, $event->{event_id}, $event->{upload_status} ];

    my $query = qq{
        update calcms_events
        set upload_status=?
        where id=? and not(upload_status <=> ?);
    };
    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    my $recordings = db::put($dbh, $query, $bindValues);
}

sub add_recordings($$$$) {
    my ($dbh, $config, $request, $events) = @_;

    return $events unless defined $events;

    my $eventsById = { map { $_->{event_id} => $_ } @$events };
    my $qms        = join ', ', map { '?' } @$events;
    my $bindValues = [map {$_->{event_id}} @$events];

    my $query = qq{
        select  *
        from    calcms_audio_recordings
        where   event_id in ($qms)
        order by created_at;
    };

    $dbh = db::connect($config) unless defined $dbh;
    my $recordings = db::get($dbh, $query, $bindValues);
    push @{ $eventsById->{$_->{event_id}}->{recordings} }, $_ for @$recordings;

    return $events;
}

sub getDateQueryConditions ($$$) {
    my ($config, $params, $bind_values) = @_;

    # conditions by date
    my $date_conds = [];
    my $date_range_include = $params->{date_range_include};
    my $day_starting_hour  = $config->{date}->{day_starting_hour};

    my $date = ($params->{date} ne '') ? time::date_cond($params->{date}) : '';
    # zur heutigen Liste gehoert auch die Sendung, die vor day_starting_hour begann und noch laeuft
    my $running = '(start <= now() and end > now())';
    if ($date eq 'today') {
        push @$date_conds,  " (start_date = ? or $running) ";
        push @$bind_values, time::get_event_date($config);
        return $date_conds;
    }

    # given date
    my $start = time::day_start_plus_hours($date, $day_starting_hour);
    if ($start ne '') {
        my $end  = time::add_hours_to_datetime($start, 24);
        my $cond = ($date_range_include eq '1' ? 'end > ?' : 'start >= ?') . ' and start < ?';
        # der heutige Tag mit seinem Datum angefragt: dieselbe Liste wie bei "today"
        $cond = "($cond) or $running" if $date eq time::get_event_date($config);
        push @$date_conds,  " ($cond) ";
        push @$bind_values, $start, $end;
        return $date_conds;
    }

    if ($params->{phase} eq 'ongoing') {
        # direkt vergleichen (start/end und now() in der Zeitzone der Verbindung), damit der Index auf end greift
        push @$date_conds, ' (end > now() and start <= now()) ';
        return $date_conds;
    }

    my $from_date = ($params->{from_date} ne '') ? time::date_cond($params->{from_date}) : '';
    my $from_time = ($params->{from_time} ne '') ? time::time_cond($params->{from_time}) : '';
    if ($from_date ne '' && $from_time ne '') {
        if ((my $datetime = time::datetime_cond($from_date . 'T' . $from_time)) ne '') {
            if ($date_range_include eq '1') {
                push @$date_conds,  ' end > ? ';
                push @$bind_values, $datetime;
                $from_date = '';
            } else {
                push @$date_conds,  ' start >= ? ';
                push @$bind_values, $datetime;
                $from_date = '';
            }
        }
    }

    # after start of daily broadcast
    if ($from_date ne '' && $from_time eq '') {
        my $start = time::day_start_plus_hours($from_date, $day_starting_hour);
        if ($date_range_include eq '1') {
            ## end is after start
            push @$date_conds,  ' (end >= ?)';
            push @$bind_values, $start;
        } else {
            push @$date_conds,  ' (start >= ?) ';
            push @$bind_values, $start;
        }
    }

    my $till_date = ($params->{till_date} ne '') ? time::date_cond($params->{till_date}) : '';
    my $till_time = ($params->{till_time} ne '') ? time::time_cond($params->{till_time}) : '';
    #till_date and till_time is defined
    if ($till_date ne '' && $till_time ne '') {
        if ((my $datetime = time::datetime_cond($till_date . 'T' . $till_time)) ne '') {
            push @$date_conds,  ' start < ? ';
            push @$bind_values, $datetime;
            $till_date = '';
        }
    }

    # before end of daily broadcast
    if ($till_date ne '' && $till_time eq '') {
        my $end = time::day_start_plus_hours($till_date, $day_starting_hour);
        if ($date_range_include eq '1') {
            ## start is before end
            push @$date_conds,  ' (start <= ?)';
            push @$bind_values, $end;
        } else {
            push @$date_conds,  ' (end <= ?) ';
            push @$bind_values, $end;
        }
    }

    if ($params->{weekday} ne '') {
        my $weekday = int($params->{weekday});
        $weekday += 1;
        $weekday -= 7 if $weekday > 7;
        # Wochentag des Sendetags: vor day_starting_hour zaehlt der Vortag
        my $offset = int($day_starting_hour // 0);
        push @$date_conds,  qq{ (dayofweek(date_sub(start, interval $offset hour))= ?) };
        push @$bind_values, $weekday;
    }

    if ($params->{last_days}) {
        my $d = int $params->{last_days};
        push @$date_conds,  qq{ (end between date_sub(now(),INTERVAL $d DAY) and now()) };
    } elsif ($params->{next_days}) {
        my $d = int $params->{next_days};
        push @$date_conds,  qq{ (end between now() and date_add(now(),INTERVAL $d DAY)) };
    } elsif ($params->{phase} eq 'past') {
        # beendet; now() in der Zeitzone der Verbindung wie bei 'ongoing'
        push @$date_conds, ' (end <= now()) ';
    } elsif ($params->{phase} eq 'future') {
        # noch nicht beendet, also die laufende und alle kommenden
        push @$date_conds, ' (end > now()) ';
    }
    return $date_conds;
}

# if "all_recordings" is set in params, all event recordings will be included
# if "active_recording" is set in params, recordings date and path will be included
my $invalid = qr/[^a-zA-Z0-9\-\_,]/;
sub find_series_names($$);
sub get_query($$$) {
    my ($dbh, $config, $request) = @_;

    my $params = $request->{params}->{checked};
    $params->{all_recordings} //= '';
    $params->{active_recording} //= '';
    $params->{only_active_recording} //= '';

    my $bind_values = [];
    my $where_cond  = [];
    my $order_cond  = '';
    my $limit_cond  = '';

    if ($params->{event_id} ne '') {
        push @$where_cond, 'e.id=?';
        $bind_values = [ $params->{event_id} ];

        #filter by published, default=1 to see published only, set published='all' to see all
        if (($params->{published} // '1') =~ /^([01])$/) {
            push @$where_cond, 'published=?';
            push @$bind_values, $1;
        }

        #filter by draft, default=0 to see drafts only, set draft='all' to see all
        if (($params->{draft} // '0') =~ /^([01])$/) {
            push @$where_cond, 'draft=?';
            push @$bind_values, $1;
        }
    } else {
        my $date_conds = getDateQueryConditions($config, $params, $bind_values);
        my $date_cond = join " and ", @$date_conds;
        push @$where_cond, $date_cond if $date_cond ne '';
    }

    # location
    my $location_cond = '';
    if (my @locations = grep {$_ ne ''} split /,/, $params->{location}) {
        $location_cond = ' location in (' . join(',', ('?') x @locations) . ')';
        push @$bind_values, @locations;
    }

    # exclude location
    my $exclude_location_cond = '';
    if ($params->{exclude_locations} eq '1' &&
        (my @locations = grep {$_ ne ''} split /,/, $params->{locations_to_exclude} =~ s/$invalid/%/gr)
    ) {
        $exclude_location_cond = 'location not in (' . join(',', ('?')x @locations) . ')';
        push @$bind_values, @locations;
    }

    # exclude project
    my $exclude_project_cond = '';
    if ($params->{exclude_projects} eq '1' &&  $params->{projects_to_exclude} ne '') {
        my @projects_to_exclude = split /,/, $params->{projects_to_exclude} =~s/$invalid/%/gr;
        $exclude_project_cond = 'project not in (' . join(",", ('?') x @projects_to_exclude) . ')';
        push @$bind_values, @projects_to_exclude;
    }

    my $series_name_cond = '';
    if ($params->{series_name} ne '') {
        my $series_names = find_series_names($dbh // db::connect($config), $params->{series_name});
        $series_name_cond = 'series_name in (' . join(',', ('?') x @$series_names) . ')';
        push @$bind_values, @$series_names;
    }

    #filter for tags
    my $tag_cond = '';
    my @tags = split /\,/, $params->{tag};
    if (scalar @tags > 0) {
        my $tags = join ",", (map { '?' } @tags);
        push @$bind_values, @tags;
        $tag_cond = qq{
            id in(
                select event_id from calcms_tags
                where name in($tags)
            )
        };
    }

    my $title_cond = '';
    if ($params->{title}) {
        my $title = $params->{title};
        $title = (split /,/, $title)[0];
        $title =~ s/[^a-zA-Z0-9]+/%/g;
        $title =~ s/^%|%$//g;
        if ($title) {
            $title_cond = ' title LIKE ? ';
            push @$bind_values, "%$title%";
        }
    }

    my $search_cond = '';
    if ($params->{search} ne '') {
        my $search = lc $params->{search};
        $search =~ s/([\\%_])/\\$1/g;
        $search =~ s/^[\%\s]+|[\%\s]+$//g;
        $search = "%$search%";
        my @attributes = qw(title series_name excerpt content topic);
        my %optional = map { $_ => 1 } @event_fields::FIELDS;
        $search_cond = '(' . join(' OR ', map {
            $optional{$_} ? "(lower($_) LIKE ? and " . event_fields::sql_visible($_) . ')' : "lower($_) LIKE ?"
        } @attributes) . ')';
        push @$bind_values, ($search) x @attributes;
    }

    my $project_name = (($params || {})->{project} || {})->{name} || '';
    my $project_cond = ($project_name && $project_name ne 'all') ? '(project=?)' : '';
    push @$bind_values, $project_name if $project_cond;

    #filter by published, default =1, set to 'all' to see all
    my $published_cond = '';
    if (($params->{published} // '1') =~ /^([01])$/) {
        $published_cond = 'published=?';
        push @$bind_values, $1;
    }

    #filter by draft, default=0, set to 'all' to see all
    my $draft_cond = '';
    if (($params->{draft} // '0') =~ /^([01])$/) {
        $draft_cond = 'draft=?';
        push @$bind_values, $1;
    }

    #combine date, location, series_name, tag, search and project
    push @$where_cond, grep {length $_} ($location_cond, $exclude_location_cond, $exclude_project_cond,
        $series_name_cond, $tag_cond, $title_cond, $search_cond, $project_cond, $published_cond,
        $draft_cond
    );

    #order is forced
    if ($params->{order} eq 'asc') {
        $order_cond = 'order by start';
    } elsif ($params->{order} eq 'desc') {
        $order_cond = 'order by start desc';
    } else {
        if ($params->{phase} eq 'past') {
            $order_cond = 'order by start desc';
        } else {
            $order_cond = 'order by start';
        }
    }

    $limit_cond = 'limit ' . $params->{limit} if $params->{limit};

    my $query = qq{
        select
             date(e.start)        start_date
            ,date(e.end)          end_date
            ,weekday(e.start)     weekday
            ,weekofyear(e.start)  week_of_year
            ,dayofyear(e.start)   day_of_year
            ,e.start_date         day
            ,e.id                 event_id
            ,e.start
            ,e.end
            ,TIMEDIFF(e.end,e.start)      duration
            ,e.program
            ,e.series_name
            ,e.title
            ,e.modified_at
            ,e.created_at
            ,e.modified_by
            ,e.comment_count
            ,e.image
            ,e.image_label
            ,e.series_image
            ,e.series_image_label
            ,e.recurrence
            ,e.recurrence_count
            ,e.podcast_url
            ,e.archive_url
            ,e.media_url
            ,e.status
            ,e.location
            ,e.project
            ,e.user_title
            ,e.published
            ,e.draft
            ,e.playout
            ,e.archived
            ,e.rerun
            ,e.live
            ,e.episode
            ,e.listen_key
            ,e.upload_status
            ,e.content_format
    };
    my $template = $params->{template} || '';

    $query .= ',e.excerpt, e.user_excerpt' if $params->{excerpt} =~/summary|detailed/;
    $query .= ', e.content, e.topic, e.html_content, e.html_topic'
        if $params->{description} eq 'html';
    $query .= ', e.content, e.topic'
        if $params->{description} eq 'text';

    # add project id and series id
    for my $field (grep {$params->{$_} =~ /^\d+$/ } ('project_id', 'studio_id')) {
        push @$where_cond, "se.$field = ?";
        push @$bind_values, $params->{$field};
        $query .= ", se.$field";
    }

    # add recordings field and conditions
    if ($params->{active_recording} || $params->{only_active_recording}) {
        $query .= ', ar.path';
        $query .= ', ar.size';
        $query .= ', ar.created_by uploaded_by';
        $query .= ', ar.modified_at uploaded_at';
    }

    $query .= "\n from";

    # filter / join by project and studio
    if ($params->{project_id}=~/^\d+$/ or $params->{studio_id}=~/^\d+$/) {
        $query .= "\n calcms_series_events se inner join calcms_events e on se.event_id=e.id";
    } else {
        $query .= "\n calcms_events e";
    }

    # add recordings table
    if ($params->{active_recording} || $params->{only_active_recording}) {
        my $type = $params->{only_active_recording} ? 'inner' : 'left';
        $query .= "\n $type join calcms_audio_recordings ar on e.id=ar.event_id and ar.active=1";
    }

    $query .= "\nwhere " . join(' and ', @$where_cond) if scalar @$where_cond > 0;
    $query .= "\n" . $order_cond if $order_cond ne '';
    $query .= "\n" . $limit_cond if $limit_cond ne '';

    return (\$query, $bind_values);
}

# Namen der Sendereihen zu einem Namen aus der Adresse: genau dieser Name, sonst (Name mit ersetzten Zeichen, z. B.
# ohne Anfuehrungszeichen aus series_names.cgi) alle Namen, bei denen nur die Sonderzeichen abweichen.
# Mit genauen Namen greift der Index auf series_name, mit LIKE '...%...' liest MySQL alle Sendungen.
sub find_series_names($$) {
    my ($dbh, $name) = @_;

    my ($first) = split /,/, $name;
    for my $exact ($name, $first // ()) {
        my $events = db::get($dbh, 'select series_name from calcms_events where series_name=? limit 1', [$exact]);
        return [$exact] if @$events;
    }
    my $pattern = ($first // '') =~ s/$invalid/%/gr;
    return [$name] unless $pattern =~ /[^%]/;
    my $events = db::get($dbh, 'select distinct series_name from calcms_events where series_name like ?', [$pattern]);
    return @$events ? [ map { $_->{series_name} } @$events ] : [$name];
}

# Sendung fuer playlist/utc: Beginn und Ende als Unix-Zeit (Sekunden seit 1970, UTC)
sub utc_times($$) {
    my ($config, $result) = @_;
    my $time_zone = $config->{date}->{time_zone};
    my %event = map { $_ => '' . time::datetime_to_epoch($result->{$_}, $time_zone) } qw(start end);
    for my $name (qw(series_name title)) {
        $event{$name} = $result->{$name} if ($result->{$name} // '') ne '';
    }
    return \%event;
}

sub render($$$;$) {
    my ($config, $request, $results, $root_params) = @_;

    my $params = $request->{params}->{checked};
    if (ref($root_params) eq 'HASH') {
        for my $param (keys %$root_params) {
            $params->{$param} = $root_params->{$param};
        }
    }
    if (($params->{template} // '') eq 'event_utc_time.json') {
        return template::json_response(
            { events => [ map { utc_times($config, $_) } grep { $_->{start} } @$results ] });
    }
    my %tparams = %$params;
    my $tparams = \%tparams;
    $tparams->{events}       = $results;
    # fuer die Tagesleiste, auch ohne Treffer
    $tparams->{day_start}    = $config->{date}->{day_starting_hour};
    $tparams->{time_zone}    = $config->{date}->{time_zone};

    if (scalar @$results > 0) {
        my $result = $results->[0];
        $tparams->{event_id}      = $result->{event_id};
        $tparams->{event_dtstart} = $result->{dtstart};
        # Sendetag, nicht Kalendertag: sonst ueberspringt "danach" nach Nachtsendungen einen Tag.
        # Ohne Treffer kann die Liste einen leeren Eintrag enthalten (aggregator::get_list), dann ohne Datum
        my $day_start = $config->{date}->{day_starting_hour};
        $tparams->{first_date}    = time::program_date($result->{start}, $day_start) if $result->{start};
        $tparams->{last_date}     = time::program_date($results->[-1]->{start}, $day_start) if $results->[-1]->{start};

        # die heutige Liste kann mit der laufenden Sendung vom Vortag beginnen; "Fruehere" laedt trotzdem ab heute
        my $today = time::get_event_date($config);
        my $date  = $params->{date} // '';
        $tparams->{first_date} = $today
            if ($date eq 'today' || $date eq $today) && ($tparams->{first_date} // $today) lt $today;
    }

    #    $tparams->{print}            =1 if ($params->{print} eq '1');
    $tparams->{base_url}       = $config->{locations}->{base_url};
    $tparams->{base_domain}    = $config->{locations}->{base_domain};
    $tparams->{local_base_url} = $config->{locations}->{local_base_url};
    $tparams->{widget_render_url} = $config->{locations}->{widget_render_url};
    $tparams->{modified_at}    = time::time_to_datetime(time());
    if ((defined $params->{template})
        && ($params->{template} =~ /(\.xml)/))
    {
        $tparams->{modified_at_datetime_utc} =
          time::datetime_to_utc_datetime($tparams->{modified_at}, $config->{date}->{time_zone});
    }

    #$tparams->{tags}        = $tags;

    if (scalar @$results == 0) {
        if (($params->{search} ne '')
            || ($params->{series_name} ne ''))
        {
            $tparams->{no_search_result} = '1';
        } else {
            $tparams->{no_result} = '1';
        }
    } else {
        if ((!defined $params->{event_id}) || ($params->{event_id} eq '')) {
            $tparams->{event_count}   = scalar @$results . '';
            $tparams->{first_of_list} = $results->[0]->{event_id};
        }
        my $start = $results->[0]->{start_datetime} || '';
        my $month = time::find_month($start);
        $tparams->{month} = $month if defined $month;
    }

    my $timezone = $config->{date}->{time_zone};
    $tparams->{time_zone}  = $timezone;
    if ($params->{template} =~ /\.atom\.xml/) {
        $tparams->{modified_at} = time::datetime_to_rfc3339($tparams->{modified_at}, $timezone);
    } elsif ($params->{template} =~ /\.rss\.xml/) {
        $tparams->{modified_at} = time::datetime_to_rfc822($tparams->{modified_at});
    } elsif ($params->{template} =~ /\.txt/) {
        $tparams->{modified_at_utc} = time::datetime_to_epoch($tparams->{modified_at}, $timezone);
    }

    my $project = $params->{default_project};
    foreach my $key (keys %$project) {
        $tparams->{ 'project_' . $key } = $project->{$key};
    }
    $tparams->{ 'project_' . $project->{name} } = 1
      if ($project->{name} ne '');

    $tparams->{controllers}       = $config->{controllers};
    $tparams->{hide_event_images} = 1
      if (defined $config->{permissions}->{hide_event_images})
      && ($config->{permissions}->{hide_event_images} == 1);

    for my $attr (qw(no_result_message events_title events_description)){
        $tparams->{$attr} = $config->{$attr};
    }

    return template::process($config, $params->{template}, $tparams);
}

# die laufende Sendung, die im Programm erscheinen darf: keine Entwuerfe, nichts Unveroeffentlichtes
sub get_running_event_id($$;$) {
    my ($dbh, $config, $options) = @_;

    my $conditions = [ 'end > now() and end < now() + interval 1 day and start <= now()',
        'published = 1', 'draft = 0' ];
    my $bind_values = [];
    setDefaultEventConditions($config, $conditions, $bind_values, $options);
    $conditions = join(' and ', @$conditions);

    my $query = qq{
        select id event_id, start, title
        from calcms_events
        where $conditions
        order by start
        limit 1
    };

    my $running_events = db::get($dbh, $query, $bind_values);
    my @running_events = @$running_events;

    return $running_events->[0]->{event_id} if (scalar @running_events > 0);
    return 0;
}

# add filters to query
sub setDefaultEventConditions ($$$$) {
    my ($config, $conditions, $bind_values, $options) = @_;

    $options = {} unless defined $options;

    # exclude projects
    if ((defined $options->{exclude_projects})
        && ($options->{exclude_projects} == 1)
        && (defined $config->{filter})
        && (defined $config->{filter}->{projects_to_exclude}))
    {
        my @projects_to_exclude =
          grep { length } split(/\s*,\s*/, $config->{filter}->{projects_to_exclude});
        push @$conditions, 'project not in (' . join(",", map { '?' } @projects_to_exclude) . ')'
            if @projects_to_exclude;
        for my $project (@projects_to_exclude) {
            push @$bind_values, $project;
        }
    }

    # exclude locations
    if ((defined $options->{exclude_locations})
        && ($options->{exclude_locations} == 1)
        && (defined $config->{filter})
        && (defined $config->{filter}->{locations_to_exclude}))
    {
        my @locations_to_exclude =
          grep { length } split(/\s*,\s*/, $config->{filter}->{locations_to_exclude});
        push @$conditions, 'location not in (' . join(",", map { '?' } @locations_to_exclude) . ')'
            if @locations_to_exclude;
        for my $location (@locations_to_exclude) {
            push @$bind_values, $location;
        }
    }

}

# for local use only or add support for exclude_projects and exclude_locations
sub getEventById ($$$$) {
    my ($dbh, $config, $event_id, $options) = @_;

    $dbh = db::connect($config) unless defined $dbh;

    my $conditions  = [];
    my $bind_values = [];

    push @$conditions,  "id=?";
    push @$bind_values, $event_id;

    setDefaultEventConditions($config, $conditions, $bind_values, $options);
    $conditions = join(' and ', @$conditions);

    my $query = qq{
        select  *
        from    calcms_events
        where   $conditions
    };

    my $events = db::get($dbh, $query, $bind_values);
    return $events;
}

sub get_next_event_of_series ($$$) {
    my ($dbh, $config, $options) = @_;

    my $eventId = $options->{event_id};
    return undef unless defined $eventId;

    $dbh = db::connect($config) unless defined $dbh;

    my $events = getEventById($dbh, $config, $eventId, $options);
    return undef unless scalar(@$events) == 1;
    my $event = $events->[0];

    my $conditions  = [];
    my $bind_values = [];

    push @$conditions,  "start>?";
    push @$bind_values, $event->{start};

    push @$conditions,  "series_name=?";
    push @$bind_values, $event->{series_name};

    push @$conditions, 'published = 1', 'draft = 0';
    setDefaultEventConditions($config, $conditions, $bind_values, $options);
    $conditions = join(' and ', @$conditions);

    my $query = qq{
        select  id
        from    calcms_events
        where   $conditions
        order by start
        limit 1
    };

    $events = db::get($dbh, $query, $bind_values);
    return undef unless scalar @$events == 1;

    return $events->[0]->{id};
}

sub get_previous_event_of_series($$$) {
    my ($dbh, $config, $options) = @_;

    my $eventId = $options->{event_id};
    return undef unless defined $eventId;

    $dbh = db::connect($config) unless defined $dbh;
    my $events = getEventById($dbh, $config, $eventId, $options);
    return undef unless scalar(@$events) == 1;
    my $event = $events->[0];

    my $conditions  = [];
    my $bind_values = [];

    push @$conditions,  "start<?";
    push @$bind_values, $event->{start};

    push @$conditions,  "series_name=?";
    push @$bind_values, $event->{series_name};

    push @$conditions, 'published = 1', 'draft = 0';
    setDefaultEventConditions($config, $conditions, $bind_values, $options);
    $conditions = join(' and ', @$conditions);

    my $query = qq{
        select id from calcms_events
        where     $conditions
        order by  start desc
        limit 1
    };
    $events = db::get($dbh, $query, $bind_values);

    return undef unless scalar(@$events) == 1;
    return $events->[0]->{id};
}

# used by calendar
sub get_by_date_range ($$$$$) {
    my ($dbh, $config, $start_date, $end_date, $options) = @_;

    my $day_starting_hour = $config->{date}->{day_starting_hour};

    my $start = time::day_start_plus_hours($start_date, $day_starting_hour);
    # end_date zaehlt mit: bis zum Beginn des folgenden Sendetags
    my $end   = time::day_start_plus_hours(time::add_days_to_date($end_date, 1), $day_starting_hour);

    my $conditions = [];
    push @$conditions, 'published = 1', 'draft = 0';
    push @$conditions, 'start >= ?', 'start < ?';
    my $bind_values = [ $start, $end ];

    setDefaultEventConditions($config, $conditions, $bind_values, $options);

    $conditions = join(' and ', @$conditions);

    my $select = qq{distinct date(start) 'start_date'};
    $select = qq{distinct date(DATE_SUB(start, INTERVAL $day_starting_hour HOUR)) 'start_date'}
      if defined $day_starting_hour;

    my $query = qq{
        select   $select
        from     calcms_events
        where    $conditions
    };

    my $events = db::get($dbh, $query, $bind_values);

    return $events;
}

sub get_by_image ($$$) {
    my ($dbh, $config, $filename) = @_;

    my $query = qq{
        select * from calcms_events
        where content like ?
        order by start desc
        limit 1
    };
    my $bind_values = [ '%' . $filename . '%' ];

    my $events = db::get($dbh, $query, $bind_values);

    return undef if scalar @$events == 0;
    return $events->[0];
}

# deleting an event is currently disabled
sub delete ($$$) {
    return;
    my ($request, $config, $event_id) = @_;

    my $params = $request->{params}->{checked};
    my $dbh = db::connect($config);

    my $query = 'delete from calcms_events where id=?';
    db::put($dbh, $query, [$event_id]);

    $query = 'delete from calcms_categories where id=?';
    db::put($dbh, $query, [$event_id]);

    $query = 'delete from calcms_tags where id=?';
    db::put($dbh, $query, [$event_id]);

    $query = 'delete from calcms_series_events where event_id=?';
    db::put($dbh, $query, [$event_id]);
}

sub get_duration_min ($$) {
    my ($config, $event) = @_;
    my $timezone = $config->{date}->{time_zone};
    my $d = time::get_duration_sec($event->{start}, $event->{end}, $timezone);
    return defined $d ? $d/60 : undef;
}

sub check_params ($$) {
    my ($config, $params) = @_;

    # time (Altform): now = laeuft gerade, future = kommend,
    # HH:MM = laeuft um diese Uhrzeit (am Tag aus date, sonst heute)
    my $time = $params->{time} // '';
    if ($time ne '' && !defined $params->{phase}) {
        if ($time eq 'now') {
            $params->{phase} = 'running';
        } elsif ($time eq 'future') {
            $params->{phase} = 'upcoming';
        } elsif (defined(my $hm = time::is_time_hm($time)) && !$params->{running_at}) {
            my $day = time::check_date($params->{date} // '');
            $day = time::time_to_date() if $day !~ /^\d/;
            $params->{running_at} = "$day $hm";
        }
    }

    # running_at: die Sendung, die zu diesem Zeitpunkt laeuft (start <= running_at < end)
    my $running_at = $params->{running_at} // '';
    if ($running_at) {
        my $run = time::check_datetime($running_at);
        if ($run ne '') {
            my $next = time::add_minutes_to_datetime($run, 1);
            ($params->{from_date}, $params->{from_time}) = time::split_datetime($run);
            $params->{till_date} = time::date_part($next);
            $params->{till_time} = time::time_part($next);
            $params->{date_range_include} = 1;
            $params->{order}     = 'asc';
            $params->{limit}     = 1;
            $params->{phase}     = 'all';
        }
    }

    #set time
    my $from_time = time::check_time($params->{from_time});
    my $till_time = time::check_time($params->{till_time});

    #set date
    my $from_date = time::check_date($params->{from_date});
    my $till_date = time::check_date($params->{till_date});
    my $date = ($from_date eq '' && $till_date eq '') ? time::check_date($params->{date}) : '';

    #set date interval (including)
    my $date_range_include = ($params->{date_range_include}//'') eq '1' ? 1 : 0;

    my $order = '';
    if (defined $params->{order}) {
        $order = 'desc' if $params->{order} eq 'desc';
        $order = 'asc'  if $params->{order} eq 'asc';
    }

    my $weekday = $params->{weekday} // '';
    if ($weekday) {
        if ($weekday =~ /\d/) {
            $weekday = int($weekday);
            log::error($config, 'invalid weekday') if $weekday < 1 or $weekday > 7;
        } else {
            log::error($config, 'invalid weekday');
        }
    }

    my $tag = $params->{tag} // '';
    if ($tag) {
        log::error($config, "invalid tag") if $tag =~ /\s/;
        log::error($config, "invalid tag") if $tag =~ /\;/;
        $tag =~ s/\'//gi;
    }

    my $series_name = $params->{series_name} // '';
    if ($series_name) {
        log::error($config, "invalid series_name")
          if ($series_name =~ /\;/);
        $series_name =~ s/^\s+//gi;
        $series_name =~ s/\s+$//gi;
    }

    my $title = $params->{title} // '';
    if ($title) {
        log::error($config, "invalid title") if $title =~ /\;/;
        $title =~ s/^\s+//gi;
        $title =~ s/\s+$//gi;
        $title =~ s/\'//gi;
    }

    my $location = $params->{location} // '';
    if ($location) {
        log::error($config, "invalid location") if $location =~ /\;/;
        $location =~ s/^\s+//gi;
        $location =~ s/\s+$//gi;
        $location =~ s/\'//gi;
    }

    #if no location is set, use exclude location filter from default config
    my $locations_to_exclude = '';
    if (($location eq '')
        && (defined $config->{filter})
        && (defined $config->{filter}->{locations_to_exclude}))
    {
        $locations_to_exclude = $config->{filter}->{locations_to_exclude} || '';
        $locations_to_exclude =~ s/\s+/ /g;
    }

    my $projects_to_exclude = '';
    if ((defined $config->{filter})
        && (defined $config->{filter}->{projects_to_exclude}))
    {
        $projects_to_exclude = $config->{filter}->{projects_to_exclude} || '';
        $projects_to_exclude =~ s/\s+/ /g;
    }

    #enable exclude locations filter
    my $exclude_locations = (($params->{exclude_locations}//'') eq '1') ?1:0;
    my $exclude_projects = (($params->{exclude_projects}//'') eq '1') ?1:0;

    #show future events by default
    # Standard: kommende Sendungen, bei einem Zeitraum (from_date und till_date) alle
    my $phase = $params->{phase} // (($from_date ne '' && $till_date ne '') ? 'all' : 'future');
    if ($phase =~ /^(?:future|upcoming)$/) {
        $phase = 'future';
    } elsif ($phase =~/^(?:ongoing|running|now)$/) {
        $phase = 'ongoing';
    } elsif ($phase eq 'all' or ($from_date ne '' && $till_date ne '')) {
        $phase = 'all';
    } elsif ($phase =~ /^(?:past|completed)$/) {
        $phase = 'past'    ;
    } else {
        die "invalid phase";
    }
    #show all on defined timespans

    my $last_days = defined $params->{last_days} ? int($params->{last_days}) : 0;
    my $next_days = defined $params->{next_days} ? int($params->{next_days}) : 0;

    my $event_id = '';
    if ($params->{event_id}) {
        if (($params->{event_id} // '') =~ /(\d+)/)  {
            $event_id = $1;
        } else {
            log::error($config, "invalid event_id");
        }
    }

    my $excerpt = $params->{excerpt}//'detailed';
    die "invalid excerpt" unless $excerpt =~ /^(?:none|summary|detailed)$/;

    my $description = $params->{description}//'text';
    die "invalid description" unless $description =~ /^(?:none|text|html)$/;

    my $search = $params->{search} // '';
    if ($search) {
        $search = substr $search, 0, 100;
        $search =~ s/^\s+//gi;
        $search =~ s/\s+$//gi;
    }

    my $template = '.html';
    if (($params->{template}//'') eq 'no') {
        $template = 'no';
    } elsif (($params->{template}//'') eq 'html') {
        $template = 'html';
    } else {
        $template = template::check($config, $params->{template}, 'event_list.html');
    }

    my $limit_config = $config->{permissions}->{result_limit} || 100;
    my $limit = $params->{limit} || $limit_config;
    log::error($config, "invalid limit $limit.") if ($limit =~ /\D/);
    $limit = $limit_config if ($limit_config < $limit);

    #read project from configuration file
    my $project_name = $config->{project} // '';
    log::error($config, 'no default project configured') if $project_name eq '';

    #get default project
    my $default_project = undef;
    my $projects = project::get_cached($config, { name => $project_name });
    log::error($config, "no configuration found for project '$project_name'")
      unless scalar(@$projects) == 1;
    $default_project = $projects->[0];

    # get project from parameter (by name)
    my $project = '';
    if ((defined $params->{project})
        && ($params->{project} =~ /\w+/)
        && ($params->{project} ne 'all')
    ) {
        my $project_name = $params->{project};
        my $projects = project::get_cached($config, { name => $project_name });
        log::error($config, 'invalid project ' . $project_name) unless scalar(@$projects) == 1;
        $project = $projects->[0];
    }
    $project_name = $params->{project_name} || '';
    my $studio_name = $params->{studio_name} || '';
    my $project_id = $params->{project_id} || '';
    my $studio_id  = $params->{studio_id}  || '';
    my $json_callback = ($params->{json_callback}//'') =~ s/[^a-zA-Z0-9\_]//gr;

    # use relative links
    my $extern = (($params->{extern}//'') eq '1') ? 1:0;

    my $all_recordings = $params->{all_recordings};
    my $active_recording = $params->{active_recording} // '';
    my $only_active_recording = $params->{only_active_recording} // '';
    my $set_no_listen_keys = !($active_recording or $only_active_recording);

    my $checked = {
        date                 => $date,
#        time                 => $time,
        from_date            => $from_date,
        till_date            => $till_date,
        date_range_include   => $date_range_include,
        from_time            => $from_time,
        till_time            => $till_time,
        weekday              => $weekday,
        limit                => $limit,
        template             => $template,
        location             => $location,
        series_name          => $series_name,
        tag                  => $tag,
        title                => $title,
        event_id             => $event_id,
        search               => $search,
        phase                => $phase,
        last_days            => $last_days,
        next_days            => $next_days,
        order                => $order,
        project              => $project,
        default_project      => $default_project,
        project_name         => $project_name,
        project_id           => $project_id,
        studio_name          => $studio_name,
        studio_id            => $studio_id,
        json_callback        => $json_callback,
        excerpt              => $excerpt,
        description          => $description,
        locations_to_exclude => $locations_to_exclude,
        projects_to_exclude  => $projects_to_exclude,
        exclude_locations    => $exclude_locations,
        exclude_projects     => $exclude_projects,
        extern               => $extern,
        all_recordings       => $all_recordings,
        active_recording     => $active_recording,
        only_active_recording => $only_active_recording,
        set_no_listen_keys   => $set_no_listen_keys,
        ro                   => ($params->{ro}//'') ? 1 : 0
    };
    return $checked;
}

sub l($){
    my ($word) = @_;
    return length $word ? $word : ();
}

sub get_keys($) {
    my ($event) = @_;
    my $series_name            = $event->{series_name}            // '';
    my $title                  = $event->{title}                  // '';
    my $user_title             = $event->{user_title}             // '';
    my $episode                = $event->{episode}                // '';
    my $recurrence_count_alpha = $event->{recurrence_count_alpha} // '';

    # "<title>: <user-title>"
    my $tkey = join (': ', (l($title), l($user_title)));

    # episode "#123c"
    my $ekey = join '', (
        (length $episode) ? '#'.$episode : '',
        $recurrence_count_alpha
    );

    # "<title> <episode>"
    my $te = join " ", (l($tkey), l($ekey));

    # separation between <series> and <title>
    my $stkey = (length($series_name) and length($te)) ? ' - ' : '';
    return {
        skey                            => $series_name,
        stkey                           => $stkey,
        tkey                            => $tkey,
        ekey                            => $ekey,
        full_title                      => $series_name . $stkey . $te,
        full_title_no_series            => $te,
    };
}

# kurzer Titel einer Sendung fuer den Browser-Tab: "<Titel> #<Folge> <Punkt> <Sendereihe>", ohne Sendereihe bei Einzelsendungen
sub get_tab_title($) {
    my ($event) = @_;
    my $keys   = get_keys($event);
    my $series = $keys->{skey} eq '_single_' ? '' : $keys->{skey};
    return join(" \x{b7} ", grep { /\S/ } ($keys->{full_title_no_series}, $series));
}

# Angaben einer Sendung fuer die Kopfzeile der Seite (js/page-head.js): Sendereihe, "Titel #5", Status
sub set_page_head($$) {
    my ($params, $event) = @_;
    my $keys = get_keys($event);
    $params->{crumb_series} = $keys->{skey};
    $params->{crumb_event}  = $keys->{full_title_no_series};
    $params->{event_status} = ($event->{draft} // '') eq '1' ? 'draft'
        : ($event->{published} // '') ne '1' ? 'unpublished'
        : ($event->{archived} // '') eq '1' ? 'archived' : 'published';
}

#do not delete last line!
1;
