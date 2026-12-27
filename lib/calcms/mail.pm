package mail;

use strict;
use warnings;
no warnings 'redefine';

use Email::Address::XS();
use Email::MIME();
use Email::Sender::Simple();
use Encode();
use time();

# Mails versenden. Transport: Abschnitt <smtp> in config.cgi (Beschreibung: install/INSTALL.md).
# Ohne diesen Abschnitt entscheidet Email::Sender wie bisher: EMAIL_SENDER_TRANSPORT_* der Umgebung (z. B. PerlSetEnv),
# sonst das Programm sendmail.
our @EXPORT_OK = qw(send is_smtp_enabled smtp_options);

# Schluessel wie bei EMAIL_SENDER_TRANSPORT_*, dazu die fuer Zertifikate und Absender
my %SMTP_KEYS = map { $_ => 1 } qw(
    enabled host port ssl timeout
    sasl_username sasl_password sasl_mechanism
    verify ca_file ssl_hostname ssl_version cert_file key_file
    envelope_from helo localaddr localport allow_partial_success debug
);

# Schalter der Konfiguration: 1, yes, true, on; ohne Angabe gilt $default
sub _flag($$) {
    my ($value, $default) = @_;
    return $default unless defined $value && $value ne '';
    return $value =~ /^(?:1|yes|true|on)$/i ? 1 : 0;
}

# Zeichen statt UTF-8-Bytes; auch Bytes, die beim Verketten mit Zeichen als Latin-1 gelesen wurden
sub to_unicode($) {
    my ($str) = @_;
    return '' unless defined $str;
    my $bytes = $str;
    return $str unless utf8::downgrade($bytes, 1);
    return utf8::decode($bytes) ? $bytes : $str;
}

sub _bytes($) {
    my ($value) = @_;
    return utf8::is_utf8($value) ? Encode::encode('UTF-8', $value) : $value;
}

sub is_smtp_enabled($) {
    my ($config) = @_;
    return ref $config->{smtp} eq 'HASH' && _flag($config->{smtp}->{enabled}, 1);
}

