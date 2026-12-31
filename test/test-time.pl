#!/usr/bin/env perl

use strict;
use warnings;
use Test::More;
use Test::Exception;
use lib '../lib/calcms/';
use utf8;

# Mock config module if it doesn't exist
BEGIN {
    unless (eval { require config; 1 }) {
        package config;
        our %config = (
            date => {
                language => 'en',
                day_starting_hour => 4,
            }
        );
        $INC{'config.pm'} = 1;
    }
}

# Mock TimeCalcError exception class
BEGIN {
    package TimeCalcError;
    use base 'Error::Simple';
    sub throw {
        my ($class, %args) = @_;
        die bless { error => $args{error} }, $class;
    }
    $INC{'TimeCalcError.pm'} = 1;
    package main;
}

# Load the time module
BEGIN {
    use_ok('time') || BAIL_OUT("Cannot load time module");
}

# Zeitzone der Anwendung (sonst aus config date.time_zone); die Zeitzone des Systems spielt keine Rolle
time::set_time_zone('Europe/Berlin');

# Test normalize_datetime
subtest 'normalize_datetime' => sub {
    is(time::normalize_datetime('2024-12-18 14:30:45'), '2024-12-18 14:30:45', 'Full datetime');
    is(time::normalize_datetime('2024-1-5 9:05:03'), '2024-01-05 09:05:03', 'Pads single digits');
    is(time::normalize_datetime('2024-12-18T14:30'), '2024-12-18 14:30:00', 'T separator, no seconds');
    is(time::normalize_datetime('2024-12-18'), '2024-12-18 00:00:00', 'Date only (time defaults to 00:00:00)');
    dies_ok { time::normalize_datetime('') } 'Empty string dies';
    dies_ok { time::normalize_datetime('2024-02-30 10:00') } 'Invalid date dies';

    done_testing();
};

# Test days_between
subtest 'days_between' => sub {
    is(time::days_between('2024-02-28', '2024-03-01'), 2, 'Across leap day');
    is(time::days_between('2024-03-01 23:00:00', '2024-02-28'), -2, 'Negative, time ignored');
    is(time::days_between('invalid', '2024-03-01'), undef, 'Unreadable date returns undef');
    is(time::days_between('2024-02-30', '2024-03-01'), undef, 'Invalid date returns undef');

    done_testing();
};

# Test _add_seconds_wallclock / add_seconds_to_datetime
subtest 'seconds: on the clock and elapsed' => sub {
    is(time::_add_seconds_wallclock('2024-12-31 23:30:00', 1800), '2025-01-01 00:00:00', 'Crosses year');
    is(time::_add_seconds_wallclock('2024-03-31 01:30:00', 3600), '2024-03-31 02:30:00', 'Wall clock, no time zone');
    is(time::_add_seconds_wallclock('invalid', 60), undef, 'Unreadable returns undef');
    is(time::add_seconds_to_datetime('2024-03-31 01:30:00', 3600), '2024-03-31 03:30:00', 'Elapsed across spring');
    is(time::add_seconds_to_datetime('2024-12-31 23:59:00', 119.9), '2025-01-01 00:00:59', 'Fractions dropped');
    dies_ok { time::add_seconds_to_datetime('invalid', 60) } 'Unreadable start dies';

    done_testing();
};

# Test datetime_to_rfc5545
subtest 'datetime_to_rfc5545' => sub {
    is(time::datetime_to_rfc5545('2023-12-25 09:30:00'), '20231225T093000', 'Space separator');
    is(time::datetime_to_rfc5545('2023-12-25T09:30:00'), '20231225T093000', 'T separator');
    is(time::datetime_to_rfc5545('2023-12-25 09:30'), '20231225T093000', 'Without seconds');
    is(time::datetime_to_rfc5545('2023-12-25'), '20231225T000000', 'Date only');
    dies_ok { time::datetime_to_rfc5545('') } 'Empty value dies';

    done_testing();
};

# Test program_date
subtest 'program_date' => sub {
    is(time::program_date('2024-12-18 05:59:59', 6), '2024-12-17', 'Before day start: previous day');
    is(time::program_date('2024-12-18 06:00:00', 6), '2024-12-18', 'From day start: same day');
    is(time::program_date('2025-01-01 00:30:00', 6), '2024-12-31', 'Previous year');

    done_testing();
};

