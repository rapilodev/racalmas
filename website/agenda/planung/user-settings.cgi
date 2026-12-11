#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use utf8;

use Try::Tiny;
use Scalar::Util qw(blessed);
use Exception::Class qw(ActionError ParamError PermissionError UserError);

use config();
use entry();
use template();
use auth();
use uac();
use params();
use user_settings();
use password_requests();
use email_changes();
use localization();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

# Persoenliche Einstellungen: Anzeigename, E-Mail, Sprache, Passwort.
# Farbschema (hell/dunkel/System), Kalenderzeitraum sowie Projekt/Studio merkt sich der Browser.
#
# GET  user-settings.cgi                         Seite (Geruest), Inhalt baut js/user-settings.js
# GET  user-settings.cgi?action=confirm_email&token=...   Link aus der Bestaetigungs-Mail
# GET  user-settings.cgi?json=1&action=get       Konto (Name, Anzeigename, E-Mail, offene Aenderung) und Sprache
# POST user-settings.cgi json=1 action=profile   full_name
# POST user-settings.cgi json=1 action=email     email: sendet Bestaetigungslink an die neue Adresse
# POST user-settings.cgi json=1 action=email_cancel
# POST user-settings.cgi json=1 action=language  language=de|en
# POST user-settings.cgi json=1 action=password  current_password, user_password, user_password2
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    if ($params->{json}) {
        my $action = $params->{action} // 'get';
        return uac::json(get_settings($config, $request)) if $action eq 'get';
        return uac::json(save_profile($config, $request)) if $action eq 'profile';
        return uac::json(request_email($config, $request)) if $action eq 'email';
        return uac::json(cancel_email($config, $request)) if $action eq 'email_cancel';
        return uac::json(save_language($config, $request)) if $action eq 'language';
        return uac::json(change_password($config, $request)) if $action eq 'password';
        ActionError->throw(error => 'invalid action');
    }

    my $headerParams = uac::set_template_permissions($request->{permissions}, $params);
    $headerParams->{loc} = localization::get($config, { user => $session->{user}, file => 'menu.po' });
    my $out = template::process($config, template::check($config, 'default.html'), $headerParams);
    $params->{loc} = get_loc($config, $request);
    if (($params->{action} // '') eq 'confirm_email') {
        my $email = local_confirm($config, $request);
        $params->{message} = $email ? ($params->{loc}->{label_email_confirmed} // 'e-mail changed') : '';
        $params->{error}   = $email ? '' : ($params->{loc}->{error_email_token} // 'invalid link');
    }
    uac::set_template_permissions($request->{permissions}, $params);
    return $out . template::process($config, $params->{template}, $params);
}

sub get_loc {
    my ($config, $request) = @_;
    return localization::get($config, { user => $request->{user}, file => 'user-settings.po,all.po' });
}

sub fail {
    my ($loc, $key, $text) = @_;
    UserError->throw(error => $loc->{$key} // $text // $key);
}

sub get_settings {
    my ($config, $request) = @_;
    my $user = uac::get_user($config, $request->{user}) // {};
    my $pending = email_changes::get_pending($config, $user->{id});
    return {
        user          => $request->{user},
        full_name     => $user->{full_name} // '',
        email         => $user->{email} // '',
        pending_email => $pending ? $pending->{email} : '',
        language  => user_settings::get_language($config, $request->{user}),
        languages => [ { code => 'de', label => 'Deutsch' }, { code => 'en', label => 'English' } ],
    };
}

sub save_profile {
    my ($config, $request) = @_;
    my $loc  = get_loc($config, $request);
    my $name = $request->{params}->{checked}->{full_name} // '';
    $name =~ s/\s+/ /g;
    $name =~ s/^ | $//g;
    fail($loc, 'error_full_name') if length($name) > 30 || $name =~ /[<>]/;
    my $user = uac::get_user($config, $request->{user});
    local $config->{access}->{write} = 1;
    uac::update_user($config, { id => $user->{id}, full_name => $name });
    return { status => 'saved', full_name => $name };
}

sub request_email {
    my ($config, $request) = @_;
    my $loc   = get_loc($config, $request);
    my $email = $request->{params}->{checked}->{email} // '';
    fail($loc, 'error_email_invalid')
        unless $email =~ /^[a-zA-Z0-9._%+\-]+@([a-zA-Z0-9\-]+\.)+[A-Za-z]{2,}$/ && length($email) <= 300;
    my $user = uac::get_user($config, $request->{user});
    fail($loc, 'error_email_same') if lc($email) eq lc($user->{email} // '');
    for my $u (@{ uac::get_users($config, { email => $email }) }) {
        fail($loc, 'error_email_exists') if $u->{id} != $user->{id};
    }
    local $config->{access}->{write} = 1;
    my $result = email_changes::request($config, $user, $email);
    fail($loc, 'error_email_too_soon') if $result eq 'too_soon';
    return { status => 'sent', pending_email => $email };
}

sub cancel_email {
    my ($config, $request) = @_;
    my $user = uac::get_user($config, $request->{user});
    local $config->{access}->{write} = 1;
    email_changes::cancel($config, $user->{id});
    return { status => 'cancelled' };
}

# Link aus der Mail: gilt nur fuer das angemeldete Konto
sub local_confirm {
    my ($config, $request) = @_;
    my $user = uac::get_user($config, $request->{user});
    local $config->{access}->{write} = 1;
    return email_changes::confirm($config, $user, $request->{params}->{checked}->{token});
}

sub save_language {
    my ($config, $request) = @_;
    my $loc  = get_loc($config, $request);
    my $lang = $request->{params}->{checked}->{language} // '';
    fail($loc, 'error_language') unless grep { $_ eq $lang } @user_settings::LANGUAGES;
    local $config->{access}->{write} = 1;
    user_settings::set_language($config, $request->{user}, $lang);
    return { status => 'saved', language => $lang };
}

# eigenes Passwort; das aktuelle Passwort muss bestaetigt werden
sub change_password {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    my $p   = $request->{params}->{checked};

    fail($loc, 'error_current_password') if ($p->{current_password} // '') eq '';
    my $ok = try {
        auth::authenticate($config, $request->{user}, $p->{current_password});
        1;
    } catch {
        0;
    };
    fail($loc, 'error_current_password') unless $ok;
    fail($loc, 'error_password_same') if ($p->{user_password} // '') eq $p->{current_password};

    my $result = password_requests::changePassword($config, $request, $request->{user});
    UserError->throw(error => $result->{error}) if $result->{error};
    return { status => 'changed' };
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};
    $checked->{template} = template::check($config, $params->{template}, 'user-settings');
    $checked->{action}   = entry::element_of($params->{action},
        ['get', 'profile', 'email', 'email_cancel', 'confirm_email', 'language', 'password']);
    entry::set_strings($checked, $params, ['full_name', 'email']);
    $checked->{token} = $1 if ($params->{token} // '') =~ /^([A-Za-z0-9]{10,100})$/;
    $checked->{language} = entry::element_of($params->{language}, \@user_settings::LANGUAGES);
    entry::set_numbers($checked, $params, ['project_id', 'studio_id', 'default_studio_id', 'json']);
    # Passwoerter unveraendert uebernehmen (keine Leerzeichen abschneiden)
    for my $key ('current_password', 'user_password', 'user_password2') {
        $checked->{$key} = $params->{$key} if defined $params->{$key};
    }
    return $checked;
}

#do not delete last line!
1;
