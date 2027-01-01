package series;

use strict;
use warnings;
no warnings 'redefine';

use Data::Dumper;
use events();
use event_fields();
use images();

our @EXPORT_OK = qw(
  get_columns get insert update delete
  get_users add_user remove_user
  get_events get_event get_next_episode search_events
  get_event_age is_event_older_than_days
  get_images
  assign_event unassign_event
  add_series_ids_to_events
  can_user_update_events can_user_create_events update_events_scope upload_audio_scope can_user_upload_audio
  is_series_assigned_to_user is_event_assigned_to_user
  update_recurring_events update_recurring_event
);

#TODO: remove studio_id
#TODO: get project_id, studio_id by join with project_series

# get series columns
sub get_columns ($) {
    my ($config) = @_;

    my $dbh = db::connect($config);
    return db::get_columns_hash($dbh, 'calcms_series');
}

# get series content
sub get ($$) {
    my ($config, $condition) = @_;

    my @conditions  = ();
    my @bind_values = ();

    if ((defined $condition->{series_id}) && ($condition->{series_id} ne '')) {
        push @conditions,  'id=?';
        push @bind_values, $condition->{series_id};
    }

    if (defined $condition->{series_name}) {
        push @conditions,  'series_name=?';
        push @bind_values, $condition->{series_name};
    }

    if (defined $condition->{title}) {
        push @conditions,  'title=?';
        push @bind_values, $condition->{title};
    }

    if ((defined $condition->{has_single_events}) && ($condition->{has_single_events} ne '')) {
        push @conditions,  'has_single_events=?';
        push @bind_values, $condition->{has_single_events};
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
            my @attr = ('title', 'series_name', 'excerpt', 'content');
            push @conditions, "(" . join(" or ", map { 'lower(' . $_ . ') like ?' } @attr) . ")";
            for my $attr (@attr) {
                push @bind_values, $search;
            }
        }
    }

    my $query      = '';
    my $conditions = '';

    if ((defined $condition->{project_id}) || (defined $condition->{studio_id})) {
        if ((defined $condition->{project_id}) && ($condition->{project_id} ne '')) {
            push @conditions,  'ps.project_id=?';
            push @bind_values, $condition->{project_id};
        }

        if ((defined $condition->{studio_id}) && ($condition->{studio_id} ne '')) {
            push @conditions,  'ps.studio_id=?';
            push @bind_values, $condition->{studio_id};
        }
        push @conditions, 'ps.series_id=s.id';
        $conditions = " where " . join(" and ", @conditions) if (@conditions > 0);
        $query = qq{
            select    *
            from     calcms_series s, calcms_project_series ps
            $conditions
            order by has_single_events desc, series_name, title
        };
    } else {

        # simple query
        $conditions = " where " . join(" and ", @conditions) if (@conditions > 0);
        $query = qq{
            select    *
            from     calcms_series
            $conditions
            order by has_single_events desc, series_name, title
        };
    }

    my $dbh = db::connect($config);
    my $series = db::get($dbh, $query, \@bind_values);

    for my $serie (@$series) {
        $serie->{series_id} = $serie->{id};
        delete $serie->{id};
    }
    return $series;
}

# insert series
sub insert ($$) {
    my ($config, $series) = @_;

    for ('project_id', 'studio_id') {
        ParamError->throw(error => "series:insert: missing $_") unless defined $series->{$_};
    };

    my $project_id = $series->{project_id};
    my $studio_id  = $series->{studio_id};

    my $columns = series::get_columns($config);
    my $entry = {};
    for my $column (keys %$columns) {
        $entry->{$column} = $series->{$column} if defined $series->{$column};
    }
    $entry->{image} = images::normalizeName($entry->{image}) if defined $entry->{image};

    $entry->{created_at}  = time::time_to_datetime(time());
    $entry->{modified_at} = time::time_to_datetime(time());

    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    # Eingaben nicht länger als die Spalten (db.pm, Browser: maxlength)
    db::check_lengths($dbh, 'calcms_series', $entry);
    my $series_id = db::insert($dbh, 'calcms_series', $entry);

    return undef unless defined $series_id;

    my $result = project::assign_series(
        $config,
        {
            project_id => $project_id,
            studio_id  => $studio_id,
            series_id  => $series_id
        }
    );
    return undef unless defined $result;
    return $series_id;
}

