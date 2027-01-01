package time;

use strict;
use warnings;
use utf8;

use Exception::Class ('TimeCalcError');
use Time::Moment;                 # Rechnen und Formatieren
# XS-Modul (ICU) aus libdatetime-hash-perl/: die Zeitzonen-Datenbank (Time::Moment kennt keine) und Sendungsdaten
use Time::ToHash 1.300 ();

# Terms used in the function descriptions:
#   instant (epoch): Unix time in seconds, independent of any time zone.
#   timestamp: "YYYY-MM-DD HH:MM:SS", date: "YYYY-MM-DD"; both in local time of the application.
#   repeated / skipped hour: the hour that occurs twice (autumn) / does not exist (spring) at a clock change.
#     A time in the skipped hour is read as the end of that hour, the instant of the change (02:30 -> 03:00).
#   dies: the function throws (TimeCalcError or a message of Time::Moment) instead of returning a value.

# ============ Zeitzone der Anwendung ============
# Alle Umrechnungen zwischen Zeitpunkt (Epoch) und Ortszeit nutzen die Zeitzone der Anwendung (config date.time_zone),
# nie die Zeitzone des Systems. config::get setzt sie beim Lesen der Konfiguration (time::set_time_zone). Keine Funktion
# nimmt eine Zeitzone als Parameter.
my $TIME_ZONE;       # Name, z. B. Europe/Berlin

# Sets the time zone of the application (name like "Europe/Berlin") and returns the name.
# Dies if the name is missing or unknown.
sub set_time_zone {
    my ($name) = @_;
    TimeCalcError->throw(error => "time::set_time_zone: missing time zone\n") unless defined $name && $name ne '';
    return $TIME_ZONE if defined $TIME_ZONE && $TIME_ZONE eq $name;
    TimeCalcError->throw(error => "time::set_time_zone: unknown time zone ($name)\n")
        unless defined Time::ToHash::utc_offset(0, $name);
    $TIME_ZONE = $name;
    return $TIME_ZONE;
}

# Name of the application time zone; dies if none is set yet.
sub _time_zone {
    return $TIME_ZONE // TimeCalcError->throw(error => "time zone not set (config date.time_zone)\n");
}

