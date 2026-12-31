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
use db();
use params();
use user_settings();
use event_fields();
use JSON();
use ldap_auth();
use password_requests();
use email_changes();
use localization();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict', post => [ 'profile', 'email', 'email_cancel', 'language', 'password', 'set_pref' ]});

# Persoenliche Einstellungen: Anzeigename, E-Mail, Sprache, Passwort.
# Farbschema (hell/dunkel/System), Kalenderzeitraum sowie Projekt/Studio merkt sich der Browser.
#
# GET  user-settings.cgi                         Seite (Geruest), Inhalt baut js/user-settings.js
# GET  user-settings.cgi?action=confirm_email&token=...   Link aus der Bestaetigungs-Mail
# GET  user-settings.cgi?action=get       Konto (Name, Anzeigename, E-Mail, offene Aenderung) und Sprache
# POST user-settings.cgi action=profile   full_name
# POST user-settings.cgi action=email     email: sendet Bestaetigungslink an die neue Adresse
# POST user-settings.cgi action=email_cancel
# POST user-settings.cgi action=language  language=de|en|es|fr
# POST user-settings.cgi action=password  current_password, user_password, user_password2
# GET  user-settings.cgi?action=get_pref&name=event_list        Ansichtseinstellung (JSON-Objekt, sonst {})
# POST user-settings.cgi action=set_pref name=event_list value={...}   speichern (user_settings.pm: erlaubte Namen)
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    if (params::is_json()) {
        $params->{action} //= 'get';
        return uac::json(uac::dispatch($request, {
            get          => \&get_settings,
            profile      => \&save_profile,
            email        => \&request_email,
            email_cancel => \&cancel_email,
            language     => \&save_language,
            password     => \&change_password,
            get_pref     => \&get_pref,
            set_pref     => \&set_pref,
        }, $config));
    }

    my $out = uac::page_header($config, $session, $request);
    $params->{loc} = get_loc($config, $request);
    if (($params->{action} // '') eq 'confirm_email') {
        my $email = local_confirm($config, $request);
        $params->{message} = $email ? ($params->{loc}->{label_email_confirmed} // 'e-mail changed') : '';
        $params->{error}   = $email ? '' : ($params->{loc}->{error_email_token} // 'invalid link');
    }
    uac::set_template_permissions($request->{permissions}, $params);
    return $out . template::process($config, $params->{template}, $params);
}


# Ansichtseinstellungen, die in jedem Browser gelten (user_settings.pm, Spalte prefs); nur für den angemeldeten Nutzer
sub get_pref {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    ParamError->throw(error => 'unknown name') unless $params->{name};
    return { name => $params->{name}, value => user_settings::get_pref($config, $request->{user}, $params->{name}) };
}

sub set_pref {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    ParamError->throw(error => 'unknown name') unless $params->{name};
    my $value = eval { JSON->new->decode($params->{value} // q{}) };
    ParamError->throw(error => 'value must be a JSON object') unless ref $value eq 'HASH';
    user_settings::set_pref($config, $request->{user}, $params->{name}, $value);
    return { status => 'saved', name => $params->{name} };
}

# Texte dieser Seite (user-settings.json + all.json)
sub get_loc { return localization::for_request($_[0], $_[1], 'user-settings') }
sub get_settings {
    my ($config, $request) = @_;
    my $user = uac::get_user($config, $request->{user}) // {};
    my $pending = email_changes::get_pending($config, $user->{id});
    return {
        user          => $request->{user},
        password_ldap => ldap_auth::is_ldap_user($config, $request->{user}),     # Passwort hier nicht aenderbar
        full_name     => $user->{full_name} // '',
        email         => $user->{email} // '',
        pending_email => $pending ? $pending->{email} : '',
        language  => user_settings::get_language($config, $request->{user}),
        # Spalten der Sendungslisten; Folge nur, wenn das Studio das Feld nutzt
        event_columns => user_settings::get_pref($config, $request->{user}, 'event_list')->{columns},
        hide_episode  => event_fields::get_hidden($config, @{ $request->{params}->{checked} }{ 'project_id', 'studio_id' })->{episode} ? 1 : 0,
        languages => [ { code => 'de', label => 'Deutsch' }, { code => 'en', label => 'English' }, { code => 'es', label => 'Español' }, { code => 'fr', label => 'Français' } ],
    };
}

sub save_profile {
    my ($config, $request) = @_;
    my $loc  = get_loc($config, $request);
    my $name = $request->{params}->{checked}->{full_name} // '';
    $name =~ s/\s+/ /g;
    $name =~ s/^ | $//g;
    uac::fail($loc, 'error_full_name') if db::char_length($name) > 30 || $name =~ /[<>]/;
    my $user = uac::get_user($config, $request->{user});
    local $config->{access}->{write} = 1;
    uac::update_user($config, { id => $user->{id}, full_name => $name });
    return { status => 'saved', full_name => $name };
}

sub request_email {
    my ($config, $request) = @_;
    my $loc   = get_loc($config, $request);
    my $email = $request->{params}->{checked}->{email} // '';
    uac::fail($loc, 'error_email_invalid')
        unless $email =~ /^[a-zA-Z0-9._%+\-]+@([a-zA-Z0-9\-]+\.)+[A-Za-z]{2,}$/ && length($email) <= 300;
    my $user = uac::get_user($config, $request->{user});
    uac::fail($loc, 'error_email_same') if lc($email) eq lc($user->{email} // '');
    for my $u (@{ uac::get_users($config, { email => $email }) }) {
        uac::fail($loc, 'error_email_exists') if $u->{id} != $user->{id};
    }
    local $config->{access}->{write} = 1;
    my $result = email_changes::request($config, $user, $email);
    uac::fail($loc, 'error_email_too_soon') if $result eq 'too_soon';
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
    uac::fail($loc, 'error_language') unless grep { $_ eq $lang } @user_settings::LANGUAGES;
    local $config->{access}->{write} = 1;
    user_settings::set_language($config, $request->{user}, $lang);
    return { status => 'saved', language => $lang };
}

# eigenes Passwort; das aktuelle Passwort muss bestaetigt werden
sub change_password {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    my $p   = $request->{params}->{checked};

    uac::fail($loc, 'error_password_ldap') if ldap_auth::is_ldap_user($config, $request->{user});
    uac::fail($loc, 'error_current_password') if ($p->{current_password} // '') eq '';
    my $ok = try {
        auth::authenticate($config, $request->{user}, $p->{current_password});
        1;
    } catch {
        0;
    };
    uac::fail($loc, 'error_current_password') unless $ok;
    uac::fail($loc, 'error_password_same') if ($p->{user_password} // '') eq $p->{current_password};

    my $result = password_requests::changePassword($config, $request, $request->{user});
    uac::fail($loc, $result->{error}) if $result->{error};
    return { status => 'changed' };
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};
    $checked->{template} = template::check($config, $params->{template}, 'user-settings');
    $checked->{action}   = entry::element_of($params->{action},
        ['get', 'profile', 'email', 'email_cancel', 'confirm_email', 'language', 'password', 'get_pref', 'set_pref']);
    $checked->{name}  = entry::element_of($params->{name}, [ sort keys %user_settings::PREFS ]);
    # JSON-Text; geprüft und begrenzt in set_pref / user_settings::set_pref
    $checked->{value} = $params->{value} if defined $params->{value} && length $params->{value} <= $user_settings::MAX_PREFS_LENGTH;
    entry::set_strings($checked, $params, ['full_name', 'email']);
    $checked->{token} = $1 if ($params->{token} // '') =~ /^([A-Za-z0-9]{10,100})$/;
    $checked->{language} = entry::element_of($params->{language}, \@user_settings::LANGUAGES);
    entry::set_numbers($checked, $params, ['project_id', 'studio_id']);
    # Passwoerter unveraendert uebernehmen (keine Leerzeichen abschneiden)
    for my $key ('current_password', 'user_password', 'user_password2') {
        $checked->{$key} = $params->{$key} if defined $params->{$key};
    }
    return $checked;
}

#do not delete last line!
1;
