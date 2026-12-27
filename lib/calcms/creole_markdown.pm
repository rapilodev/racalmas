package creole_markdown;

# Umwandlung der Texte von Sendereihen und Sendungen (content, topic) nach Markdown.
#
# Verarbeitet Creole und bereits umgewandelte Texte mit Resten davon (Wiki-Bilder, \\, leere Ueberschriften, HTML,
# falsch kodierte Zeichen, Fehler frueherer Umwandlungen). Mehrfach anwendbar: ein umgewandelter Text bleibt beim
# naechsten Mal unveraendert, richtiges Markdown ebenso.
#
# Wird fuer die Umstellung gebraucht (tools/convert-to-markdown.pl, alte Eintraege im Editor, beim Speichern und im
# Kalender-Export). Erst entfernen, wenn die Datenbanken ALLER Installationen umgewandelt sind.

use strict;
use warnings;
no warnings 'redefine';
use utf8;

use Encode();
use HTML::Entities();

our @EXPORT_OK = qw(convert convert_entry leftovers);

# Platzhalter: Zeichen, die in Texten nicht vorkommen duerfen (Unicode-Nichtzeichen)
my ($OPEN, $CLOSE, $BREAK) = ("\x{FDD0}", "\x{FDD1}", "\x{FDD2}");
my $TOKEN = qr/$OPEN\d+$CLOSE/;

my $TLD    = qr/(?:com|de|org|net|info|tv|fm|eu|at|ch|berlin|ca|uk|fr|it|si|cc|me|be|nl|pt|es|pl|us|zone)/;
my $DOMAIN = qr/[\w-]+(?:\.[\w-]+)*\.$TLD(?![\w-])/;
my $MONTH  = qr/(?:januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember|january|february|march|may|june|july|october|december)\b/i;

# Trennzeile einer Markdown-Tabelle: |---|:---:|
my $DELIMITER_ROW = qr/[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)+\|?[ \t]*(?=\n|\z)|[ \t]*\|[ \t]*:?-+:?[ \t]*\|[ \t]*(?=\n|\z)/;

