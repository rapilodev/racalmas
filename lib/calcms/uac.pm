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

my @GLOBAL_ONLY = qw(create_project delete_project assign_project_studio create_studio delete_studio);
my %META = map { $_ => 1 } qw(id role level project_id studio_id created_at modified_at);
my $ROLE_COLUMNS = undef;

sub get_admin_project_ids($$) {
    my ($config, $user) = @_;
    my $rows = db::get(db::connect($config), q{
        select pa.project_id from calcms_project_admins pa, calcms_users u
        where pa.user_id=u.id and u.name=?}, [$user]);
    return { map { $_->{project_id} => 1 } @$rows };
}

sub is_global_admin($$) {
    my ($config, $user) = @_;
    return 0 unless defined $user && $user ne '';
    my $rows = db::get(db::connect($config),
        'select 1 from calcms_users where binary name=? and global_admin=1 and coalesce(disabled,0)=0', [$user]);
    return @$rows ? 1 : 0;
}

sub is_project_admin($$$) {
    my ($config, $user, $project_id) = @_;
    return 0 unless ($project_id // '') =~ /^\d+$/;
    return get_admin_project_ids($config, $user)->{$project_id} ? 1 : 0;
}

# nur echte Rollen dieses (Projekt, Studio). Keine Admin-Eskalation mehr.
sub get_user_roles($$) {
    my ($config, $condition) = @_;
    my (@c, @b);
    for my $f (['user','u.name'],['user_id','ur.user_id'],['studio_id','ur.studio_id'],['project_id','ur.project_id']) {
        next unless defined $condition->{$f->[0]};
        push @c, "$f->[1]=?"; push @b, $condition->{$f->[0]};
    }
    my $where = @c ? ' and ' . join(' and ', @c) : '';
    return db::get(db::connect($config), qq{
        select distinct r.* from calcms_users u, calcms_user_roles ur, calcms_roles r
        where ur.user_id=u.id and ur.role_id=r.id $where}, \@b);
}

# permissions of a user for exactly one (project, studio):
# global admin: everything, project admin: everything in the project,
# studio admin (role with admin=1): everything in this studio
sub get_user_permissions ($$;$) {
    my ($config, $c, $perm) = @_;
    $perm //= {};
    my $user    = $c->{user} // '';
    my $roles   = get_user_roles($config, $c);
    my $global  = is_global_admin($config, $user);
    my $project = $global || is_project_admin($config, $user, $c->{project_id});
    my $admin   = ($project || scalar(grep { $_->{admin} } @$roles)) ? 1 : 0;

    my $max = -1;
    for my $role (@$roles) {
        if ($role->{level} > $max) {
            $max = $role->{level};
            @$perm{qw(level id role)} = @$role{qw(level id role)};
        }
        for my $key (keys %$role) {
            next if $META{$key} || !($role->{$key} // '');
            $perm->{$key} = 1;
        }
    }
    @$perm{qw(project_id studio_id)} = @$c{qw(project_id studio_id)};

    if ($admin) {
        $ROLE_COLUMNS //= get_role_columns($config);
        $perm->{$_} = 1 for grep { !$META{$_} } keys %$ROLE_COLUMNS;
        $perm->{is_admin} = 1;
        $perm->{level}    = 100;
        $perm->{role}   //= 'Admin';
    }
    $perm->{is_global_admin}  = 1 if $global;
    $perm->{is_project_admin} = 1 if $project;
    delete @$perm{@GLOBAL_ONLY} unless $global;
    return $perm;
}

sub has_permission($$$$$) {
    my ($config, $user, $project_id, $studio_id, $permission) = @_;
    return 0 unless ($project_id // '') =~ /^\d+$/ && ($studio_id // '') =~ /^\d+$/;
    return 0 unless project::is_studio_assigned($config, { project_id => $project_id, studio_id => $studio_id });
    my $p = get_user_permissions($config, { user => $user, project_id => $project_id, studio_id => $studio_id });
    return (($p->{$permission} // '') eq '1') ? 1 : 0;
}

sub assert_permission($$$$$) {
    my ($config, $user, $project_id, $studio_id, $permission) = @_;
    PermissionError->throw(error => "missing permission to $permission in project $project_id / studio $studio_id")
        unless has_permission($config, $user, $project_id, $studio_id, $permission);
}

# Admins brauchen keine explizite Rollenzeile, aber nur im validierten Kontext
sub is_user_assigned_to_studio ($$) {
    my ($request, $options) = @_;
    for ('project_id', 'studio_id') {
        ParamError->throw(error => "is_user_assigned_to_studio: missing $_") unless defined $options->{$_};
    }
    ParamError->throw(error => "is_user_assigned_to_studio: missing user") unless defined $request->{user};
    return 1 if ($request->{permissions}{is_admin} // '') eq '1'
        && $options->{project_id} == $request->{project_id}
        && $options->{studio_id}  == $request->{studio_id};
    my $s = uac::get_studios_by_user($request->{config}, {
        user => $request->{user}, studio_id => $options->{studio_id}, project_id => $options->{project_id} });
    return (@$s == 1);
}

# may $actor change/lock/delete the account $target_id?
sub can_manage_user($$$$) {
    my ($config, $perm, $actor, $target_id) = @_;
    return 1 if $perm->{is_global_admin};
    return 0 unless ($target_id // '') =~ /^\d+$/;
    my $dbh = db::connect($config);
    my $u = db::get($dbh, 'select name, created_by, global_admin from calcms_users where id=?', [$target_id])->[0]
        or return 0;
    return 0 if $u->{global_admin};
    my $pa = db::get($dbh, 'select project_id from calcms_project_admins where user_id=?', [$target_id]);
    return 0 if grep { $_->{project_id} != $perm->{project_id} } @$pa;
    return 0 if @$pa && !$perm->{is_project_admin};
    my $rows = db::get($dbh, 'select project_id, studio_id from calcms_user_roles where user_id=?', [$target_id]);
    unless (@$rows) {
        return 1 if @$pa && $perm->{is_project_admin};
        return (($u->{created_by} // '') eq $actor) ? 1 : 0;
    }
    for my $r (@$rows) {
        my $mine = $r->{project_id} == $perm->{project_id}
            && ($perm->{is_project_admin} || $r->{studio_id} == $perm->{studio_id});
        return 0 unless $mine;    # user also has roles outside my scope
    }
    return 1;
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

# Eintrittsrecht ins Studio = read_series
sub user_can_access_studio($$$$) {
    my ($config, $user, $project_id, $studio_id) = @_;
    return has_permission($config, $user, $project_id, $studio_id, 'read_series');
}

sub assert_studio_access($$$$) {
    my ($config, $user, $project_id, $studio_id) = @_;
    PermissionError->throw(error => "no access to project $_[2] / studio $_[3]")
        unless user_can_access_studio($config, $user, $project_id, $studio_id);
}

sub assert_event_access($$$) {
    my ($config, $user, $event_id) = @_;
    ParamError->throw(error => 'invalid event_id') unless ($event_id // '') =~ /^\d+$/;
    my $rows = db::get(db::connect($config),
        'select project_id, studio_id from calcms_series_events where event_id=?', [$event_id]);
    for my $r (@$rows) {
        return 1 if has_permission($config, $user, $r->{project_id}, $r->{studio_id}, 'read_event');
    }
    PermissionError->throw(error => "no access to event $event_id");
}

# all (project, studio) pairs where the user has $permission (default: read_series = entry right)
sub get_accessible_studios($$;$) {
    my ($config, $user, $permission) = @_;
    $permission //= 'read_series';
    my $dbh      = db::connect($config);
    my $global   = is_global_admin($config, $user);
    my $admin_of = get_admin_project_ids($config, $user);
    my @roles = @{ db::get($dbh, q{
        select ur.project_id, ur.studio_id from calcms_user_roles ur, calcms_users u
        where ur.user_id=u.id and u.name=?}, [$user]) };
    my %has_role = map { join("_",$_->{project_id},$_->{studio_id}) => 1 } @roles;
    my %role_project = map { my ($p) = split /_/; ($p => 1) } keys %has_role;

    my @result;
    for my $project (@{ project::get($config) }) {
        my $pid = $project->{project_id};
        my $all = $global || $admin_of->{$pid};
        next unless $all || $role_project{$pid};
        for my $studio (@{ studios::get($config, { project_id => $pid }) }) {
            my $sid = $studio->{id};
            unless ($all) {
                next unless $has_role{"${pid}_$sid"};
                my $p = get_user_permissions($config, { user => $user, project_id => $pid, studio_id => $sid });
                next unless ($p->{$permission} // '') eq '1';
            }
            push @result, { project => $project, studio => $studio };
        }
    }
    return \@result;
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
        $params->{allow}->{$usecase} = 1 if ($permissions->{$usecase} // '') eq '1';
    }
    my $allow = $params->{allow} //= {};
    $allow->{menu_calendar}      = 1 if $allow->{read_series};
    $allow->{menu_create_events} = 1 if $allow->{create_event_from_schedule} && $allow->{assign_series_events} && $allow->{read_event};
    $allow->{menu_notify}        = 1 if $allow->{read_event};

    my $any = sub { scalar grep { $allow->{$_} } @_ };
    $allow->{menu_group_program}   = 1 if $any->(qw(menu_calendar read_series read_comment menu_create_events menu_notify));
    $allow->{menu_group_operation} = 1 if $any->(qw(read_studio_timeslot_schedule read_schedule read_playout));
    $allow->{menu_group_admin}     = 1 if $any->(qw(read_project read_studio read_user read_role read_user_stats edit_help_texts));    
    $allow->{menu_group_manage}    = 1 if $any->(qw(read_studio_timeslot_schedule read_schedule read_playout read_project read_studio read_user read_role read_user_stats edit_help_texts));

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
