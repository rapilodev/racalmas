package uac;

use strict;
use warnings;
no warnings 'redefine';

use Scalar::Util qw(blessed);
use JSON;
use Try::Tiny qw(try catch finally);
use CGI::Session qw(-ip-match);
use CGI::Cookie();
use List::Util qw(none all);
use Storable qw(dclone);

use auth();
use params();
use db();
use template();
use context();
use project();
use studios();
use user_settings();
use user_default_studios();
require "startup.pl";

# get user by name
sub get_user($$) {
    my ($config, $user) = @_;

    my $query = qq{
        select    id, name, full_name, email, disabled, modified_at, created_at
        from     calcms_users
        where     name=?
    };
    my $bind_values = [$user];

    my $dbh = db::connect($config);
    my $users = db::get($dbh, $query, $bind_values);
    UserError->throw(error => "cannot find user '$user'\n") if scalar @$users != 1;
    return $users->[0];
}

# get all users
sub get_users($;$) {
    my ($config, $condition) = @_;

    my @conditions  = ();
    my @bind_values = ();

    for my $key ('name', 'email') {
        my $value = $condition->{$key};
        next unless defined $value;
        next if $value eq '';
        push @conditions,  $key . '=?';
        push @bind_values, $value;
    }

    my $conditions = '';
    $conditions = " where " . join(" and ", @conditions) if (scalar @conditions > 0);

    my $query = qq{
        select    id, name, full_name, email, disabled, modified_at, created_at
        from     calcms_users
        $conditions
    };

    my $dbh = db::connect($config);
    my $users = db::get($dbh, $query, \@bind_values);
    return $users;
}

#TODO: get_users_by_project

# get all users of a given studio id
# used at series (previously named get_studio_users)
sub get_users_by_studio ($$) {
    my ($config, $condition) = @_;
    return unless defined $condition->{studio_id};

    my @conditions  = ();
    my @bind_values = ();

    if ((defined $condition->{project_id}) && ($condition->{project_id} ne '')) {
        push @conditions,  'ur.project_id=?';
        push @bind_values, $condition->{project_id};
    }

    if ((defined $condition->{studio_id}) && ($condition->{studio_id} ne '')) {
        push @conditions,  'ur.studio_id=?';
        push @bind_values, $condition->{studio_id};
    }

    my $conditions = '';
    $conditions = " and " . join(" and ", @conditions) if (scalar @conditions > 0);

    my $query = qq{
        select    distinct(u.id), u.name, u.full_name
        from     calcms_user_roles ur, calcms_users u
        where     ur.user_id=u.id
        $conditions
    };

    my $dbh = db::connect($config);
    my $users = db::get($dbh, $query, \@bind_values);
    return $users;
}

# get projects a user is assigned by name
sub get_projects_by_user ($$) {
    my ($config, $condition) = @_;

    my @conditions  = ();
    my @bind_values = ();

    if ((defined $condition->{project_id}) && ($condition->{project_id} ne '')) {
        push @conditions,  'ur.project_id=?';
        push @bind_values, $condition->{project_id};
    }

    if ((defined $condition->{studio_id}) && ($condition->{studio_id} ne '')) {
        push @conditions,  'ur.studio_id=?';
        push @bind_values, $condition->{studio_id};
    }

    if ((defined $condition->{user}) && ($condition->{user} ne '')) {
        push @conditions,  'u.name=?';
        push @bind_values, $condition->{user};
    }

    my $conditions = '';
    $conditions = " and " . join(" and ", @conditions) if (@conditions > 0);

    my $query = qq{
        select    distinct p.*, ur.project_id project_id
        from     calcms_user_roles ur, calcms_users u, calcms_projects p
        where     ur.user_id=u.id and p.project_id=ur.project_id
        $conditions
    };

    my $dbh = db::connect($config);
    my $users = db::get($dbh, $query, \@bind_values);
    return $users;
}

