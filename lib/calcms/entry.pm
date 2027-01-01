package entry;

use warnings;
use strict;

use time();

sub from_valid($$) {
    my ($params, $attrs) = @_;
    return { map { defined $params->{$_} ? ( $_ => $params->{$_} ) : () } @$attrs };
}

sub set_numbers($$$) {
    my ($entry, $params, $fields) = @_;
    for my $field (@$fields) {
        my $value = $params->{$field};
        next unless defined $value;
        if ($value =~ /([\-\d]+)/){
            $entry->{$field} = $1;
        }
    }
}

sub set_bools($$$) {
    my ($entry, $params, $fields) = @_;
    for my $field (@$fields) {
        my $value = $params->{$field};
        next unless defined $value;
        if ($value =~ /^(1|true|on|yes)$/i) {
            $entry->{$field} = 1;
        } elsif ($value =~ /^(0|false|off|no)$/i || $value eq '') {
            $entry->{$field} = 0;
        }
    }
}

sub set_strings($$$) {
    my ($entry, $params, $attrs) = @_;
    for my $field (@$attrs) {
        my $value = $params->{$field};
        next unless defined $value;
        $entry->{$field} = $value;
        $entry->{$field} =~ s/^\s+//g;
        $entry->{$field} =~ s/\s+$//g;
    }
}

# ---- Datum und Uhrzeit aus der Anfrage
# set_dates / set_times / set_datetimes($checked, $params, \@fields): vereinheitlicht übernehmen (YYYY-MM-DD, HH:MM,
# YYYY-MM-DD HH:MM:00; gelesen wie time::parse_date, parse_time, parse_datetime). Fehlt der Wert, ist er leer oder
# (bei Datum und Zeitpunkt) ein Null-Datum, bleibt das Feld weg; alles andere Unlesbare meldet einen Fehler.

sub set_dates($$$) {
    my ($entry, $params, $fields) = @_;
    _set_parsed($entry, $params, $fields, \&time::parse_date, \&time::is_empty_date, 'error_invalid_date');
}

sub set_times($$$) {
    my ($entry, $params, $fields) = @_;
    _set_parsed($entry, $params, $fields, \&time::parse_time, sub { $_[0] !~ /\S/ }, 'error_invalid_time');
}

sub set_datetimes($$$) {
    my ($entry, $params, $fields) = @_;
    _set_parsed($entry, $params, $fields, \&time::parse_datetime, \&time::is_empty_date, 'error_invalid_datetime');
}

sub _set_parsed {
    my ($entry, $params, $fields, $parse, $is_empty, $error) = @_;
    for my $field (@$fields) {
        my $value = $params->{$field} // next;
        next if $is_empty->($value);
        $value =~ s/^\s+|\s+$//g;
        $entry->{$field} = $parse->($value) // _param_error($error, $value);
    }
}

# Meldung an den Nutzer (uac::raise, Texte in errors.json); uac erst hier laden, auch öffentliche Seiten nutzen entry
sub _param_error {
    my ($key, $value) = @_;
    require uac;
    uac::raise('ParamError', $key, $value);    # einzeln: der Prototyp von raise faltet ein @_ zu dessen Anzahl
}

# Auswahl "id@YYYY-MM-DD HH:MM:SS", durch Komma getrennt (Schlüssel aus der Seite, sie werden als Text verglichen):
# unverändert zurück, leere Einträge entfallen, ein unlesbarer Eintrag meldet einen Fehler.
sub date_keys($) {
    my ($value) = @_;
    my @keys = grep { /\S/ } split /,/, $value // '';
    for my $key (@keys) {
        _param_error('error_invalid_datetime', $key)
            unless $key =~ /\A\d+\@([^\@]+)\z/ && time::parse_datetime($1);
    }
    return join ',', @keys;
}

# alte Parameternamen weiter annehmen: alias($params, alt => neu, ...)
# der neue Name gewinnt, wenn beide gesetzt sind; der alte Name verschwindet
sub alias($@) {
    my ($params, %map) = @_;
    for my $old (keys %map) {
        my $value = delete $params->{$old};
        $params->{ $map{$old} } //= $value if defined $value;
    }
}

# alte Aktionsnamen weiter annehmen: alias_action($params, alt => neu, ...)
sub alias_action($@) {
    my ($params, %map) = @_;
    my $action = $params->{action};
    $params->{action} = $map{$action} if defined $action && exists $map{$action};
}

sub element_of($$) {
    my ($value, $attrs) = @_;
    return unless $value;
    return { map { $_ => $_ } @$attrs }->{$value} //'';
}

# ---- Zuordnungen (Rollen eines Nutzers, Studios eines Projekts, Mitglieder einer Sendereihe)

# "1,2,3" -> { 1 => 1, 2 => 1, 3 => 1 }; undef bleibt undef (= Parameter fehlt, nichts aendern),
# "" ergibt eine leere Menge (= alles abgewaehlt)
sub id_set($) {
    my ($value) = @_;
    return undef unless defined $value;
    return { map { (0 + $_) => 1 } grep { /^\d+$/ } split /,/, $value };
}

# aktuelle IDs (Liste) gegen gewuenschte (Menge): was kommt hinzu, was faellt weg (numerisch sortiert)
sub diff_ids($$) {
    my ($current, $wanted) = @_;
    my %cur = map { (0 + $_) => 1 } @$current;
    my @add    = sort { $a <=> $b } grep { !$cur{$_} } keys %$wanted;
    my @remove = sort { $a <=> $b } grep { !$wanted->{$_} } keys %cur;
    return (\@add, \@remove);
}

# do not delete last line
1;
