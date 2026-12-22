package email_changes;

use strict;
use warnings;
no warnings 'redefine';

use Session::Token();
use mail();
use time();

# Eigene E-Mail-Adresse aendern: die neue Adresse wird erst nach Bestaetigung uebernommen.
# table:   calcms_email_changes
# columns: id, user_id, email, token, created_at
# Je Nutzer gibt es hoechstens eine offene Anfrage; ein Link gilt 24 Stunden und nur einmal.

our $VALID_SECONDS = 24 * 60 * 60;
our $RESEND_SECONDS = 60;

sub editor_url($$) {
    my ($config, $path) = @_;
    my $base = ($config->{locations}->{source_base_url} // '') . '/' . ($config->{locations}->{editor_base_url} // '');
    $base =~ s{(?<!:)/{2,}}{/}g;
    $base =~ s{/?$}{/};
    return $base . $path;
}

sub get_pending($$) {
    my ($config, $user_id) = @_;
    my $dbh  = db::connect($config);
    my $rows = db::get($dbh, 'select * from calcms_email_changes where user_id=?', [$user_id]);
    my $row  = $rows->[0] or return undef;
    return undef if time() - time::datetime_to_time($row->{created_at}) > $VALID_SECONDS;
    return $row;
}

# Anfrage anlegen und Bestaetigungslink an die neue Adresse senden.
# Rueckgabe: 'sent' oder 'too_soon'
sub request($$$) {
    my ($config, $user, $email) = @_;
    my $dbh = db::connect($config);
    my $old = db::get($dbh, 'select created_at from calcms_email_changes where user_id=?', [ $user->{id} ])->[0];
    return 'too_soon' if $old && time() - time::datetime_to_time($old->{created_at}) < $RESEND_SECONDS;

    my $token = Session::Token->new->get;
    db::put($dbh, 'delete from calcms_email_changes where user_id=?', [ $user->{id} ]);
    db::put($dbh, 'insert into calcms_email_changes (user_id, email, token, created_at) values (?,?,?,?)',
        [ $user->{id}, $email, $token, time::time_to_datetime(time()) ]);

    my $url  = editor_url($config, 'user-settings.cgi?action=confirm_email&token=' . $token);
    my $name = $user->{full_name} || $user->{name};
    mail::send($config, {
        From    => $config->{locations}->{email},
        To      => $email,
        Subject => 'calcms: E-Mail-Adresse bestaetigen / confirm e-mail address',
        Data    => "Hallo $name,\n\n"
            . "bitte bestaetige die neue E-Mail-Adresse fuer dein calcms-Konto \"$user->{name}\":\n$url\n\n"
            . "Der Link gilt 24 Stunden. Wenn du die Aenderung nicht angefordert hast, ignoriere diese Nachricht.\n\n"
            . "---\n\n"
            . "Hello $name,\n\n"
            . "please confirm the new e-mail address for your calcms account \"$user->{name}\":\n$url\n\n"
            . "The link is valid for 24 hours. If you did not request this change, please ignore this message.\n",
    });
    return 'sent';
}

sub cancel($$) {
    my ($config, $user_id) = @_;
    db::put(db::connect($config), 'delete from calcms_email_changes where user_id=?', [$user_id]);
}

# Bestaetigung: Token muss zum angemeldeten Nutzer gehoeren und gueltig sein.
# Rueckgabe: neue Adresse oder undef
sub confirm($$$) {
    my ($config, $user, $token) = @_;
    return undef unless ($token // '') =~ /^[A-Za-z0-9]{10,100}$/;
    my $dbh = db::connect($config);
    my $row = db::get($dbh, 'select * from calcms_email_changes where token=? and user_id=?', [ $token, $user->{id} ])->[0]
        or return undef;
    db::put($dbh, 'delete from calcms_email_changes where user_id=?', [ $user->{id} ]);
    return undef if time() - time::datetime_to_time($row->{created_at}) > $VALID_SECONDS;
    # Adresse koennte inzwischen von einem anderen Konto belegt sein
    return undef if @{ db::get($dbh, 'select id from calcms_users where email=? and id<>?', [ $row->{email}, $user->{id} ]) };

    uac::update_user($config, { id => $user->{id}, email => $row->{email} });

    # alte Adresse informieren
    if (($user->{email} // '') ne '' && $user->{email} ne $row->{email}) {
        mail::send($config, {
            From    => $config->{locations}->{email},
            To      => $user->{email},
            Subject => 'calcms: E-Mail-Adresse geaendert / e-mail address changed',
            Data    => "Die E-Mail-Adresse deines calcms-Kontos \"$user->{name}\" wurde geaendert.\n"
                . "Wenn du das nicht warst, wende dich bitte an die Admins.\n\n---\n\n"
                . "The e-mail address of your calcms account \"$user->{name}\" has been changed.\n"
                . "If this was not you, please contact the admins.\n",
        });
    }
    return $row->{email};
}

#do not delete last line!
1;
