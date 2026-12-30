# !/usr/bin/perl -w

use strict;
use warnings;
no warnings 'redefine';

use Data::Dumper;
use URI::Escape();
use Scalar::Util qw( blessed );
use Try::Tiny;

use params();
use config();
use entry();
use log();
use template();
use auth();
use uac();
use studios();
use markup();
use creole_markdown();
use localization();
use user_settings();

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    my $out = uac::page_header($config, $session, $request);
    my $loc = $params->{loc};      # menu.json (page_header)
    my $title = markup::escapeHtml($loc->{help} // 'Help');

    # Kapitel als Untermenue (#help-toc) und Markierung beim Scrollen: js/help.js
    return $out . qq{<link href="css/help.css" rel="preload" as="style" onload="this.rel='stylesheet'">
<script src="js/help.js" type="text/javascript" defer></script>

<main id="content"
    data-js-init="calcms.init_help"
    title="$title"
>
<div id="help-toc" class="sidebar nav"></div>
<article id="help" class="panel">
} . markup::markdown_to_html(getHelp($config, $loc->{region} // 'en')) . qq{
</article>
</main>
};
}

# templates/help-<Sprache>.html (Markdown), sonst Englisch. Eigene, noch in Creole geschriebene Hilfeseiten einer
# Installation (Ueberschriften mit =) werden fuer die Anzeige umgewandelt
sub getHelp {
    my ($config, $region) = @_;
    my $language = (grep { $_ eq ($region // '') } @user_settings::LANGUAGES) ? $region : 'en';
    my $text = template::process( $config, template::check( $config, "help-$language.html" ), {} );
    return $text =~ /^={1,6}[ \t]+\S/m ? creole_markdown::convert($text, creole => 1) : $text;
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};
    entry::set_numbers($checked, $params, [ 'project_id', 'studio_id' ]);
    return $checked;
}