# Listeneintrag oder Ueberschrift, auch in fehlerhafter Schreibweise (*Text, #Text, #. Text)
my $LIST_LINE = qr/^[ \t]*(?:[*+](?!\*)|-(?!-)|#+\.?|\d+\\?\.(?=\s))/;

# Text nach Markdown umwandeln. Optionen:
#   creole    => 1            Text ist als Creole gespeichert (content_format ist nicht markdown)
#   media_url => '/media/'    Adresse der Bilder, auch statt der alten /agenda_files/media/
#   host      => 'domain.de'  eigene Domain: http://domain.de/agenda_files/media/ wird ebenfalls ersetzt
sub convert {
    my ($text, %options) = @_;
    return $text unless defined $text && $text =~ /\S/;

    # Parameter kommen als UTF-8-Bytes oder als Zeichen, zurueck geht dieselbe Form
    my $bytes = !utf8::is_utf8($text) && utf8::decode($text) && utf8::is_utf8($text);
    my $crlf  = $text =~ s/\r\n?/\n/g;
    $text =~ s/[$OPEN$CLOSE$BREAK]//g;

    # wiederholen, bis sich nichts mehr aendert: erst dann ist der naechste Lauf sicher ohne Wirkung
    my $result = _pass($text, %options);
    for (1 .. 5) {
        my $next = _pass($result, %options, creole => 0);
        last if $next eq $result;
        $result = $next;
    }
    $result =~ s/\n/\r\n/g if $crlf;
    # reiner ASCII-Text kann durch Entities (&auml;) Umlaute bekommen: als Zeichen kennzeichnen, sonst speichert DBD::mysql Latin-1
    if ($bytes) { utf8::encode($result) } else { utf8::upgrade($result) }
    return $result;
}

# Vor dem Speichern: Texte eines Eintrags (content, topic) umwandeln, wenn $format nicht schon markdown ist
sub convert_entry {
    my ($entry, $format, %options) = @_;
    for my $field ('content', 'topic') {
        next if ($format // '') eq 'markdown' || !defined $entry->{$field};
        $entry->{$field} = convert($entry->{$field}, %options, creole => 1);
    }
    $entry->{content_format} = 'markdown';
    return $entry;
}

# Creole-Reste, die nicht automatisch umgewandelt werden, zum Nachsehen von Hand: Liste von Bezeichnungen
sub leftovers {
    my ($text) = @_;
    return () unless defined $text;
    $text =~ s/\r\n?/\n/g;
    $text =~ s/<(pre|table)\b.*?<\/\1>//gsi;
    $text =~ s/`[^`\n]+`//g;
    $text =~ s/<?https?:\/\/[^\s<>]+//g;
    my @found;
    push @found, 'Link [[ ]]'         if $text =~ /\[\[/ && $text !~ /\[\[[^\[\]]*\]/;
    push @found, 'Bild {{ }}'         if $text =~ /\{\{/;
    push @found, 'Ueberschrift ='     if $text =~ /^[ \t]*={1,6}[ \t]+\S/m;
    push @found, 'Tabelle |'          if $text =~ /^[ \t]*\|.*\|[ \t]*$/m && $text !~ /^$DELIMITER_ROW/m;
    push @found, 'Zeilenumbruch \\\\' if $text =~ /\\\\/;
    push @found, 'kursiv //'          if $text =~ /(?<![:\w\/])\/\/[^\s\/][^\n]*?[^\s:\/]\/\/(?![\w\/])/;
    return @found;
}

sub _pass {
    my ($text, %options) = @_;
    my $before = $text;
    my @saved;
    my $keep = sub { push @saved, $_[0]; return $OPEN . $#saved . $CLOSE };

    # unveraendert lassen: Tabellen und vorformatierter Text
    $text =~ s/^(```.*?^```[ \t]*)$/$keep->($1)/gmse;
    $text =~ s/(<(table|pre|script|style|iframe|object)\b.*?<\/\2>)/$keep->($1)/gsie;

    $text = _characters($text);
    $text = _media_urls($text, %options);
    $text = _tables($text, $keep, %options);
    $text = _list_lines($text, $keep);
    $text = _links($text, $keep, \@saved, %options);
    $text = _html($text, $keep);
    $text = _inline($text, $keep, %options);
    $text = _breaks($text);
    $text = _blocks($text, %options);

    1 while $text =~ s/$OPEN(\d+)$CLOSE/$saved[$1]/g;
    return $before if $text eq $before;

    # Leerzeilen nur in Texten aufraeumen, die sich ohnehin aendern
    $text =~ s/\n[ \t]*\n(?:[ \t]*\n)+/\n\n/g;
    $text =~ s/\A(?:[ \t]*\n)+//;
    $text =~ s/\s+\z//;
    return $text;
}

# --- Zeichen ---------------------------------------------------------------------------------------------------------

sub _characters {
    my ($s) = @_;

    # HTML-Entities als Zeichen; &lt; &gt; bleiben, &amp; nur, wenn dadurch keine neue Entity entsteht
    $s =~ s/&(?!amp;|lt;|gt;)(#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);/_entity($1)/gie;
    $s =~ s/&amp;(?!#?\w+;)/&/g;

    # doppelt kodiertes UTF-8: Ã¼ statt ue-Umlaut, â€” statt Gedankenstrich
    for (1 .. 3) {
        last unless $s =~ s/([\xC2\xC3][^\x00-\x7f]|\xE2[^\x00-\x7f]{2})/_mojibake($1)/ge;
    }

    # Windows-1252 als Latin-1 gelesen: Anfuehrungszeichen, Gedankenstrich usw. als Steuerzeichen
    $s =~ s/([\x80-\x9f])/_cp1252($1)/ge;
    $s =~ tr/\xA0/ /;
    $s = _line_separators($s);
    $s =~ s/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\x{200b}\x{feff}]//g;
    return $s;
}

# Unicode-Zeilentrenner (aus Textverarbeitungen): in Listen und Ueberschriften ein Leerzeichen, sonst ein Umbruch
sub _line_separators {
    my ($s) = @_;
    my $separator = qr/[\x{2028}\x{2029}]/;
    return $s unless $s =~ $separator;
    $s =~ s/[ \t]*$separator+[ \t]*$//gm;
    $s =~ s/[ \t]*$separator[ \t]*(?=(?:[*+-]|\#{1,6}|\d+\.)[ \t])/\n/g;
    $s =~ s/^([^\n]*$separator[^\n]*)$/my $line = $1; $line =~ s![ \t]*$separator+[ \t]*! !g if $line =~ $LIST_LINE; $line/gme;
    $s =~ s/$separator/\n/g;
    return $s;
}

sub _entity {
    my ($name) = @_;
    my $char = HTML::Entities::decode_entities("&$name;");
    return $char =~ /\A[<>&]\z/ ? { '<' => '&lt;', '>' => '&gt;', '&' => '&amp;' }->{$char} : $char eq "\xAD" ? '' : $char;
}

# Zeichenfolge umwandeln, wenn sie als Windows-1252 geschrieben gueltiges UTF-8 ergibt, sonst unveraendert
sub _mojibake {
    my ($part) = @_;
    my $octets = join '', map { ord $_ < 256 ? chr ord $_ : Encode::encode('cp1252', $_) } split //, $part;
    return utf8::decode($octets) && length $octets == 1 ? $octets : $part;
}

sub _cp1252 {
    my $char = Encode::decode('cp1252', $_[0]);
    return $char =~ /[\x80-\x9f\x{fffd}]/ ? '' : $char;
}

# Creole-Tabellen (|=Kopf|Zelle|) als Markdown-Tabellen; Tabellen mit Trennzeile (|---|---|) sind schon Markdown
sub _tables {
    my ($s, $keep, %options) = @_;
    return $s unless $s =~ /\|/;
    $s =~ s/((?:^[ \t]*[^\n]*\|[^\n]*\n)$DELIMITER_ROW(?:\n[^\n]*\|[^\n]*)*)/$keep->($1)/gme;
    $s =~ s/(^[ \t]*\|[^\n]*\|[ \t]*(?:\n[ \t]*\|[^\n]*\|[^\n]*)*(?:\n|\z))/
        my $rows = $1;
        # eine einzelne Zeile mit | ist nur in Creole sicher eine Tabelle
        $options{creole} || $rows =~ m!\n[ \t]*\S! ? "\n" . $keep->(_table($rows)) . "\n\n" : $rows/gmex;
    return $s;
}

sub _table {
    my ($text) = @_;
    my (@rows, $header);
    for my $row (grep { /\S/ } split /\n/, $text) {
        $row =~ s/^[ \t]*\||\|[ \t]*$//g;
        $row =~ s/(\[\[[^\]\n]*)\|([^\]\n]*\]\])/$1\x1f$2/g;     # | im Link trennt keine Zellen
        my @cells = split /\|/, $row, -1;
        $header = 1 if !@rows && grep { /^=/ } @cells;
        for my $cell (@cells) {
            $cell =~ s/^=//;
            $cell =~ tr/\x1f/|/;
            $cell = _trim($cell);
            $cell = convert($cell) if $cell ne '';
            $cell =~ s/\s*\n\s*/ /g;
            $cell =~ s/\|/\\|/g;
        }
        push @rows, \@cells;
    }
    my $columns = 0;
    for (@rows) { $columns = @$_ if @$_ > $columns }
    # Markdown verlangt eine Kopfzeile
    unshift @rows, [] unless $header;
    my @lines = map { my $row = $_; '| ' . join(' | ', map { $row->[$_] // '' } 0 .. $columns - 1) . ' |' } @rows;
    splice @lines, 1, 0, '|' . ' --- |' x $columns;
    return join "\n", @lines;
}

# Listeneintraege bleiben einzeilig: "1. Band -\\//Titel", "1. Titel -//\\Band" und "1. Band - \\Titel - \\Label" (missglueckte Auszeichnung)
sub _list_lines {
    my ($s, $keep) = @_;

    # fruehere Fassungen haben solche Eintraege umbrochen: wieder zusammensetzen
    $s =~ s/^([ \t]*\d{1,3}\.)[ \t]*\n[ \t]*(?=\S)(?!$LIST_LINE|>)/$1 /gm;
    1 while $s =~ s/^([ \t]*\d{1,3}\.[ \t][^\n]*[ \t]-)[ ]{2,}\n(?:\/\/(?![^\n]*(?<!:)\/\/))?(?=\S)(?!$LIST_LINE|>)/$1 /gm;

    $s =~ s/^([ \t]*(?:\d{1,3}\.|[*-])[ \t][^\n]*?\S)[ \t]*-[ \t]*(?:\/\/|\*\*|__)[ ]{2,}\n(?=\S)(?!$LIST_LINE|>)/$1 - /gm;

    return $s unless $s =~ /\\\\/;
    return join "\n", map {
        my $line = $_;
        if ($line =~ $LIST_LINE) {
            # Auszeichnung vor dem Umbruch: ohne Ende auf der Zeile entfaellt sie, sonst beginnt sie nach dem Umbruch
            $line =~ s/(?<=\S)[ \t]*-[ \t]*(\/\/|\*\*|__)[ \t]*\\{2,}[ \t]*(?=\S)([^\n]*)/
                my ($mark, $rest) = ($1, $2);
                ' - ' . ($rest =~ m!(?<\!:)\Q$mark\E! ? $mark : '') . $rest/e;
            $line =~ s/(?<=\s)(\/\/|\*\*|__)[ \t]*(\\{2,})[ \t]*(?=\S[^\n]*(?<!:)\1)/$2$1/;
            $line =~ s/-[ \t]*\\{2,}[ \t]*(?:\/\/(?![^\n]*(?<!:)\/\/))?(?=\S)/- /g;
            # vor einem Trennstrich gehoert \\ zum Titel
            $line =~ s/(?<=\S)(\\{2,})(?=[ \t]+[–-][ \t])/$keep->($1)/ge;
        }
        $line;
    } split /\n/, $s, -1;
}

# --- Links und Bilder ------------------------------------------------------------------------------------------------

sub _media_base {
    my ($url) = @_;
    $url = '/media/' unless defined $url && $url ne '';
    $url =~ s/\/*$/\//;
    return $url;
}

# fruehere Adresse der Bilder: /agenda_files/media/, auch hinter der eigenen Domain; Adressen fremder Domains bleiben
sub _media_urls {
    my ($s, %options) = @_;
    my $media = _media_base($options{media_url});
    my $host  = defined $options{host} && $options{host} ne '' ? qr/(?:https?:\/\/(?:www\.)?\Q$options{host}\E)?/i : qr//;
    $s =~ s/(?<![\w.:\/-])($host)\/agenda_files\/media\/+(?=(?:images|thumbs|icons)\/)/$1$media/g;
    return $s;
}

# Adresse fuer Markdown: ohne Leerzeichen und Klammern, mit Protokoll
sub _url {
    my ($url) = @_;
    $url =~ s/^\s+|\s+$//g;
    $url =~ s/\|+$//;
    $url =~ s/%3Cbr\/?$//i;
    $url =~ s/^(https?:\/\/)(?:https?:?\/\/)+/$1/i;
    $url =~ s/^(?=\/\/$DOMAIN)/https:/;
    $url = "http://$url" if $url =~ /^(?:www\.|$DOMAIN(?:\/|$))/i && $url !~ /^[\w-]+:/;
    $url =~ s/\s+/%20/g;
    $url =~ s/\(/%28/g if ($url =~ tr/(//) != ($url =~ tr/)//);
    $url =~ s/\)/%29/g if ($url =~ tr/(//) != ($url =~ tr/)//);
    return $url;
}

sub _is_url { return $_[0] =~ /^\s*(?:https?:\/\/|ftp:\/\/|mailto:|www\.|\/|#|$DOMAIN(?:\/|\s*$))/i }

sub _links {
    my ($s, $keep, $saved, %options) = @_;

    my $link = sub {
        my ($text, $url) = @_;
        $url = _url($url);
        $text =~ s/^\s+|\s+$//g;
        $text =~ s/\|+$//;
        $text =~ s/\s*\n\s*/ /g;
        $text = $url if $text eq '';
        return $keep->("<$url>") if $text eq $url && $url =~ /^(?:https?|ftp):/;
        return $keep->("[$text]($url)");
    };
    my $image = sub {
        my ($url, $title) = @_;
        $title = '' unless defined $title;
        $title =~ s/^\s+|\s+$//g;
        $title =~ s/[\[\]]//g;
        my $media = _media_base($options{media_url});
        # {{thumbs/datei|Titel}}: Vorschaubild mit Link auf das grosse Bild
        return $link->($keep->("![$title](${media}thumbs/$1)"), "${media}images/$1") if $url =~ /^\s*thumbs\/+(\S+?)\s*$/;
        return $keep->("![$title](" . _url($url) . ')');
    };

    # Fehler der frueheren Umwandlung: // in Adressen wurde zu _ (Kursiv-Regel), der Rest steht am Zeilenende
    if ($s =~ s/\b(https?)[:.]_+(?=[\w-]+\.)/$1:\/\//g) {
        $s =~ s/(\]\(https?:\/\/[^\s()]*?\.[a-z]{2,6})_\)/$1\/)/g;
        $s =~ s/^_(?![_\s])([^\n]*?)(?<=[^\s:])\/\/[ \t]*$/_$1_/gm;
    }
    # Tippfehler in Adressen
    $s =~ s/\bh[ \t]*\n?ttp\/\/:?[ \t]*(?=www\.)/http:\/\//g;
    $s =~ s/\b(https?:\/\/)[ \t]+(?=www\.)/$1/g;
    $s =~ s/<ttp:\/\//<http:\/\//g;
    $s =~ s/(<https?:\/\/[^\s<>]+)\n([^\s<>]+>)/$1$2/g;
    $s =~ s/\b(https?:\/\/)(?:https?:\/\/)+/$1/g;

    # Code bleibt, wie er ist
    $s =~ s/(?<![\w`\\])(`[^`\n]+`)(?![\w`])/$keep->($1)/ge;

    # HTML-Links und -Bilder
    $s =~ s/<img\b([^>]*)>/_html_image($1, $image, $keep)/gsie;
    $s =~ s/<\/?a(?=[\s>])[^<>]*?\bhref\s*=\s*(["'])([^"'<>]*)\1[^<>]*>((?:(?!<a(?=[\s>])).)*?)<\/a\s*>/_html_link($3, $2, $link)/gsie;
    # nicht geschlossen: Adresse behalten
    $s =~ s/<\/?a(?=[\s>])[^<>]*?\bhref\s*=\s*(["'])([^"'<>]*)\1[^<>]*(?:>|(?=<\/a))/$link->('', $2) . ' '/gsie;
    $s =~ s/<\/?a(?=[\s>])[^>]*>//gi;

    # Bilder, auch in halb umgewandelten Links: [{{Bild|Titel}}](Adresse), [{{Bild|{{thumbs/..|Titel}}](Adresse)
    $s =~ s/\{\{(?!\{)([^{}\n|]*)\|\{\{(?!\{)[^{}\n|]*\|/{{$1|/g;
    $s =~ s/\{\{(thumbs\/[^{}\n|]+)\|([^{}\n]*)\}?[ \t]*$/{{$1|$2}}/gm;
    $s =~ s/\{\{(?!\{)([^{}\n|]*)(?:\|([^{}\n]*))?\}\}/$image->($1, $2)/ge;

    # Wiki-Links: [[Adresse|Text]]; in halb umgewandelten Links fehlt die zweite Klammer
    $s =~ s/\[\[\s*([^\n|]+?)\s*\|\s*([^\n]*?)\s*\]\](?!\()/$link->($2, $1)/ge;
    $s =~ s/\[\[\s*((?:https?:\/\/|www\.|\/|mailto:)[^\n|]+?)\s*\]\](?!\()/$link->('', $1)/ge;
    $s =~ s/\[\[\s*([^\s|\[\]]+)\s*\]\](?!\()/_wiki_target($1, $link, $keep)/ge;
    $s =~ s/\[\[\s*(https?:\/\/[^\s|\]]+)\s*\|\s*[^\s\]]*\](?:\([^\s()]*\))?/$link->('', $1)/ge;

    $s =~ s/(?<![\[\]])\[\s*(https?:\/\/[^\s|\[\]]+)\s*\|\s*([^\[\]\n]*?)\s*\]\]/$link->($2, $1)/ge;

    # Zeilenumbruch im Linktext oder in der Adresse
    $s =~ s/\[([^\[\]\n]*)\n(?!\s*\n)([^\[\]\n]*)\]\(/[$1 $2](/g;
    $s =~ s/(\]\([^()\s]+)\s*\n\s*\)/$1)/g;

    # Markdown-Links: Leerzeichen, fehlendes Protokoll, vertauschte Angaben [Adresse](Text)
    $s =~ s{(?<!\\)(!?)\[((?:[^\[\]\n]|\[[^\[\]\n]*\])*)\]\(([^()\n]*(?:\([^()\n]*\)[^()\n]*)*)\)}{
        my ($bang, $text, $url, $all) = ($1, $2, $3, $&);
        my $title = $url =~ s/(?<=\S)\s+("[^"]*")\s*$// ? " $1" : '';
        $url =~ s/^\s*<(.*)>\s*$/$1/;
        if ($text =~ m!^\s*(?:https?://|www\.)\S+\s*$! && !_is_url($url) && $url =~ /\w/) { ($text, $url) = ($url, $text) }
        $bang || $title ? $keep->("$bang\[$text](" . _url($url) . "$title)")
            : $url =~ /\S/ && (_is_url($url) || $url !~ /\s\w/) ? $link->($text, $url) : $all;
    }gex;

    # Autolinks und Adressen im Text unveraendert lassen; //domain.de am Zeilenanfang ohne Protokoll ergaenzen
    $s =~ s/(<(?:(?:https?|ftp):\/\/|mailto:)[^\s<>]+>)/$keep->($1)/gie;
    $s =~ s/(<[\w.+-]+\@[\w-]+(?:\.[\w-]+)+>)/$keep->($1)/ge;
    $s =~ s/((?:https?|ftp):\/\/[^\s<>"$OPEN$CLOSE]+)/$keep->($1)/gie;
    $s =~ s/^([ \t]*(?:\*[ \t]*)?)\/\/((?:[\w-]+\.)+[a-z]{2,}(?:\/[^\s<>]*)?)(?=[ \t]*$)/$1 . $keep->("<https:\/\/$2>")/gime;
    $s =~ s/(?<![\w@.\/])(www\.[^\s<>"$OPEN$CLOSE]+)/$keep->($1)/gie;
    return $s;
}

# [[mail@domain.de]] und [[domain.de/seite]], alles andere bleibt
sub _wiki_target {
    my ($target, $link, $keep) = @_;
    return $keep->("<$target>") if $target =~ /^[\w.+-]+\@[\w-]+(?:\.[\w-]+)+$/;
    return $link->($target, $target =~ /^\/\// ? "https:$target" : "http://$target")
        if $target =~ /^(?:\/\/)?(?:[\w-]+\.)+[a-z]{2,}(?:\/|$)/i;
    return "[[$target]]";
}

sub _html_link {
    my ($text, $url, $link) = @_;
    $text =~ s/<br\s*\/?>/ /gi;
    $text =~ s/<\/?p\b[^>]*>/ /gi;
    $text =~ s/<\/?(?!b\b|i\b|strong\b|em\b)[a-z][^>]*>//gi;
    $text =~ s/<(b|strong)\b[^>]*>\s*(.*?)\s*<\/\1>/**$2**/gsi;
    $text =~ s/<(i|em)\b[^>]*>\s*(.*?)\s*<\/\1>/_$2_/gsi;
    $text =~ s/<[^>]*>//g;
    return '' if $text !~ /\S/;
    return $link->($text, $url);
}

# Bilder mit Breite oder Hoehe bleiben HTML: Markdown kennt keine Bildgroesse
sub _html_image {
    my ($attributes, $image, $keep) = @_;
    my ($url)   = $attributes =~ /\bsrc\s*=\s*"([^"]+)"/i;
    ($url)      = $attributes =~ /\bsrc\s*=\s*'?([^"'\s>]+)/i unless defined $url;
    return '' unless defined $url && $url =~ /\S/;
    my ($title) = $attributes =~ /\b(?:alt|title)\s*=\s*"([^"]+)"/i;
    return $image->($url, $title) unless $attributes =~ /\b(?:width|height)\s*=/i;
    $attributes =~ s/\s+/ /g;
    $attributes =~ s/(=")[ ]+|[ ]+(?="(?:\s|$))/$1 \/\/ ''/ge;
    return $keep->("<img$attributes>");
}

# --- HTML ------------------------------------------------------------------------------------------------------------

# fett bzw. kursiv um jeden Absatz einzeln, Leerzeichen nach aussen
sub _wrap {
    my ($mark, $text) = @_;
    return join '', map {
        /^(\s*)(.*?)(\s*)$/s && $2 ne '' && !/^$BREAK/ ? "$1$mark$2$mark$3" : $_
    } split /((?:[ \t]*$BREAK\s*)+|\n[ \t]*\n\s*)/, $text;
}

sub _html {
    my ($s, $keep) = @_;
    return $s unless $s =~ /</;
    $s =~ s/<!--.*?-->//gs;
    $s =~ s/[ \t]*<\/?br\s*\/?>[ \t]*/$BREAK/gi;
    $s =~ s/[ \t]*<\/?p(?:\s[^>]*)?>[ \t]*/\n\n/gi;
    $s =~ s/<(b|strong)(?:\s[^>]*)?>(.*?)<\/\1>/_wrap('**', $2)/gsie;
    $s =~ s/<(i|em)(?:\s[^>]*)?>(.*?)<\/\1>/_wrap('_', $2)/gsie;
    $s =~ s/<\/?(?:dl|dt|dd)(?:\s[^>]*)?>/\n/gi;
    $s =~ s/<\/?(?:b|strong|i|em|html|head|body|font|center|o:p|img)(?:\s[^>]*)?>//gi;

    # <Wort> ist kein HTML und waere im Browser unsichtbar
    my $tag = qr/(?:u|s|sub|sup|small|big|del|ins|span|div|h[1-6]|ul|ol|li|blockquote|code|tt|hr|audio|video|source|cite|q|kbd|mark|abbr)/i;
    $s =~ s/<(\/?(?!$tag\b)(?!https?:)[a-z][^<>\n]*|\/)>/&lt;$1&gt;/gi;
    return $s;
}

# --- Auszeichnungen im Text ------------------------------------------------------------------------------------------

sub _inline {
    my ($s, $keep, %options) = @_;

    # {{{ ... }}}: mehrzeilig vorformatiert, als eigener Absatz Zitat, im Satz Code
    $s =~ s/^\{\{\{[ \t]*\n(.*?)\n\}\}\}[ \t]*$/"\n" . $keep->('<pre>' . _escape_html($1) . '<\/pre>') . "\n"/gmse;
    $s =~ s/\{\{\{([^\n]*?)\}\}\}(?=[ \t]*\S)/$keep->("`$1`")/ge;
    $s =~ s/[ \t]*\{\{\{\s*(.*?)\s*\}\}\}[ \t]*/_quote($1)/gse;

    # einzelne ` als Apostroph (I`m) wuerden zu Code
    $s =~ s/(?<=\w)`/'/g;
    $s =~ s/(?<![`\\])`(?!`)/\\`/g;

    if ($options{creole}) {
        $s =~ s/~([*#=|{}\[\]\\])/\\$1/g;
        $s =~ s/(?<!_)__(?=[^\s_])([^\n]+?)(?<=[^\s_])__(?!_)/<u>$1<\/u>/g;
    }

    # ganze Zeile kursiv, auch mit Leerzeichen innen
    $s =~ s/^((?:[ \t]*$BREAK)*[ \t]*)\/\/[ \t]*((?:(?!\/\/)[^\n$BREAK])*[^\s\/])[ \t]*\/\/(?=[ \t]*(?:$BREAK|$))/$1_$2_/gm;

    # //kursiv//
    $s =~ s{(?<![:\w/])//(?=[^\s/])([^\n]*?[^\s:/])//(?![\w/])}{
        my $text = $1;
        $text =~ /^(?:[\w-]+\.)+[a-z]{2,}\// ? "//$text//" : "_${text}_";
    }gex;

    # ** fett ** ohne Leerzeichen innen (nur eindeutige Zeilen mit einem Paar)
    $s =~ s/((?:^|$BREAK)[^*\n$BREAK]*?)\*\*([ \t]*)([^*\n$BREAK]*[^*\s$BREAK])([ \t]*)\*\*(?=[^*\n$BREAK]*(?:$BREAK|$))/
        my ($before, $left, $bold, $right) = ($1, $2, $3, $4);
        ($before =~ m!\S! ? "$before$left" : $before) . '**' . _trim($bold) . "**$right"/gmex;
    return $s;
}

sub _trim { my ($s) = @_; $s =~ s/^\s+|\s+$//g; return $s }

sub _escape_html { my ($s) = @_; $s =~ s/&/&amp;/g; $s =~ s/</&lt;/g; $s =~ s/>/&gt;/g; return $s }

sub _quote {
    my ($text) = @_;
    $text =~ s/^-[ \t]+/– /gm;
    $text =~ s/^/> /gm;
    $text =~ s/^>[ \t]+$/>/gm;
    return "\n\n$text\n\n";
}

# Zeilenumbrueche: \\ und <br> werden zwei Leerzeichen am Zeilenende, mehrere hintereinander ein Absatz
sub _breaks {
    my ($s) = @_;
    $s =~ s/[ \t]*\\{2,}[ \t]*/$BREAK/g;
    $s =~ s/[ \t]+$BREAK/$BREAK/g;
    $s =~ s/^$BREAK+$//gm;                                    # allein in der Zeile: Leerzeile
    $s =~ s/$BREAK\n[ \t]*/$BREAK/g;
    $s =~ s/$BREAK{2,}/\n\n/g;
    $s =~ s/(?<=[^\n])\n$BREAK/$BREAK/g;                      # am Zeilenanfang: Umbruch nach der vorigen Zeile
    $s =~ s/(\A|\n)$BREAK/$1/g;
    # vor Absatz, Liste, Ueberschrift und Trennlinie ueberfluessig
    $s =~ s/$BREAK(?=[ \t]*(?:\z|\n|[*+-][ \t]|\*(?!\*)[^\s*][^*\n]*$|#|\d+\.[ \t]|>[ \t]|-{4}))/\n/gm;
    $s =~ s/$BREAK/  \n/g;
    return $s;
}

# --- Zeilen und Bloecke ----------------------------------------------------------------------------------------------

sub _blocks {
    my ($text, %options) = @_;
    my $creole = $options{creole};
    my @lines = split /\n/, $text, -1;

    # leere Ueberschriften, dann Listen mit #, erst danach neue Ueberschriften (= Titel darf keine Liste werden)
    s/^[ \t]*(?:#{1,6}|\*)[ \t]*$// for @lines;
    _number_hash_lines(\@lines, $creole);
    for (@lines) {
        s/^[ \t]*(={2,6})[ \t]*([^=\s>].*?)[ \t]*=*[ \t]*$/'#' x length($1) . " $2"/e;
        s/^[ \t]*=[ \t]+([^=\s].*?)[ \t]*=*[ \t]*$/# $1/ if $creole || /[ \t]=[ \t]*$/;
        # ### == Titel: Rest einer Ueberschrift vierter bis sechster Ordnung
        s/^(#{1,6})[ \t]+(=+)[ \t]+(\S.*)$/'#' x _min(6, length("$1$2")) . " $3"/e;
        s/^#{7,}[ \t]*$/----/;
        s/^(#{2,6})([^#\s].*)$/$1 $2/;
    }
    _fix_bullets(\@lines);
    _fix_numbers(\@lines);
    return _separate_blocks(\@lines);
}

sub _min { return $_[0] < $_[1] ? $_[0] : $_[1] }

# Nummerierte Listen: # Eintrag, #. Eintrag und #Eintrag werden 1. Eintrag
sub _number_hash_lines {
    my ($lines, $creole) = @_;
    my $i = 0;
    while ($i < @$lines) {
        if ($lines->[$i] !~ /^(?:#(?!#)|\d+\.[ \t])/) { $i++; next }
        my $end = $i;
        $end++ while $end + 1 < @$lines && $lines->[$end + 1] =~ /^(?:#(?!#)|\d+\.[ \t])/;
        my @hash   = grep { $lines->[$_] =~ /^#/ } $i .. $end;
        my $number = @hash < $end - $i + 1;
        my $spaced = !grep { $lines->[$_] !~ /^#[ \t]/ } @hash;
        for my $n (@hash) {
            my $list = $lines->[$n] =~ /^#\.[ \t]*\S/ ? 1
                # Mischung aus # und 1.: ein erstes "# Titel" davor ist die Ueberschrift
                : $number ? !($spaced && $n == $i)
                # nur #-Zeilen: in Markdown sind zwei auch als Titel und Untertitel moeglich
                : @hash >= ($creole ? 2 : 3);
            if ($list) { $lines->[$n] =~ s/^#\.?[ \t]*/1. / }
            else       { $lines->[$n] =~ s/^#(?=[^#\s])/\\#/ }      # #Schlagwort waere eine Ueberschrift
        }
        $i = $end + 1;
    }
}

# Aufzaehlungen: *Eintrag, ** Unterpunkt, Aufzaehlungszeichen im Text
sub _fix_bullets {
    my ($lines) = @_;
    my $in_list = 0;
    for my $i (0 .. $#$lines) {
        my $line = $lines->[$i];
        $in_list = 0 if $line !~ /\S/ && !($i < $#$lines && $lines->[$i + 1] =~ /^\s*[*-][ \t]/);

        # *Text ohne Leerzeichen, wenn es nicht *kursiv* ist (auch ueber mehrere Zeilen)
        if ($line =~ /^[ ]{0,3}\*(?![\s*])/) {
            my $paragraph = $line;
            for my $next ($i + 1 .. $#$lines) {
                last if $lines->[$next] !~ /\S/ || $lines->[$next] =~ /^\s*\*/;
                $paragraph .= "\n$lines->[$next]";
            }
            $line =~ s/^[ ]*\*/* / unless $paragraph =~ /^[ ]*\*.*?[^\s*]\*(?![\w*])/s;
        }
        if ($line =~ /^[ ]{0,3}(\*{2,6})[ \t]+(\S.*)$/ && $line !~ /\S\*\*/) {
            my ($stars, $rest) = (length $1, $2);
            $line = $in_list ? ' ' x (4 * ($stars - 1)) . "* $rest" : "* $rest";
        }
        $line =~ s/^[ \t]*[•·][ \t]+(?:-[ \t]+)?(?=\S)/* / unless $line =~ /[•·].*\s[•·]\s/;

        $in_list = 1 if $line =~ /^\s*\*[ \t]/;
        $lines->[$i] = $line;
    }

    # -Eintrag: nur mehrere Zeilen hintereinander
    my $dash = qr/^-(?![\s\->])\w/;
    my %item = map { $_ => 1 } grep {
        $lines->[$_] =~ $dash && (($_ > 0 && $lines->[$_ - 1] =~ $dash) || ($_ < $#$lines && $lines->[$_ + 1] =~ /$dash|^- /))
    } 0 .. $#$lines;
    $lines->[$_] =~ s/^-/- / for keys %item;
}

# Nummern am Zeilenanfang bleiben Listen: gezaehlt wird automatisch, die erste Nummer gilt (markup::markdown_to_html).
# Eine fruehere Fassung hat sie maskiert (1\.), das wird zurueckgenommen.
# Einzige Ausnahme sind Datumszeilen untereinander ("10. August", "24. Oktober"): gezaehlt wuerde das zweite Datum falsch.
sub _fix_numbers {
    my ($lines) = @_;
    my $number = qr/^[ ]{0,3}(\d+)\.[ \t]/;
    for my $i (0 .. $#$lines) {
        $lines->[$i] =~ s/^([ ]*(?:\*[ \t]+)?\d+)\\\.(?=[ \t])/$1./ or next;
        # zugehoerige Umbrueche am Zeilenende
        $lines->[$i] =~ s/[ ]{2,}$// if $i < $#$lines && $lines->[ $i + 1 ] =~ /^[ ]{0,3}\d+\\?\.[ \t]/;
    }
    my $i = 0;
    while ($i < @$lines) {
        if ($lines->[$i] !~ $number) { $i++; next }
        my $first = $i;
        $i++ while $i < @$lines && $lines->[$i] =~ $number;
        my @run = $first .. $i - 1;
        next if @run < 2 || grep { $lines->[$_] !~ /^[ ]*\d+\.[ \t]+$MONTH/ } @run;
        my @numbers = map { $lines->[$_] =~ $number ? $1 : 0 } @run;
        next unless grep { $numbers[$_] != $numbers[ $_ - 1 ] + 1 } 1 .. $#numbers;
        s/^([ ]*\d+)\./$1\\./, s/[ \t]*$/  / for @$lines[@run];
    }
}

# Leerzeilen, wo Markdown sie braucht (vor Listen, um Ueberschriften und Trennlinien), Einrueckungen ohne Liste entfernen
sub _separate_blocks {
    my ($lines) = @_;
    my @out;
    my $kind  = 'blank';      # Art der letzten Zeile: blank, text, list, quote, other
    my $list  = '';           # Art der laufenden Liste (* oder 1), auch ueber Leerzeilen hinweg
    for my $n (0 .. $#$lines) {
        my $line = $lines->[$n];
        if ($line !~ /\S/) {
            push @out, '';
            $kind = 'blank';
            next;
        }
        # vier Leerzeichen oder Tabulator am Absatzanfang ergaeben einen Codeblock
        $line =~ s/^[ \t]+// if $kind eq 'blank' && !$list && $line =~ /^(?: {4}| {0,3}\t)/;

        if ($line =~ /^#{1,6}[ \t]+\S/ || $line =~ /^[ \t]*(-{2,})[ \t]*$/) {
            $line = '----' if defined $1 && length $1 == 2;
            push @out, '' unless $kind eq 'blank';
            push @out, $line, '';
            ($kind, $list) = ('blank', '');
            next;
        }
        if (my ($indent, $marker) = $line =~ /^([ \t]*)([*+-]|\d+\.)[ \t]+\S/) {
            my $type = $marker =~ /\d/ ? '1' : '*';
            # "am\n15. Tag" im Fliesstext ist keine Liste
            if ($kind eq 'text' && $type eq '1' && $marker ne '1.' && ($lines->[ $n + 1 ] // '') !~ /^[ \t]*\d+\.[ \t]/) {
                push @out, $line;
                next;
            }
            my $top  = $indent !~ /^(?: {2}|\t)/;
            push @out, '' if $kind eq 'text' || ($kind eq 'list' && $top && $list ne $type);
            $list = $type if $top || !$list;
            $kind = 'list';
        } elsif ($line =~ /^>/) {
            $line =~ s/^(>{2,})(?=[ \t]?[^\s>])/join '', map { '\\>' } 1 .. length $1/e if $kind ne 'quote';
            push @out, '' if $kind eq 'text' && $line =~ /^>/;
            $kind = $line =~ /^>/ ? 'quote' : $kind eq 'list' ? 'list' : 'text';
        } elsif ($kind eq 'blank') {
            $list = '' unless $line =~ /^[ \t]{2,}/;
            $kind = 'text';
        }
        push @out, $line;
    }
    return join "\n", @out;
}

#do not delete last line!
1;
