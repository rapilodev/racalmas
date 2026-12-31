#! /usr/bin/perl -w

use strict;
use warnings;
no warnings 'redefine';

use URI::Escape();
use Encode();
use Data::Dumper;
use Encode::Locale();
use Scalar::Util qw(blessed);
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
use project();
use studios();
use comments();
use localization();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict', post => ['set_lock', 'set_read']});

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    my $out = '';
    # fragment=1: Kommentarliste wird per JS in eine Seite geladen (comment.js: loadComments) -> ohne Seitenkopf,
    # sonst würden die Skripte des Kopfes ein zweites Mal ausgeführt
    if (!params::is_json() && ($params->{action} // '') eq 'show' && !$params->{fragment}) {
        $out = uac::page_header($config, $session, $request, 'header.html');
    };

    if (defined $params->{action}) {
        return $out . set_lock($config, $request) if $params->{action} eq 'set_lock';
        return $out . set_read($config, $request) if $params->{action} eq 'set_read';
        return $out . show($config, $request)     if $params->{action} eq 'show'
    }
    ActionError->throw(error=>'Invalid action');
}

sub show {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};

    # Kommentare einer Sendung gehoeren zur Sendung: dafuer genuegt read_event (Lesende sehen alles zur Sendung).
    # Die Uebersicht aller Kommentare (ohne event_id) braucht read_comment; Sperren/Gelesen eigene Rechte.
    my $event_only = ($params->{comment}->{event_id} // '') ne '' && ($params->{search} // '') eq '';
    if ($event_only) {
        uac::require_any_permission($request, 'read_comment', 'read_event');
    } else {
        uac::require_permission($request, 'read_comment');
    }

    for my $attr ('project_id', 'studio_id') {
        ParamError->throw(error=> "missing $attr to show comment") unless defined $params->{$attr};
    }

    my $dbh = db::connect($config);
    my $comment             = $params->{comment};
    my $template_parameters = {};

    my $results = [];
    if ($params->{search} ne '') {
        $params->{comment}->{search} = $params->{search};
        $results = comments::get_by_event($dbh, $config, $request);
    } elsif ($comment->{event_id} ne '') {
        $results = comments::get_by_event($dbh, $config, $request);
    } else {
        $results = comments::get_by_time($dbh, $config, $comment);
    }

    # only comments of events assigned to this project/studio
    my $allowed = { map { $_->{event_id} => 1 } @{ db::get($dbh,
        'select event_id from calcms_series_events where project_id=? and studio_id=?',
        [ $params->{project_id}, $params->{studio_id} ]) } };
    @$results = grep { $allowed->{ $_->{event_id} } } @$results;

    my $events        = [];
    my $comment_count = 0;
    if (scalar(@$results) > 0) {
        my $comments = modify_comments($config, $request, $results);
        $comments = comments::sort($config, $comments);
        $events = comments::get_events($dbh, $config, $request, $comments);
        my $language = $config->{date}->{language} || 'en';
        for my $event (@$events) {
            $event->{start} = time::date_time_format($config, $event->{start}, $language);
            $comment_count += $event->{comment_count} if defined $event->{comment_count};
            $event->{widget_render_url} = $config->{locations}->{widget_render_url};
        }
    }
    for my $param (keys %$comment) {
        $template_parameters->{$param} = $comment->{$param};
    }

    $template_parameters->{search}        = markup::fix_utf8($request->{params}->{original}->{search});
    $template_parameters->{events}        = $events;
    $template_parameters->{event_count}   = scalar(@$events);
    $template_parameters->{comment_count} = $comment_count;
    $template_parameters->{is_empty}      = 1 if scalar @$events == 0;
    $template_parameters->{projects}      = project::get_with_dates($config);
    $template_parameters->{controllers}   = $config->{controllers};
    # Kommentare einer Sendung: Leserecht der Sendung genuegt (Template fragt read_comment ab)
    $template_parameters->{allow}         = $event_only ? { %$permissions, read_comment => 1 } : $permissions;
    $template_parameters->{fragment}      = $params->{fragment};
    $template_parameters->{loc} =
      localization::get($config, { user => $params->{presets}->{user}, file => 'comment' });

    #print STDERR Dumper($template_parameters);
    return template::process($config, $params->{template}, $template_parameters);
}