# update series
sub update ($$) {
    my ($config, $series) = @_;

    for ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "series:update: missing $_") unless defined $series->{$_}
    };

    my $columns = series::get_columns($config);
    my $entry = {};
    for my $column (keys %$columns) {
        $entry->{$column} = $series->{$column} if defined $series->{$column};
    }
    for my $column ('live', 'count_episodes', 'predecessor_id') {
        $entry->{$column} = 0 unless $entry->{$column};
    }

    $entry->{image}       = images::normalizeName($entry->{image}) if defined $entry->{image};
    $entry->{id}          = $series->{series_id};
    $entry->{modified_at} = time::time_to_datetime(time());

    # Eingaben nicht länger als die Spalten (db.pm, Browser: maxlength)
    db::check_lengths(db::connect($config), 'calcms_series', $entry);
    my @keys = keys %$entry;
    my $values = join(",", map { $_ . '=?' } @keys);
    my @bind_values = map { $entry->{$_} } @keys;
    push @bind_values, $entry->{id};

    my $query = qq{
        update calcms_series
        set    $values
        where  id=?
    };
    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    return db::put($dbh, $query, \@bind_values);
}

# delete series, its schedules and series dates
# unassign its users and events
sub delete($$) {
    my ($config, $series) = @_;

    for ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "series:delete: $_") unless defined $series->{$_}
    };

    my $project_id = $series->{project_id};
    my $studio_id  = $series->{studio_id};
    my $series_id  = $series->{series_id};

    unless (project::is_series_assigned($config, $series) == 1) {
        AssignError->throw(error=>"series is not assigned to project $project_id and studio $studio_id\n");
    }

    my $query       = undef;
    my $bind_values = undef;

    local $config->{access}->{write} = 1;
    my $dbh         = db::connect($config);
    $bind_values = [ $project_id, $studio_id, $series_id ];

    #delete schedules
    $query = qq{
        delete from calcms_series_schedule
        where project_id=? and studio_id=? and series_id=?
    };
    db::put($dbh, $query, $bind_values);

    #delete series dates
    $query = qq{
        delete from calcms_series_dates
        where project_id=? and studio_id=? and series_id=?
    };
    db::put($dbh, $query, $bind_values);

    #unassign users
    series::remove_user(
        $config,
        {
            project_id => $project_id,
            studio_id  => $studio_id,
            series_id  => $series_id
        }
    );

    #unassign events
    $bind_values = [ $project_id, $studio_id, $series_id ];
    $query = qq{
        delete from calcms_series_events
        where project_id=? and studio_id=? and series_id=?
    };

    db::put($dbh, $query, $bind_values);

    project::unassign_series(
        $config,
        {
            project_id => $project_id,
            studio_id  => $studio_id,
            series_id  => $series_id
        }
    );

    # Reihe selbst nur löschen, wenn sie keinem anderen Projekt/Studio mehr zugeordnet ist
    # (vorher: Fehler erst bei > 1 verbleibenden Zuordnungen, bei genau einer wurde sie trotzdem gelöscht)
    my $series_assignments = project::get_series_assignments($config, { series_id => $series_id });
    return 'unassigned' if @$series_assignments > 0;

    $bind_values = [$series_id];
    $query       = qq{
        delete from calcms_series
        where  id=?
    };

    db::put($dbh, $query, $bind_values);
    return 'deleted';
}

# get users directly assigned to project, studio, series (editors)
sub get_users ($$) {
    my ($config, $condition) = @_;

    my @conditions  = ();
    my @bind_values = ();

    if ((defined $condition->{project_id}) && ($condition->{project_id} ne '')) {
        push @conditions,  'us.project_id=?';
        push @bind_values, $condition->{project_id};
    }

    if ((defined $condition->{studio_id}) && ($condition->{studio_id} ne '')) {
        push @conditions,  'us.studio_id=?';
        push @bind_values, $condition->{studio_id};
    }

    if ((defined $condition->{series_id}) && ($condition->{series_id} ne '')) {
        push @conditions,  'us.series_id=?';
        push @bind_values, $condition->{series_id};
    }

    if ((defined $condition->{name}) && ($condition->{name} ne '')) {
        push @conditions,  'u.name=?';
        push @bind_values, $condition->{name};
    }

    my $conditions = '';
    $conditions = " and " . join(" and ", @conditions) if (@conditions > 0);

    my $query = qq{
        select u.id, u.name, u.full_name, u.email, us.modified_by, us.modified_at
        from   calcms_users u, calcms_user_series us
        where  us.user_id=u.id
        $conditions
    };

    my $dbh = db::connect($config);
    my $result = db::get($dbh, $query, \@bind_values);

    return $result;
}