# Offset of local time to UTC in seconds at the instant $epoch.
sub _offset {
    my ($epoch) = @_;
    return Time::ToHash::utc_offset($epoch + 0, $TIME_ZONE // _time_zone());
}

# First "YYYY-M-D[ H:M[:S]]" anywhere in the text (separator space or T, missing time 00:00:00) as a Time::Moment
# without offset, i.e. as local time. undef if nothing is found; dies for invalid values (February 30).
sub _moment {
    my ($s) = @_;
    return undef unless ($s // '') =~ /(\d\d\d\d)\-(\d+)\-(\d+)(?:[T\s]+(\d+)\:(\d+)(?:\:(\d+))?)?/;
    return Time::Moment->new(year => $1, month => $2, day => $3, hour => $4 || 0, minute => $5 || 0, second => $6 || 0);
}

# Like _moment, but reads only the date "YYYY-M-D" (00:00:00).
sub _date_moment {
    my ($s) = @_;
    return undef unless ($s // '') =~ /(\d\d\d\d)\-(\d+)\-(\d+)/;
    return Time::Moment->new(year => $1, month => $2, day => $3);
}

# Dies (TimeCalcError) with the function name and the value in which no date was found.
sub _invalid {
    my ($function, $value) = @_;
    TimeCalcError->throw(error => "time::$function: no valid date found (" . ($value // 'undef') . ")\n");
}

# Instant (epoch) as a Time::Moment in local time.
sub _local {
    my ($epoch) = @_;
    return Time::Moment->from_epoch($epoch)->with_offset_same_instant(_offset($epoch) / 60);
}

# Instant (epoch) of a local time ($local: Time::Moment without offset).
# In the repeated hour of a clock change: the earlier instant (summer time).
# In the skipped hour: the instant of the change, i.e. the end of that hour (02:30 -> 03:00 summer time).
sub _local_epoch {
    my ($local) = @_;
    return Time::ToHash::local_epoch($local->strftime('%Y-%m-%dT%H:%M:%S'), $TIME_ZONE // _time_zone());
}

our @EXPORT_OK = qw(
  set_time_zone get_locale durations weekday_names weekday_names_short month_names month_names_short datetime_to_time
  datetime_to_rfc822 email_date datetime_to_epoch datetime_to_rfc5545 datetime_to_rfc3339 datetime_to_utc_datetime
  ical_vtimezone add_seconds_to_datetime add_minutes_to_datetime add_days_to_datetime add_days_to_date
  normalize_datetime is_skipped_datetime existing_datetime time_to_datetime time_to_date array_to_date array_to_time_hm
  days_between strip_seconds single_date format_duration get_duration_min get_duration_sec get_wallclock_duration_sec
  date_time_format date_format time_format get_event_date program_date split_datetime date_part month_part parse_date
  parse_time parse_month time_part is_year current_year start_of_hour datetime_to_file_stamp file_stamp_to_time
  week_of_year split_date time_hm_parts normalize_date month_start month_end week_start add_months_to_date
  format_datetime_parts datetime_in_days days_until day_start_plus_hours month_range interval_dates nth_weekday_dates
  existing_dates join_datetime parse_datetime is_empty_date is_set_datetime datetime_to_rfc5545_utc now_stamp
  resolve_day is_day_word
);

my $NAMES = {
    'de' => {
        months_abbr => [ 'Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez' ],
        months        => [ 'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember' ],
        weekdays      => [ 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag' ],
        weekdays_abbr => [ 'Mo',     'Di',       'Mi',       'Do',         'Fr',      'Sa',      'So' ],
    },
    'en' => {
        months_abbr   => [ 'Jan',    'Feb',     'Mar',       'Apr',      'May',    'Jun',      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec' ],
        months        => [ 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December' ],
        weekdays      => [ 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday' ],
        weekdays_abbr => [ 'Mo',     'Tu',      'We',        'Th',       'Fr',     'Sa',       'Su' ],
    },
    'es' => {
        months_abbr   => [ 'ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic' ],
        months        => [ 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre' ],
        weekdays      => [ 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo' ],
        weekdays_abbr => [ 'lu',    'ma',     'mi',        'ju',     'vi',      'sá',     'do' ],
    },
    'fr' => {
        months_abbr   => [ 'janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.' ],
        months        => [ 'janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre' ],
        weekdays      => [ 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche' ],
        weekdays_abbr => [ 'lu',    'ma',    'me',       'je',    've',       'sa',     'di' ],
    },
};

# Language (de, es, fr, otherwise en) -> locale for Time::ToHash (ICU), e.g. "de_DE".
sub get_locale($) {
    my ($language) = @_;
    return { de => 'de_DE', es => 'es_ES', fr => 'fr_FR' }->{ $language // '' } // 'en_US';
}

# wählbare Dauern in Minuten (durations)
my $DURATIONS = [
    5,   10,  15,  20,  30,  40,  45,  50,  60,  70,  75,  80,  90,  100, 105, 110, 115,
    120, 135, 150, 165, 180, 195, 210, 225, 240, 300, 360, 420, 480, 540, 600, 660, 720, 1440
];

# Selectable durations of a show in minutes (reference to a list).
sub durations() {
    return $DURATIONS;
}

# Weekday names starting with Monday in the given language (de, en, es, fr; default en); undef for other languages.
sub weekday_names(;$) {
    my ($language) = @_;
    $language ||= 'en';
    return $NAMES->{$language}->{weekdays};
}

# Like weekday_names, abbreviated ("Mo", "Tu", ...).
sub weekday_names_short(;$) {
    my ($language) = @_;
    $language ||= 'en';
    return $NAMES->{$language}->{weekdays_abbr};
}

# Month names starting with January in the given language (de, en, es, fr; default en); undef for other languages.
sub month_names(;$) {
    my ($language) = @_;
    $language ||= 'en';
    return $NAMES->{$language}->{months};
}

# Like month_names, abbreviated ("Jan", "Feb", ...).
sub month_names_short(;$) {
    my ($language) = @_;
    $language ||= 'en';
    return $NAMES->{$language}->{months_abbr};
}

# Wochentag (Zahl oder Kürzel) -> 1 = Montag .. 7 = Sonntag
my %WEEKDAY_NUMBER = (
    1 => 1, 2 => 2, 3 => 3, 4 => 4, 5 => 5, 6 => 6, 7 => 7,
    Mo => 1, Tu => 2, Di => 2, We => 3, Mi => 3, Th => 4, Do => 4, Fr => 5, Sa => 6, Su => 7, So => 7,
);

# Timestamp "YYYY-MM-DD HH:MM[:SS]" (local time) -> instant (epoch). Dies without a date with time.
# Repeated hour: the earlier instant. Skipped hour: the end of that hour.
sub datetime_to_time ($) {
    my ($datetime) = @_;
    if ($datetime =~ /(\d{4})-(\d+)-(\d+)[T\s](\d+):(\d+)(?::(\d+))?/) {
        my $local = Time::Moment->new(year => $1, month => $2, day => $3, hour => $4, minute => $5, second => $6 // 0);
        return _local_epoch($local);
    }
    TimeCalcError->throw(
        error => "datetime_to_time: no valid date time found! ($datetime)"
    );
}

# Timestamp (local time) -> "Thu, 31 Dec 2026 15:00:00 +0100" (RSS).
sub datetime_to_rfc822($) {
    my ($datetime) = @_;
    return _local(datetime_to_time($datetime))->strftime('%a, %d %b %Y %H:%M:%S %z');
}

# Instant (default: now) for the Date header of a mail, in the format of Email::Date::Format::email_date
# ("Fri, 18 Dec 2026 15:24:32 +0100"), in the application time zone.
sub email_date {
    my ($time) = @_;
    my $tm = _local($time // time());
    return $tm->strftime('%a, ') . $tm->day_of_month . $tm->strftime(' %b %Y %H:%M:%S %z');
}

# Timestamp (local time, a date alone means 00:00) -> instant (epoch). Repeated hour: the earlier instant.
# Skipped hour: the end of that hour. Dies (TimeCalcError) for an empty or invalid value.
sub datetime_to_epoch($) {
    my ($datetime) = @_;
    return _datetime_or_die('datetime_to_epoch', $datetime)->epoch();
}

# VTIMEZONE (RFC 5545) of the application time zone for events from $from to $till ("YYYY-MM-DD ...", default: the
# current year): the offset at the start of the year and every change until the end of the last year. Returns the text
# block with line breaks.
sub ical_vtimezone(;$$) {
    my ($from, $till) = @_;
    my $first = ($from // '') =~ /^(\d{4})/ ? $1 : current_year();
    my $last  = ($till // '') =~ /^(\d{4})/ ? $1 : $first;
    my $zone  = _time_zone();
    my $start = Time::Moment->new(year => $first)->epoch;
    my $end   = Time::Moment->new(year => $last + 1)->epoch;

    my $offset_name = sub {
        my ($offset) = @_;
        return sprintf('%s%02d%02d', $offset < 0 ? '-' : '+', int(abs($offset) / 3600), int(abs($offset) % 3600 / 60));
    };
    my $component = sub {
        my ($type, $dtstart, $old, $new) = @_;
        return ("BEGIN:$type", 'TZOFFSETFROM:' . $offset_name->($old), 'TZOFFSETTO:' . $offset_name->($new),
            "DTSTART:$dtstart", "END:$type");
    };
    my $current = _offset($start);
    my @lines = ('BEGIN:VTIMEZONE', "TZID:$zone", "X-LIC-LOCATION:$zone",
        $component->('STANDARD', "${first}0101T000000", $current, $current));
    my $change = sub {
        my ($epoch, $new) = @_;
        return if $new == $current;
        # DTSTART: Uhrzeit der Umstellung, gerechnet mit dem Versatz davor
        push @lines, $component->($new > $current ? 'DAYLIGHT' : 'STANDARD',
            Time::Moment->from_epoch($epoch + $current)->strftime('%Y%m%dT%H%M%S'), $current, $new);
        $current = $new;
    };
    # Tag für Tag (UTC); höchstens eine Umstellung je Tag
    for (my $day = $start ; $day < $end ; $day += 86400) {
        $change->($day, _offset($day));
        my $last = _offset($day + 86399);
        next if $last == $current;
        my ($lo, $hi) = ($day, $day + 86399);    # Versatz bei $lo: davor, bei $hi: danach
        while ($hi - $lo > 1) {
            my $mid = int(($lo + $hi) / 2);
            if (_offset($mid) == $current) { $lo = $mid } else { $hi = $mid }
        }
        $change->($hi, $last);
    }
    return join "\n", @lines, 'END:VTIMEZONE';
}

# Timestamp (local time) -> "20261231T140000Z" (iCalendar, UTC); undef for an empty or zero date. Clock changes like
# datetime_to_epoch; dies for an invalid value.
sub datetime_to_rfc5545_utc($) {
    my ($datetime) = @_;
    return undef unless is_set_datetime($datetime);
    return datetime_to_utc_datetime($datetime) =~ s/[-:]//gr;
}

# Timestamp -> "20261231T150000" (iCalendar, local time without zone); dies if not readable.
sub datetime_to_rfc5545($) {
    my ($datetime) = @_;
    my $tm = _moment($datetime) // _invalid('datetime_to_rfc5545', $datetime);
    return $tm->strftime('%Y%m%dT%H%M%S');
}

# Timestamp (local time) -> "2026-12-31T15:00:00+01:00" (Atom). Clock changes and errors like datetime_to_epoch.
sub datetime_to_rfc3339($) {
    my ($datetime) = @_;
    return _datetime_or_die('datetime_to_rfc3339', $datetime)->strftime('%Y-%m-%dT%H:%M:%S%:z');
}

# Timestamp (local time) -> UTC "2026-12-31T14:00:00Z". Clock changes and errors like datetime_to_epoch.
sub datetime_to_utc_datetime($) {
    my ($datetime) = @_;
    my $epoch = datetime_to_epoch($datetime);
    return Time::Moment->from_epoch(int $epoch)->strftime('%Y-%m-%dT%H:%M:%SZ');
}

# Timestamp + $seconds elapsed seconds (may be negative, fractions are dropped) in the application time zone: across a
# clock change the time of day shifts accordingly. A start in the skipped hour counts as the end of that hour.
# Result "YYYY-MM-DD HH:MM:SS"; dies without a date with time.
sub add_seconds_to_datetime($$) {
    my ($datetime, $seconds) = @_;
    return time_to_datetime(datetime_to_time($datetime) + int($seconds // 0));
}

# Like add_seconds_to_datetime, with minutes.
sub add_minutes_to_datetime($;$) {
    my ($datetime, $minutes) = @_;
    $minutes = 0 unless defined $minutes;
    return time_to_datetime(datetime_to_time($datetime) + (60 * $minutes));
}

# Timestamp + $days calendar days at the same time of day (even if that falls into the skipped hour).
# Result "YYYY-MM-DD HH:MM:SS"; dies if not readable.
sub add_days_to_datetime($;$) {
    my ($datetime, $days) = @_;
    my $tm = _moment($datetime) // _invalid('add_days_to_datetime', $datetime);
    return $tm->plus_days(int($days // 0))->strftime('%Y-%m-%d %H:%M:%S');
}

# Date + $days days -> "YYYY-MM-DD" (a time is dropped); dies if not readable.
sub add_days_to_date($;$) {
    my ($datetime, $days) = @_;
    my $tm = _date_moment($datetime) // _invalid('add_days_to_date', $datetime);
    return $tm->plus_days(int($days // 0))->strftime('%Y-%m-%d');
}

# Checks date and time and returns them as "YYYY-MM-DD HH:MM:SS" (without a time 00:00:00); dies if invalid.
sub normalize_datetime($) {
    my ($datetime) = @_;
    my $tm = _moment($datetime) // _invalid('normalize_datetime', $datetime);
    return $tm->strftime('%Y-%m-%d %H:%M:%S');
}

# Timestamp + seconds, counted on the clock (ignoring clock changes): "YYYY-MM-DD HH:MM:SS", possibly in the skipped
# hour. undef if no date is found; dies for invalid values (February 30).
sub _add_seconds_wallclock($$) {
    my ($datetime, $seconds) = @_;
    my $tm = _moment($datetime) // return undef;
    return $tm->plus_seconds(int $seconds)->strftime('%Y-%m-%d %H:%M:%S');
}

# True if the timestamp lies in the skipped hour of a clock change; false for anything else, also unreadable values.
sub is_skipped_datetime($) {
    my ($datetime) = @_;
    my $local = eval { _moment($datetime) } // return 0;
    my $shown = _local(_local_epoch($local));
    return $shown->strftime('%Y%m%d%H%M%S') eq $local->strftime('%Y%m%d%H%M%S') ? 0 : 1;
}

# A timestamp in the skipped hour becomes the end of that hour ("2027-03-28 02:30:00" -> "2027-03-28 03:00:00");
# anything else is returned unchanged.
sub existing_datetime($) {
    my ($datetime) = @_;
    return is_skipped_datetime($datetime) ? time_to_datetime(datetime_to_time($datetime)) : $datetime;
}

# Instant (epoch, default: now) -> "YYYY-MM-DD HH:MM:SS" in the application time zone.
sub time_to_datetime(;$) {
    my ($time) = @_;
    $time = time() unless (defined $time) && ($time ne '');
    return _local($time)->strftime('%Y-%m-%d %H:%M:%S');
}

# Instant (epoch, default: now) -> date "YYYY-MM-DD" in the application time zone.
sub time_to_date(;$) {
    my ($time) = @_;
    $time = time() unless (defined $time) && ($time ne '');
    return _local($time)->strftime('%Y-%m-%d');
}

# (year, month, day) as list or array reference -> "YYYY-MM-DD"; dies if invalid.
sub array_to_date {
    my ($year, $month, $day) = ref($_[0]) eq 'ARRAY' ? @{ $_[0] }[ 0 .. 2 ] : @_;
    return Time::Moment->new(year => int $year, month => int $month, day => int $day)->strftime('%Y-%m-%d');
}

# Time "HH:MM" from (hour, minute) or from an array reference [year, month, day, hour, minute].
sub array_to_time_hm {
    my ($date, $minute) = @_;
    if (ref($date) eq 'ARRAY') {
        return sprintf("%02d:%02d", $date->[3], $date->[4]);
    }
    $minute ||= '0';
    return sprintf("%02d:%02d", $date, $minute);
}

# Days from the first to the second date (text, a time is allowed; negative if the second is earlier); undef if one of
# them is not readable or invalid.
sub days_between($$) {
    my ($from, $till) = @_;
    my $days = eval { (_date_moment($from) // die)->delta_days(_date_moment($till) // die) };
    return $days;
}

# Cuts the seconds off: "2027-01-05 20:00:00" -> "2027-01-05 20:00"; undef stays undef.
sub strip_seconds($) {
    my ($datetime) = @_;
    return $datetime unless defined $datetime;
    $datetime =~ s/(\d\d\:\d\d)\:\d\d/$1/;
    return $datetime;
}

# One appointment from start and duration in minutes (on the clock) as [ { start, end } ] (schedules, working times);
# start is kept as given, also in the skipped hour; an end there becomes the end of that hour. Dies if the start is not
# readable.
sub single_date($$) {
    my ($start_datetime, $duration) = @_;
    my $start = _moment($start_datetime) // _invalid('single_date', $start_datetime);
    my $end = $start->plus_minutes(int $duration)->strftime('%Y-%m-%d %H:%M:%S');
    return [ { start => $start_datetime, end => existing_datetime($end) } ];
}

# Seconds -> "HH:MM:SS" (more than two digits for long durations, "-" for negative ones), like TIMEDIFF of SQL.
sub format_duration($) {
    my ($seconds) = @_;
    my $rest = abs int $seconds;
    return sprintf('%s%02d:%02d:%02d', int($seconds) < 0 ? '-' : '', int($rest / 3600), int($rest / 60) % 60, $rest % 60);
}

# Like get_duration_sec, in minutes (possibly with decimals).
sub get_duration_min($$) {
    my ($start, $end) = @_;
    my $duration = get_duration_sec($start, $end);
    return $duration / 60;
}

# Elapsed seconds from $start to $end (local time), negative if $end is earlier. A time in the skipped hour counts as the
# end of that hour. Dies if one is missing or invalid.
sub get_duration_sec($$) {
    my ($start, $end) = @_;

    $start = time::_datetime($start) or TimeCalcError->throw(error=>"time::get_duration_sec(): invalid start\n");
    $end   = time::_datetime($end) or TimeCalcError->throw(error=>"time::get_duration_sec(): invalid end\n");
    return $end->epoch() - $start->epoch();
}

# Seconds from $start to $end as counted on the clock (ignoring clock changes), negative if $end is earlier; the
# counterpart of _add_seconds_wallclock, for lengths that are repeated on other days. Dies if one is missing or invalid.
sub get_wallclock_duration_sec($$) {
    my ($start, $end) = @_;
    my ($from, $to) = map {
        eval { _moment($_ // '') } // TimeCalcError->throw(
            error => "time::get_wallclock_duration_sec: invalid date time (" . ($_ // 'undef') . ")\n")
    } $start, $end;
    return $from->delta_seconds($to);
}

# Readable timestamp "05. Jan 2027 09:05" (language $language, else the one from $config, else en). Text that does not
# match is returned unchanged.
sub date_time_format($$;$) {
    my ($config, $datetime, $language) = @_;
    $language ||= $config->{date}->{language} || 'en';
    if (defined $datetime && $datetime =~ /(\d\d\d\d)\-(\d\d?)\-(\d\d?)[\sT](\d\d?\:\d\d?)/) {
        my $time  = $4;
        my $day   = $3;
        my $month = $2;
        my $year  = $1;

        $month = time::month_names_short($language)->[ $month - 1 ] || '';
        return "$day. $month $year $time";
    }
    return $datetime;
}

# Like date_time_format, date only: "05. Jan 2027".
sub date_format($$;$) {
    my ($config, $datetime, $language) = @_;
    $language ||= $config->{date}->{language} || 'en';

    if (defined $datetime && $datetime =~ /(\d\d\d\d)\-(\d\d?)\-(\d\d?)/) {
        my $day   = $3;
        my $month = $2;
        my $year  = $1;
        $month = time::month_names_short($language)->[ $month - 1 ] || '';
        return "$day. $month $year";
    }
    return $datetime;
}

# Readable date like "31 December" (de, en, es, fr; otherwise en), with the year only if it is not the current one; ''
# if not readable.
sub date_long($;$) {
    my ($datetime, $language) = @_;
    return '' unless defined $datetime && $datetime =~ /^(\d{4})-(\d\d?)-(\d\d?)/;
    my ($year, $month, $day) = ($1, $2 + 0, $3 + 0);
    $language = 'en' unless $language && $NAMES->{$language};
    my $name = $NAMES->{$language}->{months}->[ $month - 1 ] // return '';
    my $other = $year ne substr(time_to_date(), 0, 4);
    return "$day. $name" . ($other ? " $year" : '') if $language eq 'de';
    return "$day de $name" . ($other ? " de $year" : '') if $language eq 'es';
    $day = '1er' if $language eq 'fr' && $day == 1;
    return "$day $name" . ($other ? " $year" : '');
}

# The first time "HH:MM" in the text; without one the text is returned unchanged.
sub time_format($) {
    my ($datetime) = @_;
    if (defined $datetime && $datetime =~ /(\d\d?\:\d\d?)/) {
        return $1;
    }
    return $datetime;
}

# The current broadcast day "YYYY-MM-DD"; it starts at $config->{date}->{day_starting_hour}.
sub get_event_date($) {
    my ($config) = @_;
    return program_date(time_to_datetime(time()), $config->{date}->{day_starting_hour});
}

# Broadcast day of a timestamp: its date, before the hour $day_start_hour the previous day; dies if not readable.
sub program_date($$) {
    my ($datetime, $day_start_hour) = @_;
    my $tm = _moment($datetime) // _invalid('program_date', $datetime);
    $tm = $tm->minus_days(1) if $tm->hour < ($day_start_hour // 0);
    return $tm->strftime('%Y-%m-%d');
}

# Timestamp (local time) as a Time::Moment with offset; undef if empty or invalid. Repeated hour: the earlier instant;
# skipped hour: the end of that hour. Dies if the text contains no date.
sub _datetime(;$) {
    my ($datetime) = @_;
    return unless defined $datetime;
    return if $datetime eq '';
    my $local = eval { _moment($datetime) };
    _invalid('_datetime', $datetime) unless defined $local || $@;
    return undef unless defined $local;
    return _local(_local_epoch($local));
}

# Like _datetime, but dies (TimeCalcError, naming $function) instead of returning undef.
sub _datetime_or_die {
    my ($function, $datetime) = @_;
    return _datetime($datetime) // TimeCalcError->throw(
        error => "time::$function: no valid local time (" . ($datetime // 'undef') . " in " . _time_zone() . ")\n");
}

# Appointments on the nth weekday of the month at the time of the start, from start to end inclusive (local time):
# ["YYYY-MM-DD HH:MM:00", ...]; nth 1..5 from the beginning of the month, -1..-5 from its end, 0: day $weekday of the
# month. Times in the skipped hour are kept as computed (the callers decide); missing or unsuitable arguments: empty
# list.
sub _get_nth_weekday_in_month(;$$$$) {
    my ($start, $end, $nth, $weekday) = @_;

    return [] unless defined $start && defined $end && defined $nth && defined $weekday;
    $weekday = $WEEKDAY_NUMBER{$weekday} // return [];
    return [] unless $start =~ /(\d\d\d\d)-(\d\d)-(\d\d)[ T](\d\d)\:(\d\d)/;
    my ($hour, $min) = ($4, $5);
    return [] unless $nth =~ /^\s*([-+]?\d+)\s*$/ && abs($1) <= 5;
    $nth = $1 + 0;
    my $from = _recur_bound($start) // return [];
    my $till = _recur_bound($end)   // return [];

    my $dates = [];
    for (my $month = $from->at_midnight->with_day_of_month(1) ; !$month->is_after($till) ; $month = $month->plus_months(1)) {
        my $dim = $month->length_of_month;
        my $day = $nth > 0 ? 1 + ($weekday - $month->day_of_week) % 7 + ($nth - 1) * 7
                : $nth < 0 ? $dim - ($month->at_last_day_of_month->day_of_week - $weekday) % 7 - (-$nth - 1) * 7
                :            $weekday;
        next if $day < 1 || $day > $dim;
        my $date = $month->with_day_of_month($day)->with_hour($hour)->with_minute($min);
        next if $date->is_before($from) || $date->is_after($till);
        push @$dates, $date->strftime('%Y-%m-%d %H:%M:00');
    }
    return $dates;
}

# Bound of a recurrence "YYYY-MM-DD[ HH:MM[:SS]]" as a Time::Moment without offset (without a time 00:00:00);
# otherwise undef.
sub _recur_bound {
    my ($s) = @_;
    return undef unless ($s // '') =~ /^\s*(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d):(\d\d)(?::(\d\d))?)?\s*$/;
    return eval { Time::Moment->new(year => $1, month => $2, day => $3, hour => $4 // 0, minute => $5 // 0,
        second => $6 // 0) };
}
# ============ Zerlegen und Prüfen von Datums- und Zeitangaben ============
# Datum, Uhrzeit und Zeitstempel werden nur hier per Regex, substr oder split zerlegt (CLAUDE.md).
# Formate: Datum YYYY-MM-DD, Zeitstempel YYYY-MM-DD HH:MM[:SS] (Trenner Leerzeichen oder T).

# Splits a timestamp into (date, time), separator space or T ("2026-12-18T20:00" -> ("2026-12-18", "20:00"));
# undef -> empty list. No checks.
sub split_datetime($) {
    my ($s) = @_;
    return () unless defined $s;
    return (split /[ T]/, $s, 3)[0, 1];    # wie my ($d, $t) = split ... (Grenze 3, leere Teile bleiben)
}

# Date part of a timestamp (the first 10 characters); undef stays undef.
sub date_part($) {
    my ($s) = @_;
    return defined $s ? substr($s, 0, 10) : undef;
}

# Month part of a date or timestamp (the first 7 characters, "YYYY-MM"); undef stays undef.
sub month_part($) {
    my ($s) = @_;
    return defined $s ? substr($s, 0, 7) : undef;
}

# Time HH:MM of a timestamp YYYY-MM-DD HH:MM[:SS]; '' without a time, undef stays undef.
sub time_part($) {
    my ($s) = @_;
    return undef unless defined $s;
    return length($s) > 11 ? substr($s, 11, 5) : '';
}

# Date from a request (YYYY-MM-DD, YYYY-M-D or D.M.YYYY) as "YYYY-MM-DD"; else undef, also for February 30.
sub parse_date($) {
    my ($s) = @_;
    my ($year, $month, $day) = ($s // '') =~ /\A(\d{4})-(\d\d?)-(\d\d?)\z/;
    ($day, $month, $year) = ($s // '') =~ /\A(\d\d?)\.(\d\d?)\.(\d{4})\z/ unless defined $year;
    return undef unless defined $year;
    my $moment = eval { Time::Moment->new(year => $year, month => $month, day => $day) } // return undef;
    return $moment->strftime('%Y-%m-%d');
}

# Time from a request (H:MM, seconds allowed, 0:00 to 23:59) as "HH:MM"; else undef.
sub parse_time($) {
    my ($s) = @_;
    return undef unless ($s // '') =~ /\A([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\z/;
    return sprintf('%02d:%02d', $1, $2);
}

# Date and time (from a request, both as parse_date / parse_time accept them, separator space or T) as
# "YYYY-MM-DD HH:MM:00" (the form of the database, comparable as text; given seconds are dropped); else undef.
sub parse_datetime($) {
    my ($s) = @_;
    my ($date, $time) = ($s // '') =~ /\A([^T ]+)[T ]([^T ]+)\z/;
    $date = parse_date($date) // return undef;
    $time = parse_time($time) // return undef;
    return join_datetime($date, "$time:00");
}

# Month from a request (YYYY-MM or YYYY-M) as "YYYY-MM"; else undef, also for month 13.
sub parse_month($) {
    my ($s) = @_;
    my ($year, $month) = ($s // '') =~ /\A(\d{4})-(\d\d?)\z/;
    return undef unless defined $year && $month >= 1 && $month <= 12;
    return sprintf('%04d-%02d', $year, $month);
}

# True for a value which stands for "no date": undef, empty, blanks or a zero date ("0000-00-00[ 00:00[:00]]", as old
# database entries have it and forms send it back unchanged).
sub is_empty_date($) {
    my ($s) = @_;
    return ($s // '') =~ /\A\s*(?:0000-00-00(?:[ T]00:00(?::00)?)?)?\s*\z/ ? 1 : 0;
}

# "date time", without a time "date 00:00:00"; the parts are not checked or changed (counterpart of split_datetime).
sub join_datetime($;$) {
    my ($date, $time) = @_;
    return "$date " . ($time // '00:00:00');
}

# True unless the value is empty or a zero date ("0000-00-00 00:00:00"), as stored for "never".
sub is_set_datetime($) {
    my ($s) = @_;
    return ($s // '') =~ /[1-9]/ ? 1 : 0;
}

# The text is exactly a year YYYY: that year, else undef.
sub is_year($) {
    my ($s) = @_;
    return ($s // '') =~ /^(\d{4})$/ ? $1 : undef;
}

# Now as "YYYYMMDD-HHMMSS" (application time zone), for file names.
sub now_stamp() {
    return _local(time())->strftime('%Y%m%d-%H%M%S');
}

# Current year in the application time zone.
sub current_year() {
    return _local(time())->year;
}

# Timestamp cut to the full hour ("2026-12-18 20:37:12" -> "2026-12-18 20:00"); unchanged without a time or with "T"
# as separator.
sub start_of_hour($) {
    my ($s) = @_;
    return $s unless defined $s && $s =~ /(\d{4}-\d\d-\d\d \d\d)/;
    return "$1:00";
}

# Timestamp as used in names of recording files: "2026-12-18 20:00" -> "2026-12-18 20_00", else undef.
sub datetime_to_file_stamp($) {
    my ($s) = @_;
    return ($s // '') =~ /(\d{4}-\d\d-\d\d)[ T](\d\d):(\d\d)/ ? "$1 $2_$3" : undef;
}

# Instant (epoch) from "YYYY-MM-DD HH_MM" in a file name (local time); without such a stamp undef; dies for invalid
# values (February 30).
sub file_stamp_to_time($) {
    my ($s) = @_;
    return undef unless ($s // '') =~ /(\d{4})-(\d\d)-(\d\d) (\d\d)_(\d\d)/;
    return _local_epoch(Time::Moment->new(year => $1, month => $2, day => $3, hour => $4, minute => $5));
}
# ============ Kalenderrechnung ============
# Daten als Text YYYY-MM-DD; intern Time::Moment ohne Versatz (Text lesen, rechnen, mit strftime ausgeben).

# Calendar week after ISO 8601: in list context (week, year of the week), else only the week.
sub week_of_year {
    my ($date) = @_;
    my $tm = _date_object($date);
    return wantarray ? ($tm->week, $tm->strftime('%G') + 0) : $tm->week;
}

# Splits YYYY-MM-DD into (year, month, day) as text, without checks; undef -> empty list.
sub split_date {
    my ($date) = @_;
    return () unless defined $date;
    return (split /-/, $date, 4)[0 .. 2];
}

# Time HH:MM at the start of the text: (hour, minute) as text, else empty list.
sub time_hm_parts {
    my ($s) = @_;
    return ($s // '') =~ /^(\d\d):(\d\d)/ ? ($1, $2) : ();
}

# Checks a date and returns it as "YYYY-MM-DD" (a time is dropped); dies (TimeCalcError) if invalid.
sub normalize_date {
    my ($date) = @_;
    return _date_object($date)->strftime('%Y-%m-%d');
}

# First day of the month of a date; with $months the first day that many months away (-1: previous, 1: next month).
sub month_start {
    my ($date, $months) = @_;
    return _date_object($date)->with_day_of_month(1)->plus_months(int($months // 0))->strftime('%Y-%m-%d');
}

# Last day of the month of a date.
sub month_end {
    my ($date) = @_;
    return _date_object($date)->at_last_day_of_month->strftime('%Y-%m-%d');
}

# Monday of the week of a date.
sub week_start {
    my ($date) = @_;
    my $tm = _date_object($date);
    return $tm->minus_days($tm->day_of_week - 1)->strftime('%Y-%m-%d');
}

# Date + months. Forward, a day past the end of the month runs into the following month (January 31 + 1 = March 3).
# Backward (negative), the last day of a month stays the last day, otherwise the day is limited to the month's end.
sub add_months_to_date {
    my ($date, $months) = @_;
    $months = int $months;
    my $tm = _date_object($date);
    # wie DateTime: zurück vom Monatsletzten zum Monatsletzten, sonst auf das Monatsende begrenzt
    if ($months < 0) {
        return $tm->plus_months($months)->at_last_day_of_month->strftime('%Y-%m-%d')
            if $tm->day_of_month == $tm->length_of_month;
        return $tm->plus_months($months)->strftime('%Y-%m-%d');
    }
    # vorwärts: ein Tag hinter dem Monatsende läuft in den nächsten Monat über
    return $tm->with_day_of_month(1)->plus_months($months)->plus_days($tm->day_of_month - 1)->strftime('%Y-%m-%d');
}

# Date as a Time::Moment for calendar arithmetic; dies (TimeCalcError) if not readable or invalid.
sub _date_object {
    my ($date) = @_;
    my $tm = eval { _date_moment($date) };
    TimeCalcError->throw(error => "invalid date\n") unless $tm;
    return $tm;
}

# Date and time of a show as a hash of localized parts for the templates, in $locale (Time::ToHash). All values are
# text so that numbers stay strings in JSON. Clock changes like datetime_to_epoch.
sub format_datetime_parts($$) {
    my ($datetime, $locale) = @_;
    my $parts = Time::ToHash::format_datetime_cached($datetime, _time_zone(), $locale);
    # auch Zahlen als Text liefern, damit sie im JSON Zeichenketten bleiben (der Hash ist eine Kopie)
    $_ = "$_" for values %{ $parts // {} };
    return $parts;
}

# ============ Funktionen für einzelne Anwendungsfälle ============
# Aufrufer außerhalb von time.pm nutzen je Fall eine dieser Funktionen, statt mehrere time-Funktionen zu kombinieren.

# Word forms for a day in a request -> days from the running broadcast day.
my %DAY_WORDS = (today => 0, tomorrow => 1, yesterday => -1);

# True for "today", "tomorrow" and "yesterday".
sub is_day_word($) {
    my ($s) = @_;
    return defined $s && exists $DAY_WORDS{$s} ? 1 : 0;
}

# "today", "tomorrow" or "yesterday" -> the date counted from $today (YYYY-MM-DD, as a rule the running broadcast day
# of get_event_date); any other value is returned unchanged (also '' and undef).
sub resolve_day($$) {
    my ($value, $today) = @_;
    return $value unless is_day_word($value);
    return add_days_to_date($today, $DAY_WORDS{$value});
}

# Timestamp in $days calendar days, at the same time of day as now.
sub datetime_in_days {
    my ($days) = @_;
    return add_days_to_datetime(time_to_datetime(), $days);
}

# Days from today to the date of a timestamp (negative: passed); undef if not readable.
sub days_until {
    my ($datetime) = @_;
    return days_between(time_to_date(), $datetime);
}

# Start of a broadcast day: the date at the hour $hours on the clock, also on days with a clock change:
# "YYYY-MM-DD HH:MM:SS"; '' if no date is recognized.
sub day_start_plus_hours {
    my ($date, $hours) = @_;
    my $moment = _date_moment($date) // return '';
    return $moment->plus_seconds(int(3600 * ($hours // 0)))->strftime('%Y-%m-%d %H:%M:%S');
}

# A month as a period: (first day, last day).
sub month_range {
    my ($year, $month) = @_;
    my $first = Time::Moment->new(year => $year, month => $month, day => 1);
    return ($first->strftime('%Y-%m-%d'), $first->at_last_day_of_month->strftime('%Y-%m-%d'));
}

# Appointments every $frequency days from the start to the end date inclusive, duration in minutes (on the clock):
# [ { start, end } ], at most $limit; [] without a valid interval, undef if start or end are not readable. A start may
# lie in the skipped hour (the callers decide); an end there becomes the end of that hour.
sub interval_dates {
    my ($start_datetime, $end_date, $duration, $frequency, $limit) = @_;
    my $start = _moment($start_datetime) // return undef;
    my $end   = _date_moment($end_date)  // return undef;
    my $days  = $start->at_midnight->delta_days($end);
    return [] unless $frequency && $frequency > 0;
    my $dates = [];
    for (my $i = 0 ; $i <= $days && @$dates < $limit ; $i += $frequency) {
        my $date = $start->plus_days($i);
        push @$dates, {
            start => $date->strftime('%Y-%m-%d %H:%M:%S'),
            end   => existing_datetime($date->plus_minutes(int $duration)->strftime('%Y-%m-%d %H:%M:%S')),
        };
    }
    return $dates;
}

# Appointments on the $week-th weekday of the month from start to end (see _get_nth_weekday_in_month), every
# $frequency-th of them; $next_day > 0: each one calendar day later at the same time of day; end after $duration seconds
# (on the clock): [ { start, end } ]. Starts and ends in the skipped hour as in interval_dates.
sub nth_weekday_dates {
    my ($start, $end, $week, $weekday, $frequency, $next_day, $duration) = @_;
    my $start_dates = _get_nth_weekday_in_month($start, $end, $week, $weekday);
    if (defined $next_day && $next_day > 0) {
        # ein Kalendertag später, gleiche Uhrzeit
        $_ = add_days_to_datetime($_, 1) for @$start_dates;
    }
    my $results = [];
    my $c       = -1;
    for my $start_datetime (@$start_dates) {
        $c++;
        my $end = _add_seconds_wallclock($start_datetime, $duration) // next;
        next if ($c % $frequency) != 0;
        push @$results, { start => $start_datetime, end => existing_datetime($end) };
    }
    return $results;
}

# For appointments which are not left out (studio and working times): a start or end in the skipped hour becomes the
# end of that hour; an appointment with nothing left then is dropped. Takes [ { start, end } ] (the hashes are changed)
# and returns the remaining ones; undef -> [].
sub existing_dates {
    my ($dates) = @_;
    my @result;
    for my $date (@{ $dates // [] }) {
        $date->{end} = existing_datetime($date->{end});
        if (is_skipped_datetime($date->{start})) {
            $date->{start} = existing_datetime($date->{start});
            next unless $date->{start} lt $date->{end};
        }
        push @result, $date;
    }
    return \@result;
}

#do not delete last line!
1;
