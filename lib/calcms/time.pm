package time;

use strict;
use warnings;
use utf8;

use Exception::Class ('TimeCalcError');
use Time::Moment;          # Rechnen und Formatieren
use DateTime::TimeZone;    # nur Versatz zu UTC je Zeitzone (Time::Moment kennt keine Zeitzonen-Datenbank)

# ============ Zeitzone der Anwendung ============
# Alle Umrechnungen zwischen Zeitpunkt (Epoch) und Ortszeit nutzen die Zeitzone der Anwendung (config date.time_zone),
# nie die Zeitzone des Systems. config::get setzt sie beim Lesen der Konfiguration (time::set_time_zone).
my $TIME_ZONE;       # Name, z. B. Europe/Berlin
my $TZ_OBJECT;       # DateTime::TimeZone
my %TZ_OBJECTS;      # Name -> DateTime::TimeZone (auch für ausdrücklich übergebene Zeitzonen)
my %OFFSET_CACHE;    # Name -> UTC-Tag -> [Versatz] oder [Versatz davor, Zeitpunkt der Umstellung, Versatz danach]

sub set_time_zone {
    my ($name) = @_;
    TimeCalcError->throw(error => "time::set_time_zone: missing time zone\n") unless defined $name && $name ne '';
    return $TIME_ZONE if defined $TIME_ZONE && $TIME_ZONE eq $name;
    $TZ_OBJECT = _tz_object($name);
    $TIME_ZONE = $name;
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

sub _tz_object {
    my ($name) = @_;
    return $TZ_OBJECTS{$name} //= DateTime::TimeZone->new(name => $name);
}

# Versatz der Ortszeit zu UTC in Sekunden zum Zeitpunkt $epoch, in der Zeitzone der Anwendung oder der angegebenen
sub _offset {
    my ($epoch, $name) = @_;
    $name //= ($TZ_OBJECT ? $TIME_ZONE : do { _tz(); $TIME_ZONE });
    my $day = int($epoch / 86400);
    $day-- if $day * 86400 > $epoch;
    my $entry = ($OFFSET_CACHE{$name} //= {})->{$day} // _day_offsets($name, $day);
    return $entry->[0] if @$entry == 1 || $epoch < $entry->[1];
    return $entry->[2];
}

# Versatz am UTC-Tag; ändert er sich im Lauf des Tages (Zeitumstellung, höchstens eine je Tag), wird die Sekunde der
# Umstellung gesucht
sub _day_offsets {
    my ($name, $day) = @_;
    my $tz    = _tz_object($name);
    my $at    = sub { $tz->offset_for_datetime(Time::Moment->from_epoch($_[0])) };
    my $cache = ($OFFSET_CACHE{$name} //= {});
    %$cache = () if keys %$cache > 100_000;    # Größe begrenzen
    my $start  = $day * 86400;
    my $before = $at->($start);
    my $after  = $at->($start + 86399);
    return $cache->{$day} = [$before] if $before == $after;
    my ($lo, $hi) = ($start, $start + 86399);    # Versatz bei $lo: davor, bei $hi: danach
    while ($hi - $lo > 1) {
        my $mid = int(($lo + $hi) / 2);
        if ($at->($mid) == $before) { $lo = $mid } else { $hi = $mid }
    }
    return $cache->{$day} = [ $before, $hi, $after ];
}

# Datum und Uhrzeit aus Text als Time::Moment ohne Versatz (Ortszeit). Erkannt wird "YYYY-M-D[ H:M[:S]]" irgendwo im
# Text (fehlende Uhrzeit: 00:00:00). undef, wenn nichts gefunden; ungültige Werte (z. B. 2024-02-30) brechen ab.
sub _moment {
    my ($s) = @_;
    return undef unless ($s // '') =~ /(\d\d\d\d)\-(\d+)\-(\d+)(?:[T\s]+(\d+)\:(\d+)(?:\:(\d+))?)?/;
    return Time::Moment->new(year => $1, month => $2, day => $3, hour => $4 || 0, minute => $5 || 0, second => $6 || 0);
}

# nur das Datum "YYYY-M-D" irgendwo im Text als Time::Moment (00:00:00); sonst wie _moment
sub _date_moment {
    my ($s) = @_;
    return undef unless ($s // '') =~ /(\d\d\d\d)\-(\d+)\-(\d+)/;
    return Time::Moment->new(year => $1, month => $2, day => $3);
}

sub _invalid {
    my ($function, $value) = @_;
    TimeCalcError->throw(error => "time::$function: no valid date found (" . ($value // 'undef') . ")\n");
}

# Zeitpunkt als Time::Moment in Ortszeit (Zeitzone der Anwendung oder die angegebene)
sub _local {
    my ($epoch, $name) = @_;
    return Time::Moment->from_epoch($epoch)->with_offset_same_instant(_offset($epoch, $name) / 60);
}

# Zeitpunkt zu einer Ortszeit (Time::Moment ohne Versatz) in einer Zeitzone.
# In der doppelten Stunde einer Zeitumstellung: $earlier ? früherer : späterer Zeitpunkt.
# In der Lücke: $earlier ? mit dem Versatz vor der Umstellung gerechnet (02:30 -> 03:30 Sommerzeit) : undef.
# $earlier entspricht Time::Local::timelocal, sonst DateTime->new(..., time_zone => ...) (gleich für Zeitzonen mit
# einer Stunde Sommerzeit und Versatz ungleich 0, z. B. Europe/Berlin).
sub _local_epoch {
    my ($local, $name, $earlier) = @_;
    my $wall = $local->epoch;
    my %offsets = map { _offset($wall + $_, $name) => 1 } (-86400, 0, 86400);
    my @valid = sort { $a <=> $b } grep { _offset($_, $name) == $wall - $_ } map { $wall - $_ } keys %offsets;
    return $earlier ? $valid[0] : $valid[-1] if @valid;
    return $earlier ? $wall - _offset($wall - 86400, $name) : undef;
}

our @EXPORT_OK = qw(
  set_time_zone time_zone get_locale durations weekday_names weekday_names_short month_names month_names_short
  datetime_to_time datetime_to_rfc822 email_date datetime_to_epoch datetime_to_rfc5545 datetime_to_rfc3339
  datetime_to_utc_datetime ical_vtimezone add_hours_to_datetime add_minutes_to_datetime add_days_to_datetime
  add_days_to_date normalize_datetime add_seconds_wallclock time_to_datetime time_to_date datetime_to_date
  array_to_date array_to_time_hm days_between strip_seconds single_date parse_duration get_duration_min
  get_duration_sec date_cond time_cond datetime_cond check_date check_time check_datetime date_time_format
  date_format time_format get_event_date program_date find_date date_prefix find_datetime_hm split_datetime
  date_part time_part is_date is_valid_date is_month find_month is_year current_year is_datetime
  is_datetime_hm is_time_hm datetime_hm_prefix valid_time_hm_prefix time_hm_prefix start_of_hour
  datetime_to_file_stamp file_stamp_to_time week_of_year split_date time_hm_parts today_in_zone
  normalize_date month_start month_end week_start add_months_to_date format_datetime_parts
  find_datetime_minute datetime_in_days days_until date_hours_before day_start_plus_hours month_range
  interval_dates nth_weekday_dates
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

# Sprache (de, en, es, fr) -> Locale fuer Time::ToHash (ICU)
sub get_locale($) {
    my ($language) = @_;
    return { de => 'de_DE', es => 'es_ES', fr => 'fr_FR' }->{ $language // '' } // 'en_US';
}

# map starting with monday=0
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

sub month_names(;$) {
    my ($language) = @_;
    $language ||= 'en';
    return $NAMES->{$language}->{months};
}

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

# convert datetime to unix time
sub datetime_to_time ($) {
    my ($datetime) = @_;
    if ($datetime =~ /(\d{4})-(\d+)-(\d+)[T\s](\d+):(\d+)(?::(\d+))?/) {
        my $local = Time::Moment->new(year => $1, month => $2, day => $3, hour => $4, minute => $5, second => $6 // 0);
        return _local_epoch($local, undef, 1);
    }
    TimeCalcError->throw(
        error => "datetime_to_time: no valid date time found! ($datetime)"
    );
}
#get rfc822 datetime string from datetime string
sub datetime_to_rfc822($) {
    my ($datetime) = @_;
    return _local(datetime_to_time($datetime))->strftime('%a, %d %b %Y %H:%M:%S %z');
}
# Datum für die Kopfzeile Date einer Mail, Format wie Email::Date::Format::email_date ("Fri, 18 Dec 2026 15:24:32 +0100"),
# in der Zeitzone der Anwendung; ohne Zeitpunkt: jetzt
sub email_date {
    my ($time) = @_;
    my $tm = _local($time // time());
    return $tm->strftime('%a, ') . $tm->day_of_month . $tm->strftime(' %b %Y %H:%M:%S %z');
}
#get seconds from 1970-01-01
sub datetime_to_epoch($$) {
    my ($datetime, $timezone) = @_;
    return _datetime($datetime, $timezone)->epoch();
}

# VTIMEZONE (RFC 5545) der Zeitzone der Anwendung für Termine von $from bis $till ("JJJJ-MM-TT ...", ohne: laufendes
# Jahr): der Versatz zu Jahresbeginn und jede Umstellung bis zum Ende des letzten Jahres
sub ical_vtimezone(;$$) {
    my ($from, $till) = @_;
    my $first = ($from // '') =~ /^(\d{4})/ ? $1 : current_year();
    my $last  = ($till // '') =~ /^(\d{4})/ ? $1 : $first;
    my $zone  = time_zone();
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
    for (my $day = $start / 86400 ; $day * 86400 < $end ; $day++) {
        my $entry = ($OFFSET_CACHE{$zone} //= {})->{$day} // _day_offsets($zone, $day);
        $change->($day * 86400, $entry->[0]);
        $change->($entry->[1],  $entry->[2]) if @$entry > 1;
    }
    return join "\n", @lines, 'END:VTIMEZONE';
}

# ICal spec RFC 5545, floating, like 20231225T093000
sub datetime_to_rfc5545($) {
    my ($datetime) = @_;
    my $tm = _moment($datetime) // _invalid('datetime_to_rfc5545', $datetime);
    return $tm->strftime('%Y%m%dT%H%M%S');
}

sub datetime_to_rfc3339($$) {
    my ($datetime, $timezone) = @_;
    return _datetime($datetime, $timezone)->strftime('%Y-%m-%dT%H:%M:%S%:z');
}
# get full utc datetime including timezone offset
sub datetime_to_utc_datetime($$) {
    my ($datetime, $timezone) = @_;
    my $epoch = datetime_to_epoch($datetime, $timezone);
    return undef unless defined $epoch;
    return Time::Moment->from_epoch(int $epoch)->strftime('%Y-%m-%dT%H:%M:%SZ');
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
    my $tm = _moment($datetime) // _invalid('add_days_to_datetime', $datetime);
    return $tm->plus_days(int($days // 0))->strftime('%Y-%m-%d %H:%M:%S');
}
sub add_days_to_date($;$) {
    my ($datetime, $days) = @_;
    my $tm = _date_moment($datetime) // _invalid('add_days_to_date', $datetime);
    return $tm->plus_days(int($days // 0))->strftime('%Y-%m-%d');
}

# Datum und Uhrzeit prüfen und als "YYYY-MM-DD HH:MM:SS" zurückgeben; ungültig: Abbruch
sub normalize_datetime($) {
    my ($datetime) = @_;
    my $tm = _moment($datetime) // _invalid('normalize_datetime', $datetime);
    return $tm->strftime('%Y-%m-%d %H:%M:%S');
}

# Zeitpunkt + Sekunden, gerechnet auf der Uhr (ohne Zeitzone): "YYYY-MM-DD HH:MM:SS"; undef, wenn nicht lesbar
sub add_seconds_wallclock($$) {
    my ($datetime, $seconds) = @_;
    my $tm = _moment($datetime) // return undef;
    return $tm->plus_seconds(int $seconds)->strftime('%Y-%m-%d %H:%M:%S');
}
# convert unix time to datetime format
sub time_to_datetime(;$) {
    my ($time) = @_;
    $time = time() unless (defined $time) && ($time ne '');
    return _local($time)->strftime('%Y-%m-%d %H:%M:%S');
}
# convert unix time to date format
sub time_to_date(;$) {
    my ($time) = @_;
    $time = time() unless (defined $time) && ($time ne '');
    return _local($time)->strftime('%Y-%m-%d');
}
# convert datetime to date
sub datetime_to_date(;$) {
    my ($datetime) = @_;
    return undef unless ($datetime // '') =~ /^(\d{4})-(\d{1,2})-(\d{1,2})/;
    return Time::Moment->new(year => $1, month => $2, day => $3)->strftime('%Y-%m-%d');
}

#convert date array or single values to date string
sub array_to_date {
    my ($year, $month, $day) = ref($_[0]) eq 'ARRAY' ? @{ $_[0] }[ 0 .. 2 ] : @_;
    return Time::Moment->new(year => int $year, month => int $month, day => int $day)->strftime('%Y-%m-%d');
}

sub array_to_time_hm {
    my ($date, $minute) = @_;
    if (ref($date) eq 'ARRAY') {
        return sprintf("%02d:%02d", $date->[3], $date->[4]);
    }
    $minute ||= '0';
    return sprintf("%02d:%02d", $date, $minute);
}

# Tage vom ersten bis zum zweiten Datum (Text, auch mit Uhrzeit; negativ, wenn das zweite davor liegt);
# undef, wenn eines nicht lesbar ist
sub days_between($$) {
    my ($from, $till) = @_;
    my $days = eval { (_date_moment($from) // die)->delta_days(_date_moment($till) // die) };
    return $days;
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
    my $start = _moment($start_datetime) // _invalid('single_date', $start_datetime);
    return [ { start => $start_datetime, end => $start->plus_minutes(int $duration)->strftime('%Y-%m-%d %H:%M:%S') } ];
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

# parse date string and return date string
# pass 'today', return '' on parse error
sub date_cond($) {
    my ($date) = @_;

    return '' if ($date eq '');
    if ($date =~ /(\d\d\d\d)\-(\d\d?)\-(\d\d?)/) {
        return Time::Moment->new(year => $1, month => $2, day => $3)->strftime('%Y-%m-%d');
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
        my $hour = _local(time())->hour - 2;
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
            my $last = Time::Moment->new(year => $year, month => $month, day => 1)->length_of_month;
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

# Datum zum Lesen: "31. Dezember", mit Jahr nur, wenn es nicht das laufende ist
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
    return program_date(time_to_datetime(time()), $config->{date}->{day_starting_hour});
}

# Sendetag eines Zeitpunkts: sein Datum, vor der Stunde $day_start_hour das des Vortags
sub program_date($$) {
    my ($datetime, $day_start_hour) = @_;
    my $tm = _moment($datetime) // _invalid('program_date', $datetime);
    $tm = $tm->minus_days(1) if $tm->hour < ($day_start_hour // 0);
    return $tm->strftime('%Y-%m-%d');
}
# Ortszeit "YYYY-MM-DD HH:MM:SS" in der Zeitzone als Time::Moment mit Versatz; undef, wenn leer, ungültig oder in
# der Lücke einer Zeitumstellung (doppelte Stunde: späterer Zeitpunkt)
sub _datetime(;$$) {
    my ($datetime, $timezone) = @_;
    return unless defined $datetime;
    return if $datetime eq '';
    my $local = eval { _moment($datetime) };
    _invalid('_datetime', $datetime) unless defined $local || $@;
    _tz_object($timezone);
    return undef unless defined $local;
    my $epoch = _local_epoch($local, $timezone) // return undef;
    return _local($epoch, $timezone);
}
# Termine am n-ten Wochentag im Monat zur Uhrzeit des Beginns, von Beginn bis Ende einschließlich (Ortszeit):
# ["YYYY-MM-DD HH:MM:00", ...]; nth 1..5 vom Monatsanfang, -1..-5 vom Monatsende, 0: Tag $weekday des Monats
# (wie zuvor Date::Manip ParseRecur("0:1*nth:weekday:H:M:0")); Termine in der Lücke einer Zeitumstellung entfallen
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
        next if $date->is_before($from) || $date->is_after($till) || !defined _local_epoch($date);
        push @$dates, $date->strftime('%Y-%m-%d %H:%M:00');
    }
    return $dates;
}
# Grenze einer Wiederholung "YYYY-MM-DD[ HH:MM[:SS]]" als Time::Moment ohne Versatz (ohne Uhrzeit 00:00:00), sonst undef
sub _recur_bound {
    my ($s) = @_;
    return undef unless ($s // '') =~ /^\s*(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d):(\d\d)(?::(\d\d))?)?\s*$/;
    return eval { Time::Moment->new(year => $1, month => $2, day => $3, hour => $4 // 0, minute => $5 // 0,
        second => $6 // 0) };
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

sub is_valid_date($) {
    my ($s) = @_;
    return undef unless ($s // '') =~ /^(\d{4}-\d\d-\d\d)$/;
    return eval { _date_moment($1) } ? $1 : undef;
}
# genau ein Monat YYYY-MM: (Jahr, Monat), sonst leere Liste
# Datum aus einer Anfrage (JJJJ-MM-TT, JJJJ-M-T oder TT.MM.JJJJ) als "JJJJ-MM-TT"; sonst undef, auch beim 30.2.
sub parse_date($) {
    my ($s) = @_;
    my ($year, $month, $day) = ($s // '') =~ /\A(\d{4})-(\d\d?)-(\d\d?)\z/;
    ($day, $month, $year) = ($s // '') =~ /\A(\d\d?)\.(\d\d?)\.(\d{4})\z/ unless defined $year;
    return undef unless defined $year;
    my $moment = eval { Time::Moment->new(year => $year, month => $month, day => $day) } // return undef;
    return $moment->strftime('%Y-%m-%d');
}
# Uhrzeit aus einer Anfrage (H:MM, auch mit Sekunden) als "HH:MM"; sonst undef
sub parse_time($) {
    my ($s) = @_;
    return undef unless ($s // '') =~ /\A([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\z/;
    return sprintf('%02d:%02d', $1, $2);
}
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
    return _local(time())->year;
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
    return _local_epoch(Time::Moment->new(year => $1, month => $2, day => $3, hour => $4, minute => $5), undef, 1);
}
# ============ Kalenderrechnung ============
# Daten als Text YYYY-MM-DD; intern Time::Moment ohne Versatz (Text lesen, rechnen, mit strftime ausgeben).

# Kalenderwoche nach ISO 8601: (Woche, Jahr der Woche); skalar nur die Woche
sub week_of_year {
    my ($date) = @_;
    my $tm = _date_object($date);
    return wantarray ? ($tm->week, $tm->strftime('%G') + 0) : $tm->week;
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
    _tz_object($timezone);
    return _local(time(), $timezone)->strftime('%Y-%m-%d');
}
# Datum prüfen und als YYYY-MM-DD zurückgeben (Zeitanteil wird verworfen); ungültig: TimeCalcError
sub normalize_date {
    my ($date) = @_;
    return _date_object($date)->strftime('%Y-%m-%d');
}

# erster Tag des Monats eines Datums
# mit $months: erster Tag des Monats so viele Kalendermonate entfernt (-1: Vormonat, 1: Folgemonat)
sub month_start {
    my ($date, $months) = @_;
    return _date_object($date)->with_day_of_month(1)->plus_months(int($months // 0))->strftime('%Y-%m-%d');
}

# letzter Tag des Monats eines Datums
sub month_end {
    my ($date) = @_;
    return _date_object($date)->at_last_day_of_month->strftime('%Y-%m-%d');
}

# Montag der Woche eines Datums
sub week_start {
    my ($date) = @_;
    my $tm = _date_object($date);
    return $tm->minus_days($tm->day_of_week - 1)->strftime('%Y-%m-%d');
}

# Datum + Monate (negativ: zurück); ein Tag hinter dem Monatsende läuft in den nächsten Monat über (31.01. + 1 = 03.03.)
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

# Datum als Time::Moment für die Rechnungen oben (nur intern); nicht lesbar oder ungültig: TimeCalcError
sub _date_object {
    my ($date) = @_;
    my $tm = eval { _date_moment($date) };
    TimeCalcError->throw(error => "invalid date\n") unless $tm;
    return $tm;
}
# Datum und Uhrzeit einer Sendung als Hash mit lokalisierten Teilen (Time::ToHash aus libdatetime-hash-perl/)
sub format_datetime_parts {
    my ($datetime, $timezone, $locale) = @_;
    require Time::ToHash;    # XS-Modul (ICU), nur für Sendungsdaten gebraucht
    my $parts = Time::ToHash::format_datetime_cached($datetime, $timezone, $locale);
    # auch Zahlen als Text liefern, damit sie im JSON Zeichenketten bleiben (der Hash ist eine Kopie)
    $_ = "$_" for values %{ $parts // {} };
    return $parts;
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
    return days_between(time_to_date(), $datetime);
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
    my $first = Time::Moment->new(year => $year, month => $month, day => 1);
    return ($first->strftime('%Y-%m-%d'), $first->at_last_day_of_month->strftime('%Y-%m-%d'));
}
# Termine alle n Tage ab Beginn bis einschließlich Enddatum, je mit Dauer in Minuten (auf der Uhr):
# [ { start, end } ], höchstens $limit; undef, wenn Beginn oder Ende nicht lesbar sind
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
            end   => $date->plus_minutes(int $duration)->strftime('%Y-%m-%d %H:%M:%S'),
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
        my $end = add_seconds_wallclock($start_datetime, $duration) // next;
        next if ($c % $frequency) != 0;
        push @$results, { start => $start_datetime, end => $end };
    }
    return $results;
}

#do not delete last line!
1;
