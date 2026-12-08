package context;

use strict;
use warnings;
no warnings 'redefine';

use uac();
use project();
use studios();
use user_settings();
use user_default_studios();

# modes:
#   strict     project and studio must be concrete and the user needs read_series (default)
#   project    like strict, additionally studio_id=0 for admins (project without studios yet)
#   none       no project/studio needed (context.cgi, localization.cgi)

sub _fail {
    my ($mode, $code, $msg) = @_;
    ContextError->throw(error => $msg, code => $code, mode => $mode);
}

sub validate {
    my ($config, $user, $params, $mode) = @_;
    $mode //= 'strict';

    my %id;
    for my $key ('project_id', 'studio_id') {
        my $v = $params->{$key};
        _fail($mode, "missing_$key", "missing $key") unless defined $v && $v ne '';
        _fail($mode, "invalid_$key", "invalid $key") unless $v =~ /^\d+$/;
        $id{$key} = $v + 0;
    }
    my ($project_id, $studio_id) = @id{'project_id', 'studio_id'};

    my $project = project::get($config, { project_id => $project_id })->[0]
        or _fail($mode, 'invalid_project_id', "unknown project $project_id");
    my $permissions = uac::get_user_permissions($config,
        { user => $user, project_id => $project_id, studio_id => $studio_id });

    my $studio = {};
    if ($studio_id == 0) {
        _fail($mode, 'invalid_studio_id', 'studio required') unless $mode eq 'project';
        _fail($mode, 'no_access', "project $project_id requires admin") unless $permissions->{is_admin};
    } else {
        $studio = studios::get($config, { project_id => $project_id, studio_id => $studio_id })->[0]
            or _fail($mode, 'invalid_studio_id', "studio $studio_id not in project $project_id");
        _fail($mode, 'no_access', "no read_series in $project_id/$studio_id")
            unless ($permissions->{read_series} // '') eq '1';
    }
    return {
        project_id   => $project_id,
        studio_id    => $studio_id,
        project      => $project,
        studio       => $studio,
        permissions  => $permissions,
        context_mode => $mode,
    };
}

sub get_user_context {
    my ($config, $user) = @_;
    my %by_project;
    for my $e (@{ uac::get_accessible_studios($config, $user) }) {
        my ($p, $s) = @$e{qw(project studio)};
        my $entry = $by_project{ $p->{project_id} } //= { (map { $_ => $p->{$_} } qw(project_id name title start_date end_date)), studios => [] };
        push @{ $entry->{studios} }, { id => $s->{id}, name => $s->{name}, location => $s->{location} };
    }
    # Admins sehen auch Projekte ohne Studio (um das erste anzulegen)
    my $global = uac::is_global_admin($config, $user);
    for my $p (@{ project::get($config) }) {
        next if $by_project{ $p->{project_id} };
        next unless $global || uac::is_project_admin($config, $user, $p->{project_id});
        $by_project{ $p->{project_id} } = { (map { $_ => $p->{$_} } qw(project_id name title start_date end_date)), studios => [] };
    }
    my @projects = reverse sort { $a->{end_date} cmp $b->{end_date} } values %by_project;
    for my $p (@projects) {
        $p->{studios} = [ sort { lc($a->{name} // '') cmp lc($b->{name} // '') } @{ $p->{studios} } ];
    }

    # stored preference; only offered to the client, the client validates it
    my $settings = user_settings::get($config, { user => $user }) // {};
    my $default  = { project_id => $settings->{project_id} // '', studio_id => $settings->{studio_id} // '' };
    if ($default->{project_id} ne '') {
        my $d = user_default_studios::get($config, { user => $user, project_id => $default->{project_id} });
        $default->{studio_id} = $d->{studio_id} if $d && defined $d->{studio_id};
    }
    return { user => $user, projects => \@projects, default => $default };
}

# response on ContextError: HTML for navigation, JSON for fetch/ajax
sub error_response {
    my ($e) = @_;
    my $code = $e->code // 'invalid';
    my $mode = $e->mode // 'strict';
    s/[^a-z_]//g for $code, $mode;

    if (($ENV{HTTP_SEC_FETCH_MODE} // '') eq 'navigate' && !params::is_json()) {
        return qq{Status: 409
Cache-Control: no-store, no-cache, must-revalidate, max-age=0
Content-Type: text/html; charset=utf-8

<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>calcms</title>
<link href="css/default.css" rel="stylesheet">
<script src="js/context.js" defer></script>
</head>
<body data-context-error="$code" data-context-mode="$mode"></body>
</html>
};
    }
    return "Status: 409\n" . uac::json({ error => $e->error, code => 'invalid_context', reason => $code, mode => $mode });
}

1;