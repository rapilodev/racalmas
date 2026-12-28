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
    $params->{events} = $events if @$events;        # leere Liste gilt im Template als wahr

    # Browser-Tab: Sendung oder, ohne event_id, Sendereihe
    $params->{tab_title} = $params->{event_id} && @$events ? events::get_tab_title($events->[0]) : '';
    events::set_page_head($params, $events->[0]) if $params->{event_id} && @$events;
    set_series_navigation($config, $params);

    uac::set_template_permissions($permissions, $params);
    $params->{loc} = localization::get($config, { user => $params->{presets}->{user}, file => 'series.po,event-history.po' });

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

    my $options = {
        project_id => $params->{project_id},
        studio_id  => $params->{studio_id},
        series_id  => $params->{series_id},
        event_id   => $params->{event_id},
        change_id  => $params->{v1},
        limit      => 2
    };

    my $events = event_history::get($config, $options);
    uac::raise('ExistError', 'error_event_not_found') unless @$events == 1;
    my $v1 = $events->[0];

    $options->{change_id} = $params->{v2};
    $events = event_history::get($config, $options);
    uac::raise('ExistError', 'error_event_not_found') unless @$events == 1;
    my $v2 = $events->[0];

    my $hidden = event_fields::get_hidden($config, $params->{project_id}, $params->{studio_id});
    event_fields::strip($_, $hidden) for ($v1, $v2);

    # Texte, die sich unterscheiden, je Feld mit Markierung (event-history.po: Beschriftungen)
    my @fields = (
        [ 'label_title',             sub { events::get_keys($_[0])->{full_title} } ],
        [ 'label_excerpt',           sub { $_[0]->{excerpt} } ],
        [ 'label_excerpt_extension', sub { $_[0]->{user_excerpt} } ],
        [ 'label_topics',            sub { $_[0]->{topic} } ],
        [ 'label_content',           sub { $_[0]->{content} } ],
    );
    my $loc = localization::for_request($config, $request, 'series.po', 'event-history.po');
    my @changes;
    for my $field (@fields) {
        my ($label, $get) = @$field;
        my ($old, $new) = map { my $t = $get->($_) // ''; $t =~ s/\r\n?/\n/g; $t =~ s/\s+\z//; $t } ($v1, $v2);
        push @changes, { label => $loc->{$label} // $label, parts => word_diff($old, $new) } if $old ne $new;
    }

    uac::set_template_permissions($request->{permissions}, $params);
    events::set_page_head($params, $v2);
    set_series_navigation($config, $params);
    return template::process($config, template::check($config, 'event-history-diff'), {
        %$params,
        loc     => $loc,
        tab_title => events::get_tab_title($v2),
        old     => $v1,
        new     => $v2,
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
    $params->{series_page_events} = 1;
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