sub modify_comments {
    my ($config, $request, $results) = @_;

    my $language = $config->{date}->{language} || 'en';
    for my $result (@$results) {
        $result->{start_date_name}          = time::date_format($config, $result->{created_at}, $language);
        $result->{start_time}          = time::time_format($result->{created_at});
        $result->{ $result->{lock_status} } = 1;
        $result->{ $result->{news_status} } = 1;
    }
    return $results;
}

sub assert_comment_access {
    my ($config, $request, $comment_id) = @_;
    my $p = $request->{params}->{checked};
    my $rows = db::get(db::connect($config), q{
        select 1 from calcms_comments c, calcms_series_events se
        where c.id=? and se.event_id=c.event_id and se.project_id=? and se.studio_id=?},
        [$comment_id, $p->{project_id}, $p->{studio_id}]);
    PermissionError->throw(error => 'comment not in this studio') unless @$rows;
}

sub set_lock {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};

    uac::require_permission($request, 'update_comment_status_lock');
    my $comment = $params->{comment};
    $comment->{id} = $comment->{comment_id};
    return if $comment->{id} eq '';

    assert_comment_access($config, $request, $comment->{id});

    #todo change set_news_status to lock_status in comment module
    $comment->{set_lock_status} = $comment->{lock_status};
    $comment->{set_lock_status} = 'blocked' unless $comment->{set_lock_status} eq 'show';

    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    return uac::json(comments::set_lock_status($dbh, $config, $comment));
}

sub set_read {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};

    uac::require_permission($request, 'update_comment_status_read');

    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);

    my $comment = $params->{comment};
    $comment->{id} = $comment->{comment_id};
    return if $comment->{id} eq '';

    assert_comment_access($config, $request, $comment->{id});
    #todo change set_news_status to read_status in comment module
    $comment->{set_news_status} = $comment->{read_status};
    $comment->{set_news_status} = 'received' unless $comment->{set_news_status} eq 'unread';
    return uac::json(comments::set_news_status($dbh, $config, $comment));
}

sub check_params {
    my ($config, $params) = @_;

    my $checked = {};

    entry::alias_action($params, setLock => 'set_lock', setRead => 'set_read');
    entry::alias($params, lockStatus => 'lock_status', readStatus => 'read_status', age => 'last_hours');
    $checked->{action} = entry::element_of($params->{action}, [ 'set_lock', 'set_read', 'show' ]);
    $checked->{fragment} = 1 if ($params->{fragment} // '') eq '1';

    #template
    my $template = '';
    if (defined $checked->{action}) {
        $template = template::check($config, $params->{template}, 'edit-comment')
          if $checked->{action} eq 'show';
    } else {
        $template = template::check($config, $params->{template}, 'comments');
    }
    $checked->{template} = $template;

    entry::set_numbers($checked, $params, [ 'project_id', 'studio_id' ]);

    my $comment = {};

    for my $key ('read_status') {
        my $value = $params->{$key};
        $comment->{$key} = $value if (defined $value) && ($value =~ /^(received|unread)$/);
    }

    for my $key ('lock_status') {
        my $value = $params->{$key};
        $comment->{$key} = $value if (defined $value) && ($value =~ /^(blocked|show)$/);
    }

    my $event_id = $params->{event_id} || '';
    if ($event_id =~ /^(\d+)$/) {
        $comment->{event_id} = $1;
    }
    $comment->{event_id} = '' unless defined $comment->{event_id};

    my $id = $params->{comment_id} || '';
    if ($id =~ /^(\d+)$/) {
        $comment->{comment_id} = $1;
    }
    $comment->{comment_id} = '' unless defined $comment->{comment_id};

    # Kommentare der letzten Stunden (Auswahl in comments.html)
    $comment->{age} = (($params->{last_hours} // '') =~ /^(\d+)$/) ? $1 : 365;

    my $search = $params->{search} || '';
    if ((defined $search) && ($search ne '')) {
        $search = db::truncate_chars($search, 100);
        $search =~ s/^\s+//gi;
        $search =~ s/\s+$//gi;
        $search =~ s/\-\-//gi;
        $search =~ s/\;//gi;
        $checked->{search} = $search if $search ne '';
    }
    $checked->{search} = '' unless defined $checked->{search};
    $checked->{comment} = $comment;
    return $checked;
}
