package password_requests;

use strict;
use warnings;
no warnings 'redefine';

use Data::Dumper;
use Session::Token();

# table:   calcms_password_requests
our @EXPORT_OK = qw(get insert delete get_columns);

use mail;
use uac;
use db;
use auth;
use ldap_auth();
use localization();
use user_settings();
use email_changes();

our $VALID_SECONDS = 10 * 60;    # so lange gilt der Link aus der E-Mail

sub get_columns ($) {
    my ($config) = @_;
    my $dbh     = db::connect($config);
    return db::get_columns_hash($dbh, 'calcms_password_requests');
}

sub get ($$) {
    my ($config, $condition) = @_;

    my $dbh = db::connect($config);
    my @conditions  = ();
    my @bind_values = ();

    if (defined $condition->{user}) {
        push @conditions,  'user=?';
        push @bind_values, $condition->{user};
    }

    if (defined $condition->{token}) {
        push @conditions,  'token=?';
        push @bind_values, $condition->{token};
    }

    return undef if (scalar @conditions) == 0;

    my $conditions = " where " . join(" and ", @conditions);
    my $query = qq{
        select *
        from   calcms_password_requests
        $conditions
    };

    my $entries = db::get($dbh, $query, \@bind_values);
    return $entries->[0] || undef;
}

sub update($$) {
    my ($config, $entry) = @_;
    for ('user') {
        ParamError->throw(error => "missing $_") unless defined $entry->{$_}
    };
    my $dbh         = db::connect($config);
    my @keys        = sort keys %$entry;
    my $values      = join(",", map { $_ . '=?' } @keys);
    my @bind_values = map { $entry->{$_} } @keys;
    push @bind_values, $entry->{token};

    my $query = qq{
        update calcms_password_requests
        set    $values
        where  token=?
    };
    db::put($dbh, $query, \@bind_values);
}

sub insert ($$) {
    my ($config, $entry) = @_;
    for ('user') {
        ParamError->throw(error => "missing $_") unless defined $entry->{$_}
    };
    my $dbh = db::connect($config);
    return db::insert($dbh, 'calcms_password_requests', $entry);
}

sub delete ($$) {
    my ($config, $condition) = @_;

    my @conditions  = ();
    my @bind_values = ();

    if ((defined $condition->{user}) && ($condition->{user} ne '')) {
        push @conditions,  'user=?';
        push @bind_values, $condition->{user};
    }

    if ((defined $condition->{token}) && ($condition->{token} ne '')) {
        push @conditions,  'token=?';
        push @bind_values, $condition->{token};
    }

    return if (scalar @conditions) == 0;
    my $conditions = " where " . join(" and ", @conditions);

    my $dbh = db::connect($config);

    my $query = qq{
        delete
        from calcms_password_requests
        $conditions
    };

    db::put($dbh, $query, \@bind_values);
}

sub sendToken ($$) {
    my ($config, $entry) = @_;

    return undef unless defined $entry->{user};
    return undef if ldap_auth::is_ldap_user($config, $entry->{user});
    # vollstaendiger Datensatz: Name, Anzeigename und E-Mail werden fuer die Mail gebraucht
    my $user = uac::get_user($config, $entry->{user}) or die "invalid user\n";

    # check age of existing entry
    my $oldEntry = password_requests::get($config, { user => $entry->{user} });
    if (defined $oldEntry) {
        my $createdAt = $oldEntry->{created_at};
        my $age = time() - time::datetime_to_time($createdAt);
        if ($age < 60) {
            print STDERR "too many requests\n";
            return undef;
        }
        print STDERR "age=$age\n";
    }
    password_requests::delete($config, $entry);

    $entry->{max_attempts} = 0;
    $entry->{token}        = Session::Token->new->get;

    # E-Mail in der Sprache des Nutzers; lang im Link: Sprache der Seite, auch wenn der Link nicht mehr gilt
    my $lang    = user_settings::get_language($config, $user->{name});
    my $loc     = localization::get($config, { language => $lang, file => 'request-password' });
    my $text    = sub { my ($key, @args) = @_; localization::text($loc, $key, @args) };
    my $minutes = $VALID_SECONDS / 60;
    my $url     = email_changes::editor_url($config, "request-password.cgi?token=$entry->{token}&lang=$lang");
    mail::send($config, {
        From    => $config->{locations}->{email},
        To      => $user->{email},
        Subject => $text->('mail_subject'),
        Data    => join("\n\n",
            $text->('mail_greeting', $user->{full_name} || $user->{name}),
            $text->('mail_intro', $user->{name}, email_changes::editor_url($config, '')),
            $text->('mail_link', $minutes) . "\n" . $url,
            $text->('mail_ignore')) . "\n",
    });
    password_requests::insert($config, $entry);
    return 1;
}

# neues Passwort setzen; Rueckgabe { success => 1 } oder { error => Schluessel }
# (error_password_* der Regeln in all.json, error_password_mismatch in der Textdatei der Seite)
sub changePassword ($$$) {
    my ($config, $request, $userName) = @_;

    my $params = $request->{params}->{checked};
    my $user   = uac::get_user($config, $userName);     # wirft, wenn es den Nutzer nicht gibt

    return { error => 'error_password_ldap' } if ldap_auth::is_ldap_user($config, $user->{name});
    if (my $problem = password_problem($params->{user_password})) {
        return { error => $problem };
    }
    return { error => 'error_password_mismatch' } if $params->{user_password} ne ($params->{user_password2} // '');

    my $crypt = auth::crypt_password($params->{user_password});
    $user = { id => $user->{id} };
    $user->{salt} = $crypt->{salt};
    $user->{pass} = $crypt->{crypt};

    local $config->{access}->{write} = 1;
    uac::update_user($config, $user);
    return { success => 1 };
}

# Regel, gegen die ein Passwort verstoesst, als Schluessel fuer die Textdateien (all.json: error_password_*),
# '' wenn es gut ist. Dieselben Regeln prueft der Browser (js/forms.js passwordProblem).
sub password_problem($) {
    my ($password) = @_;
    $password //= '';
    return 'error_password_empty' if $password eq '';
    return 'error_password_short' if db::char_length($password) < 8;
    return 'error_password_lower' unless $password =~ /[a-z]/;
    return 'error_password_upper' unless $password =~ /[A-Z]/;
    return 'error_password_digit' unless $password =~ /[0-9]/;
    return '';
}

#do not delete last line!
1;
