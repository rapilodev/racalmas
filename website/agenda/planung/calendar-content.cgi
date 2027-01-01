#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';
use utf8;

use URI::Escape();
use entry();
use uac();
use series_dates();
use events();
use studio_timeslot_dates();
use work_dates();
use playout();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

# GET calendar-content.cgi?part=schedule|grid|work|playout&from_date=YYYY-MM-DD&till_date=YYYY-MM-DD
# Sendungen kommen aus broadcast.cgi?action=list
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    uac::require_permission($request, 'read_series');
    ParamError->throw(error => "missing $_") for grep { !$params->{$_} } qw(part from_date till_date);

    my $q = {
        project_id => $params->{project_id}, studio_id => $params->{studio_id},
        from => $params->{from_date}, till => $params->{till_date}, date_range_include => 1,
    };
    my $items = {
        schedule => sub { series_dates::get_series($config, { %$q, exclude => 0 }) },
        grid     => sub { studio_timeslot_dates::get($config, $q) },
        work     => sub { work_dates::get($config, { %$q, exclude => 0 }) },
        playout  => sub { playout::get_scheduled($config, $q) },
    }->{ $params->{part} }->();

    for my $item (@$items) {
        $item->{project_id} //= $params->{project_id};
        $item->{studio_id}  //= $params->{studio_id};
        $item->{rms_image} = URI::Escape::uri_unescape($item->{rms_image}) if defined $item->{rms_image};
        events::add_series_image_urls($config, $item) if ($item->{series_image} // '') ne '';
        delete @$item{qw(start_weekday end_weekday weekday day start_date end_date)};
    }
    return uac::json({ part => $params->{part}, items => $items });
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};
    # frueher from/till, auch mit Uhrzeit: nur das Datum zaehlt
    for my $old ('from', 'till') {
        my ($date) = time::split_datetime(delete $params->{$old} // next);
        $params->{"${old}_date"} //= $date;
    }
    entry::set_numbers($checked, $params, ['project_id', 'studio_id']);
    $checked->{part} = entry::element_of($params->{part}, [qw(schedule grid work playout)]);
    entry::set_dates($checked, $params, [ 'from_date', 'till_date' ]);
    return $checked;
}
