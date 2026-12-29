package user_settings;

use strict;
use warnings;
no warnings 'redefine';

use JSON();
use db();


# Persoenliche Einstellungen eines Nutzers, eine Zeile je Nutzer.
# table:   calcms_user_settings
# columns: id, user, language, prefs
#   prefs: Ansichtseinstellungen als JSON-Objekt { name => {...} }, gelten in jedem Browser
#          (erlaubte Namen: %PREFS, z. B. Spalten und Filter der Sendungsliste)
# Farben gelten global (css/default.css), Kalenderzeitraum und Projekt/Studio merkt sich der Browser.
our @EXPORT_OK = qw(get insert update delete get_columns get_language set_language get_pref set_pref merge_ui);

our @LANGUAGES = ('de', 'en', 'es', 'fr');

# Ansichtseinstellungen: Name => wofür
our %PREFS = (
    ui         => 'Einstellungen der Oberflaeche (js/user-prefs.js): Darstellung, Breiten, Filter, letzte Auswahl',
    event_list => 'Sendungsliste: Spalten (Einstellungen) und Filter (js/list-events.js); Spalte "Tag im Jahr" auch im Kalender',
);
our $MAX_PREFS_LENGTH = 60000;    # Zeichen für alle Ansichtseinstellungen eines Nutzers zusammen

sub _all_prefs($$) {
    my ($config, $user) = @_;
    my $settings = get($config, { user => $user }) // {};
    my $prefs = eval { JSON->new->decode($settings->{prefs} // '{}') };
    return ref $prefs eq 'HASH' ? $prefs : {};
}

# eine Ansichtseinstellung als Hash, ohne Eintrag {}
sub get_pref($$$) {
    my ($config, $user, $name) = @_;
    return {} unless $user && $PREFS{ $name // '' };
    my $value = _all_prefs($config, $user)->{$name};
    return ref $value eq 'HASH' ? $value : {};
}

# eine Ansichtseinstellung ersetzen (die übrigen bleiben)
sub set_pref($$$$) {
    my ($config, $user, $name, $value) = @_;
    ParamError->throw(error => 'user_settings: unknown pref') unless $PREFS{ $name // '' };
    ParamError->throw(error => 'user_settings: pref must be an object') unless ref $value eq 'HASH';
    my $prefs = _all_prefs($config, $user);
    # Sendungsliste: Spalten (Einstellungen) und Filter (Liste) werden getrennt gespeichert, das andere bleibt
    $value = { %{ $prefs->{$name} // {} }, %$value } if $name eq 'event_list';
    $prefs->{$name} = $value;
    my $json = JSON->new->canonical->encode($prefs);
    ParamError->throw(error => 'user_settings: prefs too long') if length $json > $MAX_PREFS_LENGTH;

    local $config->{access}->{write} = 1;
    my $entry = { user => $user, prefs => $json };
    return $value if defined get($config, { user => $user }) && update($config, $entry);
    # noch keine Zeile: Sprache wie bisher angezeigt übernehmen (sonst griffe der Spaltenstandard)
    insert($config, { %$entry, language => get_language($config, $user) });
    return $value;
}

# Aenderungen an den Einstellungen der Oberflaeche einarbeiten: { Schluessel => Text, undef = entfernen }
sub merge_ui($$$) {
    my ($config, $user, $changes) = @_;
    my $ui = get_pref($config, $user, 'ui');
    for my $key (keys %$changes) {
        # Unbrauchbares wird uebergangen, sonst bliebe die ganze Meldung des Browsers haengen
        next unless $key =~ /^[\w\-]+\.[^\x00-\x1f]+$/ && length $key <= 200;
        my $value = $changes->{$key};
        if (!defined $value) {
            delete $ui->{$key};
            next;
        }
        next if ref $value || length $value > 4000;
        $ui->{$key} = $value;
    }
    return set_pref($config, $user, 'ui', $ui);
}

# Sprache des Nutzers, sonst Englisch
sub get_language($$) {
    my ($config, $user) = @_;
    my $settings = get($config, { user => $user }) // {};
    my $lang = $settings->{language} // '';
    return (grep { $_ eq $lang } @LANGUAGES) ? $lang : 'en';
}

sub set_language($$$) {
    my ($config, $user, $language) = @_;
    ParamError->throw(error => "user_settings: invalid language") unless grep { $_ eq ($language // '') } @LANGUAGES;
    my $entry = { user => $user, language => $language };
    return defined get($config, { user => $user }) ? update($config, $entry) : insert($config, $entry);
}

sub get_columns($) {
    my ($config) = @_;

    my $dbh = db::connect($config);
    return db::get_columns_hash($dbh, 'calcms_user_settings');
}

sub get ($$) {
    my ($config, $condition) = @_;

    my $dbh = db::connect($config);

    my @conditions  = ();
    my @bind_values = ();

    if ((defined $condition->{user}) && ($condition->{user} ne '')) {
        push @conditions,  'user=?';
        push @bind_values, $condition->{user};
    }

    my $conditions = '';
    $conditions = " where " . join(" and ", @conditions) if (@conditions > 0);

    my $query = qq{
        select *
        from   calcms_user_settings
        $conditions
    };

    my $entries = db::get($dbh, $query, \@bind_values);
    return $entries->[0] || undef;
}

sub insert ($$) {
    my ($config, $entry) = @_;

    for ('user') {
        ParamError->throw(error=>"user_settings:insert: missing $_") unless defined $entry->{$_};
    }

    my $dbh = db::connect($config);
    return db::insert($dbh, 'calcms_user_settings', $entry);
}

sub update($$) {
    my ($config, $entry) = @_;

    for ('user') {
        ParamError->throw(error=>"user_settings:update: missing $_") unless defined $entry->{$_};
    }

    my $dbh         = db::connect($config);
    my @keys        = sort keys %$entry;
    my $values      = join(",", map { $_ . '=?' } @keys);
    my @bind_values = map { $entry->{$_} } @keys;
    push @bind_values, $entry->{user};

    my $query = qq{
        update calcms_user_settings
        set    $values
        where  user=?
    };

    return db::put($dbh, $query, \@bind_values);
}

sub delete ($$) {
    my ($config, $entry) = @_;

    for ('user') {
        ParamError->throw(error=>"user_settings:delete: missing $_") unless defined $entry->{$_};
    }

    my $dbh = db::connect($config);

    my $query = qq{
        delete
        from calcms_user_settings
        where user=?
    };
    my $bind_values = [ $entry->{user} ];

    return db::put($dbh, $query, $bind_values);
}

#do not delete last line!
1;
