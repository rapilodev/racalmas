#! /usr/bin/perl
# Pool-Verzeichnisse fuer alle vorhandenen Sendereihen anlegen.
# Als Benutzer des Webservers aufrufen:  create-audio-pool-dirs.pl <config.cgi>

use warnings;
use strict;

use FindBin qw($Bin);
use lib "$Bin/../lib/calcms";
use config;
use db;
use audio_pool;

die "Usage: $0 <config.cgi>\n" unless @ARGV == 1;
my $config = config::get($ARGV[0]);
die "kein Pool konfiguriert\n" if audio_pool::root($config) eq '';

my $dbh = db::connect($config);
my $entries = db::get($dbh, 'select distinct project_id, studio_id, series_id from calcms_project_series
    where series_id is not null order by project_id, studio_id, series_id');
my $failed = 0;
for my $entry (@$entries) {
    my $dir = audio_pool::ensure_dir($config, $entry);
    $failed++ if $dir eq '';
    print "$dir\n" if $dir ne '';
}
die "$failed Verzeichnisse konnten nicht angelegt werden\n" if $failed;
