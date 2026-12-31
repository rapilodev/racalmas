package auth;

use strict;
use warnings;
no warnings 'redefine';

use CGI::Simple();
use CGI::Cookie();
use Authen::Passphrase::BlowfishCrypt();
use user_sessions();
use localization();
use user_settings();
use ldap_auth();

my $defaultExpiration = 60;

# Ziel nach dem Anmelden (Parameter uri): nur Adressen dieser Installation. Erlaubt sind Pfade und vollständige
# Adressen mit dem eigenen Rechnernamen.
sub is_own_uri($) {
    my ($uri) = @_;
    return 0 if $uri =~ /[\x00-\x20\x7f]/;                     # Browser entfernen Tabulator und Zeilenumbruch
    return 0 if $uri =~ m{^[^?#]*\\};                          # und lesen im Pfad \ wie /
    return 0 if $uri =~ /&(?:#|(?:amp|quot|lt|gt);)/i;         # redirect() wandelt HTML-Zeichenreferenzen um
    return $uri !~ m{^//} unless $uri =~ /^[a-z][a-z0-9+.\-]*:/i;    # //rechner führt auch nach außen

    my ($host) = $uri =~ m{^https?://(\[[^\]]*\]|[^/?#\@:\[\]\\]+)(?::\d*)?(?:[/?#]|$)}i;
    my $own = $ENV{HTTP_HOST} || $ENV{SERVER_NAME} || '';
    $own =~ s/:\d*$//;
    return defined $host && lc $host eq lc $own;
}

# Fremdes Ziel: stattdessen die aufgerufene Seite ohne Parameter (keine offene Weiterleitung)
sub login_target($) {
    my ($uri) = @_;
    return $uri if !defined $uri || $uri eq '' || is_own_uri($uri);
    my $page = params::get_uri() // './';
    $page =~ s/\?.*//;
    $page =~ s{^/+}{/};
    return $page;
}

sub get_session($$) {
    my ($config, $params) = @_;
    if (defined $params->{authAction}) {
        if ($params->{authAction} eq 'login') {
            my ($user, $password, $uri) = ($params->{user}, $params->{password}, $params->{uri});
            print login($config, $user, $password) .  new CGI::Simple()->redirect(login_target($uri));
            return;#exit;
        } elsif($params->{authAction} eq 'logout') {
            print logout($config);
            LogoutDone->throw;
        } elsif ($params->{authAction} eq 'end_impersonation') {
            print end_impersonation($config);
            LogoutDone->throw;      # wie beim Abmelden: Umleitung ist ausgegeben, keine weitere Antwort
        }
    }
    my $session_id = read_cookie() or die;
    my $session    = read_session($config, $session_id) or die;
    $params->{$_} = $session->{$_} for qw(user expires);
    $session->{params} = $params;
    return $session;
}

sub crypt_password($) {
    my ($password) = @_;

    my $ppr = Authen::Passphrase::BlowfishCrypt->new(
        cost        => 12,
        salt_random => 1,
        passphrase  => $password
    );
    return {
        salt  => $ppr->salt_base64,
        crypt => $ppr->as_crypt
    };
}

sub login($$$) {
    my ($config, $user, $password) = @_;
    my $timeout    = authenticate($config, $user, $password);
    my $session_id = create_session($config, $user, $timeout * 60);
    return create_cookie($session_id, '+' . $timeout . 'm');
}

# Abmelden: Sitzung beenden, Cookie im Browser löschen (im selben Redirect, sonst bleibt es bestehen)
# und zur aufgerufenen Seite ohne Parameter umleiten (dort erscheint das Anmeldeformular).
sub logout($) {
    my ($config) = @_;
    my $session_id = eval { read_cookie() };      # ohne Cookie: trotzdem sauber umleiten
    my $session = $session_id ? eval { read_session($config, $session_id) } : undef;
    my $user = $session ? ($session->{real_user} // $session->{user}) : undef;     # Anmeldeformular des Admins
    my $lang = $user ? eval { user_settings::get_language($config, $user) } : undef;
    delete_session($config, $session_id) if defined $session_id;
    my $uri = params::get_uri() || '';
    $uri =~ s/\?.*//;
    $uri ||= './';
    # Anmeldeformular zeigt "abgemeldet" in der Sprache des Nutzers
    $uri .= '?login_message=logged_out' . ($lang ? "&login_lang=$lang" : '');
    return CGI::Simple->new()->redirect(-uri => $uri, -cookie => delete_cookie());
}

#read and write data from browser, http://perldoc.perl.org/CGI/Cookie.html
# Sitzungs-Cookie ohne Ablaufdatum: Die Sitzung endet serverseitig (user_sessions, wird bei jeder
# Anfrage verlaengert). Ein festes Ablaufdatum wuerde auch aktive Nutzer nach $timeout abmelden.
sub create_cookie($$) {
    my ($session_id, $timeout) = @_;
    my $cookie = CGI::Cookie->new(
        -name    => 'sessionID',
        -value   => $session_id,
        -secure  => 1,
        -samesite => "Lax"
   );
    return CGI::Simple->new()->header(-cookie => $cookie);
}

sub read_cookie() {
    my %cookie = CGI::Cookie->fetch;
    my $cookie = $cookie{'sessionID'};
    AuthError->throw(message => 'please_login') unless defined $cookie;
    my $session_id = $cookie->value;
    AuthError->throw(message => 'please_login') unless defined $session_id;
    return $session_id;
}

sub delete_cookie() {
    return CGI::Cookie->new(
        -name    => 'sessionID',
        -value   => '',
        -expires => '-1d',
        -secure   => 1,
        -samesite => "Lax"
    );
}

# read and write server-side session data
# timeout is in seconds
sub create_session ($$$) {
    my ($config, $user, $timeout) = @_;
    return user_sessions::start(
        $config,
        {
            user    => $user,
            timeout => $timeout,
        }
    );
}

# user ist das Konto, mit dessen Rechten die Anfrage laeuft; beim Rollenwechsel (as_user) ist real_user
# der angemeldete globale Admin, sonst undef
sub read_session($$) {
    my ($config, $session_id) = @_;
    my $session = user_sessions::check($config, { session_id => $session_id });
    my $as = $session->{as_user};
    my $impersonating = defined $as && $as ne '';
    return {
        session_id => $session_id,
        user       => $impersonating ? $as : $session->{user},
        real_user  => $impersonating ? $session->{user} : undef,
        expires    => $session->{expires_at},
        timeout    => $session->{timeout},    # Sekunden; jede Anfrage verlaengert die Sitzung um so viel
    };
}

# Rollenwechsel (users.cgi action=impersonate): der angemeldete Nutzer arbeitet ab der naechsten Anfrage
# mit dem Konto $user. Wer das darf, prueft der Aufrufer; uac::init prueft es bei jeder Anfrage erneut.
sub start_impersonation($$$) {
    my ($config, $session, $user) = @_;
    user_sessions::set_as_user($config, $session->{session_id}, $user);
    warn "impersonation: $session->{user} acts as $user\n";
}

# zurueck zum eigenen Konto; $session gilt danach wieder fuer den angemeldeten Nutzer
sub stop_impersonation($$) {
    my ($config, $session) = @_;
    return unless defined $session->{real_user};
    user_sessions::set_as_user($config, $session->{session_id}, undef);
    warn "impersonation: $session->{real_user} stops acting as $session->{user}\n";
    $session->{user} = delete $session->{real_user};
}

# authAction=end_impersonation (Link im Menue, js/context.js): Rollenwechsel beenden und zur Nutzerverwaltung
# umleiten, wo er begonnen hat. Ohne gueltige Sitzung (AuthError, SessionError) erscheint das Anmeldeformular.
sub end_impersonation($) {
    my ($config) = @_;
    stop_impersonation($config, read_session($config, read_cookie()));
    return CGI::Simple->new()->redirect(-uri => 'users.cgi');
}

sub delete_session($$) {
    my ($config, $session_id) = @_;
    return unless defined $session_id;
    user_sessions::stop($config, { session_id => $session_id });
}

# Passwort pruefen: gegen die Datenbank oder, wenn eingerichtet, gegen LDAP (ldap_auth.pm). Das Konto muss es in
# beiden Faellen in calcms geben, und es darf nicht gesperrt sein.
sub authenticate($$$) {
    my ($config, $user, $password) = @_;

    my $dbh   = db::connect($config);
    my $query = qq{
        select    *
        from     calcms_users
        where     name=?
    };
    my $bind_values = [$user];
    my $users = db::get($dbh, $query, $bind_values);
    LoginError->throw(user => $user, message => 'authentication_failed')
        if scalar(@$users) != 1;

    my $name = $users->[0]->{name};
    my $ok = ldap_auth::is_ldap_user($config, $name)
        ? ldap_auth::check_password($config, $name, $password)
        : Authen::Passphrase::BlowfishCrypt->from_crypt($users->[0]->{pass}, $users->[0]->{salt})->match($password);
    LoginError->throw(user => $user, message => 'authentication_failed') unless $ok;
    LoginError->throw(user => $user, message => 'authentication_failed')
        if $users->[0]->{disabled} == 1;

    my $timeout = $users->[0]->{session_timeout} || $defaultExpiration;
    $timeout = 60 if $timeout < 60;
    return $timeout;
}

# Hinweise ueber dem Formular: Abmeldung bzw. abgelaufene Sitzung kommen als URL-Parameter
# login_message (auth::logout, js/default.js Session), sonst die Meldung des Fehlers.
my %LOGIN_MESSAGES = (logged_out => 'info', session_expired => 'warn');

sub show_login_form ($$$) {
    my ($config, $user, $message) = @_;
    my $uri = params::get_uri() // '';
    my ($lang) = $uri =~ /[?&]login_lang=(\w+)/;      # gueltige Sprachen prueft localization::get
    my $loc = localization::get($config, { user => $user, file => 'login', $lang ? (language => $lang) : () });
    my ($hint) = $uri =~ /[?&]login_message=(\w+)/;
    $message = $hint if defined $hint && $LOGIN_MESSAGES{$hint} && ($message // 'please_login') eq 'please_login';
    my $message_class = $LOGIN_MESSAGES{$message // ''} // '';
    $uri =~ s/_=\d+//;
    $uri =~ s/[?&]login_(?:message|lang)=\w+//g;
    $uri =~ s/^([^?]*)&/$1?/;          # entfernter erster Parameter
    $uri =~ s/\?$//;
    my $esc = sub { my $v = shift // ''; $v =~ s/&/&amp;/g; $v =~ s/</&lt;/g; $v =~ s/>/&gt;/g; $v =~ s/"/&quot;/g; $v };
    my $account = $user;
    $uri  = $esc->($uri);
    $user = $esc->($user);
    my $requestReset = '';
    if ($user && $message && !ldap_auth::is_ldap_user($config, $account)) {
        $requestReset = qq{
            <a href="request-password.cgi?user=$user">$loc->{password_lost}</a>
        };
    }

    return qq{Status: 401
Cache-Control: no-store, no-cache, must-revalidate, max-age=0
Pragma: no-cache
Expires: 0
Content-type:text/html

<!DOCTYPE HTML>
<html>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>$loc->{login} - calcms</title>
<style type="text/css">
    *{
        font-family:Roboto,sans-serif;
        margin:0;
        padding:0;
        border:0;
    }

    html,body{
        height: 100%;
    }

    body{
        display: table;
        margin: 0 auto;
    }

    input, .row, .field{
        padding:0.5rem;
    }

    input:hover{
        cursor:pointer;
    }

    .container{
        height: 100%;
        display: table-cell;
        vertical-align: middle;
    }

    input{
        border:0;
        border-bottom: 1px solid #39a1f4;
        margin-right:1rem;
    }

    #login_form{
        background:#fff;
        box-shadow: 1rem 1rem 1rem #eee;
        margin:1rem;
        padding:1rem;
        text-align:center;
        animation-name:form;
        animation-duration: 1s;
        animation-timing-function:ease;
        border-radius:1rem;
    }

    button:hover{
        scale:1.1;
        box-shadow: 1rem 1rem 1rem #eee;
        transition: all 0.1s ease;
    }

    #login_form .actions{
        display:flex;
        flex-direction:row-reverse;
        justify-content:center;
    }

    #login_form .field{
        width:8rem;
        float:left;
    }

    #login_form .message.info{ background:#2e7d32; }
    #login_form .message.warn{ background:#b26a00; }
    #login_form .message{
        border-top-left-radius:1rem;
        border-top-right-radius:1rem;
        color:white;
        background:#004f9b;
        text-align:left;
        font-weight:bold;
        padding:1rem;
        margin:-1rem;
        margin-bottom:0;
        box-shadow: 1rem 1rem 1rem #eee;
    }
    input.button,
    button.button{
        padding:1rem;
        margin-left:2rem;
        margin-right:2rem;
        color:#fff;
        background:#39a1f4;
        border:0;
        font-weight:bold;
        cursor:pointer;
        border-radius:1rem;
    }
    a{
        text-decoration:none;
        color:#ccf;
    }
    .container{
        animation-name: login;
        animation-duration: 1s;
        animation-timing-function:ease;
    }
    \@keyframes login{
        00%  {transform-origin: 0px; transform: scale(0.9); scaleX(1); opacity:0.7; }
        100% {transform-origin: 0px; transform: scale(1);   scaleX(1); opacity:1;   }
    }

    \@keyframes form{
        00%  { box-shadow: 0rem 0rem 1rem #eee; transform: translateX(1rem) translateY(1rem);}
        100% { box-shadow: 1rem 1rem 1rem #eee; transform: translateX(0) translateY(0);      }
    }
</style>
</head>
<body>

<div class="container">
    <div id="login_form">
        <div class="message $message_class">}.($loc->{$message}//$message).qq{</div><br/>
        <form method="post">
            <div class="row">
                <div class="field">$loc->{user}</div>
                <input name="user" value="$user"><br/>
            </div>
            <div class="row">
                <div class="field">$loc->{password}</div>
                <input type="password" name="password"><br/>
            </div>
            <!-- Anmelden steht im Quelltext zuerst: Enter sendet den ersten Absende-Knopf. Anzeige wie bisher
                 (Abmelden links) über row-reverse -->
            <div class="row actions">
                <button class="button" type="submit" name="authAction" value="login">$loc->{login}</button>
                <button class="button" type="submit" name="authAction" value="logout" style="opacity:0.5">$loc->{logout}</button>
            </div>
            <input type="hidden" name="uri" value="$uri">
        </form>
        $requestReset
    </div>
</div>
</body>
</html>
};
}

#do not delete last line!
1;