# assign user to series
sub add_user ($$) {
    my ($config, $entry) = @_;

    for ('project_id', 'studio_id', 'series_id', 'user_id', 'user') {
        ParamError->throw(error => "series:add_user: missing $_") unless defined $entry->{$_}
    };

    my $query = qq{
        select    id
        from    calcms_user_series
        where     project_id=? and studio_id=? and series_id=? and user_id=?
    };
    my $bind_values = [ $entry->{project_id}, $entry->{studio_id}, $entry->{series_id}, $entry->{user_id} ];
    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    my $results = db::get($dbh, $query, $bind_values);
    return unless scalar @$results == 0;

    $query = qq{
        insert calcms_user_series
        set    project_id=?, studio_id=?, series_id=?, user_id=?, modified_by=?, modified_at=now()
    };
    $bind_values =
      [ $entry->{project_id}, $entry->{studio_id}, $entry->{series_id}, $entry->{user_id}, $entry->{user} ];
    db::put($dbh, $query, $bind_values);
}

# remove user(s) from series.
sub remove_user ($$) {
    my ($config, $condition) = @_;

    for ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "series:remove_user: missing $_") unless defined $condition->{$_}
    };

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

    if ((defined $condition->{user_id}) && ($condition->{user_id} ne '')) {
        push @conditions,  'user_id=?';
        push @bind_values, $condition->{user_id};
    }

    my $conditions = '';
    $conditions = join(" and ", @conditions) if (@conditions > 0);

    my $query = qq{
        delete from calcms_user_series
        where  $conditions
    };
    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    db::put($dbh, $query, \@bind_values);
}

#search events by series_name and title (for events not assigned yet)
#TODO: add location
sub search_events ($$$) {
    my ($config, $request, $options) = @_;

    my $series_name = $options->{series_name} || '';
    my $title       = $options->{title}       || '';
    return undef if ($series_name eq '') && ($title eq '');

    $series_name =~ s/[^a-zA-Z0-9 \-]+/\?/g;
    $title =~ s/[^a-zA-Z0-9 \-]+/\?/g;

    $series_name =~ s/\?+/\?/g;
    $title =~ s/\?+/\?/g;

    my $params = {
        series_name => $series_name,
        title       => $title,
        template    => 'no'
    };
    if (defined $options) {
        $params->{from_date} = $options->{from_date} if defined $options->{from_date};
        $params->{till_date} = $options->{till_date} if defined $options->{till_date};
        $params->{location}  = $options->{location}  if defined $options->{location};
        $params->{limit}     = $options->{limit}     if defined $options->{limit};
        $params->{phase}     = $options->{phase}     if defined $options->{phase};
        $params->{get}       = $options->{get}       if defined $options->{get};
    }

    my $checked_params = events::check_params($config, $params);
    my $request2 = {
        params => {
            checked => $checked_params
        },
        config      => $request->{config},
        permissions => $request->{permissions}
    };

    my $events = events::get($config, $request2);
    return $events;
}

