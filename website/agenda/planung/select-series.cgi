#!/usr/bin/perl

use strict;
use warnings;
#no warnings 'redefine';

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

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    $params = uac::set_template_permissions($request->{permissions}, $params);
    $params->{loc} = localization::get($config, { user => $session->{user}, file => 'select-series' });
    uac::require_permission($request, 'read_series');
    return show_series($config, $request);
}

sub show_series {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    uac::require_permission($request, 'read_series');

    uac::assert_permission($config, $request->{user}, $params->{pid}, $params->{sid}, 'read_series');

    # only studios where the user may read series
    my $user_studios = [ map { +{
            %{ $_->{studio} },
            project_id   => $_->{project}->{project_id},
            project_name => $_->{project}->{name},
            logo         => $_->{studio}->{image} || $_->{project}->{image} || '',
        } } @{ uac::get_accessible_studios($config, $request->{user}, 'read_series') } ];
    for my $studio (@$user_studios) {
        my $project_id = $studio->{project_id};
        my $studio_id  = $studio->{id};
        $studio->{selected} = 1 if ($project_id eq $params->{pid}) && ($studio_id eq $params->{sid});
    }

    # get series
    my $options = {};
    $options->{project_id} = $params->{pid} if defined $params->{pid};
    $options->{studio_id}  = $params->{sid} if defined $params->{sid};
    my $series = series::get($config, $options);

    for my $serie (@$series) {
        $serie->{selected} = 1 if (defined $params->{series_id}) && ($serie->{series_id} eq $params->{series_id});
        $serie->{series_name} = 'Einzelsendung' if $serie->{series_name} eq '_single_';
    }

    $params->{studios} = $user_studios;
    $params->{series}  = $series;

    return template::process($config, $params->{template}, $params);
}

sub check_params {
    my ($config, $params) = @_;
    entry::alias($params, p_id => 'pid', s_id => 'sid', resultElemId => 'result_elem_id',
        selectProjectStudio => 'select_project_studio', selectSeries => 'select_series');
    my $checked = {};

    # pid/sid: das Studio, dessen Sendereihen angezeigt werden (Standard: der aktuelle Kontext)
    entry::set_numbers($checked, $params, [ 'project_id', 'studio_id', 'series_id', 'pid', 'sid' ]);
    entry::set_bools($checked, $params, [ 'select_project_studio', 'select_series' ]);

    $checked->{result_elem_id} = $1 if ($params->{result_elem_id} // '') =~ /^(\w+)$/;

    $checked->{sid} //= $params->{studio_id}  || '-1';
    $checked->{pid} //= $params->{project_id} || '-1';

    $checked->{template} = template::check($config, $params->{template}, 'select-series');
    return $checked;
}
