#!/usr/bin/perl
# Tests for lib/calcms/events.pm against an own, EMPTY test database (created from install/create.sql and emptied again
# at the end). Never point it at a database with data: the test stops if there is any table in it.
#
#   mysql -e "create database calcms_unittest; grant all on calcms_unittest.* to 'test'@'localhost' identified by 'test'"
#   CALCMS_TEST_DB=calcms_unittest CALCMS_TEST_USER=test CALCMS_TEST_PASSWORD=test prove -v test/events.t
#
# Optional: CALCMS_TEST_HOST (localhost), CALCMS_TEST_PORT (3306). Needs the Perl modules of the calcms server.
# Open defects are marked as TODO: they fail without failing the run. Once one is fixed, remove its TODO.

use strict;
use warnings;
use utf8;

use FindBin;
use lib "$FindBin::Bin/../lib/calcms";
use File::Spec ();
use File::Temp ();
use Test::More;

BEGIN {
    plan skip_all => 'set CALCMS_TEST_DB to an empty database' unless $ENV{CALCMS_TEST_DB};
    # the station time zone: Perl and the database must agree
    $ENV{TZ} = 'Europe/Berlin';
}

use events ();
use params ();
use aggregator ();
use calendar ();
use time ();
use db ();

# on the server config::read_config does this
time::set_time_zone('Europe/Berlin');

binmode Test::More->builder->$_, ':encoding(UTF-8)' for qw(output failure_output todo_output);

my $root = "$FindBin::Bin/..";
my %db   = (
    database => $ENV{CALCMS_TEST_DB},
    hostname => $ENV{CALCMS_TEST_HOST} // 'localhost',
    port     => $ENV{CALCMS_TEST_PORT} // 3306,
    user     => $ENV{CALCMS_TEST_USER} // '',
    password => $ENV{CALCMS_TEST_PASSWORD} // '',
);
my $archive = File::Temp->newdir;

# a fresh configuration per request, as on the server
sub config {
    my (%change) = @_;
    my $config = {
        access => {
            %db{qw(database hostname port password)},
            username       => $db{user},
            username_write => $db{user},
            password_write => $db{password},
            write          => 0,
        },
        date      => { time_zone => 'Europe/Berlin', day_starting_hour => 6, language => 'de' },
        locations => {
            local_media_url   => '/media', local_archive_dir => "$archive", listen_url => '/listen',
            base_url          => '/agenda/', base_domain => 'https://example.org',
            widget_render_url => '/programm', theme => 'default',
        },
        permissions => { result_limit => 100 },
        filter      => {},
        mapping     => { events => {} },
        project     => 'Testprojekt',
        controllers => { event => 'sendung', events => 'sendungen', domain => '/agenda/' },
    };
    for my $section (keys %change) {
        if (ref $change{$section}) {
            $config->{$section}->{$_} = $change{$section}->{$_} for keys %{ $change{$section} };
        } else {
            $config->{$section} = $change{$section};
        }
    }
    return $config;
}

# ---------- database ----------
my $dbh;

sub sql {
    my ($query, @values) = @_;
    return $dbh->do($query, undef, @values);
}

sub tables {
    return map { $_->[0] } @{ $dbh->selectall_arrayref('show tables') };
}

$dbh = DBI->connect("DBI:mysql:database=$db{database};host=$db{hostname};port=$db{port}",
    $db{user}, $db{password}, { RaiseError => 1, PrintError => 0, mysql_enable_utf8mb4 => 1 });
BAIL_OUT("database $db{database} is not empty, refusing to use it") if tables();

{
    local $ENV{MYSQL_PWD} = $db{password};
    open my $client, '|-', 'mysql', "-h$db{hostname}", "-P$db{port}", "-u$db{user}", $db{database}
        or BAIL_OUT("cannot run mysql: $!");
    open my $schema, '<:raw', "$root/install/create.sql" or BAIL_OUT("create.sql: $!");
    print {$client} $_ while <$schema>;
    close $client or BAIL_OUT('create.sql failed');
}
sql("set time_zone='Europe/Berlin'");
sql("set names utf8mb4");
sql('set foreign_key_checks=0');
sql("delete from $_") for tables();    # create.sql brings example data
sql('set foreign_key_checks=1');