# Test array_to_date
subtest 'array_to_date' => sub {
    my $result = time::array_to_date([2024, 12, 18]);
    is($result, '2024-12-18', 'Convert array to date');

    $result = time::array_to_date(2024, 12, 18);
    is($result, '2024-12-18', 'Convert individual values to date');

    $result = time::array_to_date(2024, 1, 5);
    is($result, '2024-01-05', 'Properly pad single digits');

    done_testing();
};

# Test array_to_time_hm
subtest 'array_to_time_hm' => sub {
    my $result = time::array_to_time_hm([2024, 12, 18, 14, 30, 45]);
    is($result, '14:30', 'Extract time HH:MM from datetime array');

    $result = time::array_to_time_hm(9, 5);
    is($result, '09:05', 'Convert individual values with padding');

    done_testing();
};

# Test datetime_to_time
subtest 'datetime_to_time' => sub {
    my $dt = '2024-12-18 14:30:45';
    my $time = time::datetime_to_time($dt);
    ok($time > 0, 'Convert datetime to unix timestamp');

    # Verify round-trip conversion
    my $dt_back = time::time_to_datetime($time);
    is($dt_back, $dt, 'Round-trip datetime -> time -> datetime');

    eval { time::datetime_to_time('invalid') };
    ok($@, 'Invalid datetime throws error');
    like($@->{error}, qr/no valid date time/, 'Error message contains expected text');

    done_testing();
};

# Test time_to_datetime
subtest 'time_to_datetime' => sub {
    my $time = 1734528645;    # 2024-12-18 14:30:45 in Europe/Berlin (Zeitzone der Anwendung)
    my $result = time::time_to_datetime($time);
    is($result, '2024-12-18 14:30:45', 'Convert unix time to datetime');

    # Test with current time (no argument)
    $result = time::time_to_datetime();
    like($result, qr/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/, 'Current time format');

    done_testing();
};

# Test time_to_date
subtest 'time_to_date' => sub {
    my $time = 1734528645;    # 2024-12-18 14:30:45 in Europe/Berlin (Zeitzone der Anwendung)
    my $result = time::time_to_date($time);
    is($result, '2024-12-18', 'Convert unix time to date');

    done_testing();
};

# Test add_days_to_datetime
subtest 'add_days_to_datetime' => sub {
    my $result = time::add_days_to_datetime('2024-12-18 14:30:45', 5);
    is($result, '2024-12-23 14:30:45', 'Add 5 days');

    $result = time::add_days_to_datetime('2024-12-18 14:30:45', -5);
    is($result, '2024-12-13 14:30:45', 'Subtract 5 days');

    $result = time::add_days_to_datetime('2024-12-18 14:30:45', 0);
    is($result, '2024-12-18 14:30:45', 'Add 0 days (no change)');

    # Test month rollover
    $result = time::add_days_to_datetime('2024-12-30 14:30:45', 5);
    is($result, '2025-01-04 14:30:45', 'Add days across year boundary');

    done_testing();
};

# Test add_minutes_to_datetime
subtest 'add_minutes_to_datetime' => sub {
    my $result = time::add_minutes_to_datetime('2024-12-18 14:30:45', 45);
    is($result, '2024-12-18 15:15:45', 'Add 45 minutes');

    $result = time::add_minutes_to_datetime('2024-12-18 23:50:00', 20);
    is($result, '2024-12-19 00:10:00', 'Add minutes across day boundary');

    $result = time::add_minutes_to_datetime('2024-12-18 14:30:45', -15);
    is($result, '2024-12-18 14:15:45', 'Subtract minutes');

    done_testing();
};

# Test add_days_to_date
subtest 'add_days_to_date' => sub {
    my $result = time::add_days_to_date('2024-12-18', 7);
    is($result, '2024-12-25', 'Add 7 days to date');

    $result = time::add_days_to_date('2024-12-25', 10);
    is($result, '2025-01-04', 'Add days across year boundary');

    done_testing();
};

# Test date_cond
subtest 'date_cond' => sub {
    my $result = time::date_cond('2024-12-18');
    is($result, '2024-12-18', 'Valid date unchanged');

    $result = time::date_cond('2024-1-5');
    is($result, '2024-01-05', 'Single digit month/day formatted');

    $result = time::date_cond('today');
    is($result, 'today', 'Special keyword "today" preserved');

    $result = time::date_cond('');
    is($result, '', 'Empty string returns empty');

    $result = time::date_cond('invalid');
    is($result, '', 'Invalid date returns empty');

    done_testing();
};

