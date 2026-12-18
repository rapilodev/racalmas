package time;

use strict;
use warnings;
no warnings 'redefine';
use utf8;
use feature 'state';

use Time::Local();
use DateTime();
use DateTime::TimeZone;
use Date::Calc();
use Date::Manip();
use POSIX qw(strftime);
use Data::Dumper;

use Try::Tiny;
use Scalar::Util qw(blessed);

# ============ Zeitzone der Anwendung ============
# Alle Umrechnungen zwischen Zeitpunkt (Epoch) und Ortszeit nutzen die Zeitzone der Anwendung (config date.time_zone),
# nie die Zeitzone des Systems. config::get setzt sie beim Lesen der Konfiguration (time::set_time_zone).
my $TIME_ZONE;       # Name, z. B. Europe/Berlin
my $TZ_OBJECT;       # DateTime::TimeZone
my %OFFSET_CACHE;    # je UTC-Tag: [Versatz] oder [Versatz davor, Zeitpunkt der Umstellung, Versatz danach]

sub set_time_zone {
    my ($name) = @_;
    TimeCalcError->throw(error => "time::set_time_zone: missing time zone\n") unless defined $name && $name ne '';
    return $TIME_ZONE if defined $TIME_ZONE && $TIME_ZONE eq $name;
    $TZ_OBJECT    = DateTime::TimeZone->new(name => $name);
    $TIME_ZONE    = $name;
    %OFFSET_CACHE = ();
    Date::Manip::Date_Init("SetDate=now,$name");    # Wiederholungen (ParseRecur) in derselben Zeitzone
    return $TIME_ZONE;
}

# Name der Zeitzone der Anwendung
sub time_zone {
    _tz();
    return $TIME_ZONE;
}

sub _tz {
    return $TZ_OBJECT // TimeCalcError->throw(error => "time zone not set (config date.time_zone)\n");
}

# Versatz der Ortszeit zu UTC in Sekunden zum Zeitpunkt $epoch
sub _offset {
    my ($epoch) = @_;
    my $day = POSIX::floor($epoch / 86400);
    my $entry = $OFFSET_CACHE{$day} // _day_offsets($day);
    return $entry->[0] if @$entry == 1 || $epoch < $entry->[1];
    return $entry->[2];
}

# Versatz am UTC-Tag; ändert er sich im Lauf des Tages (Zeitumstellung, höchstens eine je Tag), wird die Sekunde der
# Umstellung gesucht
sub _day_offsets {
    my ($day) = @_;
    %OFFSET_CACHE = () if keys %OFFSET_CACHE > 100000;
    my $start  = $day * 86400;
    my $before = _offset_at($start);
    my $after  = _offset_at($start + 86399);
    return $OFFSET_CACHE{$day} = [$before] if $before == $after;
    my ($lo, $hi) = ($start, $start + 86399);    # Versatz bei $lo: davor, bei $hi: danach
    while ($hi - $lo > 1) {
        my $mid = int(($lo + $hi) / 2);
        if (_offset_at($mid) == $before) { $lo = $mid } else { $hi = $mid }
    }
    return $OFFSET_CACHE{$day} = [ $before, $hi, $after ];
}

sub _offset_at {
    my ($epoch) = @_;
    return _tz()->offset_for_datetime(DateTime->from_epoch(epoch => $epoch));
}

# Ortszeit zum Zeitpunkt wie localtime: (Sekunde, Minute, Stunde, Tag, Monat 0-11, Jahr - 1900, Wochentag, Tag im Jahr)
sub _local_fields {
    my ($epoch) = @_;
    return (gmtime($epoch + _offset($epoch)))[ 0 .. 7 ];
}

# Zeitpunkt zur Ortszeit wie Time::Local::timelocal (gleiche Prüfung der Werte, gleiche Wahl in der Lücke und in der
# doppelten Stunde einer Zeitumstellung), aber in der Zeitzone der Anwendung
sub _timelocal {
    my @args  = @_;
    my $ref_t = Time::Local::timegm(@args);
    my $zone_off = _offset($ref_t) or return $ref_t;
    my $loc_t = $ref_t - $zone_off;
    my $dst_off = $zone_off - _offset($loc_t);
    # zweite Stunde nach einer Umstellung, bei der die Uhr zurückgeht
    return $loc_t - 3600 if !$dst_off && ($zone_off - _offset($loc_t - 3600)) < 0;
    $loc_t += $dst_off;
    return $loc_t if $dst_off > 0;
    # Zeit in der Lücke einer Umstellung nach vorn: Anpassung zurücknehmen
    my ($s, $m, $h) = _local_fields($loc_t);
    $loc_t -= $dst_off if $s != $args[0] || $m != $args[1] || $h != $args[2];
    return $loc_t;
}

