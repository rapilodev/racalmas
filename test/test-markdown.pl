#!/usr/bin/perl

# Prueft die Umwandlung nach Markdown (lib/calcms/creole_markdown.pm) und ihre Anzeige (markup::markdown_to_html):
# perl test/test-markdown.pl

use strict;
use warnings;
use utf8;

use FindBin();
use lib "$FindBin::Bin/../lib/calcms";
use Test::More;

use creole_markdown();
use markup();

binmode $_, ':encoding(UTF-8)' for Test::More->builder->output, Test::More->builder->failure_output;

# [ Name, vorher, nachher ]; jeder Fall auch zweimal hintereinander
my @creole = (
    [ 'Ueberschriften',        "= A\n== B ==\n==== C\nText",       "# A\n\n## B\n\n#### C\n\nText" ],
    [ 'Link',                  '[[http://a.de/x_y|Text]] [[http://b.de]]', '[Text](http://a.de/x_y) <http://b.de>' ],
    [ 'Bild',                  '{{http://a.de/b.jpg|Titel}}',      '![Titel](http://a.de/b.jpg)' ],
    [ 'Bild mit Link',         '[[/media/images/a.jpg|{{/media/thumbs/a.jpg|T}}]]', '[![T](/media/thumbs/a.jpg)](/media/images/a.jpg)' ],
    [ 'Vorschaubild',          '{{thumbs//a.jpg|T}}',              '[![T](/media/thumbs/a.jpg)](/media/images/a.jpg)' ],
    [ 'alte Bildadresse',      '[{{/agenda_files/media/thumbs/a.jpg|T}}](/agenda_files/media/images/a.jpg)', '[![T](/media/thumbs/a.jpg)](/media/images/a.jpg)' ],
    [ 'kursiv und fett',       'a //kursiv// **fett** http://x.de//y//z', 'a _kursiv_ **fett** http://x.de//y//z' ],
    [ 'nummerierte Liste',     "Text\n# a\n# b",                   "Text\n\n1. a\n1. b" ],
    [ 'Liste ohne Leerzeichen', "*a\n*b\n** c",                    "* a\n* b\n    * c" ],
    [ 'Zeilenumbruch',         "a\\\\b\\\\\n\\\\\nc",              "a  \nb\n\nc" ],
    [ 'Trennlinie',            "Text\n----\nText",                 "Text\n\n----\n\nText" ],
    [ 'Zitat',                 "{{{Zitat\n\n- //Name//}}}",        "> Zitat\n>\n> – _Name_" ],
    [ 'vorformatiert',         "{{{\na  < b\n}}}",                 "<pre>a  &lt; b</pre>" ],
    [ 'UTF-8-Bytes',           "voil\xc3\xa0 [[http://a.de|x]]",   "voil\xc3\xa0 [x](http://a.de)" ],
    [ 'Wiki-Links ohne Protokoll', '[[a@b.de]] [[c.pub]] [[//www.d.de/1]]', '<a@b.de> [c.pub](http://c.pub) <https://www.d.de/1>' ],
    [ 'fett mit Leerzeichen',  "** a: +++ ** <br>\n** b ** - c<br>\n**d:** e", "**a: +++**  \n**b**  - c  \n**d:** e" ],
    [ 'kursive Zeile',         '// Text (1989). // <br>',          '_Text (1989)._' ],
    [ '= mehrfach',            "= A\n= B\n= C",                    "# A\n\n# B\n\n# C" ],
    [ 'Tabelle',               "|=K|=L|\n|a|**b**|",                "| K | L |\n| --- | --- |\n| a | **b** |" ],
    [ 'Tabelle ohne Kopf',     "x\n|a|[[http://a.de|b]]|\ny",        "x\n\n|  |  |\n| --- | --- |\n| a | [b](http://a.de) |\n\ny" ],
    [ 'Bildgroesse bleibt',    '<p><img alt="l" width="620" src="/agenda_files/media/images/a_b.jpg "></br>x', "<img alt=\"l\" width=\"620\" src=\"/media/images/a_b.jpg\">  \nx" ],
    [ 'Zahl im Fliesstext',    "am\n15. Tag in Halle",              "am\n15. Tag in Halle" ],
    [ 'CRLF bleibt',           "== A ==\r\nText",                  "## A\r\n\r\nText" ],
);
my @repair = (
    [ 'halb umgewandeltes Bild', '[{{/t/a.jpg|T}}](/i/a.jpg)',     '[![T](/t/a.jpg)](/i/a.jpg)' ],
    [ 'zerstoerte Adressen',   "[a](http://x.de_), [b](http:_y.de/)\n_z [c](http:_w.de/).//", "[a](http://x.de/), [b](http://y.de/)\n_z [c](http://w.de/)._" ],
    [ 'vertauschter Link',     '[ http://a.de/x ]( Download )',    '[Download](http://a.de/x)' ],
    [ 'unterbrochene Liste',   "1. a\n#. b\n#c\n# d",              "1. a\n1. b\n1. c\n1. d" ],
    [ 'leere Ueberschrift',    "a\n\n###\n\nb",                    "a\n\nb" ],
    [ 'Schlagwort',            '#radio ist gut',                   '\#radio ist gut' ],
    [ 'Titel mit \\\\//',        "1. Peter Pichler -\\\\//Suite - Ostinato\n1. fil -\\\\//Am Leben", "1. Peter Pichler - Suite - Ostinato\n1. fil - Am Leben" ],
    [ 'Titel mit //\\\\',        "1. Hummelflug -//\\\\Klaus W\n2. Baby Walk-//\\\\Klaus W\n3. A -//\\\\B//\n4. C -//  \nD", "1. Hummelflug - Klaus W\n2. Baby Walk - Klaus W\n3. A - _B_\n4. C - D" ],
    [ 'Titel mit \\\\',          "1. The Mods - \\\\Garba Dance -\\\\ Sublime", "1. The Mods - Garba Dance - Sublime" ],
    [ 'Zeilentrenner',         "1. \x{2028}Kidkanevil - A\n1. B\x{2028}\n*\x{2028} Facebook: x\n\nA\x{2028}B", "1. Kidkanevil - A\n1. B\n\n* Facebook: x\n\nA\nB" ],
    [ 'umbrochene Eintraege',  "1. \nKidkanevil - A\n1. fil -  \n//Am Leben\n1. The Mods -  \nGarba -  \nSublime", "1. Kidkanevil - A\n1. fil - Am Leben\n1. The Mods - Garba - Sublime" ],
    [ 'Datumszeilen',          "10. August: x\n24. Oktober: y",    "10\\. August: x  \n24\\. Oktober: y" ],
    [ 'maskierte Liste zurueck', "1\\. a  \n2\\. b\n\nText\n\n3\\. c\n\n* 2\\. Stunde", "1. a\n2. b\n\nText\n\n3. c\n\n* 2. Stunde" ],
    [ 'HTML',                  '<b>a </b><br>b &amp; <a href="http://x.de">y</a>', "**a**  \nb & [y](http://x.de)" ],
    [ 'kein HTML',             '<Hakka> <3',                       '&lt;Hakka&gt; <3' ],
    [ 'Windows-1252',          "\x84a\x93 \x96 b",                 '„a“ – b' ],
    [ 'doppelt kodiert',       "fÃ¼r iâ€™s SÜẞ “ß“",               'für i’s SÜẞ “ß“' ],
);
my @unchanged = (
    "# Titel\n\n## Untertitel",
    "# Titel\n\nAutor*innen und Hörer_innen, *kursiv*, _kursiv_, **fett**\n\n* a\n    * b\n* c\n\n1. x\n2. y",
    "Zeile  \nZeile\n\n> Zitat\n\n`a * b`\n\n* <https://a.de/b_c>\n* https://a.de/b_c//d\n* [x](https://a.de/b_(c))",
    "```\n== code ==\n[[x]]\n```\n\n<table><tr><td><b>a</b></td></tr></table>",
    "Uhrzeit 20:00 // Ort: Berlin // Eintritt frei",
    "1. a\n2. b\n\nText\n\n3. c\n4. d\n\nText\n\n1. e\n1. f",
    "1. a\n3. b\n2. c",
    "1. Second Woman – 06 __\\\\ – S/W – Spectrum Pools\n1. b",
    "Text\n\n| a | b |\n|---|:-:|\n| <br> | [x](/y) |\n\nText",
    "7. Folge\n\n12. Mai: x\n\n* 1. Stunde\n* 2. Stunde",
    '', undef,
);

