#!/usr/bin/perl
# Tests the public routes of website/agenda/.htaccess and website/programm/.htaccess on a running installation.
# Only reads (GET). The routes are those of docs/agenda-api.md.
#
#   CALCMS_TEST_URL=https://example.org prove -v test/events-http.t
#
# Needs at least one public event. Open defects are marked as TODO.
# The check for recording paths only says something if the installation has recordings.

use strict;
use warnings;

use HTTP::Tiny;
use JSON::PP qw(decode_json);
use POSIX qw(strftime);
use Test::More;

plan skip_all => 'set CALCMS_TEST_URL to a running installation' unless $ENV{CALCMS_TEST_URL};

(my $base = $ENV{CALCMS_TEST_URL}) =~ s{/+$}{};
my $http = HTTP::Tiny->new(timeout => 30, max_redirect => 0);

sub get { return $http->get($base . $_[0]) }

sub json {
    my ($path) = @_;
    my $response = get($path . ($path =~ /\?/ ? '&' : '?') . 'json=1');
    return eval { decode_json($response->{content}) } // {};
}

# open defects of single routes
sub known_defect {
    my ($path) = @_;
    return;
}

sub route {
    my ($path, $type) = @_;
    my $response = get($path);
    my $defect = known_defect($path);
    local our $TODO = $defect if $defect;
    local $Test::Builder::Level = $Test::Builder::Level + 1;
    my $ok = $response->{status} == 200 && (!$type || ($response->{headers}->{'content-type'} // '') =~ $type);
    ok($ok, $path) or diag("status $response->{status}, type " . ($response->{headers}->{'content-type'} // '-'));
}

sub uri {
    my ($text) = @_;
    utf8::encode($text) if utf8::is_utf8($text);
    $text =~ s/([^A-Za-z0-9\-_.~])/sprintf('%%%02X', ord $1)/ge;
    return $text;
}

my $all = json('/agenda/events/?phase=all&order=desc&limit=50')->{events} // [];
my ($event) = grep { $_->{series_name} } @$all;
$event //= $all->[0];
BAIL_OUT('no public event found') unless $event;

my ($id, $day) = @$event{qw(event_id day)};
my $series  = uri($event->{series_name} || 'x');
my $project = uri($event->{project} // $event->{project_name} // 'all');
my $month   = substr $day, 0, 7;
my $html    = qr{text/html};

subtest 'events' => sub {
    route($_, $html) for '/agenda/events/today/', "/agenda/events/$day/", "/agenda/events/$day/$day/",
        "/agenda/events/$day/$day/1/", "/agenda/event/$id/", '/agenda/event/running/', '/agenda/events/today/limit=5';
    route('/agenda/event/running/id/', qr{application/json});
    route('/agenda/event/running/rds/', qr{text/plain});
    route('/agenda/events/json/', qr{application/json});
    my $events = json("/agenda/events/$day/")->{events} // [];
    ok(@$events && !(grep { $_->{day} ne $day } @$events), "/agenda/events/$day/ returns this broadcast day only");
    is(scalar @{ json("/agenda/event/$id/")->{events} // [] }, 1, "/agenda/event/$id/ returns one event");
    cmp_ok(scalar @{ json('/agenda/events/today/limit=1')->{events} // [] }, '<=', 1, 'parameter in the path');
};

subtest 'playlists' => sub {
    for my $case ([ '/agenda/playlist/', 5 ], [ '/agenda/playlist/long/', 20 ], [ '/agenda/playlist/show/', 3 ],
        [ '/agenda/playlist/utc/', 1 ])
    {
        my ($path, $limit) = @$case;
        route($path);
        my $events = json($path)->{events} // [];
        cmp_ok(scalar @$events, '<=', $limit, "$path: at most $limit events");
        # playlist/utc liefert die Unix-Zeit als "end"
        is(scalar(grep { ($_->{end_epoch} // $_->{end}) <= time } @$events), 0, "$path: no ended events");
    }
};

subtest 'menu, project, series, search' => sub {
    route($_, $html) for '/agenda/menu/today/', "/agenda/menu/$day/", "/agenda/menu/$day/$day/",
        "/agenda/project/$project/", "/agenda/project/$project/phase/completed/",
        "/agenda/series/$series/", "/agenda/series/$series/phase/upcoming/",
        "/agenda/project/$project/series/$series/", "/agenda/series/events/$project/$series/",
        '/agenda/search/a/', '/agenda/search/a/phase/completed/', "/agenda/search/a/project/$project/",
        "/agenda/search/a/series/$series/";
    route('/agenda/series/');
    route("/agenda/series/events/$project/$series/show/");
    my $done = json("/agenda/series/$series/phase/completed/")->{events} // [];
    is(scalar(grep { $_->{end_epoch} > time } @$done), 0, 'phase/completed: only ended events');
};

subtest 'calendar, feeds, iCal, comments' => sub {
    route($_) for "/agenda/calendar/$day/", "/agenda/calendar/$day/$day/", '/agenda/feed/atom/', '/agenda/feed/rss/',
        '/agenda/feed/rss-media/', "/agenda/ical/$id/", "/agenda/ical/$day/", "/agenda/ical/$month/",
        "/agenda/ical/$day/$day/", '/agenda/ical/', '/agenda/comments/latest/', '/agenda/comments/feed/';
};

subtest 'compatibility routes' => sub {
    route($_) for '/agenda/sendungen/heute/', "/agenda/sendung/$id/", "/agenda/sendereihe/$project/$series/",
        "/agenda/kalender/$day/", '/agenda/menu/heute/', '/agenda/suche/a/', '/agenda/running_event/',
        '/agenda/playlistLong/', '/agenda/playlistUtc/', '/agenda/playlist_show/', '/agenda/neueste_kommentare';
};

subtest 'programme pages' => sub {
    route($_, $html) for '/programm/', "/programm/sendungen/$day.html", "/programm/kalender/$day.html",
        "/programm/sendungen/$month.html", '/programm/sendungen/monat.html', "/programm/sendung/$id.html",
        "/programm/event/next_episode/$id.html", "/programm/event/previous_episode/$id.html",
        "/programm/events/${day}_$day.html", "/programm/kalender/${month}-01_$month-07.html";
    route('/programm/sendungen/2999-01-01.html', $html);    # a day without any event
};

subtest 'invalid and contradictory input is answered with status 400' => sub {
    for my $query ('date=2026-13-01', 'date=abc', 'from_time=x', 'running_at=x', 'phase=x', 'limit=x', 'weekday=9',
        'project=x', 'project_name=x', 'date=today&from_date=2026-01-01', 'event_id=1&date=today',
        'from_date=2026-02-01&till_date=2026-01-01')
    {
        is(get("/agenda/events.cgi?$query")->{status}, 400, $query);
    }
    like(get('/agenda/events/json/?date=abc')->{content}, qr/"error"/, 'JSON requests get the message as JSON');
    is(get('/agenda/calendar/?date=abc')->{status},           400, 'calendar');
    is(get('/programm/sendungen/2026-13.html')->{status},     400, 'programme page');
    is(get('/agenda/comments.cgi?event_id=1&event_start=2026-02-30T10:00')->{status}, 400, 'comments');
    is(get('/agenda/add_comment.cgi?event_id=1&event_start=x')->{status},             400, 'add comment');
    is(get('/agenda/events.cgi?tag=x&active_recording=1')->{status}, 200, 'tag with active_recording');
    local $TODO = 'an empty result of all_recordings ends in an SQL error';
    cmp_ok(get('/agenda/events.cgi?all_recordings=1&date=1999-01-01')->{status}, '<', 500, 'all_recordings');
};

subtest 'visitors get no internal data' => sub {
    local $TODO = 'recording paths and user names are part of the JSON output';
    for my $query ('all_recordings=1', 'active_recording=1') {
        my $content = get("/agenda/events.cgi?phase=completed&limit=100&json=1&$query")->{content};
        unlike($content, qr/"(?:path|uploaded_by|created_by)"\s*:/, "$query: no path or uploader");
    }
    my $content = get('/agenda/events/json/?phase=completed&limit=100')->{content};
    unlike($content, qr/"modified_by"\s*:\s*"/, 'no names of editors');
};

done_testing;
