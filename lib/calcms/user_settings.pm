package user_settings;

use strict;
use warnings;
no warnings 'redefine';


# Persoenliche Einstellungen eines Nutzers.
# table:   calcms_user_settings
# columns: id, user, language
# Farben gelten global (css/default.css), Kalenderzeitraum und Projekt/Studio merkt sich der Browser.
our @EXPORT_OK = qw(get insert update delete get_columns get_language set_language);

our @LANGUAGES = ('de', 'en');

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