# get all studios a user is assigned to by role
# used at series (previously named get_user_studios)
sub get_studios_by_user ($$) {
    my ($config, $condition) = @_;

    my @conditions  = ();
    my @bind_values = ();

    if ((defined $condition->{project_id}) && ($condition->{project_id} ne '')) {
        push @conditions,  'ur.project_id=?';
        push @bind_values, $condition->{project_id};
    }

    if ((defined $condition->{studio_id}) && ($condition->{studio_id} ne '')) {
        push @conditions,  'ur.studio_id=?';
        push @bind_values, $condition->{studio_id};
    }

    if ((defined $condition->{user}) && ($condition->{user} ne '')) {
        push @conditions,  'u.name=?';
        push @bind_values, $condition->{user};
    }

    my $conditions = '';
    $conditions = " and " . join(" and ", @conditions) if (@conditions > 0);

    my $query = qq{
        select    distinct s.*, ur.project_id project_id
        from     calcms_user_roles ur, calcms_users u, calcms_studios s
        where     ur.user_id=u.id and s.id=ur.studio_id
        $conditions
    };
    my $dbh = db::connect($config);
    my $users = db::get($dbh, $query, \@bind_values);
    return $users;
}

sub insert_user($$) {
    my ($config, $entry) = @_;

    $entry->{created_at}  = time::time_to_datetime(time());
    $entry->{modified_at} = time::time_to_datetime(time());

    my $dbh = db::connect($config);
    db::insert($dbh, 'calcms_users', $entry);
}

sub update_user($$) {
    my ($config, $entry) = @_;

    $entry->{modified_at} = time::time_to_datetime(time());

    my @keys = sort keys %$entry;
    my $values = join(",", map { $_ . '=?' } @keys);
    my @bind_values = map { $entry->{$_} } @keys;
    push @bind_values, $entry->{id};

    my $query = qq{
        update calcms_users
        set $values
        where id=?
    };

    my $dbh = db::connect($config);
    return db::put($dbh, $query, \@bind_values);
}

sub delete_user($$) {
    my ($config, $id) = @_;
    return unless (defined $id && ($id =~ /^\d+$/));

    my $query = qq{
        delete from calcms_users
        where id=?
    };
    my $dbh = db::connect($config);
    return db::put($dbh, $query, [$id]);
}

# get all roles used by all users of a studio
# available conditions: project_id, studio_id
sub get_studio_roles($$) {
    my ($config, $condition) = @_;

    return [] if ($condition->{studio_id} eq '');

    my @conditions  = ();
    my @bind_values = ();

    if ((defined $condition->{project_id}) && ($condition->{project_id} ne '')) {
        push @conditions,  'ur.project_id=?';
        push @bind_values, $condition->{project_id};
    }

    if ((defined $condition->{studio_id}) && ($condition->{studio_id} ne '')) {
        push @conditions,  'ur.studio_id=?';
        push @bind_values, $condition->{studio_id};
    }

    my $conditions = '';
    $conditions = " and " . join(" and ", @conditions) if (@conditions > 0);

    my $query = qq{
        select    r.*, ur.studio_id, ur.project_id
        from     calcms_roles r, calcms_user_roles ur
        where     r.id=ur.role_id
        $conditions
    };

    my $dbh = db::connect($config);
    my $roles = db::get($dbh, $query, \@bind_values);
    return $roles;
}

# get role columns (for external use only)
sub get_role_columns($) {
    my ($config) = @_;
    my $dbh     = db::connect($config);
    my $columns = db::get_columns_hash($dbh, 'calcms_roles');
    return $columns;
}

# get roles
# filter: studio_id project_id
sub get_roles($$) {
    my ($config, $condition) = @_;

    my @conditions  = ();
    my @bind_values = ();

    my $dbh = db::connect($config);
    my $columns = db::get_columns_hash($dbh, 'calcms_roles');

    for my $column (sort keys %$columns) {
        if (defined $condition->{$column}) {
            push @conditions,  $column . '=?';
            push @bind_values, $condition->{$column};
        }
    }
    my $conditions = '';
    $conditions = ' where ' . join(' and ', @conditions) if (@conditions > 0);

    my $query = qq{
        select    r.*
        from     calcms_roles r
        $conditions
    };

    my $roles = db::get($dbh, $query, \@bind_values);

    return $roles;
}