# Test time_cond
subtest 'time_cond' => sub {
    my $result = time::time_cond('14:30:45');
    is($result, '14:30:45', 'Valid time with seconds');

    $result = time::time_cond('9:5');
    is($result, '09:05:00', 'Single digit hour/minute formatted, seconds added');

    $result = time::time_cond('');
    is($result, '', 'Empty string returns empty');

    $result = time::time_cond('now');
    like($result, qr/^\d{2}:00$/, 'Special keyword "now" returns current hour');

    done_testing();
};

# Test check_date
subtest 'check_date' => sub {
    my $result = time::check_date('2024-12-18');
    is($result, '2024-12-18', 'ISO format date');

    $result = time::check_date('18.12.2024');
    is($result, '2024-12-18', 'German format converted to ISO');

    $result = time::check_date('today');
    is($result, 'today', 'Special keyword preserved');

    $result = time::check_date('tomorrow');
    is($result, 'tomorrow', 'Special keyword preserved');

    $result = time::check_date('');
    is($result, '', 'Empty string returns empty');

    $result = time::check_date('invalid');
    is($result, -1, 'Invalid date returns -1');

    done_testing();
};

# Test check_time
subtest 'check_time' => sub {
    my $result = time::check_time('14:30');
    is($result, '14:30', 'Valid time');

    $result = time::check_time('now');
    is($result, 'now', 'Special keyword preserved');

    $result = time::check_time('');
    is($result, '', 'Empty string returns empty');

    eval { time::check_time('invalid') };
    ok($@, 'Invalid time throws error');

    done_testing();
};

# Test datetime_to_utc_datetime
subtest 'datetime_to_utc_datetime' => sub {
    my $result = time::datetime_to_utc_datetime('2023-12-19 16:33:20', 'Europe/Berlin');
    like($result, qr/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/, 'UTC datetime format');
    is($result, '2023-12-19T15:33:20Z', 'Berlin winter time converts to UTC');

    is(time::datetime_to_utc_datetime('2024-07-01 12:00:00', 'Europe/Berlin'), '2024-07-01T10:00:00Z', 'Summer time');

    done_testing();
};
# Test getDurations
subtest 'getDurations' => sub {
    my $durations = time::durations();
    is(ref($durations), 'ARRAY', 'Returns array reference');
    ok(scalar(@$durations) > 0, 'Array is not empty');
    is($durations->[0], 5, 'First duration is 5 (0 is not selectable)');
    is($durations->[-1], 1440, 'Last duration is 1440 (24 hours)');

    done_testing();
};

# Test getWeekdayNames
subtest 'getWeekdayNames' => sub {
    my $names_en = time::weekday_names('en');
    is(scalar(@$names_en), 7, 'Returns 7 weekday names');
    is($names_en->[0], 'Monday', 'First day is Monday (en)');

    my $names_de = time::weekday_names('de');
    is($names_de->[0], 'Montag', 'First day is Montag (de)');

    my $names_default = time::weekday_names();
    is_deeply($names_default, $names_en, 'Default is English');

    done_testing();
};

# Test getWeekdayNamesShort
subtest 'getWeekdayNamesShort' => sub {
    my $names_en = time::weekday_names_short('en');
    is(scalar(@$names_en), 7, 'Returns 7 abbreviated weekday names');
    is($names_en->[0], 'Mo', 'First day abbreviation is Mo (en)');

    my $names_de = time::weekday_names_short('de');
    is($names_de->[0], 'Mo', 'First day abbreviation is Mo (de)');

    done_testing();
};

# Test getMonthNamesShort
subtest 'getMonthNamesShort' => sub {
    my $names_en = time::month_names_short('en');
    is(scalar(@$names_en), 12, 'Returns 12 abbreviated month names');
    is($names_en->[0], 'Jan', 'First month abbreviation is Jan (en)');

    my $names_de = time::month_names_short('de');
    is($names_de->[2], 'Mär', 'March abbreviation is Mär (de)');

    done_testing();
};

# Test time_format
subtest 'time_format' => sub {
    my $result = time::time_format('2024-12-18 14:30:45');
    is($result, '14:30', 'Extract HH:MM from datetime');

    $result = time::time_format('14:30');
    is($result, '14:30', 'Time only input unchanged');

    $result = time::time_format('invalid');
    is($result, 'invalid', 'Invalid input returned as-is');

    done_testing();
};

