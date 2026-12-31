package template;

use strict;
use warnings;
no warnings 'redefine';
use feature 'state';

use HTML::Template::Compiled();
use HTML::Template::Compiled::Plugin::XMLEscape();
use HTML::Template::Compiled::Plugin::Hyphen();

use Encode();
use JSON();
use Cwd();
use Digest::MD5 qw(md5_hex);
use config();
use params();
use project();
use log();

# TODO:config
# Antwort der Stellen, die ihre Daten selbst als JSON ausgeben (ohne Vorlage)
sub json_response($;$) {
    my ($data, $callback) = @_;
    my $header = join("\n", (
        "Content-type:application/json; charset=utf-8",
        "Access-Control-Allow-Origin: *",
    )) . "\n\n";
    return $header . ($callback // '') . JSON->new->pretty(1)->canonical()->encode($data) . "\n";
}

sub process($$$) {
    my ($config, $filename, $params) = @_;

    #TODO: get config
    for my $key (keys %{ $config->{locations} }) {
        $params->{$key} = $config->{locations}->{$key} if ($key =~ /\_url$/ && $key !~/local/);
    }

    # vollstaendige Adressen fuer Feeds und Kalender (die uebrigen verlieren in setRelativeUrls das Protokoll)
    ($params->{absolute_url} = $config->{locations}->{base_domain} // '') =~ s/\/+$//;
    $params->{absolute_render_url} = $params->{absolute_url} . ($config->{locations}->{widget_render_url} // '');
    $params->{controllers} //= $config->{controllers};

    # add current project
    unless (defined $params->{project_title}) {
        # das in der config.cgi genannte Projekt (current); passt der Name zu keinem, das einzige vorhandene
        my $projects = project::get_with_dates($config);
        my @current  = grep { $_->{current} } @$projects;
        @current = @$projects unless @current;
        if (@current == 1) {
            my $project = $current[0];
            foreach my $key (keys %$project) {
                $params->{ 'project_' . $key } //= $project->{$key};    # Angaben des Aufrufers haben Vorrang
            }
        }
    }

    $params->{user} = $ENV{REMOTE_USER} unless defined $params->{user};

    if (($filename =~ /json\-p/) || (params::is_json)) {
        return json_response($params, $params->{json_callback});
    }
    # für Seiten und Feeds (u. a. Planung): immer die Zeitzone der Anwendung
    $params->{time_zone} = $config->{date}->{time_zone};

    unless (-r $filename) {
        log::error($config, qq{template "$filename" does not exist}) unless -e $filename;
        log::error($config, qq{missing permissions to read "$filename"});
    }
    my $html_template = initTemplate($filename);

    setRelativeUrls($params, 0)
      unless (defined $params->{extern}) && ($params->{extern} eq '1');

    $html_template->param($params);
    my $out = $html_template->output();
    $out =~ tr/\t/ / if $filename =~ /\.js(?:on)?$/;    # Tabulatoren sind in JSON-Texten ungueltig
    return format_ical($out) if $filename =~ /\.ics$/;
    my $version = "?v=".substr(md5_hex(join("",(stat "js",stat "css",stat "image"))),0,8);
    $out =~ s{(src="js/.*\.js)"}{$1$version"}g;
    $out =~ s{(href="js/.*\.js)"}{$1$version"}g;
    $out =~ s{(href="css/.*\.css)"}{$1$version"}g;
    $out =~ s{(src="image/.*\.svg)"}{$1$version"}g;
    return $out;
}

# RFC 5545: Zeilen enden mit CRLF und sind hoechstens 75 Bytes lang, Fortsetzungen beginnen mit einem Leerzeichen
sub format_ical($) {
    my ($out) = @_;
    my ($header, $body) = split /\n\n/, $out, 2;
    return $out unless defined $body;
    my @lines;
    for my $line (grep { $_ ne '' } split /\r?\n/, $body) {
        my ($part, $length) = ('', 0);
        for my $char (split //, $line) {
            my $bytes = length Encode::encode('UTF-8', $char);
            if ($length + $bytes > 75) {
                push @lines, $part;
                ($part, $length) = (' ', 1);
            }
            $part .= $char;
            $length += $bytes;
        }
        push @lines, $part;
    }
    return "$header\n\n" . join('', map { "$_\r\n" } @lines);
}

sub initTemplate($) {
    my ($filename) = @_;

    my $default_escape = 'none';
    $default_escape = 'js'       if ($filename =~ /\.js$/);
    $default_escape = 'js'       if ($filename =~ /\.json$/);
    $default_escape = 'html_all' if ($filename =~ /\.html$/);

    if ($filename =~ /\.xml$/) {
        return HTML::Template::Compiled->new(
            filename          => $filename,
            die_on_bad_params => 1,
            case_sensitive    => 1,
            loop_context_vars => 0,
            global_vars       => 0,
            tagstyle          => '-asp -comment --comment --tt',
            default_escape    => 'XML',
            cache             => 1,
            utf8              => 1,
            plugin            => [qw(HTML::Template::Compiled::Plugin::XMLEscape)],
        );
    }

    return HTML::Template::Compiled->new(
        filename          => $filename,
        die_on_bad_params => 1,
        case_sensitive    => 1,
        loop_context_vars => 0,
        global_vars       => 0,
        tagstyle          => '-asp -comment --comment --tt',
        default_escape    => $default_escape,
        cache             => 1,
        utf8              => 1,
        plugin            => [qw(HTML::Template::Compiled::Plugin::Hyphen)]
    );
}

# set relative urls in nested params structure
sub setRelativeUrls;

sub setRelativeUrls {
    my ($params, $depth) = @_;
    $depth ||= 0;

    return unless defined $params;

    if ($depth > 10) {
        print STDERR "prevent deep recursion in template::setRelativeUrls()\n";
        return;
    }

    # set recursive for hash
    if (ref($params) eq 'HASH') {
        for my $key (keys %$params) {

            next if $key =~ /^absolute_|_ical$/;
            my $val = $params->{$key};
            next unless defined $val;
            if (ref($val) eq '') {

                # make link relative
                $params->{$key} =~ s/^https?\:(\/\/[^\/]+)/$1/;
            } elsif ((ref($val) eq 'HASH') || (ref($val) eq 'ARRAY')) {
                setRelativeUrls($params->{$key}, $depth + 1);
            }
        }
        return $params;
    }

    # set recursive for arrays
    if (ref($params) eq 'ARRAY') {
        for my $val (@$params) {
            next unless defined $val;
            if ((ref($val) eq 'HASH') || (ref($val) eq 'ARRAY')) {
                setRelativeUrls($val, $depth + 1);
            }
        }
        return $params;
    }

    return $params;
}

sub check($;$$) {
    my ($config, $template, $default) = @_;

    $template ||= '';
    if ($template =~ /json\-p/) {
        $template =~ s/[^a-zA-Z0-9\-\_\.]//g;
        $template =~ s/\.{2,99}/\./g;
        return $template;
    }
    # playlist/utc: die Ausgabe erzeugt events::render selbst, es gibt keine Vorlagendatei
    return 'event_utc_time.json' if $template =~ m{(?:^|/)event_utc_time\.json$};

    if ($template eq '') {
        $template = $default;
    } else {
        $template =~ s/^\.\///gi;

        #template does use ';' in filename
        log::error($config, 'invalid template!') if ($template =~ /;/);

        #template does use '..' in filename
        log::error($config, 'invalid template!') if ($template =~ /\.\./);
    }

    $template = (split(/\//, $template))[-1];
    $template .= '.html' unless ($template =~ /\./);
    my $dir = "templates";
    my $cwd = Cwd::getcwd();
    my $theme = $config->{locations}->{theme} //= 'default';
    $dir .= "/$theme" if $cwd =~ m{/agenda$} && $theme;
    log::error($config, "template not found: '$dir'")
        unless -e "$cwd/$dir/$template";
    $template = "$cwd/$dir/$template";

    return $template;
}

#do not delete last line!
1;