#get events (only assigned ones) by project_id,studio_id,series_id,
sub get_events ($$) {
    my ($config, $options) = @_;
    return [] if defined($options->{series_id}) && ($options->{series_id} <= 0);

    my @conditions  = ();
    my @bind_values = ();

    if (defined $options->{project_id}) {
        push @conditions,  'se.project_id = ?';
        push @bind_values, $options->{project_id};
    }
    if (defined $options->{studio_id}) {
        push @conditions,  'se.studio_id = ?';
        push @bind_values, $options->{studio_id};
    }
    if ((defined $options->{series_id}) && ($options->{series_id} =~ /(\d+)/)) {
        push @bind_values, $1;
        push @conditions,  'se.series_id = ?';
    }

    if (defined $options->{event_id}) {
        push @bind_values, $options->{event_id};
        push @conditions,  'e.id = ?';
    }

    # from_date, till_date: YYYY-MM-DD, von den Aufrufern geprüft; leer = ohne Grenze
    if (($options->{from_date} // '') ne '') {
        push @bind_values, $options->{from_date};
        push @conditions,  'e.start_date >= ?';
    }
    if (($options->{till_date} // '') ne '') {
        push @bind_values, $options->{till_date};
        push @conditions,  'e.start_date <= ?';
    }
    # Planung: absoluter Zeitraum nach dem Beginn, [start_from, start_before). from_date/till_date meinen Sendetage
    if (defined $options->{start_from}) {
        push @conditions,  'e.start >= ?';
        push @bind_values, $options->{start_from};
    }
    if (defined $options->{start_before}) {
        push @conditions,  'e.start < ?';
        push @bind_values, $options->{start_before};
    }
    if (defined $options->{location}) {
        push @conditions,  'e.location = ?';
        push @bind_values, $options->{location};
    }

    if (defined $options->{draft}) {
        push @conditions,  'e.draft = ?';
        push @bind_values, $options->{draft};
    }

    my $conditions = '';
    if (@conditions > 0) {
        $conditions = ' where ' . join(' and ', @conditions);
    }

    my $limit = '';
    if (($options->{limit}//'') =~ m/(\d+)/) {
        $limit = 'limit ' . $1;
    }

    my $query = qq{
            select se.*,e.*
            ,date(start)        start_date
            ,date(end)          end_date
            ,weekday(start)     weekday
            ,weekofyear(start)  week_of_year
            ,dayofyear(start)   day_of_year
            ,start_date         day
            ,e.id               event_id
            ,ar.path            path
        from  calcms_series_events se
        inner join calcms_events e on se.event_id = e.id
        left  join calcms_audio_recordings ar on se.event_id=ar.event_id and ar.active=1
        $conditions
        order by start_date desc
        $limit
    };

    my $dbh = db::connect($config);
    my $results = db::get($dbh, $query, \@bind_values);
    # nur fuer Anzeigen: vom Studio ausgeblendete Felder entfernen (nie vor dem Speichern verwenden)
    my $hidden = $options->{visible_only} ? event_fields::strip_events($dbh, $results) : {};
    $results = events::modify_results(
        $dbh, $config,
        {
            hidden_by_event => $hidden,
            base_url => '',
            params   => {
                checked => {
                    template => '',
                    set_no_listen_keys => ($options->{set_no_listen_keys}//'') ? 1:0
                }
            }
        },
        $results
    );

    #add studio id to events
    my $studios = studios::get($config, $options);

    my $studio_id_by_location = {};
    for my $studio (@$studios) {
        $studio_id_by_location->{ $studio->{location} } = $studio->{id};
    }
    for my $result (@$results) {
        $result->{studio_id} = $studio_id_by_location->{ $result->{location} };
    }

    return $results;
}

# load event given by studio_id, series_id and event_id
# helper for gui - errors are written to gui output
# return undef on error
sub get_event ($$) {
    my ($config, $options) = @_;

    my $project_id = $options->{project_id} || '';
    my $studio_id  = $options->{studio_id}  || '';
    my $series_id  = $options->{series_id}  || '';
    my $event_id   = $options->{event_id}   || '';
    my $draft      = $options->{draft}      || '';

    unless (defined $options->{allow_any}) {
        if ($project_id eq '') {
            ParamError->throw(error=>"missing project_id");
        }
        if ($studio_id eq '') {
            ParamError->throw(error=>"missing studio_id");
        }
        if ($series_id eq '') {
            ParamError->throw(error=>"missing series_id");
        }
    }

    if ($event_id eq '') {
        ParamError->throw(error=>"missing event_id");
    }

    my $queryOptions = {};
    $queryOptions->{project_id} = $project_id if $project_id ne '';
    $queryOptions->{studio_id}  = $studio_id  if $studio_id ne '';
    $queryOptions->{series_id}  = $series_id  if $series_id ne '';
    $queryOptions->{event_id}   = $event_id   if $event_id ne '';
    $queryOptions->{draft}      = $draft      if $draft ne '';

    my $events = series::get_events($config, $queryOptions);

    unless (defined $events) {
        ParamError->throw(error=>"error on loading event");
        return undef;
    }

    if (scalar(@$events) == 0) {
        ParamError->throw(error=>"event not found");
        return undef;
    }

    if (scalar(@$events) > 1) {
        print STDERR q{multiple assignments found for }
          . q{project_id=}
          . $options->{project_id}
          . q{, studio_id=}
          . $options->{studio_id}
          . q{, series_id=}
          . $options->{series_id}
          . q{, event_id=}
          . $options->{event_id} . "\n";
    }
    my $event = $events->[0];
    return $event;
}

# get name and title of series and age in days ('days_over')
sub get_event_age($$) {
    my ($config, $options) = @_;

    for ('project_id', 'studio_id') {
        ParamError->throw(error => "series:get_event_age: missing $_") unless defined $options->{$_}
    };

    my @conditions  = ();
    my @bind_values = ();

    if ((defined $options->{project_id}) && ($options->{project_id} =~ /(\d+)/)) {
        push @bind_values, $1;
        push @conditions,  'ps.project_id = ?';
    }

    if ((defined $options->{studio_id}) && ($options->{studio_id} =~ /(\d+)/)) {
        push @bind_values, $1;
        push @conditions,  'ps.studio_id = ?';
    }

    if ((defined $options->{series_id}) && ($options->{series_id} =~ /(\d+)/)) {
        push @bind_values, $1;
        push @conditions,  's.id = ?';
    }

    if ((defined $options->{event_id}) && ($options->{event_id} =~ /(\d+)/)) {
        push @bind_values, $1;
        push @conditions,  'e.id = ?';
    }

    my $conditions = '';
    if (@conditions > 0) {
        $conditions = join(' and ', @conditions);
    }
    my $query = qq{
        select
        s.id series_id,
        s.series_name,
        s.title,
        s.has_single_events has_single_events,
        (to_days(now())-to_days(max(e.start))) days_over,
        s.image,
        count(e.id) event_count,
        min(case when e.start >= now() then e.start end) next_start,
        max(case when e.start <  now() then e.start end) last_start
        from      calcms_project_series ps
        left join calcms_series s         on ps.series_id=s.id
        left join calcms_series_events se on s.id=se.series_id
        left join calcms_events e         on e.id=se.event_id
        where  $conditions
        group  by s.id
        order  by has_single_events desc, days_over
    };

    my $dbh = db::connect($config);
    my $results = db::get($dbh, $query, \@bind_values);

    for my $result (@$results) {
        $result->{days_over} = 0 unless defined $result->{days_over};
    }
    return $results;
}

# is event older than max_age days
sub is_event_older_than_days ($$) {
    my ($config, $options) = @_;

    return 1 unless defined $options->{project_id};
    return 1 unless defined $options->{studio_id};
    return 1 unless defined $options->{series_id};
    return 1 unless defined $options->{event_id};
    return 1 unless defined $options->{max_age};

    my $events = series::get_event_age(
        $config,
        {
            project_id => $options->{project_id},
            studio_id  => $options->{studio_id},
            series_id  => $options->{series_id},
            event_id   => $options->{event_id}
        }
    );

    if (scalar(@$events) == 0) {
        print STDERR
"series_events::event_over_in_days: event $options->{event_id} is not assigned to project $options->{project_id}, studio $options->{studio_id}, series $options->{series_id}\n";
        return 1;
    }
    my $event = $events->[0];
    return 1 if $event->{days_over} > $options->{max_age};
    return 0;
}

# nächste freie Folgennummer einer Sendereihe: höchste eigene Nummer (Feld episode oder "#n" im Titel) + 1.
# Wiederholungen aus anderen Sendereihen sind keine eigenen Folgen: sie zählen nicht hoch, ihre Nummer wird aber
# nicht noch einmal vergeben.
# Ohne "Folgen zählen" (count_episodes) 0, außer mit always => 1 (Vorschlag im Editor, broadcast.cgi).
# exclude_event_id: diese Sendung nicht mitzählen (ihr eigenes Feld wird gerade bearbeitet)
sub get_next_episode($$) {
    my ($config, $options) = @_;

    for ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "missing $_") unless defined $options->{$_}
    };

    #return if episodes should not be counted for this series
    my $query = q{
        select count_episodes
        from   calcms_series
        where  id=?
    };
    my $bind_values = [ $options->{series_id} ];
    my $dbh         = db::connect($config);
    my $results     = db::get($dbh, $query, $bind_values);
    return 0 if (@$results != 1);
    return 0 if ($results->[0]->{count_episodes} eq '0') && !$options->{always};

    #get all
    $query = q{
        select e.id, title, episode, recurrence from calcms_events e, calcms_series_events se
        where se.project_id=? and se.studio_id=? and se.series_id=? and se.event_id=e.id
    };
    $bind_values = [ $options->{project_id}, $options->{studio_id}, $options->{series_id} ];
    $results = db::get($dbh, $query, $bind_values);

    my %own = map { $_->{id} => 1 } @$results;
    my %used;
    my $max = 0;
    for my $result (@$results) {
        next if $options->{exclude_event_id} && $result->{id} == $options->{exclude_event_id};
        my @numbers = grep { $_ } ($result->{title} // '') =~ /\#(\d+)/, $result->{episode};
        $used{$_} = 1 for @numbers;
        next if $result->{recurrence} && !$own{ $result->{recurrence} };    # aus anderer Sendereihe
        $_ > $max and $max = $_ for @numbers;
    }
    my $next = $max + 1;
    $next++ while $used{$next};
    return $next;
}

sub get_images ($$) {
    my ($config, $options) = @_;

    for ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "series:get_images: missing $_") unless defined $options->{$_}
    };

    #get images from all events of the series
    my $dbh    = db::connect($config);
    my $events = series::get_events(
        $config,
        {
            project_id => $options->{project_id},
            studio_id  => $options->{studio_id},
            series_id  => $options->{series_id}
        }
    );
    my $images = {
        map {
            my $image = $_->{image};
            $image =~ s/.*\///;
            { $image => 1 };
        } @$events
    };
    my $found  = scalar(keys %$images);

    return undef if $found == 0;

    # get all images from database
    my @cond        = ();
    my $bind_values = [];
    for my $image (keys %$images) {
        push @cond,         'filename=?';
        push @$bind_values, $image;
    }

    my $where = '';
    if (@cond > 0) {
        $where = 'where ' . join(' or ', @cond);
    }

    my $limit = '';
    if ((defined $options->{limit}) && ($options->{limit} =~ /(\d+)/)) {
        $limit = ' limit ' . $1;
    }

    my $query = qq{
        select    *
        from     calcms_images
        $where
        order by created_at desc
        $limit
    };

    my $results = db::get($dbh, $query, $bind_values);
    return $results;
}

#assign event to series
sub assign_event($$) {
    my ($config, $entry) = @_;

    for ('project_id', 'studio_id', 'series_id', 'event_id') {
        ParamError->throw(error => "series:assign_event: missing $_") unless defined $entry->{$_}
    };

    my $query = qq{
        select * from calcms_series_events
        where project_id=? and studio_id=? and series_id=? and event_id=?
    };
    my $bind_values = [ $entry->{project_id}, $entry->{studio_id}, $entry->{series_id}, $entry->{event_id} ];
    local $config->{access}->{write} = 1;
    my $dbh         = db::connect($config);
    my $results     = db::get($dbh, $query, $bind_values);

    if (scalar @$results > 1) {
        AssignError->throw(error =>
            "multiple assignments of project_id=$entry->{project_id}, studio_id=$entry->{studio_id}, series_id=$entry->{series_id}, event_id=$entry->{event_id}"
       );
    }
    if (scalar @$results == 1) {
        AssignError->throw(error =>
            "already assigned: project_id=$entry->{project_id}, studio_id=$entry->{studio_id}, series_id=$entry->{series_id}, event_id=$entry->{event_id}"
       )
    }

    $query = qq{
        insert into calcms_series_events (project_id, studio_id, series_id, event_id)
        values (?,?,?,?)
    };
    $bind_values =
      [ $entry->{project_id}, $entry->{studio_id}, $entry->{series_id}, $entry->{event_id} ];
    db::put($dbh, $query, $bind_values) || AssignError->throw(error => "could not assign event");
}

#unassign event from series
sub unassign_event($$) {
    my ($config, $entry) = @_;

    for ('project_id', 'studio_id', 'series_id', 'event_id') {
        ParamError->throw(error => "series:unassign_event: missing $_") unless defined $entry->{$_}
    };

    my $query = qq{
        delete from calcms_series_events
        where project_id=? and studio_id=? and series_id=? and event_id=?
    };
    my $bind_values = [ $entry->{project_id}, $entry->{studio_id}, $entry->{series_id}, $entry->{event_id} ];
    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    return db::put($dbh, $query, $bind_values) || AssignError->throw(error => "could not assign event");
}

# put series id to given events (for legacy handling)
# used by calendar
# TODO: optionally add project_id and studio_id to conditions
sub add_series_ids_to_events ($$) {
    my ($config, $events) = @_;

    #get event ids from given events
    my @event_ids = ();
    for my $event (@$events) {
        push @event_ids, $event->{event_id};
    }

    return if scalar @event_ids == 0;

    my @bind_values = @event_ids;
    my $event_ids = join(',', map { '?' } @event_ids);

    #query series ids
    local $config->{access}->{write} = 1;
    my $dbh   = db::connect($config);
    my $query = qq{
        select project_id, studio_id, series_id, event_id
        from calcms_series_events
        where event_id in ($event_ids)
    };
    my $results = db::get($dbh, $query, \@bind_values);
    my @results = @$results;
    return [] unless scalar @results > 0;

    #build hash of series ids by event ids
    my $assignments_by_event_id = {};
    for my $entry (@$results) {
        my $event_id = $entry->{event_id};
        $assignments_by_event_id->{$event_id} = $entry;
    }

    #fill in ids into events
    for my $event (@$events) {
        my $event_id   = $event->{event_id};
        my $assignment = $assignments_by_event_id->{$event_id};
        if (defined $assignment) {
            $event->{project_id} = $assignment->{project_id};
            $event->{studio_id}  = $assignment->{studio_id};
            $event->{series_id}  = $assignment->{series_id};
        }
    }
}

# check if user allowed to update series events
# evaluate permissions and consider editors directly assigned to series
sub can_user_update_events ($$) {
    my ($request, $options) = @_;

    my $config      = $request->{config};
    my $permissions = $request->{permissions};

    for ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "can_user_update_events: missing $_") unless defined $options->{$_}
    };
    ParamError->throw(error => "can_user_update_events: missing user") unless defined $request->{user};

    my $scope = update_events_scope($permissions);
    return 1 if $scope eq 'all';
    return 0 if $scope eq 'none';

    return is_series_assigned_to_user($request, $options);
}