#insert role to database, set created_at and modified_at
sub insert_role ($$) {
    my ($config, $entry) = @_;

    for ('project_id', 'studio_id', 'role') {
        ParamError->throw(error=>"insert_role: missing $_") unless defined $entry->{$_}
    }
    $entry->{created_at}  = time::time_to_datetime(time());
    $entry->{modified_at} = time::time_to_datetime(time());

    my $dbh     = db::connect($config);
    my $columns = db::get_columns_hash($dbh, 'calcms_roles');
    my $role    = {};
    for my $column (keys %$columns) {
        $role->{$column} = $entry->{$column} if defined $entry->{$column};
    }
    db::insert($dbh, 'calcms_roles', $role);
}

#update role, set modified_at
sub update_role($$) {
    my ($config, $entry) = @_;
    for ('project_id', 'studio_id', 'id', 'role') {
        ParamError->throw(error=>"update_role: missing $_") unless defined $entry->{$_}
    }
    $entry->{modified_at} = time::time_to_datetime(time());

    my $dbh         = db::connect($config);
    my $columns     = db::get_columns_hash($dbh, 'calcms_roles');
    my @keys        = grep {defined $entry->{$_}} sort keys %$columns;
    my $values      = join(",", map { $_ . '=?' } @keys);
    my @bind_values = map { $entry->{$_} } @keys;
    push @bind_values, $entry->{id};

    my $query = qq{
        update calcms_roles
        set $values
        where id=?
    };

    return db::put($dbh, $query, \@bind_values);
}

# delete role from database
sub delete_role($$) {
    my ($config, $id) = @_;

    return unless (defined $id && ($id =~ /^\d+$/));

    my $query = qq{
        delete from calcms_roles
        where id=?
    };
    my $dbh = db::connect($config);
    db::put($dbh, $query, [$id]);
}

# get all roles for given conditions: project_id, studio_id, user_id, name
# includes global admin user role
sub get_user_roles($$) {
    my ($config, $condition) = @_;

    my @conditions  = ();
    my @bind_values = ();

    if (defined $condition->{user}) {
        push @conditions,  'u.name=?';
        push @bind_values, $condition->{user};
    }
    if (defined $condition->{user_id}) {
        push @conditions,  'ur.user_id=?';
        push @bind_values, $condition->{user_id};
    }
    if (defined $condition->{studio_id}) {
        push @conditions,  'ur.studio_id=?';
        push @bind_values, $condition->{studio_id};
    }
    if (defined $condition->{project_id}) {
        push @conditions,  'ur.project_id=?';
        push @bind_values, $condition->{project_id};
    }

    my $conditions = '';
    $conditions = " and " . join(" and ", @conditions) if (@conditions > 0);

    my $query = qq{
        select    distinct r.*
        from     calcms_users u, calcms_user_roles ur, calcms_roles r
        where     ur.user_id=u.id and ur.role_id=r.id
            $conditions
    };

    my $dbh = db::connect($config);
    my $user_roles = db::get($dbh, $query, \@bind_values);

    #return roles, if the contain an admin role
    for my $role (@$user_roles) {
        return $user_roles if $role->{role} eq 'Admin';
    }

    #get all admin roles
    my $admin_conds = dclone $condition;
    delete $admin_conds->{studio_id};
    delete $admin_conds->{project_id};
    my $admin_roles = get_admin_user_roles($config, $admin_conds);

    #add admin roles to user roles
    return [@$admin_roles, @$user_roles];
}