# Test get_duration_sec
subtest 'get_duration_sec' => sub {
    my $duration = time::get_duration_sec(
        '2024-12-18 14:00:00',
        '2024-12-18 15:30:00',
        'UTC'
    );
    is($duration, 5400, 'Duration is 5400 seconds (1.5 hours)');

    $duration = time::get_duration_sec(
        '2024-12-18 15:30:00',
        '2024-12-18 14:00:00',
        'UTC'
    );
    is($duration, -5400, 'Negative when end is before start');

    eval { time::get_duration_sec(undef, '2024-12-18 15:00:00') };
    ok($@, 'Missing start throws error');

    eval { time::get_duration_sec('2024-12-18 14:00:00', undef) };
    ok($@, 'Missing end throws error');

    done_testing();
};

# Test datetime_to_rfc822
subtest 'datetime_to_rfc822' => sub {
    my $result = time::datetime_to_rfc822('2024-12-18 14:30:00');
    like($result, qr/^\w{2,3}, \d{2} \w{3} \d{4} \d{2}:\d{2}:\d{2}/, 'RFC822 format');

    done_testing();
};

# Test _datetime
subtest '_datetime' => sub {
    my $dt = time::_datetime('2024-12-18 14:30:45', 'UTC');
    ok(defined $dt, 'Returns Time::Moment object');
    isa_ok($dt, 'Time::Moment');
    is($dt->year, 2024, 'Year is correct');
    is($dt->month, 12, 'Month is correct');
    is($dt->day_of_month, 18, 'Day is correct');
    is($dt->hour, 14, 'Hour is correct');
    is($dt->minute, 30, 'Minute is correct');

    $dt = time::_datetime('', 'UTC');
    is($dt, undef, 'Empty string returns undef');

    $dt = time::_datetime(undef, 'UTC');
    is($dt, undef, 'undef returns undef');

    done_testing();
};

# Test datetime_to_epoch
subtest 'datetime_to_epoch' => sub {
    my $epoch = time::datetime_to_epoch('2024-01-01 00:00:00', 'UTC');
    ok($epoch > 0, 'Returns positive epoch');
    is($epoch, 1704067200, 'Correct epoch for 2024-01-01 00:00:00 UTC');

    done_testing();
};

# 2027-10-31: 02:00 bis 03:00 gibt es in Berlin zweimal, 2027-03-28 gar nicht
subtest 'repeated and skipped hour' => sub {
    my $zone = 'Europe/Berlin';
    time::set_time_zone($zone);
    my $first = 1824942600;    # 02:30 Sommerzeit (UTC+2)
    is(time::datetime_to_time('2027-10-31 02:30:00'),          $first, 'datetime_to_time: earlier instant');
    is(time::datetime_to_epoch('2027-10-31 02:30:00', $zone),  $first, 'datetime_to_epoch: earlier instant');
    is(time::datetime_to_rfc3339('2027-10-31 02:30:00', $zone), '2027-10-31T02:30:00+02:00', 'rfc3339: earlier');
    is(time::datetime_to_utc_datetime('2027-10-31 02:30:00', $zone), '2027-10-31T00:30:00Z', 'utc: earlier');
    SKIP: {
        skip 'Time::ToHash not built', 2 unless eval { require Time::ToHash; 1 };
        my $parts = time::format_datetime_parts('2027-10-31 02:30:00', $zone, 'de_DE');
        is($parts->{epoch},    $first,                'format_datetime_parts: earlier instant');
        is($parts->{datetime}, '2027-10-31 02:30:00', 'format_datetime_parts: same local time');
    }
    my @night = ('2027-10-31 00:00:00', '2027-10-31 06:00:00');
    is(time::get_duration_sec($night[0], $night[1]), 7 * 3600, 'get_duration_sec: elapsed, application zone by default');
    is(time::get_wallclock_duration_sec($night[0], $night[1]), 6 * 3600, 'get_wallclock_duration_sec: as on the clock');
    is(time::get_duration_sec($night[1], $night[0]), -7 * 3600, 'get_duration_sec: signed');
    is(time::get_wallclock_duration_sec($night[1], $night[0]), -6 * 3600, 'get_wallclock_duration_sec: signed');
    # letzter Samstag des Monats + 1 Tag: gleiche Uhrzeit auch über die Umstellung
    for (['2027-10-30 04:00', '2027-10-31 04:00:00'], ['2027-03-27 04:00', '2027-03-28 04:00:00'],
         ['2027-03-27 02:30', '2027-03-28 02:30:00']) {    # fehlende Stunde: die Aufrufer entscheiden
        my ($start, $expected) = @$_;
        my $dates = time::nth_weekday_dates($start, substr($start, 0, 10) . ' 23:00', -1, 'Sa', 1, 1, 3600);
        is($dates->[0]{start}, $expected, "nth_weekday_dates next day of $start");
    }
    # Sendetag ab 4 Uhr nach der Uhr
    is(time::program_date('2027-03-28 04:00', 4), '2027-03-28', 'program_date: spring, at day start');
    is(time::program_date('2027-10-31 03:30', 4), '2027-10-30', 'program_date: autumn, before day start');
    for my $day ('2027-03-28', '2027-10-31') {
        is(time::day_start_plus_hours($day, 4), "$day 04:00:00", "day_start_plus_hours: $day");
    }
    for my $value ('', undef) {
        my $label = $value // 'undef';
        ok(!eval { time::datetime_to_epoch($value, $zone); 1 }, "datetime_to_epoch dies for '$label'");
        isa_ok($@, 'TimeCalcError', "exception for '$label'");
    }
    done_testing();
};

