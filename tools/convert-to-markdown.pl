#!/usr/bin/perl

# Texte (Beschreibung und Themen) aller Sendereihen und Sendungen nach Markdown umwandeln und content_format auf
# markdown setzen. Regeln: lib/calcms/creole_markdown.pm.
#
#   perl tools/convert-to-markdown.pl                nur anzeigen, was sich aendern wuerde
#   perl tools/convert-to-markdown.pl --diff         dazu die Zeilen, die sich unterscheiden
#   perl tools/convert-to-markdown.pl --write        speichern
#   --config <datei>                                 andere config.cgi
#   --host <domain>                                  eigene Domain in alten Bildadressen (Standard: aus source_base_url)
#
# Bildadressen /agenda_files/media/ werden auf local_media_url (/media/) umgestellt.
#
# Mehrfach anwendbar: gespeichert werden nur Eintraege, an denen sich etwas aendert; nach einem Lauf mit --write findet
# der naechste nichts mehr. Bearbeitet auch Eintraege, die schon als markdown gekennzeichnet sind, denn fruehere
# Umwandlungen haben dort Creole-Reste und Fehler hinterlassen. modified_at bleibt unveraendert.
#
# Vor --write sichern: mysqldump <datenbank> calcms_series calcms_events > vor-markdown.sql

use strict;
use warnings;
no warnings 'redefine';

use FindBin();
use lib "$FindBin::Bin/../lib/calcms";
use Getopt::Long();
use Exception::Class('DatabaseError');

use config();
use db();
use markup();
use creole_markdown();

binmode $_, ':encoding(UTF-8)' for \*STDOUT, \*STDERR;

my ($write, $diff, $host, $help);
my $config_file = "$FindBin::Bin/../website/agenda/config/config.cgi";
Getopt::Long::GetOptions('write' => \$write, 'diff' => \$diff, 'config=s' => \$config_file, 'host=s' => \$host, 'help' => \$help) && !$help
    or die "Aufruf: $0 [--write] [--diff] [--config <config.cgi>] [--host <domain>]\n";

my $config = config::get($config_file);
$config->{access}->{write} = $write ? 1 : 0;
($host) = ($config->{locations}->{source_base_url} // '') =~ /^https?:\/\/(?:www\.)?([^\/:]+)/ unless defined $host;

# Textspalten und die daraus erzeugten HTML-Spalten je Tabelle
my %tables = (
    calcms_series => { content => 'html_content', topic => undef },
    calcms_events => { content => 'html_content', topic => 'html_topic' },
);

my $failed = 0;
$failed += convert_table($_, $tables{$_}) for reverse sort keys %tables;    # Sendereihen zuerst: Vorlagen der Sendungen
print "\nNichts gespeichert. Speichern mit --write.\n" unless $write;
exit($failed ? 1 : 0);

sub convert_table {
    my ($table, $fields) = @_;
    my @text    = sort keys %$fields;
    my @columns = (@text, 'content_format', grep { defined } map { $fields->{$_} } @text);
    my $columns = join ', ', @columns;

    my %count = map { $_ => 0 } qw(all text format html invisible conflict);
    my %left;
    my $ids = db::get(db::connect($config), "select id from $table order by id");
    for my $id (map { $_->{id} } @$ids) {
        my ($old) = @{ db::get(db::connect($config), "select $columns from $table where id = ?", [$id]) } or next;
        $count{all}++;
        my $new = convert_entry($old, $fields);

        for my $field (@text) {
            push @{ $left{$_} }, "$id ($field)" for creole_markdown::leftovers($new->{$field});
        }
        my @changed = grep { comparable($new->{$_}) ne comparable($old->{$_}) } @columns or next;
        my %changed = map { $_ => 1 } @changed;
        my $kind    = (grep { $changed{$_} } @text) ? 'text' : $changed{content_format} ? 'format' : 'html';
        $count{$kind}++;
        if ($diff && $kind eq 'text') {
            my $shown = 0;
            $shown += print_diff("$table $id $_", $old->{$_}, $new->{$_}) for grep { $changed{$_} } @text;
            $count{invisible}++ unless $shown;
        }
        next unless $write;

        # nur, wenn der Eintrag seit dem Lesen nicht bearbeitet wurde
        my $saved = db::put(db::connect($config),
            "update $table set " . join(', ', map { "$_ = ?" } @changed) . ', modified_at = modified_at where id = ? and '
                . join(' and ', map { "binary $_ <=> binary ?" } @text),
            [ (map { $new->{$_} } @changed), $id, map { $old->{$_} } @text ]
        );
        unless ($saved) {
            $count{conflict}++;
            print "$table $id: nicht gespeichert, wurde gleichzeitig bearbeitet - Skript noch einmal starten\n";
        }
    }

    print "\n$table: $count{all} Eintraege\n",
        "  Text ", ($write ? 'umgewandelt' : 'umzuwandeln'), ":        $count{text}\n",
        ($count{invisible} ? "    davon nur Leerzeichen und Leerzeilen (im Diff nicht gezeigt): $count{invisible}\n" : ''),
        "  nur content_format gesetzt:  $count{format}\n",
        "  nur HTML neu erzeugt:        $count{html}\n";
    print "  bitte von Hand pruefen - $_: ", join(', ', @{ $left{$_} }), "\n" for sort keys %left;
    return $count{conflict};
}

sub convert_entry {
    my ($old, $fields) = @_;
    my $new = {%$old, content_format => 'markdown'};
    for my $field (keys %$fields) {
        $new->{$field} = creole_markdown::convert($old->{$field},
            creole    => ($old->{content_format} // '') ne 'markdown',
            media_url => $config->{locations}->{local_media_url},
            host      => $host,
        );
        my $html = $fields->{$field} or next;
        $new->{$html} = markup::markdown_to_html($new->{$field}) if ($new->{$field} // '') =~ /\S/;
    }
    return $new;
}

# aeltere Eintraege: Text::Markdown verschluesselte Mailadressen jedes Mal zufaellig anders (&#x..;): zum Vergleichen aufloesen
sub comparable {
    my ($value) = @_;
    return "\0" unless defined $value;
    $value =~ s/&#(?:x([0-9a-f]+)|(\d+));/chr(defined $1 ? hex $1 : $2)/gie;
    return $value;
}

# nur unterschiedliche Zeilen: - vorher, + nachher. Gibt zurueck, ob es welche gibt; Leerzeilen, Leerzeichen am
# Zeilenende und unsichtbare Zeichen zaehlen nicht.
sub print_diff {
    my ($label, @versions) = @_;
    my ($old, $new) = map { [ grep { /\S/ } split /\r\n?|\n/, $_ // '' ] } @versions;
    my %old = map { visible($_) => 1 } @$old;
    my %new = map { visible($_) => 1 } @$new;
    my @lines = (
        (map { "  - $_\n" } grep { !$new{ visible($_) } } @$old),
        (map { "  + $_\n" } grep { !$old{ visible($_) } } @$new),
    );
    print "\n$label\n", @lines if @lines;
    return scalar @lines;
}

# Zeile so, wie man sie sieht
sub visible {
    my ($line) = @_;
    $line =~ tr/\xA0/ /;
    $line =~ s/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\x{200b}\x{feff}]//g;
    $line =~ s/\s+$//;
    return $line;
}