# Reichweite von "Sendungen bearbeiten" (ohne Datenbank):
#   all  = alle Sendereihen des Studios (update_event_of_others, Admins; Planung)
#   own  = nur Sendereihen, in deren Redaktion der Nutzer ist (update_event_of_series)
#   none = keine
sub update_events_scope($) {
    my ($permissions) = @_;
    return 'all' if ($permissions->{update_event_of_others} // '') eq '1' || ($permissions->{is_admin} // '') eq '1';
    return 'own' if ($permissions->{update_event_of_series} // '') eq '1';
    return 'none';
}

# Audio zu einer Sendung hochladen: Recht upload_audio_recordings und die Sendungen der Sendereihe bearbeiten duerfen
# (Redaktion der Sendereihe oder Planung). Reichweite wie update_events_scope, ohne Recht 'none'.
sub upload_audio_scope($) {
    my ($permissions) = @_;
    return 'none' unless ($permissions->{upload_audio_recordings} // '') eq '1';
    return update_events_scope($permissions);
}

sub can_user_upload_audio ($$) {
    my ($request, $options) = @_;
    return 0 if upload_audio_scope($request->{permissions}) eq 'none';
    return can_user_update_events($request, $options);
}

# check if user allowed to create series events
# evaluate permissions and consider editors directly assigned to series
sub can_user_create_events ($$) {
    my ($request, $options) = @_;

    my $config      = $request->{config};
    my $permissions = $request->{permissions};

    for ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "can_user_create_events: missing $_") unless defined $options->{$_}
    };
    ParamError->throw(error => "can_user_create_events: missing user") unless defined $request->{user};

    return 1 if (defined $permissions->{create_event}) && ($permissions->{create_event} eq '1');
    return 1 if (defined $permissions->{is_admin})     && ($permissions->{is_admin} eq '1');
    return 0 if $permissions->{create_event_of_series} ne '1';

    return is_series_assigned_to_user($request, $options);
}

sub is_series_assigned_to_user ($$) {
    my ($request, $options) = @_;

    my $config      = $request->{config};
    my $permissions = $request->{permissions};

    for ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "is_series_assigned_to_user: missing $_") unless defined $options->{$_}
    };
    ParamError->throw(error => "is_series_assigned_to_user: missing user") unless defined $request->{user};

    my $series_users = series::get_users(
        $config,
        {
            project_id => $options->{project_id},
            studio_id  => $options->{studio_id},
            series_id  => $options->{series_id},
            name       => $request->{user}
        }
    );
    return 0 if scalar @$series_users == 0;
    return 1;
}