# fehlende Stunde: jede Umrechnung liest sie als deren Ende (03:00), nichts bricht ab
subtest 'skipped hour is read as its end' => sub {
    my $zone = 'Europe/Berlin';
    time::set_time_zone($zone);
    my $change = time::datetime_to_epoch('2027-03-28 03:00:00', $zone);
    for my $value ('2027-03-28 02:00:00', '2027-03-28 02:30:00', '2027-03-28 02:59:59') {
        is(time::datetime_to_epoch($value, $zone), $change, "datetime_to_epoch $value");
        is(time::datetime_to_time($value), $change, "datetime_to_time $value");
        ok(time::is_skipped_datetime($value), "is_skipped_datetime $value");
        is(time::existing_datetime($value), '2027-03-28 03:00:00', "existing_datetime $value");
    }
    for my $value ('2027-03-28 01:59:59', '2027-03-28 03:00:00', '2027-10-31 02:30:00', '2027-02-30 02:30', '', undef) {
        my $label = $value // 'undef';
        ok(!time::is_skipped_datetime($value), "not skipped: '$label'");
        is(time::existing_datetime($value), $value, "unchanged: '$label'");
    }
    is(time::datetime_to_utc_datetime('2027-03-28 02:30:00', $zone), '2027-03-28T01:00:00Z', 'utc');
    is(time::datetime_to_rfc3339('2027-03-28 02:30:00', $zone), '2027-03-28T03:00:00+02:00', 'rfc3339');
    SKIP: {
        skip 'Time::ToHash not built', 2 unless eval { require Time::ToHash; 1 };
        my $parts = time::format_datetime_parts('2027-03-28 02:30:00', $zone, 'de_DE');
        is($parts->{epoch},    $change,               'format_datetime_parts: instant');
        is($parts->{datetime}, '2027-03-28 03:00:00', 'format_datetime_parts: local time');
    }
    is(time::get_duration_sec('2027-03-28 01:00:00', '2027-03-28 02:00:00'), 3600, 'end in the gap');
    is(time::get_duration_sec('2027-03-28 02:00:00', '2027-03-28 02:30:00'), 0, 'start and end in the gap');
    is(time::add_minutes_to_datetime('2027-03-28 02:30:00', 30), '2027-03-28 03:30:00', 'add_minutes from the gap');

    # Termine: Ende in der Lücke wird 03:00; Beginn bleibt stehen, die Aufrufer entscheiden
    is_deeply(time::single_date('2027-03-28 01:00:00', 60),
        [ { start => '2027-03-28 01:00:00', end => '2027-03-28 03:00:00' } ], 'single_date: end');
    is_deeply(time::interval_dates('2027-03-27 01:30:00', '2027-03-28', 60, 1, 10), [
        { start => '2027-03-27 01:30:00', end => '2027-03-27 02:30:00' },
        { start => '2027-03-28 01:30:00', end => '2027-03-28 03:00:00' } ], 'interval_dates: end');
    # jeder zweite Sonntag zählt auch den Termin in der Lücke mit
    my $all    = time::nth_weekday_dates('2027-02-28 02:30', '2027-06-01 00:00', -1, 'So', 1, 0, 3600);
    my $second = time::nth_weekday_dates('2027-02-28 02:30', '2027-06-01 00:00', -1, 'So', 2, 0, 3600);
    is_deeply([ map { $_->{start} } @$all ], [ '2027-02-28 02:30:00', '2027-03-28 02:30:00', '2027-04-25 02:30:00',
        '2027-05-30 02:30:00' ], 'nth_weekday_dates keeps the start in the gap');
    is_deeply([ map { $_->{start} } @$second ], [ '2027-02-28 02:30:00', '2027-04-25 02:30:00' ], 'every second one');

    # Studio- und Dienstzeiten: nichts entfällt, außer es bliebe nichts übrig
    is_deeply(time::existing_dates([
        { start => '2027-03-28 02:00:00', end => '2027-03-28 06:00:00' },
        { start => '2027-03-27 22:00:00', end => '2027-03-28 02:30:00' },
        { start => '2027-03-28 02:00:00', end => '2027-03-28 03:00:00' },
        { start => '2027-03-29 04:00:00', end => '2027-03-29 05:00:00' },
    ]), [
        { start => '2027-03-28 03:00:00', end => '2027-03-28 06:00:00' },
        { start => '2027-03-27 22:00:00', end => '2027-03-28 03:00:00' },
        { start => '2027-03-29 04:00:00', end => '2027-03-29 05:00:00' },
    ], 'existing_dates');
    is_deeply(time::existing_dates(undef), [], 'existing_dates: undef');

    # andere Zonen: Lücke um Mitternacht bzw. nur eine halbe Stunde
    time::set_time_zone('America/Santiago');
    is(time::existing_datetime('2027-09-05 00:30:00'), '2027-09-05 01:00:00', 'gap at midnight');
    time::set_time_zone('Australia/Lord_Howe');
    is(time::existing_datetime('2027-10-03 02:15:00'), '2027-10-03 02:30:00', 'gap of half an hour');
    time::set_time_zone($zone);
    done_testing();
};

