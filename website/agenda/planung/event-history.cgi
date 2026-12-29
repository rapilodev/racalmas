#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use File::Temp();
use Encode qw(decode);
use Scalar::Util qw( blessed );
use Try::Tiny;

use params();
use config();
use entry();
use log();
use template();
use db();
use auth();
use uac();
use time();
use markup();
use studios();
use event_history();
use event_fields();
use events();
use series();
use series_events();
use localization();
use utf8;
binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    my $out = uac::page_header($config, $session, $request);

    $config->{access}->{write} = 0;
    return $out . compare( $config, $request ) if $params->{action} eq 'diff';
    return $out . show_history( $config, $request ) if $params->{action} eq 'show';
    ActionError->throw(error=>'Invalid action');
}

#show existing event history
sub show_history {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};
    for my $attr ('studio_id') {    # 'series_id','event_id'
        ParamError->throw(error=> "missing " . $attr . " to show changes" ) unless defined $params->{$attr};
    }
    uac::require_permission($request, 'read_event');

    my $options = {
        project_id => $params->{project_id},
        studio_id  => $params->{studio_id},
        limit      => 200,
    };
    $options->{series_id} = $params->{series_id} if defined $params->{series_id};
    $options->{event_id}  = $params->{event_id}  if defined $params->{event_id};

    my $events = event_history::get($config, $options);
    # vom Studio ausgeblendete Felder nicht anzeigen
    my $hidden = event_fields::get_hidden($config, $params->{project_id}, $params->{studio_id});
    event_fields::strip($_, $hidden) for @$events;
    $_->{full_title} = events::get_keys($_)->{full_title} for @$events;

    # je Fassung: was hat sich gegenueber der vorigen Fassung derselben Sendung geaendert (Liste ist neueste zuerst)
    my $loc = localization::for_request($config, $request, 'series.po', 'event-history.po');
    my %newer;
    for my $event (@$events) {
        my $next = $newer{ $event->{event_id} };
        if ($next) {
            $next->{changed}     = changed_labels($event, $next, $loc);
            $next->{previous_id} = $event->{change_id};
        }
        $newer{ $event->{event_id} } = $event;
    }
    if (@$events < $options->{limit}) {      # sonst kann die vorige Fassung ausserhalb der Liste liegen
        $_->{changed} = $loc->{label_first_version} for values %newer;
    }
    $params->{events} = $events if @$events;        # leere Liste gilt im Template als wahr

    # Browser-Tab: Sendung oder, ohne event_id, Sendereihe
    $params->{tab_title} = $params->{event_id} && @$events ? events::get_tab_title($events->[0]) : '';
    # Name der Sendung fuer Kopfzeile und Menue, auch wenn sie noch keine Aenderungen hat
    if ($params->{event_id}) {
        my $event = $events->[0] // series::get_event($config, { map { $_ => $params->{$_} } qw(project_id studio_id series_id event_id) });
        events::set_page_head($params, $event) if $event;
    }
    set_series_navigation($config, $params);

    uac::set_template_permissions($permissions, $params);
    $params->{loc} = localization::get($config, { user => $params->{presets}->{user}, file => 'all,series.po,event-history.po' });

    return template::process( $config, template::check( $config, 'event-history' ), $params );
}

# zwei Fassungen einer Sendung vergleichen
sub compare {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    for my $attr ( 'project_id', 'studio_id', 'event_id', 'v1', 'v2' ) {
        ParamError->throw(error=> "missing $attr to show changes" ) unless defined $params->{$attr};
    }
    uac::require_permission($request, 'read_event');

    if ( $params->{v1} > $params->{v2} ) {
        my $t = $params->{v1};
        $params->{v1} = $params->{v2};
        $params->{v2} = $t;
    }

    # alle Fassungen der Sendung, neueste zuerst
    my $versions = event_history::get($config, {
        project_id => $params->{project_id},
        studio_id  => $params->{studio_id},
        event_id   => $params->{event_id},
        limit      => 500,
    });
    my %index = map { $versions->[$_]->{change_id} => $_ } 0 .. $#$versions;
    uac::raise('ExistError', 'error_event_not_found') unless defined $index{ $params->{v1} } && defined $index{ $params->{v2} };

    my $hidden = event_fields::get_hidden($config, $params->{project_id}, $params->{studio_id});
    event_fields::strip($_, $hidden) for @$versions;
    my ($v1, $v2) = map { $versions->[ $index{ $params->{$_} } ] } qw(v1 v2);

    my $loc = localization::for_request($config, $request, 'series.po', 'event-history.po');
    my @changes;
    for my $field (version_fields($loc)) {
        my ($label, $get) = @$field;
        my ($old, $new) = map { field_text($get, $_) } ($v1, $v2);
        push @changes, { label => $label, parts => word_diff($old, $new) } if $old ne $new;
    }

    # Navigation: jede Aenderung ist der Vergleich einer Fassung mit der vorigen
    my $base = 'event-history.cgi?action=diff&' . join('&',
        map { "$_=$params->{$_}" } grep { $params->{$_} } qw(project_id studio_id series_id event_id));
    my @list;
    for my $i (0 .. $#$versions) {
        my ($version, $previous) = ($versions->[$i], $versions->[ $i + 1 ]);
        push @list, {
            modified_at => $version->{modified_at},
            modified_by => $version->{modified_by},
            current     => $version->{change_id} == $v2->{change_id} ? 1 : 0,
            changed     => $previous ? changed_labels($previous, $version, $loc) : $loc->{label_first_version},
            url         => $previous ? "$base&v1=$previous->{change_id}&v2=$version->{change_id}" : '',
        };
    }
    my $at    = $index{ $v2->{change_id} };
    my $older = $at < $#list ? $list[ $at + 1 ]->{url} : '';
    my $newer = $at > 0      ? $list[ $at - 1 ]->{url} : '';
    my $position = $loc->{label_position} // '{0} / {1}';
    my ($number, $total) = (@list - 1 - $at, @list - 1);
    $position =~ s/\{0\}/$number/;
    $position =~ s/\{1\}/$total/;

    uac::set_template_permissions($request->{permissions}, $params);
    events::set_page_head($params, $v2);
    set_series_navigation($config, $params);
    return template::process($config, template::check($config, 'event-history-diff'), {
        %$params,
        loc     => $loc,
        tab_title => events::get_tab_title($v2),
        old     => $v1,
        new     => $v2,
        versions => \@list,
        older_url => $older,
        newer_url => $newer,
        position => $position,
        @changes ? (changes => \@changes) : (),
    });
}