our @EXPORT_OK = qw(
  get_locale durations weekday_names weekday_names_short month_names_short datetime_to_time
  datetime_to_rfc822 datetime_to_epoch datetime_to_rfc5545 datetime_to_rfc3339 datetime_to_utc_datetime
  add_hours_to_datetime add_minutes_to_datetime add_days_to_datetime add_days_to_date time_to_datetime
  time_to_date datetime_to_array datetime_to_date array_to_datetime array_to_date array_to_time_hm
  days_between strip_seconds single_date parse_duration get_duration_min get_duration_sec date_to_array
  date_cond time_cond datetime_cond check_date check_time check_datetime date_time_format date_format
  time_format get_event_date find_date date_prefix find_datetime_hm split_datetime date_part time_part
  is_date is_valid_date is_month find_month is_year current_year is_datetime is_datetime_hm is_time_hm
  datetime_hm_prefix valid_time_hm_prefix time_hm_prefix start_of_hour datetime_to_file_stamp
  file_stamp_to_time add_days_ymd add_months_ymd add_dhms_ymdhms delta_days_ymd days_in_month day_of_week_ymd
  week_of_year_ymd monday_of_week split_date time_hm_parts today_in_zone normalize_date month_start month_end
  week_start add_months_to_date format_datetime_parts find_datetime_minute datetime_in_days days_until
  date_hours_before day_start_plus_hours month_range interval_dates nth_weekday_dates
);

