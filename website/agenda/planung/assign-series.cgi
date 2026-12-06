#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use Data::Dumper;
use URI::Escape();
use Encode();
use Scalar::Util qw(blessed);
use Try::Tiny;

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
use localization();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    #process header
    my $headerParams = uac::set_template_permissions($request->{permissions}, $params);
    $headerParams->{loc} = localization::get($config, { user => $session->{user}, file => 'menu.po' });

    my $permissions = $request->{permissions};
    PermissionError->throw(error=>'Missing permission to scan_series_events')
        unless $permissions->{scan_series_events} == 1;

    if (defined $params->{action}) {
        return assign_series($config, $request) if $params->{action} eq 'assign_series';
        return unassign_series($config, $request) if $params->{action} eq 'unassign_series';
        return  template::process($config, template::check($config, 'assign-series-header.html'), $headerParams)
                . show_series($config, $request) if $params->{action} eq 'get';

    }
    ActionError->throw(error => "invalid action");

}

sub visible_studios {
    my ($config, $request) = @_;
    return { map { join("_", $_->{project}->{project_id}, $_->{studio}->{id}) => 1 }
        @{ uac::get_accessible_studios($config, $request->{user}, 'read_series') } };
}

sub show_series {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};
    unless ($permissions->{assign_series_events} == 1) {
        PermissionError->throw(error=>'Missing permission to assign_series_events');
    }

    my $projects = project::get($config, { project_id => $params->{project_id} });
    my $project = $projects->[0];
    return unless scalar @$projects == 1;

    my $studios = studios::get($config,
        { project_id => $params->{project_id}, studio_id => $params->{studio_id} });
    my $studio = $studios->[0];
    return unless scalar @$studios == 1;

    my $project_name = $project->{name};
    my $studio_name  = $studio->{location};

    #get series_names
    my $dbh   = db::connect($config);
    my $query = q{
        select project_id, studio_id, series_id, series_name, title
        from   calcms_series s, calcms_project_series ps
        where  s.id=ps.series_id
        order  by series_name, title
    };
    my $results = db::get($dbh, $query);
    my $ok = visible_studios($config, $request);
    @$results = grep { $ok->{join("_", $_->{project_id}, $_->{studio_id})} } @$results;

    # get projects by id
    my $projects_by_id = {};
    $projects = project::get($config);
    for my $project (@$projects) {
        $projects_by_id->{ $project->{project_id} } = $project;
    }

    # get studios by id
    my $studios_by_id = {};
    $studios = studios::get($config);
    for my $studio (@$studios) {
        $studios_by_id->{ $studio->{id} } = $studio;
    }

    #add project and studio name to series
    for my $result (@$results) {
        $result->{project_name} = $projects_by_id->{ $result->{project_id} }->{name};
        $result->{studio_name}  = $studios_by_id->{ $result->{studio_id} }->{location};
        $result->{series_name}  = 'Einzelsendung' if $result->{series_name} eq '_single_';
    }
    $params->{series} = $results;

    #fill template
    $params->{project_name} = $project_name;
    $params->{studio_name}  = $studio_name;

    return template::process($config, $params->{template}, $params);
}

sub assign_series {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};
    unless ($permissions->{assign_series_events} == 1) {
        PermissionError->throw(error=>'Missing permission to assign_series_events');
    }

    my $entry = {};
    for my $attr ('project_id', 'studio_id', 'series_id') {
        if (defined $params->{$attr}) {
            $entry->{$attr} = $params->{$attr};
        } else {
            ParamError->throw(error=> "missing $attr");
        }
    }

    local $config->{access}->{write} = 1;
    my $ok = visible_studios($config, $request);
    AssignError->throw(error => 'series is not visible for this user')
        unless grep { $ok->{join("_", $_->{project_id}, $_->{studio_id}) } }
            @{ project::get_series_assignments($config, { series_id => $entry->{series_id} }) };

    #check if series is assigned to project/studio
    my $series = series::get(
        $config,
        {
            project_id => $entry->{project_id},
            studio_id  => $entry->{studio_id},
            series_id  => $entry->{series_id},
        }
    );

    if (@$series == 0) {

        # assign series to project/studio
        project::assign_series(
            $config,
            {
                project_id => $entry->{project_id},
                studio_id  => $entry->{studio_id},
                series_id  => $entry->{series_id},
            }
        );

    } else {
        print STDERR "ERROR: series $entry->{series_id} already assigned to project $entry->{project_id}, studio $entry->{studio_id}\n";
    }

    uac::print_info("The series $entry->{series_id} successfully assigned to project $entry->{project_id} and studio $entry->{studio_id}");
    return;
}

sub unassign_series {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};
    unless ($permissions->{assign_series_events} == 1) {
        PermissionError->throw(error=>'Missing permission to assign_series_events');
    }

    my $entry = {};
    for my $attr ('project_id', 'studio_id', 'series_id') {
        if (defined $params->{$attr}) {
            $entry->{$attr} = $params->{$attr};
        } else {
            ParamError->throw(error=> "missing $attr");
        }
    }

    local $config->{access}->{write} = 1;

    #check if series is assigned to project/studio
    my $series = series::get(
        $config,
        {
            project_id => $entry->{project_id},
            studio_id  => $entry->{studio_id},
            series_id  => $entry->{series_id},
        }
    );

    if (@$series > 0) {

        # assign series to project/studio
        project::unassign_series(
            $config,
            {
                project_id => $entry->{project_id},
                studio_id  => $entry->{studio_id},
                series_id  => $entry->{series_id},
            }
        );

    } else {
        print STDERR "series $entry->{series_id} is not assigned to project $entry->{project_id}, studio $entry->{studio_id}\n";
    }

    uac::print_info("The series $entry->{series_id} was removed from the project $entry->{project_id} and the studio $entry->{studio_id}.");
    return;
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};

    $checked->{action} = entry::element_of($params->{action}, ['get','assign_series','unassign_series']);

    $checked->{exclude} = 0;
    entry::set_numbers($checked, $params, [
        'id', 'project_id', 'studio_id', 'series_id'
    ]);

    $checked->{template} = template::check($config, $params->{template}, 'assign-series');

    return $checked;
}