# Abschnitt <smtp> als Parameter fuer Email::Sender::Transport::SMTP; falsche Angaben brechen ab
sub smtp_options($) {
    my ($config) = @_;
    my %smtp = map { $_ => $config->{smtp}->{$_} }
        grep { defined $config->{smtp}->{$_} && $config->{smtp}->{$_} ne '' } keys %{ $config->{smtp} };
    for my $key (sort keys %smtp) {
        die "unknown parameter '$key'\n" unless $SMTP_KEYS{$key};
    }

    my @hosts = grep { length } split /[\s,]+/, $smtp{host} // '';
    die "missing host\n" unless @hosts;
    for my $host (@hosts) {
        die "invalid host '$host', use port for the port number\n" if $host =~ /:/;
    }
    my $options = { hosts => \@hosts, timeout => 30 };

    for my $key (qw(port timeout localport)) {
        next unless defined $smtp{$key};
        die "invalid $key '$smtp{$key}'\n" unless $smtp{$key} =~ /^[1-9]\d*$/;
        $options->{$key} = $smtp{$key};
    }
    for my $key (qw(helo localaddr)) {
        $options->{$key} = $smtp{$key} if defined $smtp{$key};
    }
    for my $key (qw(allow_partial_success debug)) {
        $options->{$key} = _flag($smtp{$key}, 0);
    }

    # Verschluesselung; der Port ergibt sich daraus, wenn er fehlt (25, 465 bei ssl, 587 bei starttls)
    my $ssl = lc($smtp{ssl} // '');
    $ssl = 'ssl' if $ssl =~ /^(?:1|yes|true|on)$/;
    $ssl = ''    if $ssl =~ /^(?:0|no|false|off|none)$/;
    die "invalid ssl '$smtp{ssl}', use ssl, starttls, maybestarttls or 0\n" unless $ssl =~ /^(?:ssl|starttls|maybestarttls)?$/;
    if ($ssl ne '') {
        $options->{ssl} = $ssl;
        my %files = (ca_file => 'SSL_ca_file', cert_file => 'SSL_cert_file', key_file => 'SSL_key_file');
        for my $key (sort keys %files) {
            next unless defined $smtp{$key};
            die "cannot read $key $smtp{$key}\n" unless -r $smtp{$key};
            $options->{ssl_options}->{ $files{$key} } = $smtp{$key};
        }
        $options->{ssl_options}->{SSL_verify_mode} = _flag($smtp{verify}, 1) ? 1 : 0;    # SSL_VERIFY_PEER, SSL_VERIFY_NONE
        $options->{ssl_options}->{SSL_version} = $smtp{ssl_version} if defined $smtp{ssl_version};
        if (defined $smtp{ssl_hostname}) {
            $options->{ssl_options}->{$_} = $smtp{ssl_hostname} for qw(SSL_hostname SSL_verifycn_name);
        }
    }

    # Anmeldung
    if (defined $smtp{sasl_username}) {
        die "missing sasl_password\n" unless defined $smtp{sasl_password};
        my ($user, $password) = map { _bytes($_) } @smtp{qw(sasl_username sasl_password)};
        if (defined $smtp{sasl_mechanism}) {
            require Authen::SASL;
            $options->{sasl_authenticator} = Authen::SASL->new(
                mechanism => join(' ', split /[\s,]+/, uc $smtp{sasl_mechanism}),
                callback  => { user => $user, authname => $user, pass => $password },
            );
        } else {
            @$options{qw(sasl_username sasl_password)} = ($user, $password);
        }
    } elsif (defined $smtp{sasl_password}) {
        die "missing sasl_username\n";
    }
    return $options;
}

sub _addresses {
    my %seen;
    return grep { !$seen{ lc $_ }++ } grep { defined && length }
        map { $_->address } map { Email::Address::XS->parse($_) } grep { defined && length } @_;
}

# $mail: From, To, Cc, Reply-To, Subject, Data. Fehler beim Versand werden protokolliert und geworfen.
sub send($$) {
    my ($config, $mail) = @_;

    (my $subject = to_unicode($mail->{Subject})) =~ s/\s*[\r\n]+\s*/ /g;    # keine zusaetzlichen Kopfzeilen
    my $email = Email::MIME->create(
        header_str => [
            (map { ($_ => to_unicode($mail->{$_})) } grep { ($mail->{$_} // '') ne '' } qw(From To Cc Reply-To)),
            Subject => $subject,
            Date    => time::email_date(),    # Zeitzone der Anwendung statt der des Systems
        ],
        attributes => {
            encoding     => 'quoted-printable',
            charset      => 'UTF-8',
            content_type => 'text/plain',
        },
        body_str => to_unicode($mail->{Data}),
    );
    return Email::Sender::Simple->send($email) unless is_smtp_enabled($config);

    # direkt ueber den Transport: Email::Sender::Simple wuerde EMAIL_SENDER_TRANSPORT der Umgebung vorziehen
    my $result = eval {
        my $options = smtp_options($config);
        my ($from) = _addresses($config->{smtp}->{envelope_from} || $mail->{From});
        die "missing sender\n" unless defined $from;
        my @to = _addresses(@$mail{qw(To Cc)});
        die "missing recipient\n" unless @to;
        require Email::Sender::Transport::SMTP;
        mail::smtp->new($options)->send($email, { from => $from, to => \@to });
    };
    unless ($result) {
        my $error = $@ || "unknown error\n";
        my $text = _message($error);
        # Grund einer gescheiterten Verschluesselung, z. B. ein ungueltiges Zertifikat
        no warnings 'once';
        $text .= " ($IO::Socket::SSL::SSL_ERROR)" if $text =~ /STARTTLS|unable to establish/ && $IO::Socket::SSL::SSL_ERROR;
        warn "smtp: $text\n";
        die $error;
    }
    warn 'smtp: ' . _message($result->failure) . "\n" if $result->isa('Email::Sender::Success::Partial');
    return $result;
}

# Fehlermeldung in einer Zeile, mit den abgelehnten Empfaengern
sub _message($) {
    my ($error) = @_;
    my $text = "$error";
    if (ref $error && $error->can('message')) {
        $text = join '; ', $error->message, $error->can('failures')
            ? map { join(', ', $_->recipients) . ': ' . $_->message } $error->failures
            : grep { length } join ', ', $error->can('recipients') ? $error->recipients : ();
    }
    $text =~ s/\s+/ /g;
    $text =~ s/ $//;
    return $text;
}

# timeout gilt in Net::SMTP bei verschluesselten Verbindungen nicht immer; ohne Antwort hinge der Apache-Prozess
package mail::smtp;

use Socket qw(SOL_SOCKET SO_RCVTIMEO SO_SNDTIMEO);

our @ISA = ('Email::Sender::Transport::SMTP');

sub _maybe_auth {
    my ($self, $smtp) = @_;
    $smtp->setsockopt(SOL_SOCKET, $_, pack('l!l!', $self->timeout, 0)) for (SO_RCVTIMEO, SO_SNDTIMEO);
    return $self->SUPER::_maybe_auth($smtp);
}

#do not delete last line!
1;