END {
    if ($dbh && $dbh->{Active}) {
        my $result = $?;
        sql('set foreign_key_checks=0');
        sql("drop table $_") for tables();
        $? = $result;
    }
}

sql(q{insert into calcms_projects (project_id, name, title, start_date, end_date, subtitle, image, email)
      values (1, 'Testprojekt', 'Testprojekt', '2026-01-01', '2032-12-31', '', '', '')});
sql(q{insert into calcms_studios (id, name, description, location, stream, image)
      values (1, 'Studio Eins', '', 'eins', '', ''), (2, 'Studio Zwei', '', 'zwei', '', '')});

# event(id, start, end, column => value); start and end as 'YYYY-MM-DD HH:MM' or SQL expressions (\'now()')
sub event {
    my ($id, $start, $end, %column) = @_;
    %column = (project => 'Testprojekt', location => 'eins', published => 1, draft => 0,
        series_name => 'Reihe', title => "Sendung $id", %column);
    my @names  = sort keys %column;
    my @values = @column{@names};
    my @time   = map { ref $_ ? $$_ : $dbh->quote($_) } $start, $end;
    sql("insert into calcms_events (id, start, end, start_date, end_date, " . join(',', @names) . ") values (?, "
        . "$time[0], $time[1], date($time[0] - interval 6 hour), date($time[1] - interval 6 hour), "
        . join(',', ('?') x @names) . ')', $id, @values);
}

# relative to now, series "Phase": ended long ago, ended just now, running, soon, later
event(1, \'now() - interval 30 day', \'now() - interval 30 day + interval 1 hour', series_name => 'Phase');
event(2, \'now() - interval 3 hour', \'now() - interval 2 hour',                  series_name => 'Phase');
event(3, \'now() - interval 30 minute', \'now() + interval 30 minute',            series_name => 'Phase');
event(4, \'now() + interval 2 hour', \'now() + interval 3 hour',                  series_name => 'Phase');
event(5, \'now() + interval 3 day', \'now() + interval 3 day + interval 1 hour',  series_name => 'Phase');

# fixed dates in March 2031 (before the change to summer time); 3 March is a Monday
event(10, '2031-03-03 05:00', '2031-03-03 06:00', series_name => 'Nacht davor');
event(11, '2031-03-03 06:00', '2031-03-03 07:00', series_name => 'Frueh');
event(12, '2031-03-03 20:00', '2031-03-03 21:00', series_name => 'Abend', title => 'Folge zwölf #12b');
event(13, '2031-03-04 02:00', '2031-03-04 03:00', series_name => 'Nacht');
event(14, '2031-03-04 07:00', '2031-03-04 08:00', series_name => "Rock 'n' Roll", location => 'zwei',
    title => 'Anteil 100% Vinyl', content => 'Jazz');
event(15, '2031-03-09 05:30', '2031-03-09 06:30', series_name => 'Grenze');
event(16, '2031-03-10 12:00', '2031-03-10 13:00', series_name => '_single_', title => 'Einzeln');
event(17, '2031-03-31 12:00', '2031-03-31 13:00', series_name => 'Monatsende');
event(18, '2031-03-05 12:00', '2031-03-05 13:00', series_name => 'Entwurf', draft => 1);
event(19, '2031-03-06 12:00', '2031-03-06 13:00', series_name => 'Unveroeffentlicht', published => 0);
sql(q{insert into calcms_tags (name, event_id) values ('jazz', 14)});
sql(q{insert into calcms_series_events (project_id, studio_id, series_id, event_id) values (1, 2, 1, 14)});
sql(q{insert into calcms_audio_recordings (project_id, studio_id, event_id, active, path, size, rmsLeft, rmsRight,
      created_by) values (1, 1, 11, 1, 'intern/11.mp3', 1, 0, 0, 'redaktion')});

# templates are looked up relative to the directory of the public scripts
chdir "$root/website/agenda" or BAIL_OUT("$root/website/agenda: $!");