for my $set ([ \@creole, 1 ], [ \@repair, 0 ]) {
    my ($cases, $creole) = @$set;
    for my $case (@$cases) {
        my ($name, $before, $after) = @$case;
        my $result = creole_markdown::convert($before, creole => $creole);
        is($result, $after, $name);
        is(creole_markdown::convert($result), $result, "$name: zweiter Lauf aendert nichts");
    }
}
is(creole_markdown::convert($_), $_, 'unveraendert: ' . ($_ // 'undef') =~ s/\n.*//sr) for @unchanged;

is(creole_markdown::convert('<http://www.a.de/agenda_files/media/images/x.jpg> <http://b.de/agenda_files/media/images/x.jpg>', host => 'a.de'),
    '<http://www.a.de/media/images/x.jpg> <http://b.de/agenda_files/media/images/x.jpg>', 'alte Bildadresse mit eigener und fremder Domain');
ok(utf8::is_utf8(creole_markdown::convert('&auml;')), 'Umlaut aus Entity ist als Zeichen gekennzeichnet');

my $html = markup::markdown_to_html("Autor*innen und Hörer*innen, a_b_c *kursiv*\n\n* https://a.de/x_y_z.\n* <https://b.de/x_y>\n* [t](https://c.de/x_y_z)");
like($html, qr/Autor\*innen und Hörer\*innen, a_b_c <em>kursiv<\/em>/, 'Anzeige: * und _ im Wort');
like($html, qr/<a href="https:\/\/$_">/, "Anzeige: Link $_") for 'a.de/x_y_z', 'b.de/x_y', 'c.de/x_y_z';

like(markup::markdown_to_html("1. a\n\nText\n\n2. b\n3. c"), qr/<ol start="2">\s*<li>b/, 'Anzeige: Liste zaehlt nach einem Absatz weiter');

# reiner Text fuer den Kalender-Export, aus Markdown und aus noch nicht umgewandeltem Creole
my $plain = "Titel\n\nfett, kursiv Autor*innen und Hörer*innen a_b_c\n\n- Text\n- https://b.de/x_y_z\n\n1. eins";
is(markup::markdown_to_plain("## Titel\n\n[![T](/a.jpg)](/b.jpg)\n\n**fett**, _kursiv_ Autor*innen und Hörer*innen a_b_c\n\n* [Text](http://a.de)\n* <https://b.de/x_y_z>\n\n1. eins"),
    $plain, 'reiner Text aus Markdown');
for my $case ([ 'markdown', "## A; B\n\n[x](http://a.de) c\\_d, 5 \\* 3" ], [ undef, "== A; B\n[[http://a.de|x]] c_d, 5 * 3" ]) {
    my $entry = { content_format => $case->[0], content => $case->[1], title => 'T*1* [a], b' };
    markup::plain_to_ical($entry, 'content', 'title');
    is($entry->{content_ical}, 'A\; B\n\nx c_d\, 5 * 3' =~ s/\\n\\n/\\n/r, 'Kalender-Export ' . ($case->[0] // 'Creole'));
    is($entry->{title_ical}, 'T*1* [a]\, b', 'Kalender-Export: Titel bleibt');
}

like(markup::markdown_to_html("| K | L |\n| --- | --- |\n| Hörer*innen | https://a.de/x_y |"),
    qr/<table>.*<th>.*K.*<td>.*Hörer\*innen.*<a href="https:\/\/a.de\/x_y">/s, 'Anzeige: Tabelle');
like(markup::markdown_to_html("1. a\n2. b\n\n* c"), qr/<\/ol>.*<ul>\s*<li>c/s, 'Anzeige: getrennte Listen');
is(markup::markdown_to_html("a. x^2 [t](class:y) \"z\" -- (c)"), "<p>a. x^2 [t](class:y) \"z\" -- (c)</p>\n", 'Anzeige: keine Sonderregeln')
    or diag('Discount-Optionen pruefen');

like(markup::markdown_to_html("women* are Frauen*-Verein, alle Inter* hier *ja* und **fett**"),
    qr/<p>women\* are Frauen\*-Verein, alle Inter\* hier <em>ja<\/em> und <strong>fett<\/strong><\/p>/, 'Anzeige: einzelne Sternchen');
like(markup::markdown_to_html("* 1. Stunde\n        * a\n        * b\n* #x"),
    qr/<li>1\. Stunde\s*<ul>\s*<li>a<\/li>\s*<li>b<\/li>\s*<\/ul>\s*<\/li>\s*<li>#x/, 'Anzeige: verschachtelte Liste');
like(markup::markdown_to_html("[x](http://a.de/War_(Film)) y"), qr/War_%28Film%29">x<\/a> y/, 'Anzeige: Klammer im Link');

is(markup::markdown_to_plain("x\n\n|  |  |\n| --- | --- |\n| a | **b** |\n| c | d |\n\ny | z"), "x\n\na | b\nc | d\n\ny | z", 'Klartext: Tabelle');

done_testing();
