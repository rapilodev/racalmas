package user_prefs;

use strict;
use warnings;
no warnings 'redefine';

use JSON();
use db();

# Ansichtseinstellungen eines Nutzers, die in jedem Browser gelten (z. B. Spalten der Sendungsliste).
# table:   calcms_user_prefs (user, name, value, modified_at), Schlüssel (user, name)
# value:   JSON-Objekt; welche Namen es gibt, steht in %NAMES (andere werden abgelehnt).
# Was nur in einem Browser gelten soll (Farbschema, Kalenderzeitraum, Projekt/Studio), merkt sich der Browser.

our @EXPORT_OK = qw(get set);

# Name => Beschreibung (nur diese Namen werden gespeichert)
our %NAMES = (
    event_list => 'Sendungsliste: Spalten und Filter (js/list-events.js)',
);
our $MAX_LENGTH = 4000;    # Zeichen je Wert

# gespeicherter Wert als Hash, ohne Eintrag {}
sub get($$$) {
    my ($config, $user, $name) = @_;
    return {} unless $user && $NAMES{ $name // '' };
    my $row = db::get(db::connect($config),
        'select value from calcms_user_prefs where user=? and name=?', [ $user, $name ])->[0];
    return {} unless $row;
    my $value = eval { JSON->new->decode($row->{value}) };
    return ref $value eq 'HASH' ? $value : {};
}

# speichert einen Hash als JSON (ersetzt den bisherigen Wert)
sub set($$$$) {
    my ($config, $user, $name, $value) = @_;
    ParamError->throw(error => 'user_prefs: unknown name') unless $NAMES{ $name // '' };
    ParamError->throw(error => 'user_prefs: value must be an object') unless ref $value eq 'HASH';
    my $json = JSON->new->canonical->encode($value);
    ParamError->throw(error => 'user_prefs: value too long') if length $json > $MAX_LENGTH;

    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    db::put($dbh, q{
        insert into calcms_user_prefs (user, name, value) values (?, ?, ?)
        on duplicate key update value=values(value)
    }, [ $user, $name, $json ]);
    return $value;
}

#do not delete last line!
1;