#return admin user roles for given conditions: project_id, studio_id, user, user_id
sub get_admin_user_roles ($$) {
    my ($config, $condition) = @_;

    my @conditions  = ();
    my @bind_values = ();

    if ((defined $condition->{user}) && ($condition->{user} ne '')) {
        push @conditions,  'u.name=?';
        push @bind_values, $condition->{user};
    }
    if ((defined $condition->{user_id}) && ($condition->{user_id} ne '')) {
        push @conditions,  'ur.user_id=?';
        push @bind_values, $condition->{user_id};
    }
    if ((defined $condition->{studio_id}) && ($condition->{studio_id} ne '')) {
        push @conditions,  'ur.studio_id=?';
        push @bind_values, $condition->{studio_id};
    }
    if ((defined $condition->{project_id}) && ($condition->{project_id} ne '')) {
        push @conditions,  'ur.project_id=?';
        push @bind_values, $condition->{project_id};
    }

    my $conditions = '';
    $conditions = " and " . join(" and ", @conditions) if (@conditions > 0);

    my $query = qq{
        select    distinct r.*, ur.studio_id, ur.project_id
        from     calcms_users u, calcms_user_roles ur, calcms_roles r
        where     ur.user_id=u.id and ur.role_id=r.id and r.admin=1
                $conditions
        limit 1
    };

    my $dbh = db::connect($config);
    my $user_roles = db::get($dbh, $query, \@bind_values);
    return $user_roles;
}