# Untermenue der Sendereihe (series-nav.html): die Aenderungen gehoeren zu "Sendungen"
sub set_series_navigation {
    my ($config, $params) = @_;
    return unless $params->{series_id};
    my $series = series::get($config, { map { $_ => $params->{$_} } qw(project_id studio_id series_id) });
    $params->{has_single_events} = $series->[0]->{has_single_events} if @$series;
    $params->{tab_title}    ||= $series->[0]->{series_name} if @$series && !$series->[0]->{has_single_events};
    $params->{crumb_series} ||= $series->[0]->{series_name} if @$series;
    $params->{ $params->{event_id} ? 'series_page_events' : 'series_page_history' } = 1;
}

# verglichene Felder: [ Beschriftung, Wert ]
sub version_fields {
    my ($loc) = @_;
    my @fields = (
        [ 'label_title',             sub { events::get_keys($_[0])->{full_title} } ],
        [ 'label_excerpt',           sub { $_[0]->{excerpt} } ],
        [ 'label_excerpt_extension', sub { $_[0]->{user_excerpt} } ],
        [ 'label_topics',            sub { $_[0]->{topic} } ],
        [ 'label_content',           sub { $_[0]->{content} } ],
        [ 'label_start',             sub { substr($_[0]->{start} // '', 0, 16) } ],
        [ 'label_end',               sub { substr($_[0]->{end} // '', 0, 16) } ],
        [ 'label_image',             sub { $_[0]->{image} } ],
        [ 'label_podcast_url',       sub { $_[0]->{podcast_url} } ],
        [ 'label_archive_url',       sub { $_[0]->{archive_url} } ],
    );
    for my $flag (qw(draft live rerun published playout archived deleted)) {
        push @fields, [ "label_$flag", sub { $_[0]->{$flag} ? $loc->{label_yes} : $loc->{label_no} } ];
    }
    return map { [ $loc->{ $_->[0] } // $_->[0], $_->[1] ] } @fields;
}

sub field_text {
    my ($get, $event) = @_;
    my $text = $get->($event) // '';
    $text =~ s/\r\n?/\n/g;
    $text =~ s/\s+\z//;
    return $text;
}

# Beschriftungen der geaenderten Felder, z. B. "Titel, Beschreibung"
sub changed_labels {
    my ($old, $new, $loc) = @_;
    my @labels = map { $_->[0] } grep { field_text($_->[1], $old) ne field_text($_->[1], $new) } version_fields($loc);
    return @labels ? join(', ', @labels) : $loc->{label_no_field_change};
}

# Wortweiser Vergleich zweier Texte mit git: Liste aus { text, is_old | is_new }, gleiche Teile ohne Kennzeichen
sub word_diff {
    my ($old, $new) = @_;
    my @files = map {
        my $file = File::Temp->new();       # wird mit dem Objekt geloescht
        binmode $file, ':utf8';
        print $file "$_\n";
        close $file or AppError->throw(error => "cannot write temporary file: $!");
        $file;
    } ($old, $new);
    my ($f1, $f2) = map { $_->filename } @files;
    my $diff = decode('UTF-8',
        qx{git diff -U10000000 --minimal --no-color --no-ext-diff --no-index --word-diff=porcelain '$f1' '$f2'});
    AppError->throw(error => 'git diff failed') unless $diff =~ s/\A.*?^\@\@[^\n]*\n//ms;

    # porcelain: je Zeile ein Teil (" " gleich, "-" alt, "+" neu), "~" = Zeilenende
    my @parts;
    my $add = sub {
        my ($kind, $text) = @_;
        if (@parts && $parts[-1]->{kind} eq $kind) { $parts[-1]->{text} .= $text }
        else { push @parts, { kind => $kind, text => $text } }
    };
    for my $line (split /\n/, $diff) {
        if    ($line eq '~')            { $add->(' ', "\n") }
        elsif ($line =~ /^([ +-])(.*)/) { $add->($1, $2) }
    }
    return [ map { { text => $_->{text}, is_old => $_->{kind} eq '-', is_new => $_->{kind} eq '+' } } @parts ];
}

sub check_params {
    my ($config, $params) = @_;

    my $checked  = {};
    entry::set_numbers($checked, $params, [ 'project_id', 'studio_id', 'series_id', 'event_id', 'v1', 'v2' ]);

    $checked->{action} = entry::element_of($params->{action}, ['show', 'diff']);

    return $checked;
}