subtest 'parsing and formatting' => sub {
    time::set_time_zone('Europe/Berlin');
    is(time::format_duration(5400), '01:30:00', 'format_duration');
    is(time::format_duration(-61), '-00:01:01', 'format_duration: negative');
    is(time::format_duration(100 * 3600), '100:00:00', 'format_duration: long');
    is(time::join_datetime('2027-01-05'), '2027-01-05 00:00:00', 'join_datetime: date only');
    is(time::join_datetime('2027-01-05', '20:00'), '2027-01-05 20:00', 'join_datetime: parts unchanged');
    is(time::parse_datetime('2027-1-5T9:05'), '2027-01-05 09:05', 'parse_datetime');
    is(time::parse_datetime('5.1.2027 09:05:00'), '2027-01-05 09:05', 'parse_datetime: D.M.YYYY');
    for my $value ('2027-02-30 10:00', '2027-01-05 24:00', '2027-01-05', '2027-01-05 10:00 x', '', undef) {
        is(time::parse_datetime($value), undef, 'parse_datetime rejects ' . ($value // 'undef'));
    }
    is(time::datetime_minute_prefix('2027-01-05T20:00:59'), '2027-01-05 20:00:00', 'datetime_minute_prefix');
    is(time::datetime_minute_prefix('x 2027-01-05 20:00'), undef, 'datetime_minute_prefix: only at the start');
    ok(!time::is_set_datetime($_), 'not set: ' . ($_ // 'undef')) for '0000-00-00 00:00:00', '', undef;
    ok(time::is_set_datetime('2027-01-05 00:00:00'), 'set');
    is(time::datetime_to_rfc5545_utc('2027-01-05 20:00:00', 'Europe/Berlin'), '20270105T190000Z', 'rfc5545 utc');
    is(time::datetime_to_rfc5545_utc('0000-00-00 00:00:00', 'Europe/Berlin'), undef, 'rfc5545 utc: zero date');
    like(time::now_stamp(), qr/^\d{8}-\d{6}$/, 'now_stamp');
    done_testing();
};

done_testing();
