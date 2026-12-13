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
use localization();
use user_settings();

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    my $out = uac::page_header($config, $session, $request);
    my $loc = $params->{loc};      # menu.po (page_header)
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
} . markup::creole_to_html(getHelp($config, $loc->{region} // 'en')) . qq{
</article>
</main>
};
}

# templates/help-<Sprache>.html, sonst Englisch
sub getHelp {
    my ($config, $region) = @_;
    my $language = (grep { $_ eq ($region // '') } @user_settings::LANGUAGES) ? $region : 'en';
    return template::process( $config, template::check( $config, "help-$language.html" ), {} );
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};

    $checked->{exclude} = 0;
    entry::set_numbers($checked, $params, [
        'id', 'project_id', 'studio_id', 'default_studio_id' ]);

    return $checked;
}
