#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use Data::Dumper;
use URI::Escape();
use Scalar::Util qw(blessed);
use Try::Tiny;

use db();
use localization();
use params();
use config();
use entry();
use log();
use template();
use auth();
use uac();
use project();
use studios();
use events();
use series();
use series_schedule();
use series_events();
use series_dates();
use markup();
use playout();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict', post => ['delete']});

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    return deleteFromPlayout($config, $request) if ($params->{action} // '') eq 'delete';
    ActionError->throw(error => 'invalid or missing action');
}

sub deleteFromPlayout {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    uac::require_permission($request, 'update_event_status_playout');

    for my $attr ('project_id', 'studio_id', 'start') {
        unless (defined $params->{$attr}) {
            ParamError->throw(error=>"missing $attr");
        }
    }

    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);

    my $result = playout::delete(
        $config, $dbh,
        {
            project_id => $params->{project_id},
            studio_id  => $params->{studio_id},
            start      => $params->{start}
        }
    );
    # wie beim Abgleich (playout::sync): die Sendung gilt nicht mehr als "im Playout"
    series_events::set_playout_status($config, { uac::set($params, 'project_id', 'studio_id', 'start'), playout => 0 });
    return uac::json({status => 'deleted'});
}

# POST playout.cgi action=delete, project_id, studio_id, start (YYYY-MM-DD HH:MM oder mit T)
sub check_params {
    my ($config, $params) = @_;
    entry::alias($params, start_date => 'start');
    my $checked = {};
    $checked->{action} = entry::element_of($params->{action}, ['delete']);
    entry::set_numbers($checked, $params, [ 'project_id', 'studio_id' ]);
    if (my ($date, $time) = time::datetime_hm_prefix($params->{start})) {
        $checked->{start} = "$date $time:00";
    }
    return $checked;
}