# ---------- helpers ----------
# the way all scripts call the module; %set overwrites checked parameters, as the planning software does
sub fetch {
    my ($url, %option) = @_;
    my $config = config(%{ $option{config} // {} });
    my $params = { template => 'no', %$url };
    my $checked = events::check_params($config, $params);
    $checked->{$_} = $option{set}->{$_} for keys %{ $option{set} // {} };
    my $request = { params => { original => $params, checked => $checked }, config => $config };
    return (events::get($config, $request), $config, $request);
}

sub ids {
    my ($results) = fetch(@_);
    return join ' ', map { $_->{event_id} } @$results;
}

sub is_ids {
    my ($url, $expected, $name, %option) = @_;
    my $got = eval { ids($url, %option) };
    my $error = $@;
    local $Test::Builder::Level = $Test::Builder::Level + 1;
    return is($got, $expected, $name) || ($error && diag("died: $error")) && 0;
}

sub check {
    my ($url, %config) = @_;
    return events::check_params(config(%config), {%$url});
}

# invalid and contradictory input must end with ParamError and a message naming the parameter
sub rejected {
    my ($url, $message, $name) = @_;
    $name //= join '&', map { "$_=$url->{$_}" } sort keys %$url;
    local $SIG{__WARN__} = sub { };
    my $ok = eval { check($url); 1 };
    my $error = $@;
    local $Test::Builder::Level = $Test::Builder::Level + 1;
    ok(!$ok && ref $error && $error->isa('ParamError') && index($error->message, $message) >= 0, $name)
        or diag($ok ? 'no error at all' : "error: $error");
}

my %march = (from_date => '2031-03-01', till_date => '2031-04-02');

# ---------- check_params ----------
subtest 'check_params: defaults and limits' => sub {
    my $checked = check({});
    is($checked->{phase}, 'future', 'default phase is upcoming');
    is($checked->{limit}, 100, 'default limit is result_limit');
    is($checked->{excerpt}, 'detailed', 'default excerpt');
    is($checked->{description}, 'text', 'default description');
    is(check({%march})->{phase}, 'all', 'a range shows all phases');
    is(check({ limit => 5 })->{limit}, 5, 'limit');
    is(check({ limit => 1000 })->{limit}, 100, 'limit is capped');
    is(check({ phase => $_ })->{phase}, 'ongoing', "phase=$_") for qw(running ongoing now);
    is(check({ phase => $_ })->{phase}, 'past', "phase=$_") for qw(completed past);
    is(check({ phase => $_ })->{phase}, 'future', "phase=$_") for qw(upcoming future);
    ok(!exists $checked->{published} && !exists check({ published => 'all', draft => 'all' })->{draft},
        'published and draft cannot be set from outside');
};

subtest 'check_params: invalid values' => sub {
    rejected({ $_->[0] => $_->[1] }, $_->[0]) for
        [ excerpt => 'x' ], [ description => 'x' ], [ limit => 'x' ], [ limit => '0' ], [ weekday => 9 ],
        [ weekday => '0' ], [ event_id => 'x' ], [ event_id => '100abc' ], [ phase => 'x' ], [ order => 'x' ],
        [ from_time => 'x' ], [ till_time => '24:00' ], [ running_at => 'x' ], [ running_at => '2031-03-03' ],
        [ time => 'x' ], [ date => 'x' ], [ date => '2031-13-01' ], [ date => '2031-02-30' ], [ date => '2031-03-03x' ],
        [ from_date => 'abc' ], [ till_date => '2031-02-31' ], [ month => '2031-13' ], [ last_days => '-1' ],
        [ next_days => 'x' ], [ project_id => 'abc' ], [ studio_id => '1x' ], [ date_range_include => 'x' ],
        [ all_recordings => 'x' ], [ tag => 'a b' ], [ series_name => 'a;b' ], [ template => 'gibtsnicht' ];
    rejected({ project => 'x' }, 'unknown project');
    rejected({ project_name => 'x' }, 'project_name');
    rejected({ studio_name => 'x' }, 'studio_name');
    rejected({ project => 'Testprojekt', project_id => 2 }, 'project_id');
};

subtest 'check_params: contradictions' => sub {
    my %range = (from_date => '2031-03-01', till_date => '2031-03-05');
    rejected({ date => '2031-03-03', %$_ }, 'date cannot be combined') for
        { from_date => '2031-03-01' }, { till_date => '2031-03-05' }, { from_time => '10:00' }, { weekday => 1 },
        { month => '2031-03' };
    rejected({ month => '2031-03', from_date => '2031-03-01' }, 'month cannot be combined');
    rejected({ event_id => 11, %$_ }, 'event_id cannot be combined') for
        { date => '2031-03-03' }, {%range}, { weekday => 1 }, { time => 'now' }, { last_days => 3 };
    rejected({ event_id => 11, phase => 'completed' }, 'event_id cannot be combined');
    rejected({ running_at => '2031-03-03 20:00', %$_ }, 'running_at cannot be combined') for
        { date => '2031-03-03' }, {%range}, { phase => 'completed' }, { phase => 'running' }, { limit => 5 },
        { order => 'desc' }, { date_range_include => '0' };
    rejected({ running_at => '2031-03-03 20:00', time => 'now' }, 'time cannot be combined');
    rejected({ time => '20:00', %$_ }, 'time cannot be combined') for
        {%range}, { phase => 'upcoming' }, { limit => 2 };
    rejected({ time => 'now', phase => 'completed' }, 'time=now cannot be combined');
    rejected({ time => 'now', date => 'today' }, 'time=now cannot be combined');
    rejected({ time => 'future', phase => 'running' }, 'time=future cannot be combined');
    rejected({ from_time => '10:00' }, 'from_time needs from_date');
    rejected({ till_time => '10:00' }, 'till_time needs till_date');
    rejected({ from_date => '2031-03-05', till_date => '2031-03-01' }, 'after till_date');
    rejected({ from_date => '2031-03-05', till_date => '2031-03-05', till_time => '03:00' }, 'after till_date');
    rejected({ last_days => 3, next_days => 3 }, 'last_days cannot be combined');
    rejected({ last_days => 3, phase => 'upcoming' }, 'last_days cannot be combined');
    rejected({ next_days => 3, phase => 'completed' }, 'next_days cannot be combined');
};

subtest 'check_params: accepted forms' => sub {
    ok(eval { check($_->[1]); 1 }, $_->[0]) || diag($@) for
        [ 'empty values count as not given', { date => '', phase => '', limit => '', weekday => '', event_id => '' } ],
        [ 'unknown names are ignored', { seires_name => 'x', utm_source => 'x', print => '1' } ],
        [ 'event_id with phase=all', { event_id => 11, phase => 'all' } ],
        [ 'running_at as the route event/running/ adds it', { running_at => '2031-03-03 20:00', limit => 1 } ],
        [ 'time=now with phase=running', { time => 'now', phase => 'running' } ],
        [ 'an empty range', { from_date => '2031-03-03', from_time => '06:00', till_date => '2031-03-03', till_time => '06:00' } ],
        [ 'last_days with phase=completed', { last_days => 3, phase => 'completed' } ];
    my $url = { time => '20:30', date => '2031-03-03' };
    check($url);
    is_deeply($url, { time => '20:30', date => '2031-03-03' }, 'the request itself is not changed');
    is(check({ date => '3.3.2031' })->{date}, '2031-03-03', 'DD.MM.YYYY');
    my $march = check({ month => '2031-03' });
    is("$march->{from_date} $march->{till_date} $march->{phase}", '2031-03-01 2031-04-01 all', 'month');
    my $today = time::get_event_date(config());
    is(check({ date => 'tomorrow' })->{date}, time::add_days_to_date($today, 1), 'date=tomorrow');
    is(check({ date => 'yesterday' })->{date}, time::add_days_to_date($today, -1), 'date=yesterday');
    is(check({ date => 'today' })->{date}, 'today', 'date=today stays');
    is(check({ date => '2031-03-03' })->{phase}, 'all', 'a day shows all phases');
};

subtest 'aggregator: invalid and contradictory requests' => sub {
    for my $url ({ from_date => 'abc' }, { month => '2031-03', date => '2031-03-03' },
        { previous_series => 11, event_id => 12 }, { previous_series => 11, next_series => 11 },
        { today => '1', date => '2031-03-03' }, { event_id => 11, date => '2031-03-03' })
    {
        my $name = join '&', map { "$_=$url->{$_}" } sort keys %$url;
        ok(!eval { aggregator::check_params(config(), {%$url}); 1 } && ref $@ && $@->isa('ParamError'), $name);
    }
};

subtest 'status 400' => sub {
    local $ENV{REQUEST_METHOD} = 'GET';
    my $out = '';
    {
        local *STDOUT;
        open STDOUT, '>', \$out;
        ok(!params::or_bad_request(sub { check({ date => 'x' }) }), 'reports the failure');
    }
    like($out, qr/\AStatus: 400\n.*text\/plain.*\n\ninvalid date\n\z/s, 'status, type and message');
    delete $ENV{REQUEST_METHOD};
    ok(!eval { params::or_bad_request(sub { check({ date => 'x' }) }); 1 }, 'outside the web server (cron) it dies');
    ok(params::or_bad_request(sub { check({}) }), 'valid input passes');
};

# ---------- phases ----------
my %phase = (series_name => 'Phase');
subtest 'phase' => sub {
    is_ids({%phase}, '3 4 5', 'default: running and coming, no ended ones');
    is_ids({ %phase, phase => 'upcoming' }, '3 4 5', 'upcoming');
    is_ids({ %phase, limit => 1 }, '3', 'the limit counts only events not yet ended');
    is_ids({ %phase, phase => 'completed' }, '2 1', 'completed: ended ones, newest first, also those of today');
    is_ids({ %phase, phase => 'running' }, '3', 'running');
    is_ids({ %phase, phase => 'all' }, '1 2 3 4 5', 'all');
    is_ids({ %phase, time => 'now' }, '3', 'time=now');
    is(check({ %march, phase => 'completed' })->{phase}, 'past', 'completed within a range');
    is_ids({ %march, phase => 'completed' }, '', 'completed within a future range: nothing');
    is_ids({ date => '2031-03-03', phase => 'upcoming' }, '11 12 13', 'upcoming applies to a day too');
    is_ids({ date => '2031-03-03', phase => 'completed' }, '', 'completed applies to a day too');
};

# ---------- dates ----------
subtest 'date and ranges' => sub {
    is_ids({ date => '2031-03-03' }, '11 12 13', 'broadcast day: from 06:00 to 06:00 of the next day');
    is_ids({ date => '2031-03-02' }, '10', 'the night before belongs to the day before');
    is_ids({ from_date => '2031-03-03', till_date => '2031-03-04' }, '11 12 13', 'till_date is not included');
    is_ids({ from_date => '2031-03-03', from_time => '20:00', till_date => '2031-03-04', till_time => '02:00' },
        '12', 'with times: from <= start < till');
    is_ids({ from_date => '2031-03-09', till_date => '2031-03-10', date_range_include => 1 }, '15',
        'date_range_include: an event running over the start is included');
    is_ids({ %march, weekday => 2 }, '14', 'weekday (Tuesday): without the night of the broadcast day before');
    is_ids({ %march, weekday => 1 }, '11 12 13 16 17', 'weekday (Monday) includes its night until 06:00');
    is_ids({ %march, weekday => 7 }, '10', 'weekday (Sunday): an event on Monday before 06:00 is still Sunday');
    is_ids({ running_at => '2031-03-03 20:30' }, '12', 'running_at');
    is_ids({ time => '20:30', date => '2031-03-03' }, '12', 'time=HH:MM with date');
    is_ids({ running_at => '2031-03-03 21:00' }, '', 'running_at: the end does not belong to the event');
    is_ids({ date => 'tomorrow', series_name => 'Phase' }, '', 'date=tomorrow filters');
    {
        local $TODO = 'without times the boundary counts differently with date_range_include';
        is_ids({ from_date => '2031-03-03', till_date => '2031-03-04', date_range_include => 1 }, '11 12 13',
            'an event ending exactly at the start is not part of the range');
    }
};

# with day_starting_hour 24 the running broadcast day is always yesterday, so it differs from the calendar day
subtest 'today is the running broadcast day' => sub {
    my %late = (date => { day_starting_hour => 24 });
    my $day  = time::get_event_date(config(%late));
    isnt($day, time::time_to_date(time()), 'broadcast day and calendar day differ here');
    for my $case (['no date', {}], ['date=today', { date => 'today' }], ['today=1', { today => '1' }]) {
        is(aggregator::check_params(config(%late), { %{ $case->[1] } })->{date}, $day, "aggregator: $case->[0]");
    }
    my ($first, $last) = time::month_range(time::split_date($day));
    my @month = ($first, time::add_days_to_date($last, 1));
    my $month = aggregator::check_params(config(%late), { month => 'this' });
    is_deeply([ @$month{qw(from_date till_date)} ], \@month, 'aggregator: month=this');
    for my $case (['no date', {}], ['date=today', { date => 'today' }]) {
        is(calendar::check_params(config(%late), { %{ $case->[1] } })->{date}, $day, "calendar: $case->[0]");
    }
    for my $case ([ 'tomorrow', 1 ], [ 'yesterday', -1 ]) {
        my ($word, $offset) = @$case;
        my $expected = time::add_days_to_date($day, $offset);
        is(calendar::check_params(config(%late), { date => $word })->{date}, $expected, "calendar: date=$word");
        for my $name (qw(date from_date till_date)) {
            is(aggregator::check_params(config(%late), { $name => $word })->{$name}, $expected,
                "aggregator: $name=$word");
        }
    }
    is(calendar::check_params(config(%late), { date => '2031-03-03' })->{date}, '2031-03-03', 'calendar: a given date');
    my $config  = config(%late);
    my $request = { config => $config, params => { checked => calendar::check_params($config, {}) } };
    my $page    = calendar::get($config, $request);
    my @today   = grep { ($_->{class} // '') =~ /calcms_today/ }
        map { @{ $_->{days} } } @{ $page->{week_and_days} };
    is_deeply([ map { $_->{date} } @today ], [$day], 'calendar without date shows and marks the broadcast day');
    ok(length(calendar::render($config, $request, $page)) > 0, 'calendar renders');
};

# an event which started on an earlier broadcast day and is still running
subtest 'the list of today includes the running event of an earlier day' => sub {
    event(30, \'now() - interval 48 hour', \'now() + interval 1 hour', series_name => 'Lang');
    my $day = time::get_event_date(config());
    is_ids({ date => 'today', series_name => 'Lang' }, '30', 'date=today');
    is_ids({ date => $day, series_name => 'Lang' }, '30', 'the date of today gives the same list');
    is_ids({ date => time::add_days_to_date($day, 1), series_name => 'Lang' }, '', 'not for another day');
    for my $date ('today', $day) {
        my ($results, $config, $request) = fetch({ date => $date, series_name => 'Lang', template => 'event_list.html' });
        like(events::render($config, $request, $results), qr/data-first-date="$day"/,
            "earlier days are loaded from today on (date=$date)");
    }
    sql('delete from calcms_events where id = 30');
};

subtest 'playlist/utc builds its JSON itself' => sub {
    require JSON;
    event(31, '2031-03-20 12:00', '2031-03-20 13:00', series_name => q{Rock 'n' Roll}, title => q{Teil "eins" \\ ü});
    my $read = sub {
        my (%url) = @_;
        my ($results, $config, $request) = fetch({ template => 'event_utc_time.json', phase => 'all', %url });
        my $out = events::render($config, $request, $results);
        like($out, qr{^Content-type:application/json.*\nAccess-Control-Allow-Origin: \*\n\n}s, 'JSON header');
        my ($body) = $out =~ /\n\n(.*)/s;
        return JSON->new->decode($body);
    };
    # 20 March 2031 12:00 in Berlin (winter time) is 11:00 UTC
    is_deeply($read->(event_id => 31),
        { time_zone => 'Europe/Berlin', events => [ { start => '1931770800', end => '1931774400',
            series_name => q{Rock 'n' Roll}, title => q{Teil "eins" \ ü} } ] },
        'UTC seconds; quotes, backslash and umlaut survive');
    is_deeply($read->(series_name => 'gibt es nicht'), { time_zone => 'Europe/Berlin', events => [] },
        'no event: empty list');
    sql('delete from calcms_events where id = 31');
};

subtest 'month and weekday views include their last day' => sub {
    my $params = aggregator::check_params(config(), { month => '2031-03' });
    my %range  = map { $_ => $params->{$_} } qw(from_date till_date);
    like(ids({%range}), qr/\b17\b/, '/programm/sendungen/2031-03.html shows 31 March');

    # the weekday links of the calendar; 31 March 2031 is a Monday
    my $config  = config();
    my $request = { config => $config,
        params => { checked => calendar::check_params($config, { date => '2031-03-03' }) } };
    my $monday = calendar::get($config, $request)->{weekdays}->[0];
    like(ids({ from_date => $monday->{start_date}, till_date => $monday->{end_date}, weekday => 1 }), qr/\b17\b/,
        'calendar link "Monday" includes Monday 31 March');
};

# ---------- filters ----------
subtest 'filters' => sub {
    is_ids({ %march, location => 'zwei' }, '14', 'location');
    is_ids({ %march, title => 'Vinyl' }, '14', 'title');
    is_ids({ %march, tag => 'jazz' }, '14', 'tag');
    is_ids({ %march, search => 'jazz' }, '14', 'search in the text');
    is_ids({ %march, series_name => "Rock 'n' Roll" }, '14', 'series_name');
    is_ids({ %march, series_name => 'Rock n Roll' }, '14', 'series_name: special characters may differ');
    is_ids({ %march, series_name => 'Rock ?n? Roll' }, '14', 'series_name: special characters replaced');
    is_ids({ %march, series_name => 'Rock Roll' }, '', 'series_name: letters must not differ');
    is_ids({ %march, series_name => 'R ck n R ll' }, '', 'series_name: a blank does not stand for a letter');
    is_ids({ %march, studio_id => 2 }, '14', 'studio_id');
    is_ids({ %march, project_id => 1 }, '14', 'project_id');
    is_ids({ %march, project => 'Testprojekt', location => 'zwei' }, '14', 'project');
    is_ids({ %march, order => 'desc', limit => 2 }, '17 16', 'order and limit');
    is_ids({%march}, '10 11 12 13 14 15 16 17', 'drafts and unpublished events are not public');
    is_ids({ event_id => 11 }, '11', 'event_id');
    is_ids({ event_id => 18 }, '', 'event_id of a draft');
    is_ids({ event_id => 19 }, '', 'event_id of an unpublished event');
    is_ids({%march}, '10 11 12 13 14 18 19 15 16 17', 'planning software: all of them',
        set => { published => 'all', draft => 'all' });
    is_ids({ %march, exclude_locations => 1 }, '10 11 12 13 15 16 17', 'excluded location',
        config => { filter => { locations_to_exclude => 'zwei' } });
    is_ids({ %march, exclude_projects => 1 }, '', 'excluded project',
        config => { filter => { projects_to_exclude => 'Testprojekt' } });
    is_ids({ %march, exclude_locations => 1 }, '10 11 12 13 15 16 17', 'excluded locations "x, zwei"',
        config => { filter => { locations_to_exclude => 'x, zwei' } });
    is_ids({ %march, tag => 'jazz', active_recording => 1 }, '14', 'tag together with active_recording');
    is_ids({ %march, search => '100%' }, '14', 'search for "100%"');
    is_ids({ %march, search => '100% vinyl' }, '14', 'search: % inside a text');
    is_ids({ %march, search => '1_0' }, '', 'search: _ is no wildcard');
};

# ---------- result fields ----------
subtest 'result fields' => sub {
    my ($results) = fetch({ event_id => 12 });
    my $event = $results->[0];
    is($event->{episode}, 12, 'episode taken from the title');
    is($event->{rerun}, 'b', 'rerun taken from the title');
    is($event->{title}, 'Folge zwölf', 'title without the number');
    is($event->{full_title}, 'Abend - Folge zwölf #12', 'full_title');
    is($event->{day}, '2031-03-03', 'broadcast day');
    is($event->{start_date}, '2031-03-03', 'calendar date');
    ($results) = fetch({ event_id => 16 });
    is($results->[0]->{series_name}, '', '_single_ is no series name');
    ($results) = fetch({ event_id => 13 });
    is($results->[0]->{day}, '2031-03-03', 'night event: broadcast day');
    ($results) = fetch({ event_id => 10 }, config => { date => { day_starting_hour => 4 } });
    is($results->[0]->{day}, '2031-03-03', 'day with day_starting_hour 4');
};

subtest 'neighbours and running event' => sub {
    my ($results) = fetch({ event_id => 12 });
    is($results->[0]->{prev_event_id}, 11, 'previous event');
    is($results->[0]->{next_event_id}, 13, 'next event');
    is(events::get_next_event_of_series($dbh, config(), { event_id => 2 }), 3, 'next of the series');
    is(events::get_previous_event_of_series($dbh, config(), { event_id => 2 }), 1, 'previous of the series');
    is(events::get_running_event_id($dbh, config()), 3, 'running event');
    ($results) = fetch({%phase});
    is($results->[0]->{is_running}, 1, 'the running event is marked');

    event(30, \'now() - interval 50 minute', \'now() + interval 10 minute', draft => 1, series_name => 'Verdeckt');
    is(events::get_running_event_id($dbh, config()), 3, 'a draft does not hide the public running event');
    sql('update calcms_events set draft=0, published=0 where id=30');
    is(events::get_running_event_id($dbh, config()), 3, 'an unpublished event neither');
    sql(q{update calcms_events set published=1, location='zwei' where id=30});
    my %filter = (filter => { locations_to_exclude => 'zwei' });
    is(events::get_running_event_id($dbh, config(%filter), { exclude_locations => 1 }), 3,
        'nor an event of an excluded location');
    is(events::get_running_event_id($dbh, config(%filter)), 30, 'without the exclusion it counts');
    sql('delete from calcms_events where id=30');
};

# ---------- recordings ----------
subtest 'recordings' => sub {
    my ($results) = fetch({ event_id => 11 }, set => { all_recordings => 1 });
    is($results->[0]->{recordings}->[0]->{path}, 'intern/11.mp3', 'all_recordings for internal use');
    local $TODO = 'empty result ends with a SQL error; visitors can request internal data';
    is_ids({ date => '1999-01-01', all_recordings => 1 }, '', 'all_recordings without events');
    ok(!check({ all_recordings => 1 })->{all_recordings}, 'all_recordings cannot be set from outside');
};

# ---------- calendar ----------
subtest 'get_by_date_range (calendar)' => sub {
    my $days = sub {
        my $used = events::get_by_date_range($dbh, config(), '2031-03-03', '2031-03-10', {});
        return join ' ', sort map { substr $_->{start_date}, 8 } @$used;
    };
    like($days->(), qr/^03 04 .*08/, 'broadcast days with events');
    like($days->(), qr/\b10\b/, 'last day');
    unlike($days->(), qr/\b05\b/, 'a day with a draft only');
    # beginnt genau mit dem Sendetag nach dem Zeitraum
    event(32, '2031-03-11 06:00', '2031-03-11 07:00', series_name => 'Danach');
    unlike($days->(), qr/\b11\b/, 'the day after the range');
    sql('delete from calcms_events where id=32');
};

# ---------- render ----------
subtest 'render' => sub {
    my $render = sub {
        my ($url) = @_;
        my $config = config();
        my $params = { template => 'event_list.html', excerpt => 'none', description => 'none', %$url };
        my $request = { params => { original => $params, checked => events::check_params($config, $params) } };
        return events::render($config, $request, events::get($config, $request));
    };
    my $html = $render->({ date => '2031-03-03' });
    like($html, qr/data-first-date="2031-03-03"/, 'first broadcast day');
    like($html, qr/data-last-date="2031-03-03"/, 'last broadcast day: the night still belongs to it');
    $html = eval { $render->({ date => '1999-01-01' }) };
    ok(defined $html, 'empty list') or diag($@);
    {
        local $TODO = 'a limit set by the caller is cut to result_limit without notice';
        is_ids({ %march, limit => 500 }, '10 11 12 13 14 15 16 17', 'planning calendar asks for 500 events',
            config => { permissions => { result_limit => 3 } }, set => { phase => 'all' });
    }
};

done_testing;