my $NAMES = {
    'de' => {
        months =>
          [ 'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember' ],
        months_abbr => [ 'Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez' ],
        weekdays      => [ 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag' ],
        weekdays_abbr => [ 'Mo',     'Di',       'Mi',       'Do',         'Fr',      'Sa',      'So' ],
    },
    'en' => {
        months =>
          [ 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December' ],
        months_abbr   => [ 'Jan',    'Feb',     'Mar',       'Apr',      'May',    'Jun',      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec' ],
        weekdays      => [ 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday' ],
        weekdays_abbr => [ 'Mo',     'Tu',      'We',        'Th',       'Fr',     'Sa',       'Su' ],
    },
    'es' => {
        months =>
          [ 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre' ],
        months_abbr   => [ 'ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic' ],
        weekdays      => [ 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo' ],
        weekdays_abbr => [ 'lu',    'ma',     'mi',        'ju',     'vi',      'sá',     'do' ],
    },
    'fr' => {
        months =>
          [ 'janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre' ],
        months_abbr   => [ 'janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.' ],
        weekdays      => [ 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche' ],
        weekdays_abbr => [ 'lu',    'ma',    'me',       'je',    've',       'sa',     'di' ],
    },
};

# Sprache (de, en, es, fr) -> Locale fuer DateTime
sub get_locale($) {
    my ($language) = @_;
    return { de => 'de_DE', es => 'es_ES', fr => 'fr_FR' }->{ $language // '' } // 'en_US';
}

# map starting with monday=0
my $WEEKDAY_INDEX = {
    '0'  => 0,
    '1'  => 1,
    '2'  => 2,
    '3'  => 3,
    '4'  => 4,
    '5'  => 5,
    '6'  => 6,
    'Mo' => 0,
    'Tu' => 1,
    'Di' => 1,
    'We' => 2,
    'Mi' => 2,
    'Th' => 3,
    'Do' => 3,
    'Fr' => 4,
    'Sa' => 5,
    'Su' => 6,
    'So' => 6
};

my $DURATIONS = [
    0,   5,   10,  15,  20,  30,  40,  45,  50,  60,  70,  75,  80,  90,  100, 105, 110, 115,
    120, 135, 150, 165, 180, 195, 210, 225, 240, 300, 360, 420, 480, 540, 600, 660, 720, 1440
];

sub durations() {
    return $DURATIONS;
}

sub weekday_names(;$) {
    my ($language) = @_;
    $language ||= 'en';
    return $NAMES->{$language}->{weekdays};
}

sub weekday_names_short(;$) {
    my ($language) = @_;
    $language ||= 'en';
    return $NAMES->{$language}->{weekdays_abbr};
}

sub _month_names(;$) {
    my ($language) = @_;
    $language ||= 'en';
    return $NAMES->{$language}->{months};
}

sub month_names_short(;$) {
    my ($language) = @_;
    $language ||= 'en';
    return $NAMES->{$language}->{months_abbr};
}

sub _weekday_index(;$) {
    my ($weekday) = @_;
    $weekday //= '';
    return $WEEKDAY_INDEX->{$weekday};
}

# map starting with monday=1
sub _weekdays {
    return {
        1    => 1,
        2    => 2,
        3    => 3,
        4    => 4,
        5    => 5,
        6    => 6,
        7    => 7,
        'Mo' => 1,
        'Tu' => 2,
        'Di' => 2,
        'We' => 3,
        'Mi' => 3,
        'Th' => 4,
        'Do' => 4,
        'Fr' => 5,
        'Sa' => 6,
        'Su' => 7,
        'So' => 7
    };
}

# convert datetime to unix time
sub datetime_to_time ($) {
    my ($datetime) = @_;
    if ($datetime =~ /(\d{4})-(\d+)-(\d+)[T\s](\d+):(\d+)(?::(\d+))?/) {
        my $year   = $1;
        my $month  = $2 - 1;
        my $day    = $3;
        my $hour   = $4;
        my $minute = $5;
        my $second = $6 // 0;
        my $epoch = _timelocal(
            $second, $minute, $hour, $day, $month, $year
        );
        return $epoch;
    }
    TimeCalcError->throw(
        error => "datetime_to_time: no valid date time found! ($datetime)"
    );
}

#get rfc822 datetime string from datetime string
sub datetime_to_rfc822($) {
    my ($datetime) = @_;
    my $time     = datetime_to_time($datetime);
    my $offset = _offset($time);
    return POSIX::strftime("%a, %d %b %Y %H:%M:%S", gmtime($time + $offset))
        . sprintf(' %s%02d%02d', $offset < 0 ? '-' : '+', int(abs($offset) / 3600), int(abs($offset) % 3600 / 60));
}

# Datum für die Kopfzeile Date einer Mail, Format wie Email::Date::Format::email_date ("Fri, 18 Dec 2026 15:24:32 +0100"),
# in der Zeitzone der Anwendung; ohne Zeitpunkt: jetzt
sub email_date {
    my ($time) = @_;
    $time //= time();
    my ($sec, $min, $hour, $mday, $mon, $year, $wday) = _local_fields($time);
    my $offset = _offset($time);
    return sprintf('%s, %d %s %d %02d:%02d:%02d %s%02d%02d',
        (qw(Sun Mon Tue Wed Thu Fri Sat))[$wday], $mday, (qw(Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec))[$mon],
        $year + 1900, $hour, $min, $sec, $offset < 0 ? '-' : '+', int(abs($offset) / 3600), int(abs($offset) % 3600 / 60));
}

#get seconds from 1970-01-01
sub datetime_to_epoch($$) {
    my ($datetime, $timezone) = @_;
    return _datetime($datetime, $timezone)->epoch();
}

# get full utc datetime including timezone offset
sub _epoch_to_utc_datetime($) {
    my ($epoch) = @_;
    return undef unless defined $epoch;
    my @t = gmtime($epoch);
    return sprintf('%04d-%02d-%02dT%02d:%02d:%02dZ',
        $t[5] + 1900, $t[4] + 1, $t[3], $t[2], $t[1], $t[0]);
}

# ICal spec RFC 5545, floating, like 20231225T093000
sub datetime_to_rfc5545($) {
    my ($datetime) = @_;
    $datetime =~ tr/-: //d;
    substr($datetime, 8, 0, 'T'); # modifies datetime in place!
    return $datetime; # dont mix with line above!
}

# RFC3339, like 2025-06-01T12:00:00+02:00
sub datetime_to_rfc3339($$) {
    my ($datetime, $timezone) = @_;
    my $dt = _datetime($datetime, $timezone);
    return sprintf(
        "%04d-%02d-%02dT%02d:%02d:%02d%+03d:%02d",
        $dt->year, $dt->month, $dt->day,
        $dt->hour, $dt->minute, $dt->second,
        int($dt->offset / 3600),
        abs($dt->offset % 3600) / 60,
    );
}

# get full utc datetime including timezone offset
sub datetime_to_utc_datetime($$) {
    my ($datetime, $timezone) = @_;
    my $dt = datetime_to_epoch($datetime, $timezone);
    return _epoch_to_utc_datetime($dt);
}

#add hours to datetime string
sub add_hours_to_datetime($;$) {
    my ($datetime, $hours) = @_;
    $hours = 0 unless defined $hours;
    return time_to_datetime(datetime_to_time($datetime) + (3600 * $hours));
}

#add minutes to datetime string
sub add_minutes_to_datetime($;$) {
    my ($datetime, $minutes) = @_;
    $minutes = 0 unless defined $minutes;
    return time_to_datetime(datetime_to_time($datetime) + (60 * $minutes));
}

#add days to datetime string
sub add_days_to_datetime($;$) {
    my ($datetime, $days) = @_;
    $days = 0 unless defined $days;
    my $time = datetime_to_array($datetime);

    ($time->[0], $time->[1], $time->[2]) = Date::Calc::Add_Delta_Days($time->[0] + 0, $time->[1] + 0, $time->[2] + 0, $days);
    return array_to_datetime($time);
}

sub add_days_to_date($;$) {
    my ($datetime, $days) = @_;
    $days = 0 unless defined $days;
    my $date = date_to_array($datetime);
    ($date->[0], $date->[1], $date->[2]) = Date::Calc::Add_Delta_Days($date->[0] + 0, $date->[1] + 0, $date->[2] + 0, $days);
    return array_to_date($date);
}

# convert unix time to datetime format
sub time_to_datetime(;$) {
    my ($time) = @_;
    $time = time() unless (defined $time) && ($time ne '');
    my @t = _local_fields($time);
    return sprintf('%04d-%02d-%02d %02d:%02d:%02d', $t[5] + 1900, $t[4] + 1, $t[3], $t[2], $t[1], $t[0]);
}

# convert unix time to date format
sub time_to_date(;$) {
    my ($time) = @_;
    $time = time() unless (defined $time) && ($time ne '');
    my @t = _local_fields($time);
    return sprintf('%04d-%02d-%02d', $t[5] + 1900, $t[4] + 1, $t[3]);
}

# convert datetime to a array of date/time values
sub datetime_to_array(;$) {
    my ($datetime) = @_;
    $datetime ||= '';
    if ($datetime =~ /(\d\d\d\d)\-(\d+)\-(\d+)([T\s]+(\d+)\:(\d+)(\:(\d+))?)?/) {
        my $year   = $1;
        my $month  = $2;
        my $day    = $3;
        my $hour   = $5 || '00';
        my $minute = $6 || '00';
        my $second = $8 || '00';
        return [ $year, $month, $day, $hour, $minute, $second ];
    }
    return undef;
}

# convert datetime to date
sub datetime_to_date(;$) {
    my ($datetime) = @_;
    state $re = qr/^(\d{4})-(\d{1,2})-(\d{1,2})/;
    return sprintf('%04d-%02d-%02d', $1, $2, $3) if ($datetime // '') =~ /$re/;
    return undef;
}

#convert datetime array or single value to datetime string
sub array_to_datetime {
    my ($date, $month, $day, $hour, $minute, $second) = @_;

    if (ref($date) eq 'ARRAY') {
        return sprintf("%04d-%02d-%02d %02d:%02d:%02d", $date->[0], $date->[1], $date->[2], $date->[3], $date->[4], $date->[5]);
    }

    $hour ||= '0';
    $minute ||= '0';
    $second ||= '0';
    return sprintf("%04d-%02d-%02d %02d:%02d:%02d", $date, $month, $day, $hour, $minute, $second);
}

#convert date array or single values to date string
sub array_to_date {
    my ($date, $month, $day) = @_;
    if (ref($date) eq 'ARRAY') {
        return sprintf("%04d-%02d-%02d", $date->[0], $date->[1], $date->[2]);
    }
    return sprintf("%04d-%02d-%02d", $date, $month, $day);
}

sub _array_to_time {
    my ($date, $minute, $second) = @_;
    if (ref($date) eq 'ARRAY') {
        return sprintf("%02d:%02d:%02d", $date->[3], $date->[4], $date->[5]);
    }
    $minute ||= '0';
    $second ||= '0';
    return sprintf("%02d:%02d:%02d", $date, $minute, $second);
}

sub array_to_time_hm {
    my ($date, $minute) = @_;
    if (ref($date) eq 'ARRAY') {
        return sprintf("%02d:%02d", $date->[3], $date->[4]);
    }
    $minute ||= '0';
    return sprintf("%02d:%02d", $date, $minute);
}

# get number of days between two days
sub days_between($$) {
    my ($today, $date) = @_;
    my $delta_days = eval { Date::Calc::Delta_Days($today->[0], $today->[1], $today->[2], $date->[0], $date->[1], $date->[2]) };
    return $delta_days;
}

# get duration in seconds
# Sekunden einer Zeitangabe abschneiden: "2027-01-05 20:00:00" -> "2027-01-05 20:00" (undef bleibt undef)
sub strip_seconds($) {
    my ($datetime) = @_;
    return $datetime unless defined $datetime;
    $datetime =~ s/(\d\d\:\d\d)\:\d\d/$1/;
    return $datetime;
}

# ein Termin aus Beginn und Dauer (Minuten): [ { start, end } ] (Sendepläne, Arbeitszeiten)
sub single_date($$) {
    my ($start_datetime, $duration) = @_;
    my @start = @{ datetime_to_array($start_datetime) };
    return unless @start >= 6;
    my @end = Date::Calc::Add_Delta_DHMS(@start[0 .. 5], 0, 0, $duration, 0);
    return [ { start => $start_datetime, end => array_to_datetime(\@end) } ];
}

sub parse_duration($) {
    my ($s) = @_;
    return unless defined $s;
    return $s if $s =~ /^\d+(\.\d+)?$/;
    if ($s =~ /^\-?(\d{1,2}):(\d{2}):(\d{2})(?:[.,](\d+))?$/o) {
        my $ms = (defined $4 ? "0.$4" : 0);
        return ($1 * 3600) + ($2 * 60) + $3 + $ms;
    }
    die "Invalid duration format: $s";
}

# get duration in minutes
sub get_duration_min($$$) {
    my ($start, $end, $timezone) = @_;
    my $duration = get_duration_sec($start, $end, $timezone);
    return $duration / 60;
}

# get duration in seconds
sub get_duration_sec($$;$) {
    my ($start, $end, $timezone) = @_;
    $timezone //= 'UTC';

    $start = time::_datetime($start, $timezone) or TimeCalcError->throw(error=>"time::get_duration_sec(): invalid start\n");
    $end   = time::_datetime($end,   $timezone) or TimeCalcError->throw(error=>"time::get_duration_sec(): invalid end\n");
    my $duration = abs($end->epoch() - $start->epoch());
    return $duration;
}

# convert date string to a array of date values
sub date_to_array($) {
    my $datetime = $_[0];
    if ($datetime =~ /(\d\d\d\d)\-(\d+)\-(\d+)/) {
        my $year  = $1;
        my $month = $2;
        my $day   = $3;
        return [ $year, $month, $day ];
    }
    return undef;
}

# parse date string and return date string
# pass 'today', return '' on parse error
sub date_cond($) {
    my ($date) = @_;

    return '' if ($date eq '');
    if ($date =~ /(\d\d\d\d)\-(\d\d?)\-(\d\d?)/) {
        my $year  = $1;
        my $month = $2;
        my $day   = $3;
        return sprintf("%04d-%02d-%02d", $year, $month, $day);
    }
    return 'today' if ($date eq 'today');
    return '';
}

#parse time and return time string hh:mm:ss
#return hh:00 if time is 'now'
sub time_cond($) {
    my ($time) = @_;

    return '' if ($time eq '');
    if ($time =~ /(\d\d?)\:(\d\d?)(\:(\d\d))?/) {
        my $hour   = $1;
        my $minute = $2;
        my $second = $4 || '00';
        return sprintf("%02d:%02d:%02d", $hour, $minute, $second);
    }
    if ($time eq 'now') {
        my $date = datetime_to_array(time_to_datetime(time()));
        my $hour = $date->[3] - 2;
        $hour = 0 if ($hour < 0);
        $time = sprintf("%02d:00", $hour);
        return $time;
    }
    return '';
}

#parse date and time string and return yyyy-mm-ddThh:mm:ss
sub datetime_cond($) {
    my ($datetime) = @_;

    return '' if ($datetime eq '');
    (my $date, my $time) = split /[ T]/, $datetime;
    $date = time::date_cond($date);
    return '' if ($date eq '');
    $time = time::time_cond($time);
    return '' if ($time eq '');

    return $date . 'T' . $time;
}

sub check_date($) {
    my ($date) = @_;

    return "" if (!defined $date) || ($date eq '');
    if ($date =~ /(\d\d\d\d)\-(\d\d?)\-(\d\d?)/) {
        my ($year, $month, $day) = ($1, $2, $3);
        # Tag hinter dem Monatsende (z.B. /ical/2026-02/ mit till_date=2026-02-31) auf den letzten Tag setzen
        if ($month >= 1 && $month <= 12 && $day > 28) {
            my $last = Date::Calc::Days_in_Month($year, $month);
            $day = sprintf('%02d', $last) if $day > $last;
        }
        return $year . '-' . $month . '-' . $day;
    } elsif ($date =~ /(\d\d?)\.(\d\d?)\.(\d\d\d\d)/) {
        return $3 . '-' . $2 . '-' . $1;
    }
    return $date if ($date eq 'today' || $date eq 'tomorrow' || $date eq 'yesterday');
    return -1;

    #error("no valid date format given!");
}

sub check_time($) {
    my ($time) = @_;
    return "" if (!defined $time) || ($time eq '');
    return $time if ($time eq 'now') || ($time eq 'future');
    if ($time =~ /(\d\d?)\:(\d\d?)/) {
        return $1 . ':' . $2;
    }
    TimeCalcError->throw(error=>"invalid time\n");
}

sub check_datetime($) {
    my ($date) = @_;

    return "" if (!defined $date) || ($date eq '');
    if ($date =~ /(\d\d\d\d)\-(\d\d?)\-(\d\d?)[T ](\d\d?)\:(\d\d?)/) {
        return sprintf("%04d-%02d-%02dT%02d:%02d", $1, $2, $3, $4, $5);
    }
    TimeCalcError->throw(error=>"invalid datetime\n");
}

#TODO: remove config dependency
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

#format datetime to date string
#TODO: remove config dependency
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

#format datetime to time string
sub time_format($) {
    my ($datetime) = @_;
    if (defined $datetime && $datetime =~ /(\d\d?\:\d\d?)/) {
        return $1;
    }
    return $datetime;
}

#get current date, related to starting day_starting_hour
#TODO: remove config dependency
sub get_event_date($) {
    my ($config) = @_;

    my $datetime = time::time_to_datetime(time());
    my $hour     = (time::datetime_to_array($datetime))->[3];

    #today: between 0:00 and starting_hour show last day
    if ($hour < $config->{date}->{day_starting_hour}) {
        my $date = time::datetime_to_array(time::add_days_to_datetime($datetime, -1));
        return join('-', ($date->[0], $date->[1], $date->[2]));
    } else {

        #today: between starting_hour and end of day show current day
        my $date = time::datetime_to_array(time::time_to_datetime(time()));
        return join('-', ($date->[0], $date->[1], $date->[2]));
    }
}

#get datetime object from datetime string
sub _datetime(;$$) {
    my ($datetime, $timezone) = @_;
    return unless defined $datetime;
    return if $datetime eq '';
    my @l = @{ time::datetime_to_array($datetime) };
    return undef if scalar(@l) == 0;

    state %tz_cache;
    my $tz = $tz_cache{$timezone} //= DateTime::TimeZone->new(name => $timezone);
    # catch invalid datees
    $datetime = undef;
    eval {
        $datetime = DateTime->new(
            year      => $l[0],
            month     => $l[1],
            day       => $l[2],
            hour      => $l[3],
            minute    => $l[4],
            second    => $l[5],
            time_zone => $tz
        );
    };
    return undef unless defined $datetime;
    $datetime->set_locale('de_DE');
    return $datetime;
}

#get list of nth weekday in month from start to end
sub _get_nth_weekday_in_month(;$$$$) {
    my ($start, $end, $nth, $weekday) = @_;
    #datetime, datetime, every nth week of month, weekday [1..7,'Mo'-'Su','Mo'-'Fr']

    return [] unless defined $start;
    return [] unless defined $end;
    return [] unless defined $nth;
    return [] unless defined $weekday;

    my $weekdays = _weekdays();
    return [] unless defined $weekdays->{$weekday};
    $weekday = $weekdays->{$weekday};

    my $dates = [];

    if ($start =~ /(\d\d\d\d)-(\d\d)-(\d\d)[ T](\d\d)\:(\d\d)/) {
        my $hour = int($4);
        my $min  = int($5);
        my $sec  = 0;
        my @date = Date::Manip::ParseRecur("0:1*$nth:$weekday:$hour:$min:$sec", "", $start, $end);
        for my $date (@date) {
            if ($date =~ /(\d\d\d\d)(\d\d)(\d\d)(\d\d)\:(\d\d)\:(\d\d)/) {
                push @$dates, "$1-$2-$3 $4:$5:$6";
            }
        }
    }
    return $dates;
}

# ============ Zerlegen und Prüfen von Datums- und Zeitangaben ============
# Datum, Uhrzeit und Zeitstempel werden nur hier per Regex, substr oder split zerlegt (CLAUDE.md).
# Formate: Datum YYYY-MM-DD, Zeitstempel YYYY-MM-DD HH:MM[:SS] (Trenner Leerzeichen oder T).

# erstes Datum YYYY-MM-DD irgendwo im Text, sonst undef ("2026-12-18 20:00" -> "2026-12-18")
sub find_date($) {
    my ($s) = @_;
    return ($s // '') =~ /(\d{4}-\d\d-\d\d)/ ? $1 : undef;
}

# Datum YYYY-MM-DD am Anfang des Texts, sonst undef
sub date_prefix($) {
    my ($s) = @_;
    return ($s // '') =~ /^(\d{4}-\d\d-\d\d)/ ? $1 : undef;
}

# erster Zeitstempel YYYY-MM-DD[ T]HH:MM irgendwo im Text, wie gefunden (Trenner bleibt), sonst undef
sub find_datetime_hm($) {
    my ($s) = @_;
    return ($s // '') =~ /(\d{4}-\d\d-\d\d[ T]\d\d:\d\d)/ ? $1 : undef;
}

# Zeitstempel in (Datum, Uhrzeit) teilen, Trenner Leerzeichen oder T ("2026-12-18T20:00" -> ("2026-12-18", "20:00"))
sub split_datetime($) {
    my ($s) = @_;
    return () unless defined $s;
    return (split /[ T]/, $s, 3)[0, 1];    # wie my ($d, $t) = split ... (Grenze 3, leere Teile bleiben)
}

# Datumsteil eines Zeitstempels (die ersten 10 Zeichen); undef bleibt undef
sub date_part($) {
    my ($s) = @_;
    return defined $s ? substr($s, 0, 10) : undef;
}

# Uhrzeit HH:MM eines Zeitstempels YYYY-MM-DD HH:MM[:SS]; '' ohne Uhrzeit, undef bleibt undef
sub time_part($) {
    my ($s) = @_;
    return undef unless defined $s;
    return length($s) > 11 ? substr($s, 11, 5) : '';
}

# genau ein Datum YYYY-MM-DD (nur Format), sonst undef
sub is_date($) {
    my ($s) = @_;
    return ($s // '') =~ /^(\d{4}-\d\d-\d\d)$/ ? $1 : undef;
}

# genau ein Datum YYYY-MM-DD, das es im Kalender gibt (kein 2027-02-30), sonst undef
sub is_valid_date($) {
    my ($s) = @_;
    return undef unless ($s // '') =~ /^((\d{4})-(\d\d)-(\d\d))$/;
    return Date::Calc::check_date($2, $3, $4) ? $1 : undef;
}

# genau ein Monat YYYY-MM: (Jahr, Monat), sonst leere Liste
sub is_month($) {
    my ($s) = @_;
    return ($s // '') =~ /^(\d{4})-(\d\d)$/ ? ($1, $2) : ();
}

# erster Monat YYYY-MM irgendwo im Text: in Listenkontext (Jahr, Monat), sonst "YYYY-MM"; nichts gefunden: () bzw. undef
sub find_month($) {
    my ($s) = @_;
    return wantarray ? () : undef unless ($s // '') =~ /(\d{4})-(\d\d)/;
    return wantarray ? ($1, $2) : "$1-$2";
}

# genau ein Jahr YYYY, sonst undef
sub is_year($) {
    my ($s) = @_;
    return ($s // '') =~ /^(\d{4})$/ ? $1 : undef;
}

# aktuelles Jahr
sub current_year() {
    return (_local_fields(time()))[5] + 1900;
}

# genau ein Zeitstempel YYYY-MM-DD HH:MM:SS, sonst undef
sub is_datetime($) {
    my ($s) = @_;
    return ($s // '') =~ /^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)$/ ? $1 : undef;
}

# genau ein Zeitstempel YYYY-MM-DD[ T]HH:MM mit optionalen Sekunden: ohne Sekunden, wie eingegeben, sonst undef
sub is_datetime_hm($) {
    my ($s) = @_;
    return ($s // '') =~ /^(\d{4}-\d\d-\d\d[ T]\d\d:\d\d)(?::\d\d)?$/ ? $1 : undef;
}

# genau eine Uhrzeit H:MM oder HH:MM mit optionalen Sekunden: ohne Sekunden, wie eingegeben, sonst undef
sub is_time_hm($) {
    my ($s) = @_;
    return ($s // '') =~ /^(\d\d?:\d\d)(?::\d\d)?$/ ? $1 : undef;
}

# Zeitstempel YYYY-MM-DD[ T]HH:MM am Anfang des Texts: (Datum, Uhrzeit), sonst leere Liste
sub datetime_hm_prefix($) {
    my ($s) = @_;
    return ($s // '') =~ /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)/ ? ($1, $2) : ();
}

# gültige Uhrzeit 00:00 bis 23:59 am Anfang des Texts ("23:59:00" -> "23:59"), sonst undef
sub valid_time_hm_prefix($) {
    my ($s) = @_;
    return ($s // '') =~ /^([01]\d|2[0-3]):([0-5]\d)/ ? "$1:$2" : undef;
}

# Uhrzeit HH:MM am Anfang des Texts ("20:00:00" -> "20:00"), sonst undef
sub time_hm_prefix($) {
    my ($s) = @_;
    return ($s // '') =~ /^(\d\d:\d\d)/ ? $1 : undef;
}

# Zeitstempel auf die volle Stunde ("2026-12-18 20:37:12" -> "2026-12-18 20:00"); ohne Uhrzeit unverändert
sub start_of_hour($) {
    my ($s) = @_;
    return $s unless defined $s && $s =~ /(\d{4}-\d\d-\d\d \d\d)/;
    return "$1:00";
}

# Zeitstempel im Namen von Aufnahme-Dateien: "2026-12-18 20:00" -> "2026-12-18 20_00", sonst undef
sub datetime_to_file_stamp($) {
    my ($s) = @_;
    return ($s // '') =~ /(\d{4}-\d\d-\d\d)[ T](\d\d):(\d\d)/ ? "$1 $2_$3" : undef;
}

# Zeitpunkt (Epoch) aus "YYYY-MM-DD HH_MM" in einem Dateinamen, sonst undef
sub file_stamp_to_time($) {
    my ($s) = @_;
    return undef unless ($s // '') =~ /(\d{4})-(\d\d)-(\d\d) (\d\d)_(\d\d)/;
    return _timelocal(0, $5, $4, $3, $2 - 1, $1);
}

# ============ Kalenderrechnung (Date::Calc, DateTime und Datetime::Hash nur hier) ============
# Werte als Zahlenlisten (Jahr, Monat, Tag[, Stunde, Minute, Sekunde]) oder Text YYYY-MM-DD; keine Objekte nach
# außen, damit die Umsetzung (Date::Calc, DateTime, ...) hier ausgetauscht werden kann.
# Ohne Prototyp: Aufrufer übergeben Listen (z. B. delta_days_ymd(@start, @end)).

# Datum + Tage: (Jahr, Monat, Tag)
sub add_days_ymd {
    my ($year, $month, $day, $days) = @_;
    return Date::Calc::Add_Delta_Days($year, $month, $day, $days);
}

# Datum + Jahre und Monate (Tag auf das Monatsende begrenzt): (Jahr, Monat, Tag)
sub add_months_ymd {
    my ($year, $month, $day, $years, $months) = @_;
    return Date::Calc::Add_Delta_YM($year, $month, $day, $years, $months);
}

# Zeitpunkt + Tage, Stunden, Minuten, Sekunden (Kalenderrechnung ohne Zeitzone): (Jahr, Monat, Tag, Stunde, Minute, Sekunde)
sub add_dhms_ymdhms {
    my ($year, $month, $day, $hour, $minute, $second, $days, $hours, $minutes, $seconds) = @_;
    return Date::Calc::Add_Delta_DHMS($year, $month, $day, $hour, $minute, $second, $days, $hours, $minutes, $seconds);
}

# Tage von Datum 1 bis Datum 2 (negativ, wenn Datum 2 davor liegt)
sub delta_days_ymd {
    my ($year1, $month1, $day1, $year2, $month2, $day2) = @_;
    return Date::Calc::Delta_Days($year1, $month1, $day1, $year2, $month2, $day2);
}

# Anzahl der Tage im Monat
sub days_in_month {
    my ($year, $month) = @_;
    return Date::Calc::Days_in_Month($year, $month);
}

# Wochentag: 1 = Montag .. 7 = Sonntag
sub day_of_week_ymd {
    my ($year, $month, $day) = @_;
    return Date::Calc::Day_of_Week($year, $month, $day);
}

# Kalenderwoche nach ISO 8601: (Woche, Jahr der Woche)
sub week_of_year_ymd {
    my ($year, $month, $day) = @_;
    return Date::Calc::Week_of_Year($year, $month, $day);
}

# Montag der Kalenderwoche: (Jahr, Monat, Tag)
sub monday_of_week {
    my ($week, $year) = @_;
    return Date::Calc::Monday_of_Week($week, $year);
}

# Datum YYYY-MM-DD in (Jahr, Monat, Tag) teilen, wie my ($y, $m, $d) = split /-/, ...
sub split_date {
    my ($date) = @_;
    return () unless defined $date;
    return (split /-/, $date, 4)[0 .. 2];
}

# Uhrzeit HH:MM am Anfang des Texts: (Stunde, Minute) als Text, sonst leere Liste
sub time_hm_parts {
    my ($s) = @_;
    return ($s // '') =~ /^(\d\d):(\d\d)/ ? ($1, $2) : ();
}

# heutiges Datum YYYY-MM-DD in der angegebenen Zeitzone
sub today_in_zone {
    my ($timezone) = @_;
    return DateTime->now(time_zone => $timezone)->ymd;
}

# Datum prüfen und als YYYY-MM-DD zurückgeben (Zeitanteil wird verworfen); ungültig: TimeCalcError
sub normalize_date {
    my ($date) = @_;
    return _date_object($date)->ymd;
}

# erster Tag des Monats eines Datums
sub month_start {
    my ($date) = @_;
    return _date_object($date)->set_day(1)->ymd;
}

# letzter Tag des Monats eines Datums
sub month_end {
    my ($date) = @_;
    return _date_object($date)->set_day(1)->add(months => 1)->subtract(days => 1)->ymd;
}

# Montag der Woche eines Datums
sub week_start {
    my ($date) = @_;
    return _date_object($date)->truncate(to => 'week')->ymd;
}

# Datum + Monate (negativ: zurück); ein Tag hinter dem Monatsende läuft in den nächsten Monat über (31.01. + 1 = 03.03.)
sub add_months_to_date {
    my ($date, $months) = @_;
    return _date_object($date)->add(months => $months)->ymd;
}

# Datum als Objekt für die Rechnungen oben (nur intern)
sub _date_object {
    my ($date) = @_;
    my $array = date_to_array($date // '');
    TimeCalcError->throw(error => "invalid date\n") unless $array;
    my $dt = eval { DateTime->new(year => $array->[0], month => $array->[1], day => $array->[2]) };
    TimeCalcError->throw(error => "invalid date\n") unless $dt;
    return $dt;
}

# Datum und Uhrzeit einer Sendung als Hash mit lokalisierten Teilen (Datetime::Hash, auf dem Server installiert)
sub format_datetime_parts {
    my ($datetime, $timezone, $locale) = @_;
    require Datetime::Hash;    # externes Modul, nur für Sendungsdaten gebraucht (wie bisher über events.pm)
    return Datetime::Hash::format_datetime_cached($datetime, $timezone, $locale);
}

# ============ Funktionen für einzelne Anwendungsfälle ============
# Aufrufer außerhalb von time.pm nutzen je Fall eine dieser Funktionen, statt mehrere time-Funktionen zu kombinieren.

# erster Zeitpunkt "YYYY-MM-DD HH:MM" im Text als "YYYY-MM-DD HH:MM:00" (Trenner Leerzeichen oder T), sonst undef
sub find_datetime_minute {
    my ($s) = @_;
    my $found = find_datetime_hm($s) // return undef;
    my ($date, $time) = split_datetime($found);
    return "$date $time:00";
}

# Datum und Uhrzeit in n Tagen (Kalendertage, gleiche Uhrzeit)
sub datetime_in_days {
    my ($days) = @_;
    return add_days_to_datetime(time_to_datetime(), $days);
}

# Tage von heute bis zum Datum eines Zeitpunkts (negativ: vorbei); undef, wenn nicht lesbar
sub days_until {
    my ($datetime) = @_;
    return days_between(datetime_to_array(time_to_datetime()), datetime_to_array($datetime));
}

# Datum des Zeitpunkts minus n echte Stunden ('' wenn nicht lesbar)
sub date_hours_before {
    my ($datetime, $hours) = @_;
    return date_cond(add_hours_to_datetime($datetime, -$hours));
}

# Beginn eines Tages + n echte Stunden: "YYYY-MM-DD HH:MM:SS"; '' wenn das Datum nicht lesbar ist
sub day_start_plus_hours {
    my ($date, $hours) = @_;
    my $start = datetime_cond($date . 'T00:00:00');
    return '' if $start eq '';
    return add_hours_to_datetime($start, $hours);
}

# Monat als Zeitraum: (erster Tag, letzter Tag)
sub month_range {
    my ($year, $month) = @_;
    return (datetime_to_date("$year-$month-01"), datetime_to_date("$year-$month-" . days_in_month($year, $month)));
}

# Termine alle n Tage ab Beginn bis einschließlich Enddatum, je mit Dauer in Minuten (auf der Uhr):
# [ { start, end } ], höchstens $limit; undef, wenn Beginn oder Ende nicht lesbar sind
sub interval_dates {
    my ($start_datetime, $end_date, $duration, $frequency, $limit) = @_;
    my $start = datetime_to_array($start_datetime) or return undef;
    my $end   = datetime_to_array($end_date)       or return undef;
    my $start_time = sprintf('%02d:%02d:%02d', @$start[ 3 .. 5 ]);

    my $j = delta_days_ymd(@$start[ 0 .. 2 ], @$end[ 0 .. 2 ]);
    my $dates = [];
    for (my $i = 0 ; $i <= $j && @$dates < $limit ; $i += $frequency) {
        my @date = add_days_ymd(@$start[ 0 .. 2 ], $i);
        push @$dates, {
            start => sprintf("%04d-%02d-%02d", @date) . ' ' . $start_time,
            end   => array_to_datetime([ add_dhms_ymdhms(@date, @$start[ 3 .. 5 ], 0, 0, $duration, 0) ]),
        };
    }
    return $dates;
}

# Termine am n-ten Wochentag im Monat ab Beginn bis Ende (Date::Manip), jeden frequency-ten; next_day: 24 echte
# Stunden später; Ende nach Dauer in Sekunden (auf der Uhr): [ { start, end } ]
sub nth_weekday_dates {
    my ($start, $end, $week, $weekday, $frequency, $next_day, $duration) = @_;
    my $start_dates = _get_nth_weekday_in_month($start, $end, $week, $weekday);
    if (defined $next_day && $next_day > 0) {
        $_ = add_hours_to_datetime($_, 24) for @$start_dates;
    }
    my $results = [];
    my $c       = -1;
    for my $start_datetime (@$start_dates) {
        $c++;
        my $array = datetime_to_array($start_datetime) or next;
        next if ($c % $frequency) != 0;
        push @$results, {
            start => $start_datetime,
            end   => array_to_datetime([ add_dhms_ymdhms(@$array, 0, 0, 0, $duration) ]),
        };
    }
    return $results;
}

#do not delete last line!
1;