# read permissions for given conditions and add to user_permissions
# return user_permissions
# studio_id, user_id, name
sub get_user_permissions ($$;$) {
    my ($config, $conditions, $user_permissions) = @_;

    my $user_roles = get_user_roles($config, $conditions);
    my $admin_roles = get_admin_user_roles($config, $conditions);
    my @user_roles = (@$admin_roles, @$user_roles);

    #set default permissions
    $user_permissions = {} unless defined $user_permissions;
    $user_permissions->{is_admin} = 1 if scalar @$admin_roles > 0;

    my $max_level = 0;

    # aggregate max permissions
    # should be limited by project and studio
    for my $user_role (@user_roles) {
        if ($user_role->{level} > $max_level) {
            $user_permissions->{level}      = $user_role->{level};
            $user_permissions->{id}         = $user_role->{id};
            $user_permissions->{role}       = $user_role->{role};
            $user_permissions->{studio_id}  = $user_role->{studio_id};
            $user_permissions->{project_id} = $user_role->{project_id};
            $max_level                      = $user_role->{level};
        }
        for my $permission (keys %$user_role) {
            next if ($permission eq 'level')
              || ($permission eq 'id')
              || ($permission eq 'role')
              || ($permission eq 'studio_id')
              || ($permission eq 'project_id')
              || !($user_role->{$permission}//'');
            $user_permissions->{$permission} = 1;
        }
    }
    return $user_permissions;
}

#get user id by user name
sub get_user_id ($$) {
    my ($config, $user) = @_;
    return undef unless defined $user;

    my $query = qq{
        select    id
        from     calcms_users
        where     binary name=?
    };
    my $dbh = db::connect($config);
    my $users = db::get($dbh, $query, [$user]);
    return undef if scalar @$users == 0;
    return $users->[0]->{id};
}

#get role id by role name
sub get_role_id ($$) {
    my ($config, $role) = @_;
    return undef unless defined $role;

    my $query = qq{
        select    id
        from     calcms_roles
        where     role=?
    };
    my $dbh = db::connect($config);
    my $roles = db::get($dbh, $query, [$role]);
    return undef if scalar @$roles == 0;
    return $roles->[0]->{id};
}

# assign a role to an user (for a studio)
sub assign_user_role($$) {
    my ($config, $options) = @_;

    for ('project_id', 'studio_id', 'user_id', 'role_id') {
        ParamError->throw(error=>"assign_user_role: missing $_") unless defined $options->{$_}
    }

    #return if already exists
    my $query = qq{
        select    *
        from     calcms_user_roles
        where     project_id=? and studio_id=? and user_id=? and role_id=?
    };
    my $dbh        = db::connect($config);
    my $user_roles = db::get($dbh, $query,
        [ $options->{project_id}, $options->{studio_id}, $options->{user_id}, $options->{role_id} ]);
    return undef if scalar @$user_roles > 0;

    #insert entry
    my $entry = {
        project_id => $options->{project_id},
        studio_id  => $options->{studio_id},
        user_id    => $options->{user_id},
        role_id    => $options->{role_id},
        created_at => time::time_to_datetime(time())
    };

    return db::insert($dbh, 'calcms_user_roles', $entry);
}

# unassign a user from a role of (for a studio)
sub remove_user_role($$) {
    my ($config, $options) = @_;

    for ('project_id', 'studio_id', 'user_id', 'role_id') {
        ParamError->throw(error=>"remove_user_role: missing $_") unless defined $options->{$_}
    }

    my $query = qq{
        delete
        from     calcms_user_roles
        where     project_id=? and studio_id=? and user_id=? and role_id=?
    };
    my $bind_values = [ $options->{project_id}, $options->{studio_id}, $options->{user_id}, $options->{role_id} ];

    my $dbh = db::connect($config);
    my $result = db::put($dbh, $query, $bind_values);
    # successfully return  even if no entry exists
    return 1;
}

# darf der Nutzer an dieses Projekt/Studio?
sub user_can_access_studio($$$$) {
    my ($config, $user, $project_id, $studio_id) = @_;
    return 0 unless ($project_id//'') =~ /^\d+$/ && ($studio_id//'') =~ /^\d+$/;
    return 0 unless project::is_studio_assigned($config, {project_id=>$project_id, studio_id=>$studio_id});
    return 1 if @{ get_admin_user_roles($config, {user=>$user}) };
    return @{ get_studios_by_user($config, {user=>$user, project_id=>$project_id, studio_id=>$studio_id}) } ? 1 : 0;
}

sub assert_studio_access($$$$) {
    my ($config, $user, $project_id, $studio_id) = @_;
    PermissionError->throw(error => "no access to project $_[2] / studio $_[3]")
        unless user_can_access_studio($config, $user, $project_id, $studio_id);
}

# Event darf nur angefasst/kopiert werden, wenn es in einem Studio liegt, auf das der Nutzer Zugriff hat
sub assert_event_access($$$) {
    my ($config, $user, $event_id) = @_;
    ParamError->throw(error => 'invalid event_id') unless ($event_id//'') =~ /^\d+$/;
    my $rows = db::get(db::connect($config),
        'select project_id, studio_id from calcms_series_events where event_id=?', [$event_id]);
    for my $r (@$rows) {
        return 1 if user_can_access_studio($config, $user, $r->{project_id}, $r->{studio_id});
    }
    PermissionError->throw(error => "no access to event $event_id");
}

#checks
sub is_user_assigned_to_studio ($$) {
    my ($request, $options) = @_;

    my $config = $request->{config};
    for ('project_id', 'studio_id') {
        ParamError->throw(error=>"is_user_assigned_to_studio: missing $_") unless defined $options->{$_}
    }
    ParamError->throw(error=>"is_user_assigned_to_studio: missing user") unless defined $request->{user};

    my $user_studios = uac::get_studios_by_user($config, {
        user       => $request->{user},
        studio_id  => $options->{studio_id},
        project_id => $options->{project_id}
    });
    return (@$user_studios == 1);
}

# get user, projects and studios user is assigned to for selected values from params
# set permissions for selected project and studio
# return request
sub get_user_presets($$) {
    my ($config, $options) = @_;
    my $user = $options->{user} || '';
    UacError->throw(error => "no user selected") if $user eq '';
    my $mode = $options->{context} // 'strict';

    my $ctx = $mode eq 'none'
        ? { project => {}, studio => {}, permissions => {}, context_mode => 'none' }
        : context::validate($config, $user, $options, $mode);

    return {
        %$ctx,
        user       => $user,
        logout_url => (split(/\//, $0))[-1],
        config     => $config,
    };
}

#set user preset properties to request
sub prepare_request ($$) {
    my ($request, $user_presets) = @_;

    for my $key (keys %$user_presets) {
        $request->{$key} = $user_presets->{$key};
    }

    #enrich menu parameters
    for my $key ('studio_id', 'project_id', 'studio', 'project', 'user', 'logout_url') {
        $request->{params}->{checked}->{presets}->{$key} = $user_presets->{$key};
    }
    return $request;
}

#TODO: shift to permissions sub entry
sub set_template_permissions ($$) {
    my ($permissions, $params) = @_;

    for my $usecase (keys %$permissions) {
        $params->{'allow'}->{$usecase} = 1 if ($permissions->{$usecase} eq '1');
    }
    return $params;
}

#print error message
sub permissions_denied($) {
    my ($message) = @_;
    $message =~ s/_/ /g;
    PermissionError->throw(error=>'Missing permissions to ' . $message);
}

sub print_info($) {
    return '<div class="ok head">'
      . '<span class="ui-icon ui-icon-check" style="float:left"></span>&nbsp;'
      . $_[0]
      . '</div>' . "\n";
}

sub print_warn($) {
    return '<div class="warn head">'
      . '<span class="ui-icon ui-icon-info" style="float:left"></span>&nbsp;'
      . $_[0]
      . '</div>' . "\n";
}

sub json {
    my ($obj) = @_;
    return qq{Cache-Control: no-store, no-cache, must-revalidate, max-age=0
Pragma: no-cache
Expires: 0
Content-Type:application/json; charset=utf-8

} . JSON->new->canonical->utf8(0)->encode($obj) . "\n";
}

sub error_handler {
    my $last = $_[-1];
    if (my $e = Exception::Class->caught) {
        warn $e->trace->as_string;
    } else {
        use Data::Dumper;
        warn Dumper(caller);
    }
    my $msg = '';
    if (blessed($last) and $last->isa("APR::Request::Error")){
        $msg = $last->{func};
    } else {
        my $error = $_[0];
        if (blessed $error) {
            $msg = $error->{message} // $error->{error} // 'Unknown error';
        } elsif (ref $error eq 'SCALAR') {
            $msg = $$error;
        } else {
            $msg = $error // 'Unknown error';
        }
    }
    warn json({error => $msg});
    print "Status: 512\n". json({error => $msg});
    exit;
};

sub init{
    my ($r, $check_params, $main, $options) = @_;
    $options //= {};
    try {
        my ($params, $fh) = params::get($r, $options);
        my $config = config::get('../config/config.cgi');
        my $error ;
        my $session = try {
            return auth::get_session($config, $params);
        } catch {
            if (blessed $_ and $_->isa('AuthError')) {
                if(params::is_json){
                    $error = "json login error";
                } else {
                    $error = auth::show_login_form($config, '', $_->message // $_->error);
                }
            } else {
                $error = $_->message;
            }
        };
        return $error if $error;
        $params = $session->{params};

        # check valid user 
        my $account = uac::get_user($config, $session->{user});
        PermissionError->throw(error => 'account disabled') if $account->{disabled};

        # the one and only validation of project_id / studio_id
        my $user_presets = uac::get_user_presets($config, {
            user       => $session->{user},
            project_id => $params->{project_id},
            studio_id  => $params->{studio_id},
            context    => $options->{context},
        });

        my $checked = $check_params->($config, $params);
        if (defined $user_presets->{project_id}) {
            # validated values are authoritative, whatever check_params did
            $checked->{project_id}        = $user_presets->{project_id};
            $checked->{studio_id}         = $user_presets->{studio_id};
            $checked->{default_studio_id} = $user_presets->{studio_id};   # compat
            $checked->{context_mode}      = $user_presets->{context_mode};
        }
        $params->{default_studio_id} = $user_presets->{studio_id};

        my $request = {
            url    => $ENV{QUERY_STRING} || '',
            params => { original => $params, checked => $checked },
        };
        $request = uac::prepare_request($request, $user_presets);
        return $main->($config, $session, $params, $user_presets, $request, $fh);
    } catch {
        my $e = $_;
        return context::error_response($e) if blessed $e && $e->isa('ContextError');
        print STDERR uac::error_handler(@_);
        exit if blessed($e) && $e->isa("APR::Error");
        print uac::error_handler(@_);
    };
}

sub set {
    my ($entry, @fields) = @_;
    return wantarray ? %$entry{@fields} : { map { $_ => $entry->{$_} } @fields };
}

sub missing {
    my ($entry, @fields) = @_;
    return grep {!defined $entry->{$_}} @fields;
}

#do not delete last line!
1;
