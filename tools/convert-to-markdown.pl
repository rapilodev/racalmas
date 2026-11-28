#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';
use lib '../lib/calcms';
use Const::Fast;
use Data::Dumper;
$Data::Dumper::Sortkeys = 1;
use config();
use db;
use utf8;
use markup;

my $config = config::get('../website/agenda/config/config.cgi');

my $i=0;
sub update_events {
    my ($dbh) = @_;
    my @entries=();
    my @bind_values = ();
    my $query       = qq{
        SELECT * from calcms_events 
        where content_format is null or content_format != 'markdown' 
        order by id
    };
    my $sth = $dbh->prepare($query);
    $sth->execute();
    while (my $entry = $sth->fetchrow_hashref) {
        push @entries, $entry
    };
    $sth->finish();

    for my $entry (@entries){ 
        if (($entry->{content_format}//'') ne 'markdown') {
            $entry->{content_format} = 'markdown';
            $entry->{content}        = markup::creole_to_markdown($entry->{content});
            $entry->{topic}          = markup::creole_to_markdown($entry->{topic});
        }
        my $query = q{
            update calcms_events 
            set content_format=?, content=?, topic=?
            where id = ?
        };
        my $bind_values = [
            $entry->{content_format}, $entry->{content},
            $entry->{topic},          $entry->{id}
        ];
        warn Dumper $bind_values;
        db::put($dbh, $query, $bind_values);
#        die;
    }
}

$config->{access}->{write} = 1;
my $dbh = db::connect($config);
update_events($dbh);
