#!/usr/bin/perl

# Wiederholungen ohne Quell-ID (rerun gesetzt, recurrence = 0) reparieren: Gesucht wird die frueheste Sendung davor mit
# gleichem Sendetitel (Sendereihe, Titel, Untertitel) und gleicher Folge; ihre ID wird als recurrence eingetragen.
# Die Zaehlung a/b/c (recurrence_count) bleibt unveraendert; die Anwendung zaehlt beim naechsten Speichern in der Reihe.
#
#   perl tools/fix-reruns.pl                    Testlauf: nur anzeigen, nichts speichern
#   perl tools/fix-reruns.pl --write            speichern; legt vorher eine Datei zum Zuruecknehmen an
#   --without-series                            auch ueber Sendereihen hinweg (nur Titel, Untertitel, Folge)
#   --config <datei>                            andere config.cgi
#
# modified_at bleibt unveraendert. Mehrfach anwendbar. Vor --write sichern: mysqldump <datenbank> calcms_events

use strict;
use warnings;
no warnings 'redefine';

use FindBin();
use lib "$FindBin::Bin/../lib/calcms";
use Getopt::Long();
use Exception::Class('DatabaseError');

use config();
use db();
use time();

binmode $_, ':encoding(UTF-8)' for \*STDOUT, \*STDERR;

my ($write, $without_series, $help);
my $config_file = "$FindBin::Bin/../website/agenda/config/config.cgi";
Getopt::Long::GetOptions('write' => \$write, 'without-series' => \$without_series, 'config=s' => \$config_file,
    'help' => \$help) && !$help
    or die "Aufruf: $0 [--write] [--without-series] [--config <config.cgi>]\n";

my $config = config::get($config_file);
$config->{access}->{write} = $write ? 1 : 0;
my $dbh = db::connect($config);

my $events = db::get($dbh, q{
    select e.id, e.start, e.series_name, e.title, e.user_title, e.episode, e.rerun, e.recurrence, e.draft
    from   calcms_events e
    order by e.start, e.id
});

sub trim { my $s = shift // ''; $s =~ s/^\s+|\s+$//g; return $s }

# Schluessel "gleiche Sendung": Folge aus dem Feld, bei Altbestand aus "#n" im Titel
sub key_of {
    my ($event) = @_;
    my $title   = trim($event->{title});
    my $episode = $event->{episode};
    if ($title =~ s/\s*\#(\d+)[a-z]?$//) {
        $episode ||= $1;
    }
    return undef unless $episode;
    my @names = (($without_series ? () : trim($event->{series_name})), $title, trim($event->{user_title}));
    return undef unless grep { $_ ne '' } @names;
    return lc join "\n", @names, $episode;
}

sub is_broken { my $e = shift; return $e->{rerun} && !$e->{recurrence} }

sub describe {
    my ($e) = @_;
    my $name = join ' - ', grep { $_ ne '' } map { trim($e->{$_}) } qw(series_name title user_title);
    return sprintf '%6d  %s  %s%s', $e->{id}, substr($e->{start}, 0, 16), $name, $e->{episode} ? " #$e->{episode}" : '';
}

# $events ist nach Beginn sortiert: die erste brauchbare Sendung je Schluessel ist die Erstsendung
my (%first, @fixed, %missing);
for my $event (@$events) {
    my $key = key_of($event);
    if (is_broken($event)) {
        my $source = defined $key ? $first{$key} : undef;
        if ($source && $source->{start} lt $event->{start}) {
            push @fixed, [ $event, $source ];
        } else {
            push @{ $missing{ defined $key ? 'keine fruehere Sendung mit Quelle' : 'ohne Folge oder Titel' } }, $event;
        }
        next;
    }
    $first{$key} //= $event if defined $key && !$event->{draft};
}

print "Gefunden (Wiederholung <- Erstsendung):\n" if @fixed;
for (@fixed) {
    my ($event, $source) = @$_;
    printf "%s\n      <- %s\n", describe($event), describe($source);
}
for my $reason (sort keys %missing) {
    print "\nNicht gefunden, $reason:\n";
    print describe($_), "\n" for @{ $missing{$reason} };
}
my $not_found = 0;
$not_found += @$_ for values %missing;
printf "\nOhne Quelle: %d, gefunden: %d, nicht gefunden: %d\n", @fixed + $not_found, scalar @fixed, $not_found;

unless ($write) {
    print "Testlauf, nichts gespeichert. Speichern mit --write.\n";
    exit 0;
}
exit 0 unless @fixed;

# ID der Erstsendung (ist die gefundene Sendung selbst eine Wiederholung: deren Quelle)
my %change = map { $_->[0]->{id} => $_->[1]->{recurrence} || $_->[1]->{id} } @fixed;
my @ids = sort { $a <=> $b } keys %change;

# Zeitstempel im Namen in der Zeitzone der Anwendung: JJJJMMTT-HHMMSS
(my $stamp = time::time_to_datetime()) =~ s/[-:]//g;
$stamp =~ s/ /-/;
my $undo = "rerun-undo-$stamp.sql";
open my $fh, '>', $undo or die "$undo: $!\n";
printf $fh "update calcms_events set recurrence=0, modified_at=modified_at where id=%d;\n", $_ for @ids;
close $fh or die "$undo: $!\n";

# alles oder nichts
$dbh->begin_work;
eval {
    db::put($dbh, 'update calcms_events set recurrence=?, modified_at=modified_at where id=?', [ $change{$_}, $_ ])
        for @ids;
    $dbh->commit;
    1;
} or do {
    my $error = $@;
    $dbh->rollback;
    die "Abgebrochen, nichts gespeichert: $error\n";
};
print "Gespeichert. Zuruecknehmen: mysql <datenbank> < $undo\n";
