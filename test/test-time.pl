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

# Test datetime_to_utc_datetime
subtest 'datetime_to_utc_datetime' => sub {
    my $result = time::datetime_to_utc_datetime('2023-12-19 16:33:20');
    like($result, qr/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/, 'UTC datetime format');
    is($result, '2023-12-19T15:33:20Z', 'Berlin winter time converts to UTC');

    is(time::datetime_to_utc_datetime('2024-07-01 12:00:00'), '2024-07-01T10:00:00Z', 'Summer time');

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
        '2024-12-18 15:30:00'
    );
    is($duration, 5400, 'Duration is 5400 seconds (1.5 hours)');

    $duration = time::get_duration_sec(
        '2024-12-18 15:30:00',
        '2024-12-18 14:00:00'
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
    my $dt = time::_datetime('2024-12-18 14:30:45');
    ok(defined $dt, 'Returns Time::Moment object');
    isa_ok($dt, 'Time::Moment');
    is($dt->year, 2024, 'Year is correct');
    is($dt->month, 12, 'Month is correct');
    is($dt->day_of_month, 18, 'Day is correct');
    is($dt->hour, 14, 'Hour is correct');
    is($dt->minute, 30, 'Minute is correct');

    $dt = time::_datetime('');
    is($dt, undef, 'Empty string returns undef');

    $dt = time::_datetime(undef);
    is($dt, undef, 'undef returns undef');

    done_testing();
};

# Test datetime_to_epoch
subtest 'datetime_to_epoch' => sub {
    my $epoch = time::datetime_to_epoch('2024-01-01 00:00:00');
    ok($epoch > 0, 'Returns positive epoch');
    is($epoch, 1704063600, 'midnight in the application time zone (Europe/Berlin)');
    is(time::datetime_to_epoch('2024-01-01'), 1704063600, 'date only: 00:00');
    time::set_time_zone('UTC');
    is(time::datetime_to_epoch('2024-01-01 00:00:00'), 1704067200, 'follows the application time zone');
    time::set_time_zone('Europe/Berlin');

    done_testing();
};

# 2027-10-31: 02:00 bis 03:00 gibt es in Berlin zweimal, 2027-03-28 gar nicht
subtest 'repeated and skipped hour' => sub {
    time::set_time_zone('Europe/Berlin');
    my $first = 1824942600;    # 02:30 Sommerzeit (UTC+2)
    is(time::datetime_to_time('2027-10-31 02:30:00'),          $first, 'datetime_to_time: earlier instant');
    is(time::datetime_to_epoch('2027-10-31 02:30:00'),  $first, 'datetime_to_epoch: earlier instant');
    is(time::datetime_to_rfc3339('2027-10-31 02:30:00'), '2027-10-31T02:30:00+02:00', 'rfc3339: earlier');
    is(time::datetime_to_utc_datetime('2027-10-31 02:30:00'), '2027-10-31T00:30:00Z', 'utc: earlier');
    my $parts = time::format_datetime_parts('2027-10-31 02:30:00', 'de_DE');
    is($parts->{epoch},    $first,                'format_datetime_parts: earlier instant');
    is($parts->{datetime}, '2027-10-31 02:30:00', 'format_datetime_parts: same local time');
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
    is(time::day_start_plus_hours('2027-01-05', undef), '2027-01-05 00:00:00', 'day_start_plus_hours: no hours');
    is(time::day_start_plus_hours('x', 4), '', 'day_start_plus_hours: no date');
    ok(!eval { time::day_start_plus_hours('2027-02-30', 4); 1 }, 'day_start_plus_hours: invalid date dies');
    for my $value ('', undef) {
        my $label = $value // 'undef';
        ok(!eval { time::datetime_to_epoch($value); 1 }, "datetime_to_epoch dies for '$label'");
        isa_ok($@, 'TimeCalcError', "exception for '$label'");
    }
    done_testing();
};

