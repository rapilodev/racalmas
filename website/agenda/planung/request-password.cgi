#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use Scalar::Util qw(blessed);
use Try::Tiny;

use params();
use config();
use entry();
use db();
use auth();
use ldap_auth();
use password_requests();
use localization();
use user_settings();
use template();
use time();

binmode STDOUT, ":utf8";

my $r = shift;
my ($params, $error) = params::get($r);

my $config = config::get('../config/config.cgi');
$params = check_params($config, $params);

# Seite in der Sprache des Kontos (Nutzer bzw. Nutzer des Links), sonst lang aus dem Link der E-Mail
my $entry = defined $params->{user} ? undef : password_requests::get($config, { token => $params->{token} // '' });
my $account = $params->{user} // ($entry ? $entry->{user} : undef);
my $lang = $params->{lang};
$lang = user_settings::get_language($config, $account) if ($account // '') ne '';
$params->{loc} = localization::get($config, { language => $lang || 'en', file => 'request-password.po,all.po' });

# result: { info | error => Schluessel, args => Werte, form => 1, forward => 1 }
my $result = try {
    defined $params->{user} ? send_token($config, $params) : check_token($config, $params, $entry);
} catch {
    warn 'request-password: ' . (blessed $_ && $_->can('error') ? $_->error : $_) . "\n";
    { error => defined $params->{user} ? 'error_mail_not_sent' : 'error_password_not_changed' };
};

print "Content-type:text/html; charset=utf-8\n\n";
print template::process($config, 'templates/request-password.html', {
    loc     => $params->{loc},
    lang    => $lang || 'en',
    token   => $params->{token},
    info    => $result->{info}  ? localization::text($params->{loc}, $result->{info}, $result->{arg}) : '',
    error   => $result->{error} ? localization::text($params->{loc}, $result->{error}) : '',
    form    => $result->{form},
    forward => $result->{forward},
});

sub send_token {
    my ($config, $params) = @_;
    return { error => 'error_password_ldap' } if ldap_auth::is_ldap_user($config, $params->{user});
    local $config->{access}->{write} = 1;
    return { error => 'error_mail_not_sent' } unless password_requests::sendToken($config, { user => $params->{user} });
    return { info => 'info_mail_sent', arg => $password_requests::VALID_SECONDS / 60 };
}

sub check_token {
    my ($config, $params, $entry) = @_;
    my $token = $params->{token};

    return { error => 'error_link_invalid' } unless defined $entry && defined $entry->{created_at};
    return { error => 'error_password_ldap' } if ldap_auth::is_ldap_user($config, $entry->{user});

    local $config->{access}->{write} = 1;
    if (time() - time::datetime_to_time($entry->{created_at}) > $password_requests::VALID_SECONDS) {
        password_requests::delete($config, { token => $token });
        return { error => 'error_link_expired' };
    }

    $entry->{max_attempts}++;
    password_requests::update($config, $entry);
    if ($entry->{max_attempts} > 10) {
        password_requests::delete($config, { token => $token });
        return { error => 'error_too_many_attempts' };
    }

    # das neue Passwort nur per POST annehmen
    return { form => 1 } unless ($params->{action} // '') eq 'change' && params::method($r) eq 'POST';

    my $request = { config => $config, params => { checked => $params } };
    my $result  = password_requests::changePassword($config, $request, $entry->{user});
    return { error => $result->{error}, form => 1 } if $result->{error};

    password_requests::delete($config, { user => $entry->{user} });
    return { info => 'info_changed', forward => 1 };
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};

    entry::set_strings($checked, $params, [
        'user', 'token', 'user_password', 'user_password2']);

    $checked->{action} = entry::element_of($params->{action}, ['change']);
    $checked->{lang}   = entry::element_of($params->{lang}, \@user_settings::LANGUAGES);

    return $checked;
}
