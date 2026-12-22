package ldap_auth;

use strict;
use warnings;
no warnings 'redefine';

use Encode();
use Socket qw(SOL_SOCKET SO_RCVTIMEO SO_SNDTIMEO);

# Passwortpruefung gegen einen LDAP-Server (Abschnitt <ldap> in config.cgi, Beschreibung: install/INSTALL.md).
# Konten, Rollen und Sperren verwaltet weiterhin calcms: Nur das Passwort kommt aus dem LDAP.
# Net::LDAP wird erst bei der ersten Pruefung geladen und muss nur dann installiert sein.
our @EXPORT_OK = qw(is_enabled is_ldap_user check_password);

# Schalter der Konfiguration: 1, yes, true, on; ohne Angabe gilt $default
sub _flag($$) {
    my ($value, $default) = @_;
    return $default unless defined $value && $value ne '';
    return $value =~ /^(?:1|yes|true|on)$/i ? 1 : 0;
}

sub is_enabled($) {
    my ($config) = @_;
    return ref $config->{ldap} eq 'HASH' && _flag($config->{ldap}->{enabled}, 0);
}

# Kommt das Passwort dieses Kontos aus dem LDAP? Ausnahme: Konten in local_users
sub is_ldap_user($$) {
    my ($config, $user) = @_;
    return 0 unless is_enabled($config);
    my $local = $config->{ldap}->{local_users} // '';
    return (grep { lc $_ eq lc($user // '') } grep { length } split /[\s,]+/, $local) ? 0 : 1;
}

# 1: Passwort stimmt, 0: Nutzer unbekannt oder Passwort falsch.
# Server nicht erreichbar oder Konfiguration falsch: LoginError ldap_unavailable, Ursache nur im Server-Log.
sub check_password($$$) {
    my ($config, $user, $password) = @_;

    # ein Bind mit leerem Passwort gilt im LDAP als anonyme Anmeldung und gelingt immer
    return 0 unless length($user // '') && length($password // '');

    my $result = eval { _check($config->{ldap}, $user, $password) };
    return $result if defined $result;
    my $error = $@ || 'unknown error';
    $error =~ s/\s+/ /g;
    warn "ldap: $error\n";
    LoginError->throw(user => $user, message => 'ldap_unavailable');
}

sub _check($$$) {
    my ($options, $user, $password) = @_;
    my $ldap = _connect($options);
    my $dn   = _find_dn($ldap, $options, $user);
    my $ok   = 0;
    if (defined $dn) {
        my $mesg = $ldap->bind($dn, password => _bytes($password));
        $ok = _is_success($mesg, 'bind user');
    }
    eval { $ldap->disconnect };
    return $ok;
}

sub _connect($) {
    my ($options) = @_;
    my @urls = grep { length } split /[\s,]+/, $options->{url} // '';
    die "missing url\n" unless @urls;
    for my $url (@urls) {
        die "invalid url '$url'\n" unless $url =~ m{^(?:ldaps?|ldapi)://}i;
    }
    require Net::LDAP;
    require Net::LDAP::Util;

    my $timeout = ($options->{timeout} // '') =~ /^([1-9]\d*)$/ ? $1 : 5;
    my %tls = (verify => _flag($options->{verify}, 1) ? 'require' : 'none');
    if ($tls{verify} eq 'require') {
        my ($ca_file) = grep { defined && length } $options->{ca_file},
            grep { -r } qw(/etc/ssl/certs/ca-certificates.crt /etc/pki/tls/certs/ca-bundle.crt);
        die "missing ca_file\n" unless defined $ca_file;
        die "cannot read ca_file $ca_file\n" unless -r $ca_file;
        $tls{cafile} = $ca_file;
    }

    my $ldap = Net::LDAP->new(\@urls, timeout => $timeout, %tls) or die "cannot connect to @urls: $@\n";
    # timeout gilt in Net::LDAP nur fuer den Verbindungsaufbau; ohne Antwort hinge sonst der Apache-Prozess
    $ldap->socket->setsockopt(SOL_SOCKET, $_, pack('l!l!', $timeout, 0)) for (SO_RCVTIMEO, SO_SNDTIMEO);

    # ldap:// verschluesseln, sonst ginge das Passwort im Klartext ueber das Netz
    if ($ldap->scheme eq 'ldap' && _flag($options->{starttls}, 1)) {
        my $mesg = $ldap->start_tls(%tls);
        die 'starttls: ' . $mesg->error . "\n" if $mesg->code;
    }
    return $ldap;
}

# DN des Nutzers: direkt aus user_dn oder per Suche in base_dn; undef, wenn es ihn nicht (eindeutig) gibt
sub _find_dn($$$) {
    my ($ldap, $options, $user) = @_;

    if (length(my $user_dn = $options->{user_dn} // '')) {
        die "missing {user} in user_dn\n" unless $user_dn =~ /\{user\}/;
        # ohne "=" ist es kein DN, sondern z. B. {user}@example.org (Active Directory)
        my $name = $user_dn =~ /=/ ? Net::LDAP::Util::escape_dn_value($user) : $user;
        return $user_dn =~ s/\{user\}/$name/gr;
    }

    my $base = $options->{base_dn} // '';
    die "missing user_dn or base_dn\n" unless length $base;
    my $filter = $options->{filter} // '';
    $filter = '(uid={user})' unless length $filter;
    die "missing {user} in filter\n" unless $filter =~ /\{user\}/;

    if (length(my $bind_dn = $options->{bind_dn} // '')) {
        die "missing bind_password\n" unless length($options->{bind_password} // '');
        my $mesg = $ldap->bind($bind_dn, password => _bytes($options->{bind_password}));
        die "bind $bind_dn: " . $mesg->error . "\n" if $mesg->code;
    }

    my $name = Net::LDAP::Util::escape_filter_value($user);
    my $mesg = $ldap->search(
        base      => $base,
        scope     => 'sub',
        filter    => $filter =~ s/\{user\}/$name/gr,
        attrs     => ['1.1'],     # nur der DN
        sizelimit => 2,
    );
    my @entries = $mesg->entries;
    if (@entries > 1) {
        warn "ldap: more than one entry for '$user'\n";
        return undef;
    }
    die 'search: ' . $mesg->error . "\n" if $mesg->code;
    return @entries ? $entries[0]->dn : undef;
}

# Antwort auf den Bind des Nutzers: Abgelehnt (falsches Passwort, gesperrt, unbekannt) ist kein Serverfehler
sub _is_success($$) {
    my ($mesg, $what) = @_;
    my $name = $mesg->error_name;
    return 1 if $mesg->code == 0;
    return 0 if $name =~ /^LDAP_(?:INVALID_CREDENTIALS|NO_SUCH_OBJECT|INVALID_DN_SYNTAX|UNWILLING_TO_PERFORM|CONSTRAINT_VIOLATION|INAPPROPRIATE_AUTH|INSUFFICIENT_ACCESS)$/;
    die "$what: " . $mesg->error . "\n";
}

# Passwoerter kommen als UTF-8-Bytes (params.pm) oder als Zeichen (config.pm); LDAP erwartet UTF-8-Bytes
sub _bytes($) {
    my ($value) = @_;
    return utf8::is_utf8($value) ? Encode::encode('UTF-8', $value) : $value;
}

#do not delete last line!
1;