# fehlende Stunde: jede Umrechnung liest sie als deren Ende (03:00), nichts bricht ab
subtest 'skipped hour is read as its end' => sub {
    time::set_time_zone('Europe/Berlin');
    my $change = time::datetime_to_epoch('2027-03-28 03:00:00');
    for my $value ('2027-03-28 02:00:00', '2027-03-28 02:30:00', '2027-03-28 02:59:59') {
        is(time::datetime_to_epoch($value), $change, "datetime_to_epoch $value");
        is(time::datetime_to_time($value), $change, "datetime_to_time $value");
        ok(time::is_skipped_datetime($value), "is_skipped_datetime $value");
        is(time::existing_datetime($value), '2027-03-28 03:00:00', "existing_datetime $value");
    }
    for my $value ('2027-03-28 01:59:59', '2027-03-28 03:00:00', '2027-10-31 02:30:00', '2027-02-30 02:30', '', undef) {
        my $label = $value // 'undef';
        ok(!time::is_skipped_datetime($value), "not skipped: '$label'");
        is(time::existing_datetime($value), $value, "unchanged: '$label'");
    }
    is(time::datetime_to_utc_datetime('2027-03-28 02:30:00'), '2027-03-28T01:00:00Z', 'utc');
    is(time::datetime_to_rfc3339('2027-03-28 02:30:00'), '2027-03-28T03:00:00+02:00', 'rfc3339');
    my $parts = time::format_datetime_parts('2027-03-28 02:30:00', 'de_DE');
    is($parts->{epoch},    $change,               'format_datetime_parts: instant');
    is($parts->{datetime}, '2027-03-28 03:00:00', 'format_datetime_parts: local time');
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
    time::set_time_zone('Europe/Berlin');
    done_testing();
};