# check if user is assigned to studio where location matchs to event
# return 1 on success or error text
sub is_event_assigned_to_user ($$) {
    my ($request, $options) = @_;

    my $config = $request->{config};
    for ('project_id', 'studio_id', 'series_id', 'event_id') {
        ParamError->throw(error => "series:is_event_assigned_to_user: missing $_") unless defined $options->{$_}
    };
    ParamError->throw(error => "series:is_event_assigned_to_user: missing user") unless defined $request->{user};

    #check roles
    my $is_admin_here = ($request->{permissions}->{is_admin} // '') eq '1'
        && $options->{project_id} == ($request->{project_id} // -1)
        && $options->{studio_id}  == ($request->{studio_id}  // -1);
    my $user_studios = $is_admin_here
        ? studios::get($config, { project_id => $options->{project_id}, studio_id => $options->{studio_id} })
        : uac::get_studios_by_user($config, {
            project_id => $options->{project_id},
            studio_id  => $options->{studio_id},
            user       => $request->{user},
        });
    return "user is not assigned to studio" if scalar @$user_studios == 0;
    my $studio   = $user_studios->[0];
    my $location = $studio->{location};
    return "could not get studio location" if $location eq '';

    #TODO: replace legacy support
    my $events = series::get_events(
        $config,
        {
            project_id => $options->{project_id},
            studio_id  => $options->{studio_id},
            series_id  => $options->{series_id},
            event_id   => $options->{event_id},
            location   => $location,
            limit      => 1
        }
    );

    return
        "no event found for"
      . " project $options->{project_id},"
      . " studio $options->{studio_id},"
      . " location $location,"
      . " series $options->{series_id}"
      . " and event $options->{event_id}"
      if scalar @$events == 0;
    return 1;
}

sub get_rebuild_episodes ($$) {
    my ($config, $options) = @_;

    for ('project_id', 'studio_id', 'series_id') {
        ParamError->throw(error => "series:get_rebuild_episodes missing $_") unless defined $options->{$_}
    };

    # ignore project and studio as series can be used in multiple studios
    my $events = series::get_events(
        $config,
        {
            #project_id => $options->{project_id},
            #studio_id  => $options->{studio_id},
            series_id  => $options->{series_id},
            draft      => 0
        }
    );
    # Wiederholungen aus anderen Sendereihen behalten die Nummer ihrer Quelle
    my %own = map { $_->{event_id} => 1 } @$events;
    @$events = sort { $a->{start} cmp $b->{start} } grep { !$_->{recurrence} || $own{ $_->{recurrence} } } @$events;
    return $events unless @$events;

    my $events_by_episode = {};
    for my $event (@$events) {
        next unless $event->{episode};
        push @{ $events_by_episode->{$event->{episode}} }, $event;
    }

    my $done = {};
    my $episode = 0;
    $episode = $events->[0]->{episode} // 0;
    $episode -= 1;

    for my $i (0..$#$events){
        my $event = $events->[$i];
        next if $done->{$event->{id}};
        $episode++;
        # increase episode for not set values
        if (($event->{episode}//'') eq ''){
            $event->{old_episode} = $event->{episode};
            $event->{episode} = $episode;
            next;
        }
        # set new value to all episodes with same value
        for my $event2 (@{$events_by_episode->{$event->{episode}}}){
            $event2->{old_episode} = $event2->{episode};
            $event2->{episode} = $episode;
            $done->{$event2->{id}}=1;
        };
    }
    return $events;
}

# to find multiple recurrences this does not include the recurrence_count
# use events::get_key to add the recurrence
sub get_event_key ($) {
    my ($event) = @_;

    my $program     = $event->{program}     || '';
    my $series_name = $event->{series_name} || '';
    my $title       = $event->{title}       || '';
    my $user_title  = $event->{user_title}  || '';
    my $episode     = $event->{episode}     || '';

    my $key = '';
    $key .= $series_name if $series_name ne '';
    $key .= ' - ' if ($series_name ne '') && ($title ne '');
    $key .= $title if $title ne '';
    $key .= ': ' if ($title ne '') && ($user_title ne '');
    $key .= $user_title if $user_title ne '';
    $key .= ' #' . $episode if $episode ne '';
    return $key;
}

sub update_recurring_events ($$) {
    my ($config, $options) = @_;

    for ('project_id', 'studio_id', 'series_id', 'event_id') {
        ParamError->throw(error => "series:update_recurring:events: missing $_") unless defined $options->{$_}
    };

    my $events = series::get_events(
        $config,
        {
            #project_id => $options->{project_id},
            #studio_id  => $options->{studio_id},
            series_id  => $options->{series_id},
            draft      => 0
        }
    );
    @$events = sort { $a->{start} cmp $b->{start} } @$events;

    # recurrence (ID der Erstsendung) bleibt erhalten, wenn die Quelle in einer anderen Sendereihe liegt oder
    # dieselbe Folge hat. Sonst gelten Sendungen mit gleichem Schlüssel (Reihe, Titel, Folge) als Wiederholung.
    # Gezählt wird je Erstsendung innerhalb der Sendereihe: 0 = erste Ausstrahlung hier (a), 1 = b ...
    my %by_id = map { $_->{event_id} => $_ } @$events;
    my (%root_of_key, %count);
    for my $event (@$events) {
        my $id     = $event->{event_id};
        my $source = $event->{recurrence} || 0;
        my $linked = $source && $source != $id
            && (!$by_id{$source} || ($by_id{$source}->{episode} // '') eq ($event->{episode} // ''));
        my $key = get_event_key($event);
        $key = undef unless $key =~ /\#\d+$/;
        next unless $linked || defined $key;

        my $root = $linked ? $source : $root_of_key{$key} // $id;
        $root_of_key{$key} //= $root if defined $key;
        my $count = $count{$root}++ // 0;

        my ($recurrence, $rerun) = ($root, 1);
        if ($root == $id) {
            # Erstsendung: nur eine frühere Zählung zurücknehmen
            next unless $event->{recurrence} && $event->{recurrence_count};
            ($recurrence, $rerun) = (0, 0);
        }
        next if ($event->{recurrence} // 0) == $recurrence && ($event->{rerun} // '') eq $rerun
            && ($event->{recurrence_count} || 0) == $count;
        @$event{qw(recurrence recurrence_count rerun)} = ($recurrence, $count, $rerun);
        series::update_recurring_event($config, $event);
    }
}

sub update_recurring_event($$) {
    my ($config, $event) = @_;

    for ('event_id', 'recurrence', 'recurrence_count', 'rerun') {
        ParamError->throw(error => "series:update_recurring_event: missing $_") unless defined $event->{$_}
    };

    return unless $event->{event_id} =~ /^\d+$/;
    return unless $event->{recurrence} =~ /^\d+$/;
    return unless $event->{recurrence_count} =~ /^\d+$/;
    return unless $event->{rerun} =~ /^\d+$/;

    my $bind_values = [];
    push @$bind_values, $event->{recurrence};
    push @$bind_values, $event->{recurrence_count};
    push @$bind_values, $event->{rerun};
    push @$bind_values, $event->{id};

    my $update_sql = qq{
        update calcms_events
        set     recurrence=?, recurrence_count=?, rerun=?
        where    id=?
    };

    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    db::put($dbh, $update_sql, $bind_values);
}

#do not delete last line!
1;
