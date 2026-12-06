#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use Data::Dumper;
use Scalar::Util qw(blessed);
use Try::Tiny;

use params();
use config();
use entry();
use log();
use template();
use auth();
use uac();

use series();
use localization();
use user_selected_events();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    $params = uac::set_template_permissions($request->{permissions}, $params);
    $params->{loc} = localization::get($config, { user => $session->{user}, file => 'select-event' });
    return show_events($config, $request);
}

#TODO: filter by published, draft
sub show_events {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};
    PermissionError->throw(error=>'Missing permission to read_event') unless $permissions->{read_event} == 1;

    my $preset = user_selected_events::get($config, {
        user                    => $request->{user},
        project_id              => $params->{p_id},
        studio_id               => $params->{s_id},
        series_id               => $params->{series_id},
        filter_project_studio   => $params->{selectProjectStudio},
        filter_series           => $params->{selectSeries},
    });

    # the preset is user-writable: check the studio that is really used
    my ($eff_p, $eff_s) = $preset
        ? ($preset->{selected_project}, $preset->{selected_studio})
        : ($params->{p_id}, $params->{s_id});
    uac::assert_permission($config, $request->{user}, $eff_p, $eff_s, 'read_event');

    my $user_studios = [ map { +{
            %{ $_->{studio} },
            project_id   => $_->{project}->{project_id},
           project_name => $_->{project}->{name},
        } } @{ uac::get_accessible_studios($config, $request->{user}, 'read_event') } ];
    for my $studio (@$user_studios) {
        my $project_id = $studio->{project_id};
        my $studio_id  = $studio->{id};
        if ($preset) {
            $studio->{selected} = 1 if $project_id eq $preset->{selected_project} and $studio_id eq $preset->{selected_studio};
        } else {
            $studio->{selected} = 1 if $project_id eq $params->{p_id} and $studio_id eq $params->{s_id};
        }
    }

    # get series
    my $options = {};
    if ($preset){
        $options->{project_id} = $preset->{selected_project};
        $options->{studio_id}  = $preset->{selected_studio};
    }else{
        $options->{project_id} = $params->{p_id} if defined $params->{p_id};
        $options->{studio_id}  = $params->{s_id} if defined $params->{s_id};
    }
    my $series = series::get($config, $options);

    for my $serie (@$series) {
        if (defined $params->{series_id}){
            if ($preset){
                $serie->{selected} = 1 if $serie->{series_id} eq $preset->{selected_series};
            } else {
                $serie->{selected} = 1 if $serie->{series_id} eq $params->{series_id};
            }
        }
        $serie->{series_name} = 'Einzelsendung' if $serie->{series_name} eq '_single_';
    }

    # get events
    if ($preset){
        $options->{series_id} = $preset->{selected_series};
    }else{
        $options->{series_id} = $params->{series_id} if defined $params->{series_id};
    }
    $options->{from_date} = $params->{from_date} if defined $params->{from_date};
    $options->{till_date} = $params->{till_date} if defined $params->{till_date};
    $options->{set_no_listen_keys} = 1;
    # no drafts from foreign studios
    $options->{draft} = 0 unless $eff_p == $request->{project_id} && $eff_s == $request->{studio_id};
    my $events = series::get_events($config, $options);

    my $preset_year = '';
    for my $event (@$events) {
        if ($preset and $preset->{selected_event} eq $event->{id}){
            $event->{selected} = 1;
            $preset_year = (split /\-/, $event->{start_date})[0];
        }
    }

    # filter by year
    my $years = [];
    for my $year (2000 .. (localtime)[5] + 1900) {
        my $date = { year => $year };
        if ($preset){
            $date->{selected} = 1 if $preset_year eq $year;
        }else{
            $date->{selected} = 1 if (defined $params->{from_date}) && ($params->{from_date} eq $year . '-01-01');
        }
        push @$years, $date;
    }

    $params->{studios} = $user_studios;
    $params->{series}  = $series;
    $params->{events}  = $events;
    $params->{years}   = $years;
    return template::process($config, $params->{template}, $params);
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};

    entry::set_numbers($checked, $params, [
        'id', 'project_id', 'studio_id', 'series_id', 'event_id', 'p_id', 's_id'
    ]);

    entry::set_bools($checked, $params,
        [ 'selectProjectStudio', 'selectSeries', 'selectRange' ]
    );

    for my $param ('resultElemId') {
        if ((defined $params->{$param}) && ($params->{$param} =~ /^[a-zA-ZöäüÖÄÜß_\d]+$/)) {
            $checked->{$param} = $params->{$param};
        }
    }

    for my $param ('from_date', 'till_date') {
        if ((defined $params->{$param}) && ($params->{$param} =~ /(\d\d\d\d\-\d\d\-\d\d)/)) {
            $checked->{$param} = $1;
        }
    }

    if ((defined $params->{year}) && ($params->{year} =~ /^\d\d\d\d$/)) {
        $checked->{year} = $params->{year};
    }

    $checked->{s_id} //= $params->{studio_id}  or die "missing s_id or studio_id";
    $checked->{p_id} //= $params->{project_id} or die "missing p_id or project_id";

    $checked->{template} = template::check($config, $params->{template}, 'select-event');

    return $checked;
}