subtest 'parsing and formatting' => sub {
    time::set_time_zone('Europe/Berlin');
    is(time::format_duration(5400), '01:30:00', 'format_duration');
    is(time::format_duration(-61), '-00:01:01', 'format_duration: negative');
    is(time::format_duration(100 * 3600), '100:00:00', 'format_duration: long');
    is(time::join_datetime('2027-01-05'), '2027-01-05 00:00:00', 'join_datetime: date only');
    is(time::join_datetime('2027-01-05', '20:00'), '2027-01-05 20:00', 'join_datetime: parts unchanged');
    is(time::parse_datetime('2027-1-5T9:05'), '2027-01-05 09:05:00', 'parse_datetime');
    is(time::parse_datetime('5.1.2027 09:05:59'), '2027-01-05 09:05:00', 'parse_datetime: D.M.YYYY, seconds dropped');
    for my $value ('2027-02-30 10:00', '2027-01-05 24:00', '2027-01-05', '2027-01-05 10:00 x', '', undef) {
        is(time::parse_datetime($value), undef, 'parse_datetime rejects ' . ($value // 'undef'));
    }
    ok(time::is_empty_date($_), 'empty date: ' . ($_ // 'undef'))
        for undef, '', '  ', '0000-00-00', '0000-00-00 00:00', '0000-00-00T00:00:00';
    ok(!time::is_empty_date($_), "not an empty date: $_")
        for '2027-01-05', 'abc', '0', '0000-00-00 12:00', '0000-00-00x';
    ok(!time::is_set_datetime($_), 'not set: ' . ($_ // 'undef')) for '0000-00-00 00:00:00', '', undef;
    ok(time::is_set_datetime('2027-01-05 00:00:00'), 'set');
    is(time::datetime_to_rfc5545_utc('2027-01-05 20:00:00'), '20270105T190000Z', 'rfc5545 utc');
    is(time::datetime_to_rfc5545_utc('0000-00-00 00:00:00'), undef, 'rfc5545 utc: zero date');
    like(time::now_stamp(), qr/^\d{8}-\d{6}$/, 'now_stamp');
    done_testing();
};

# ---------- Namen und lesbare Darstellung ----------
subtest 'locale and month names' => sub {
    is(time::get_locale($_->[0]), $_->[1], 'get_locale ' . ($_->[0] // 'undef'))
        for [ 'de', 'de_DE' ], [ 'es', 'es_ES' ], [ 'fr', 'fr_FR' ], [ 'en', 'en_US' ], [ 'it', 'en_US' ],
        [ undef, 'en_US' ];
    is(scalar @{ time::month_names('de') }, 12, 'month_names: 12 names');
    is(time::month_names('de')->[2], 'März', 'month_names de');
    is(time::month_names()->[0], 'January', 'month_names: default is English');
    is(time::month_names('xx'), undef, 'month_names: unknown language');
    done_testing();
};

subtest 'date_time_format, date_format, date_long' => sub {
    my $config = { date => { language => 'de' } };
    is(time::date_time_format($config, '2027-03-05 09:05:00'), '05. Mär 2027 09:05', 'language of the configuration');
    is(time::date_time_format($config, '2027-03-05T09:05', 'en'), '05. Mar 2027 09:05', 'given language, T separator');
    is(time::date_time_format({}, '2027-03-05 09:05'), '05. Mar 2027 09:05', 'default English');
    is(time::date_time_format($config, '2027-03-05'), '2027-03-05', 'without time: unchanged');
    is(time::date_format($config, '2027-03-05 09:05:00'), '05. Mär 2027', 'date_format');
    is(time::date_format($config, '2027-03-05', 'fr'), '05. mars 2027', 'date_format: given language');
    is(time::date_format($config, 'x'), 'x', 'date_format: not a date');
    is(time::date_format($config, undef), undef, 'date_format: undef');

    my $year  = time::current_year();
    my $other = $year + 1;
    is(time::date_long("$year-12-31", 'de'), '31. Dezember', 'date_long: current year omitted');
    is(time::date_long("$other-01-01", 'de'), "1. Januar $other", 'date_long de');
    is(time::date_long("$other-01-01 10:00", 'en'), "1 January $other", 'date_long en');
    is(time::date_long("$other-01-01", 'es'), "1 de enero de $other", 'date_long es');
    is(time::date_long("$other-01-01", 'fr'), "1er janvier $other", 'date_long fr: first of the month');
    is(time::date_long("$other-01-02", 'fr'), "2 janvier $other", 'date_long fr');
    is(time::date_long("$other-05-01", 'it'), "1 May $other", 'date_long: unknown language is English');
    is(time::date_long($_), '', 'date_long: not readable ' . ($_ // 'undef')) for 'x', undef, "$year-13-01";
    done_testing();
};

# ---------- Umrechnung ----------
subtest 'email_date' => sub {
    is(time::email_date(1824942600), 'Sun, 31 Oct 2027 02:30:00 +0200', 'repeated hour, summer time');
    is(time::email_date(1824942600 + 3600), 'Sun, 31 Oct 2027 02:30:00 +0100', 'repeated hour, winter time');
    is(time::email_date(time::datetime_to_time('2027-01-05 09:05:00')), 'Tue, 5 Jan 2027 09:05:00 +0100',
        'day of month without leading zero');
    like(time::email_date(), qr/^\w{3}, \d\d? \w{3} \d{4} \d\d:\d\d:\d\d [+-]\d{4}$/, 'now');
    done_testing();
};

subtest 'ical_vtimezone' => sub {
    my $component = sub { join "\n", "BEGIN:$_[0]", "TZOFFSETFROM:$_[2]", "TZOFFSETTO:$_[3]", "DTSTART:$_[1]",
        "END:$_[0]" };
    is(time::ical_vtimezone('2027-05-01 10:00', '2027-06-01 10:00'),
        join("\n", 'BEGIN:VTIMEZONE', 'TZID:Europe/Berlin', 'X-LIC-LOCATION:Europe/Berlin',
            $component->('STANDARD', '20270101T000000', '+0100', '+0100'),
            $component->('DAYLIGHT', '20270328T020000', '+0100', '+0200'),
            $component->('STANDARD', '20271031T030000', '+0200', '+0100'),
            'END:VTIMEZONE'),
        'one year: start offset and both changes');
    my $two = time::ical_vtimezone('2027-12-31 23:00', '2028-01-01 01:00');
    is_deeply([ $two =~ /DTSTART:(\d{8})/g ], [qw(20270101 20270328 20271031 20280326 20281029)],
        'all years from the first to the last event');
    my $year = time::current_year();
    like(time::ical_vtimezone(), qr/DTSTART:${year}0101T000000/, 'without arguments: current year');
    done_testing();
};

subtest 'instant -> local time -> instant' => sub {
    time::set_time_zone('Europe/Berlin');
    my $differences = 0;
    for my $day ('2027-03-27', '2027-10-30') {
        my $start = time::datetime_to_epoch($day);
        for (my $epoch = $start ; $epoch < $start + 3 * 86400 ; $epoch += 300) {
            my $local = time::time_to_datetime($epoch);
            $differences++ if time::datetime_to_epoch($local) != $epoch;
        }
    }
    # nur die zweite 02:xx-Stunde im Herbst meint beim Zurücklesen die erste
    is($differences, 12, 'only the repeated hour differs');
    is(time::time_to_datetime(1800000000.9), time::time_to_datetime(1800000000), 'fractions of a second');
    is(time::time_to_datetime('1800000000'), time::time_to_datetime(1800000000), 'instant as text');
    done_testing();
};

subtest 'get_duration_min' => sub {
    is(time::get_duration_min('2027-01-05 10:00', '2027-01-05 11:30'), 90, 'minutes');
    is(time::get_duration_min('2027-01-05 10:00:00', '2027-01-05 10:00:30'), 0.5, 'with decimals');
    is(time::get_duration_min('2027-03-28 01:00', '2027-03-28 04:00'), 120, 'across spring');
    is(time::get_duration_min('2027-01-05 11:00', '2027-01-05 10:00'), -60, 'signed');
    done_testing();
};

subtest 'strip_seconds, start_of_hour' => sub {
    is(time::strip_seconds('2027-01-05 20:00:59'), '2027-01-05 20:00', 'strip_seconds');
    is(time::strip_seconds('2027-01-05 20:00'), '2027-01-05 20:00', 'strip_seconds: none there');
    is(time::strip_seconds('20:00:00 - 21:00:00'), '20:00 - 21:00:00', 'strip_seconds: only the first time');
    is(time::strip_seconds(undef), undef, 'strip_seconds: undef');
    is(time::start_of_hour('2027-01-05 20:37:12'), '2027-01-05 20:00', 'start_of_hour');
    is(time::start_of_hour('2027-01-05T20:37'), '2027-01-05T20:37', 'start_of_hour: T separator unchanged');
    is(time::start_of_hour('2027-01-05'), '2027-01-05', 'start_of_hour: no time');
    is(time::start_of_hour(undef), undef, 'start_of_hour: undef');
    done_testing();
};

# ---------- heute und jetzt ----------
# die Erwartung vor und nach dem Aufruf bilden: dazwischen kann Mitternacht liegen
sub is_now {
    my ($got, $expected, $name) = @_;
    my $before = $expected->();
    my $value  = $got->();
    my $after  = $expected->();
    local $Test::Builder::Level = $Test::Builder::Level + 1;
    return is($value, $value eq $before ? $before : $after, $name);
}

subtest 'today and now' => sub {
    my $today = sub { time::time_to_date() };
    is_now(sub { time::get_event_date({ date => { day_starting_hour => 0 } }) }, $today,
        'get_event_date: day starting at 0 is the calendar day');
    is_now(sub { time::get_event_date({ date => { day_starting_hour => 24 } }) },
        sub { time::add_days_to_date($today->(), -1) }, 'get_event_date: before the day start: yesterday');
    is_now(sub { time::current_year() }, sub { substr($today->(), 0, 4) }, 'current_year');
    # 26 Stunden Unterschied: nie derselbe Tag
    time::set_time_zone('Pacific/Kiritimati');
    my $east = time::time_to_date();
    time::set_time_zone('Etc/GMT+12');
    isnt(time::time_to_date(), $east, 'time_to_date uses the application time zone');
    ok(!eval { time::set_time_zone('No/Where'); 1 }, 'set_time_zone: unknown zone dies');
    isa_ok($@, 'TimeCalcError', 'set_time_zone: unknown zone');
    is(time::time_to_datetime(0), '1969-12-31 12:00:00', 'the zone set before stays');
    time::set_time_zone('Europe/Berlin');
    is_now(sub { substr(time::datetime_in_days(3), 0, 10) }, sub { time::add_days_to_date($today->(), 3) },
        'datetime_in_days: date');
    like(time::datetime_in_days(0), qr/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/, 'datetime_in_days: format');
    is(time::days_until(time::add_days_to_date($today->(), 2) . ' 00:00:00'), 2, 'days_until: future');
    is(time::days_until(time::add_days_to_date($today->(), -2)), -2, 'days_until: past');
    is(time::days_until('x'), undef, 'days_until: not readable');
    done_testing();
};

subtest 'resolve_day' => sub {
    is(time::resolve_day('today',     '2027-01-01'), '2027-01-01', 'today');
    is(time::resolve_day('tomorrow',  '2027-12-31'), '2028-01-01', 'tomorrow');
    is(time::resolve_day('yesterday', '2027-01-01'), '2026-12-31', 'yesterday');
    is(time::resolve_day($_, '2027-01-01'), $_, 'unchanged: ' . ($_ // 'undef'))
        for '2027-03-05', '', 'Tomorrow', -1, undef;
    done_testing();
};

# ---------- Zerlegen und Prüfen ----------
subtest 'cut dates' => sub {
    is_deeply([ time::split_datetime('2027-01-05T20:00') ], [ '2027-01-05', '20:00' ], 'split_datetime');
    is_deeply([ time::split_datetime(undef) ], [], 'split_datetime: undef');
    is(time::date_part('2027-01-05 20:00'), '2027-01-05', 'date_part');
    is(time::date_part(undef), undef, 'date_part: undef');
    is(time::month_part('2027-01-05T20:00'), '2027-01', 'month_part');
    is(time::month_part(undef), undef, 'month_part: undef');
    is(time::time_part('2027-01-05 20:15:30'), '20:15', 'time_part');
    is(time::time_part('2027-01-05'), '', 'time_part: no time');
    is(time::time_part(undef), undef, 'time_part: undef');
    is_deeply([ time::split_date('2027-01-05') ], [ '2027', '01', '05' ], 'split_date');
    is_deeply([ time::split_date(undef) ], [], 'split_date: undef');
    done_testing();
};

# Werte aus Anfragen: vereinheitlicht oder undef, nie ein Abbruch
subtest 'values from requests' => sub {
    is(time::parse_date($_->[0]), $_->[1], "parse_date $_->[0]")
        for [ '2027-1-5', '2027-01-05' ], [ '5.1.2027', '2027-01-05' ], [ '2028-02-29', '2028-02-29' ];
    is(time::parse_date($_), undef, 'parse_date rejects ' . ($_ // 'undef'))
        for '2027-02-29', '2027-13-01', '2027-01-05 10:00', 'x 2027-01-05', 'today', '', undef;
    is(time::parse_time($_->[0]), $_->[1], "parse_time $_->[0]")
        for [ '9:05', '09:05' ], [ '23:59:59', '23:59' ], [ '00:00', '00:00' ];
    is(time::parse_time($_), undef, 'parse_time rejects ' . ($_ // 'undef'))
        for '24:00', '20:60', '20', '20.00', 'now', '', undef;
    is(time::parse_month($_->[0]), $_->[1], "parse_month $_->[0]")
        for [ '2027-01', '2027-01' ], [ '2027-1', '2027-01' ];
    is(time::parse_month($_), undef, 'parse_month rejects ' . ($_ // 'undef'))
        for '2027-00', '2027-13', '2027-01-05', 'this', 'x', '', undef;
    is(time::is_year('2027'), '2027', 'is_year');
    is(time::is_year($_), undef, 'is_year: no ' . ($_ // 'undef')) for '27', '2027-01', undef;
    ok(time::is_day_word($_), "day word: $_") for qw(today tomorrow yesterday);
    ok(!time::is_day_word($_), 'no day word: ' . ($_ // 'undef')) for 'Today', 'now', '', undef;
    done_testing();
};

subtest 'time_hm_parts' => sub {
    is_deeply([ time::time_hm_parts('20:05:00') ], [ '20', '05' ], 'time_hm_parts');
    is_deeply([ time::time_hm_parts(undef) ], [], 'time_hm_parts: undef');
    done_testing();
};

subtest 'file names' => sub {
    is(time::datetime_to_file_stamp('2027-01-05T20:00:00'), '2027-01-05 20_00', 'datetime_to_file_stamp');
    is(time::datetime_to_file_stamp('2027-01-05'), undef, 'datetime_to_file_stamp: no time');
    is(time::file_stamp_to_time('2027-01-05 20_00.mp3'), time::datetime_to_time('2027-01-05 20:00'),
        'file_stamp_to_time: local time');
    is(time::file_stamp_to_time('sendung.mp3'), undef, 'file_stamp_to_time: no stamp');
    dies_ok { time::file_stamp_to_time('2027-02-30 20_00') } 'file_stamp_to_time: invalid date dies';
    done_testing();
};

# ---------- Kalenderrechnung ----------
subtest 'weeks and months' => sub {
    is_deeply([ time::week_of_year('2027-01-01') ], [ 53, 2026 ], 'week_of_year: belongs to the year before');
    is(scalar time::week_of_year('2027-01-04'), 1, 'week_of_year: scalar');
    is(time::week_start('2027-01-01'), '2026-12-28', 'week_start: Monday');
    is(time::week_start('2027-01-04'), '2027-01-04', 'week_start of a Monday');
    is(time::month_start('2027-03-15'), '2027-03-01', 'month_start');
    is(time::month_start('2027-01-15', -1), '2026-12-01', 'month_start: previous month');
    is(time::month_start('2027-12-31', 1), '2028-01-01', 'month_start: next month');
    is(time::month_end('2028-02-10'), '2028-02-29', 'month_end: leap year');
    is_deeply([ time::month_range(2027, 2) ], [ '2027-02-01', '2027-02-28' ], 'month_range');
    is(time::normalize_date('2027-1-5 10:00'), '2027-01-05', 'normalize_date');
    for my $function (qw(normalize_date week_of_year week_start month_start month_end)) {
        no strict 'refs';
        dies_ok { &{"time::$function"}('2027-02-30') } "$function: invalid date dies";
    }
    dies_ok { time::month_range(2027, 13) } 'month_range: invalid month dies';
    done_testing();
};

subtest 'add_months_to_date' => sub {
    for my $case (
        [ '2027-01-15', 1,  '2027-02-15' ],
        [ '2027-01-31', 1,  '2027-03-03', 'forward: runs into the following month' ],
        [ '2027-12-15', 1,  '2028-01-15' ],
        [ '2027-03-31', -1, '2027-02-28', 'back: limited to the end of the month' ],
        [ '2027-02-28', -1, '2027-01-31', 'back: last day stays last day' ],
        [ '2027-03-30', -1, '2027-02-28' ],
        [ '2027-05-15', 0,  '2027-05-15' ],
    ) {
        my ($date, $months, $expected, $name) = @$case;
        is(time::add_months_to_date($date, $months), $expected, $name // "$date $months");
    }
    done_testing();
};

# offene Fehler: schlagen als TODO fehl, ohne den Lauf abzubrechen; wer einen behebt, entfernt die Markierung
subtest 'known defects' => sub {
    local $TODO = 'an unknown language changes the table of names';
    time::month_names('yy');
    is(time::date_long('2000-05-01', 'yy'), '1 May 2000', 'date_long still falls back to English');

    $TODO = 'date_format and date_time_format die for an unknown language';
    ok(eval { time::date_format({}, '2027-01-05', 'zz'); 1 }, 'date_format: unknown language');

    $TODO = 'month 00 is read as December';
    is(time::date_long('0000-00-00'), '', 'date_long: zero date');
    done_testing();
};

done_testing();
