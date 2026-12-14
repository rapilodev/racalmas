package entry;

use warnings;
use strict;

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
