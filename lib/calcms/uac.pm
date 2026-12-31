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
use localization();
use context();
use project();
use studios();
use role_groups();
use user_settings();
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

    my (@roles, @admins, @bind_values);
    for my $key ('project_id', 'studio_id') {
        next unless (defined $condition->{$key}) && ($condition->{$key} ne '');
        push @roles,  "ur.$key=?";
        push @admins, "sa.$key=?";
    }
    my @values = map { $condition->{$_} } grep { (defined $condition->{$_}) && ($condition->{$_} ne '') } ('project_id', 'studio_id');
    my $roles  = @roles  ? ' where ' . join(' and ', @roles)  : '';
    my $admins = @admins ? ' where ' . join(' and ', @admins) : '';

    # members by role and the studio admins of this studio (they have no role)
    my $query = qq{
        select    distinct u.id, u.name, u.full_name
        from      calcms_users u
        where     u.id in (select ur.user_id from calcms_user_roles ur $roles)
        or        u.id in (select sa.user_id from calcms_studio_admins sa $admins)
    };

    my $dbh = db::connect($config);
    my $users = db::get($dbh, $query, [ @values, @values ]);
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

    my (@roles, @admins, @values);
    for my $f (['project_id', 'ur.project_id', 'sa.project_id'], ['studio_id', 'ur.studio_id', 'sa.studio_id'], ['user', 'u.name', 'u.name']) {
        my $value = $condition->{ $f->[0] };
        next unless (defined $value) && ($value ne '');
        push @roles,  "$f->[1]=?";
        push @admins, "$f->[2]=?";
        push @values, $value;
    }
    my $roles  = @roles  ? ' and ' . join(' and ', @roles)  : '';
    my $admins = @admins ? ' and ' . join(' and ', @admins) : '';

    # studios by role and studios the user is studio admin of
    my $query = qq{
        select    distinct s.*, ur.project_id project_id
        from      calcms_user_roles ur, calcms_users u, calcms_studios s
        where     ur.user_id=u.id and s.id=ur.studio_id
        $roles
        union
        select    distinct s.*, sa.project_id project_id
        from      calcms_studio_admins sa, calcms_users u, calcms_studios s
        where     sa.user_id=u.id and s.id=sa.studio_id
        $admins
    };
    my $dbh = db::connect($config);
    my $users = db::get($dbh, $query, [ @values, @values ]);
    return $users;
}

sub insert_user($$) {
    my ($config, $entry) = @_;

    $entry->{created_at}  = time::time_to_datetime(time());
    $entry->{modified_at} = time::time_to_datetime(time());

    my $dbh = db::connect($config);
    # Eingaben nicht länger als die Spalten (db.pm, Browser: maxlength)
    db::check_lengths($dbh, 'calcms_users', $entry);
    db::insert($dbh, 'calcms_users', $entry);
}

sub update_user($$) {
    my ($config, $entry) = @_;

    $entry->{modified_at} = time::time_to_datetime(time());

    # Eingaben nicht länger als die Spalten (db.pm, Browser: maxlength)
    db::check_lengths(db::connect($config), 'calcms_users', $entry);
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
    # Eingaben nicht länger als die Spalten (db.pm, Browser: maxlength)
    db::check_lengths($dbh, 'calcms_roles', $role);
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
    # Eingaben nicht länger als die Spalten (db.pm, Browser: maxlength)
    db::check_lengths($dbh, 'calcms_roles', $entry);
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

# ---------------------------------------------------------------- admins and ranks
#
# Admins are assigned for a scope: everything (config.cgi), a project (calcms_project_admins)
# or a studio in a project (calcms_studio_admins). They have no roles; their rights and
# their rank are computed here. Roles have a rank of 1..99 (calcms_roles.level).

use constant {
    RANK_STUDIO_ADMIN  => 100,
    RANK_PROJECT_ADMIN => 200,
    RANK_GLOBAL_ADMIN  => 1000,
};
my $ROLE_COLUMNS = undef;

# names of the global admins from config.cgi:
#   <permissions>
#       global_admins   name1, name2
#   </permissions>
sub global_admin_names($) {
    my ($config) = @_;
    my $list = $config->{permissions}->{global_admins} // '';
    return { map { $_ => 1 } grep { $_ ne '' } split /[\s,]+/, $list };
}

sub is_global_admin($$) {
    my ($config, $user) = @_;
    return 0 unless defined $user && $user ne '';
    return 0 unless global_admin_names($config)->{$user};
    my $rows = db::get(db::connect($config),
        'select 1 from calcms_users where binary name=? and coalesce(disabled,0)=0', [$user]);
    return @$rows ? 1 : 0;
}

# names of global admins may only be created or given by global admins
sub is_reserved_name($$) {
    my ($config, $name) = @_;
    return 0 unless defined $name;
    return scalar(grep { lc($_) eq lc($name) } keys %{ global_admin_names($config) }) ? 1 : 0;
}

# admin scope of a user: { global => 0|1, projects => { pid => 1 }, studios => { "pid_sid" => 1 } }
# disabled accounts have no admin scope, unless $options->{any_state} (used to protect targets)
sub get_admin_scope($$;$) {
    my ($config, $user, $options) = @_;
    my $scope = { global => 0, projects => {}, studios => {} };
    return $scope unless defined $user && $user ne '';
    my $enabled = $options->{any_state} ? '' : 'and coalesce(u.disabled,0)=0';
    $scope->{global} = global_admin_names($config)->{$user} ? 1 : 0;
    $scope->{global} = is_global_admin($config, $user) if $scope->{global} && !$options->{any_state};
    my $dbh = db::connect($config);
    my $projects = db::get($dbh, qq{
        select pa.project_id from calcms_project_admins pa, calcms_users u
        where  pa.user_id=u.id and binary u.name=? $enabled}, [$user]);
    $scope->{projects}->{ $_->{project_id} } = 1 for @$projects;
    my $studios = db::get($dbh, qq{
        select sa.project_id, sa.studio_id from calcms_studio_admins sa, calcms_users u
        where  sa.user_id=u.id and binary u.name=? $enabled}, [$user]);
    $scope->{studios}->{"$_->{project_id}_$_->{studio_id}"} = 1 for @$studios;
    return $scope;
}

# admin rank of a scope in a project/studio (0 = no admin there)
sub admin_rank($$$) {
    my ($scope, $project_id, $studio_id) = @_;
    return RANK_GLOBAL_ADMIN if $scope->{global};
    return 0 unless defined $project_id;
    return RANK_PROJECT_ADMIN if $scope->{projects}->{$project_id};
    return RANK_STUDIO_ADMIN if defined $studio_id && $scope->{studios}->{"${project_id}_$studio_id"};
    return 0;
}

sub is_project_admin($$$) {
    my ($config, $user, $project_id) = @_;
    return 0 unless ($project_id // '') =~ /^\d+$/;
    return get_admin_scope($config, $user)->{projects}->{$project_id} ? 1 : 0;
}

# rank of a user (by id) in a project/studio: highest role there or admin rank
sub user_rank($$$$) {
    my ($config, $user_id, $project_id, $studio_id) = @_;
    my $dbh = db::connect($config);
    my $u = db::get($dbh, 'select name from calcms_users where id=?', [$user_id])->[0] or return 0;
    my $rank = admin_rank(get_admin_scope($config, $u->{name}, { any_state => 1 }), $project_id, $studio_id);
    my $row = db::get($dbh, q{
        select max(r.level) level from calcms_user_roles ur, calcms_roles r
        where  ur.role_id=r.id and ur.user_id=? and ur.project_id=? and ur.studio_id=?},
        [ $user_id, $project_id, $studio_id ])->[0];
    my $level = $row->{level} // 0;
    return $rank > $level ? $rank : $level;
}

# real roles of exactly this (project, studio)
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

# permissions of a user for exactly one (project, studio)
#  roles:  union of the rights of all roles there, level = highest role
#  admins: all rights, level = admin rank
#  manage_rank: how far "manage_members" reaches = highest role that contains it (admins: admin rank)
sub get_user_permissions ($$;$) {
    my ($config, $c, $perm) = @_;
    $perm //= {};
    my $user = $c->{user} // '';
    my ($project_id, $studio_id) = @$c{qw(project_id studio_id)};
    my $roles = get_user_roles($config, $c);
    my $rank  = admin_rank(get_admin_scope($config, $user), $project_id, $studio_id);

    my ($level, $manage) = (0, 0);
    for my $role (@$roles) {
        my $l = $role->{level} // 0;
        if ($l > $level) {
            $level = $l;
            @$perm{qw(id role)} = @$role{qw(id role)};
        }
        $manage = $l if ($role->{manage_members} // 0) && $l > $manage;
        for my $key (keys %$role) {
            next if $role_groups::META{$key} || !($role->{$key} // '');
            $perm->{$key} = 1;
        }
    }
    if ($rank) {
        $ROLE_COLUMNS //= get_role_columns($config);
        $perm->{$_} = 1 for grep { !$role_groups::META{$_} } keys %$ROLE_COLUMNS;
        $perm->{is_admin}         = 1;
        $perm->{is_studio_admin}  = 1;
        $perm->{is_project_admin} = 1 if $rank >= RANK_PROJECT_ADMIN;
        $perm->{is_global_admin}  = 1 if $rank >= RANK_GLOBAL_ADMIN;
        $perm->{manage_roles}     = 1;
        $level = $manage = $rank;
    }
    $perm->{level}       = $level;
    $perm->{manage_rank} = $manage;
    @$perm{qw(project_id studio_id)} = ($project_id, $studio_id);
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
    raise('PermissionError', 'error_missing_permission', $permission)
        unless has_permission($config, $user, $project_id, $studio_id, $permission);
}

# Admins need no role, but only in the validated context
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

# may the actor (permissions $perm of the current project/studio) change the account $target_id
# (name, e-mail, disable)?
#  - needs manage_members; the target's rank here must be below the actor's manage_rank
#  - global admins are only changed via config.cgi
#  - all roles and admin assignments of the target must lie in the actor's scope
#    (studio; project for project admins; everything for global admins)
#  - accounts without any assignment: created by the actor, or the actor is admin
sub can_manage_user($$$$) {
    my ($config, $perm, $actor, $target_id) = @_;
    return 0 unless ($target_id // '') =~ /^\d+$/;
    my $manage = $perm->{manage_rank} // 0;
    return 0 unless $manage > 0;
    my ($pid, $sid) = @$perm{qw(project_id studio_id)};
    my $dbh = db::connect($config);
    my $u = db::get($dbh, 'select name, created_by from calcms_users where id=?', [$target_id])->[0]
        or return 0;
    my $target = get_admin_scope($config, $u->{name}, { any_state => 1 });
    return 0 if $target->{global};
    return 0 if user_rank($config, $target_id, $pid, $sid) >= $manage;
    return 1 if $perm->{is_global_admin};

    my $project_scope = $perm->{is_project_admin} ? 1 : 0;
    my $inside = sub {
        my ($p, $s) = @_;
        return 0 unless $p == $pid;
        return 1 if $project_scope;
        return (defined $s && $s == $sid) ? 1 : 0;
    };
    for my $p (keys %{ $target->{projects} }) {
        return 0 unless $project_scope && $p == $pid;
    }
    for my $key (keys %{ $target->{studios} }) {
        return 0 unless $inside->(split /_/, $key);
    }
    my $rows = db::get($dbh, 'select project_id, studio_id from calcms_user_roles where user_id=?', [$target_id]);
    for my $r (@$rows) {
        return 0 unless $inside->($r->{project_id}, $r->{studio_id});
    }
    return 1 if @$rows || %{ $target->{projects} } || %{ $target->{studios} };
    return (($u->{created_by} // '') eq $actor || $perm->{is_admin}) ? 1 : 0;
}

# may the actor give or take this role (level) to/from the target in the current studio?
#  - nobody changes his own roles
#  - role and target must be below the actor's manage_rank
sub can_assign_role($$$$$) {
    my ($config, $perm, $actor_id, $target_id, $role_level) = @_;
    my $manage = $perm->{manage_rank} // 0;
    return 0 unless $manage > 0;
    return 0 if defined $actor_id && defined $target_id && $actor_id == $target_id;
    return 0 unless ($role_level // 0) < $manage;
    return 1 unless defined $target_id;
    return user_rank($config, $target_id, $perm->{project_id}, $perm->{studio_id}) < $manage ? 1 : 0;
}

# ---------------------------------------------------------------- admin assignments

sub get_project_admins($$) {
    my ($config, $project_id) = @_;
    return [ map { $_->{user_id} } @{ db::get(db::connect($config),
        'select user_id from calcms_project_admins where project_id=?', [$project_id]) } ];
}

sub get_studio_admins($$$) {
    my ($config, $project_id, $studio_id) = @_;
    return [ map { $_->{user_id} } @{ db::get(db::connect($config),
        'select user_id from calcms_studio_admins where project_id=? and studio_id=?', [ $project_id, $studio_id ]) } ];
}

sub set_project_admin($$$$) {
    my ($config, $project_id, $user_id, $on) = @_;
    my $dbh = db::connect($config);
    db::put($dbh, 'delete from calcms_project_admins where project_id=? and user_id=?', [ $project_id, $user_id ]);
    db::put($dbh, 'insert into calcms_project_admins (project_id, user_id) values (?,?)', [ $project_id, $user_id ])
        if $on;
}

sub set_studio_admin($$$$$) {
    my ($config, $project_id, $studio_id, $user_id, $on) = @_;
    my $dbh = db::connect($config);
    db::put($dbh, 'delete from calcms_studio_admins where project_id=? and studio_id=? and user_id=?',
        [ $project_id, $studio_id, $user_id ]);
    db::put($dbh, 'insert into calcms_studio_admins (project_id, studio_id, user_id) values (?,?,?)',
        [ $project_id, $studio_id, $user_id ]) if $on;
}

# ---------------------------------------------------------------- role order and templates

# set the rank of the roles of a studio by their order (first = highest); levels n..1
sub reorder_roles($$$$) {
    my ($config, $project_id, $studio_id, $ids) = @_;
    my $dbh = db::connect($config);
    my $n = scalar @$ids;
    my $i = 0;
    for my $id (@$ids) {
        my $level = $n - $i++;
        $level = 1 if $level < 1;
        $level = 99 if $level > 99;
        db::put($dbh, 'update calcms_roles set level=? where id=? and project_id=? and studio_id=?',
            [ $level, $id, $project_id, $studio_id ]);
    }
}

# create the default roles (role_groups::TEMPLATES) for a studio without roles
sub create_default_roles($$$) {
    my ($config, $project_id, $studio_id) = @_;
    return 0 if @{ get_roles($config, { project_id => $project_id, studio_id => $studio_id }) };
    my $columns = get_role_columns($config);
    my @templates = @role_groups::TEMPLATES;
    my $level = scalar @templates;
    for my $t (@templates) {
        my $perm  = role_groups::template_permissions($t);
        my $entry = { project_id => $project_id, studio_id => $studio_id, role => $t->{role}, level => $level-- };
        for my $column (keys %$columns) {
            next if $role_groups::META{$column};
            $entry->{$column} = $perm->{$column} ? 1 : 0;
        }
        insert_role($config, $entry);
    }
    return scalar @templates;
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

#get role id by role name; role names are unique per project and studio
sub get_role_id ($$$$) {
    my ($config, $role, $project_id, $studio_id) = @_;
    return undef unless defined $role && defined $project_id && defined $studio_id;

    my $query = qq{
        select    id
        from     calcms_roles
        where     role=? and project_id=? and studio_id=?
    };
    my $dbh = db::connect($config);
    my $roles = db::get($dbh, $query, [$role, $project_id, $studio_id]);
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
    my $scope    = get_admin_scope($config, $user);
    my $global   = $scope->{global};
    my $admin_of = $scope->{projects};
    my %studio_admin_project = map { my ($p) = split /_/; ($p => 1) } keys %{ $scope->{studios} };
    my @roles = @{ db::get($dbh, q{
        select ur.project_id, ur.studio_id from calcms_user_roles ur, calcms_users u
        where ur.user_id=u.id and u.name=?}, [$user]) };
    my %has_role = map { join("_",$_->{project_id},$_->{studio_id}) => 1 } @roles;
    my %role_project = map { my ($p) = split /_/; ($p => 1) } keys %has_role;

    my @result;
    for my $project (@{ project::get($config) }) {
        my $pid = $project->{project_id};
        my $all = $global || $admin_of->{$pid};
        next unless $all || $role_project{$pid} || $studio_admin_project{$pid};
        for my $studio (@{ studios::get($config, { project_id => $pid }) }) {
            my $sid = $studio->{id};
            unless ($all || $scope->{studios}->{"${pid}_$sid"}) {
                next unless $has_role{"${pid}_$sid"};
                my $p = get_user_permissions($config, { user => $user, project_id => $pid, studio_id => $sid });
                next unless ($p->{$permission} // '') eq '1';
            }
            push @result, { project => $project, studio => $studio };
        }
    }
    return \@result;
}

# Rollenwechsel (auth::start_impersonation) gilt nur, solange der angemeldete Nutzer globaler Admin ist und das
# Konto, als das er arbeitet, existiert, nicht gesperrt und kein globaler Admin ist; sonst zurueck zum eigenen Konto
sub check_impersonation($$) {
    my ($config, $session) = @_;
    return unless defined $session->{real_user};
    my $target = get_users($config, { name => $session->{user} })->[0];
    return if is_global_admin($config, $session->{real_user})
        && $target && !$target->{disabled} && !global_admin_names($config)->{ $session->{user} };
    auth::stop_impersonation($config, $session);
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
    for my $key ('studio_id', 'project_id', 'studio', 'project', 'user', 'logout_url', 'impersonated_by') {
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
    $allow->{menu_my_overview}   = 1 if $allow->{read_series};
    $allow->{menu_calendar}      = 1 if $allow->{read_series};
    $allow->{menu_create_events} = 1 if $allow->{create_event_from_schedule} && $allow->{assign_series_events} && $allow->{read_event};
    $allow->{menu_notify}        = 1 if $allow->{read_event} && $allow->{notify_events};
    $allow->{menu_series}        = 1 if $allow->{read_series} || $allow->{menu_create_events};   # Sendereihen mit Sendungen anlegen

    my $any = sub { scalar grep { $allow->{$_} } @_ };
    $allow->{menu_group_program}   = 1 if $any->(qw(menu_calendar read_series read_comment menu_create_events menu_notify));
    $allow->{menu_group_operation} = 1 if $any->(qw(read_studio_timeslot_schedule read_schedule read_playout));
    # Stammdaten von Projekten und Studios sowie die globalen Hilfetexte: nur globale Admins
    if ($allow->{is_global_admin}) { $allow->{$_} = 1 for qw(create_project create_studio edit_help_texts) }
    $allow->{menu_users}           = 1 if $any->(qw(read_members manage_members is_admin));
    $allow->{menu_roles}           = 1 if $allow->{manage_roles};
    $allow->{menu_group_admin}     = 1 if $any->(qw(read_project read_studio menu_users menu_roles read_user_stats edit_help_texts));
    $allow->{menu_group_manage}    = 1 if $any->(qw(read_studio_timeslot_schedule read_schedule read_playout menu_group_admin));

    return $params;
}

#print error message
# ---- Rechte in CGIs (einheitlich, ohne Warnungen bei fehlenden Rechten) ----

# hat der Request das Recht? (1/0)
sub allowed($$) {
    my ($request, $permission) = @_;
    return (($request->{permissions}->{$permission} // '') eq '1') ? 1 : 0;
}

# Abbruch mit PermissionError, wenn eines der Rechte fehlt
sub require_permission($@) {
    my ($request, @permissions) = @_;
    for my $permission (@permissions) {
        raise('PermissionError', 'error_missing_permission', $permission) unless allowed($request, $permission);
    }
    return 1;
}

# Abbruch mit PermissionError, wenn keines der Rechte vorhanden ist
sub require_any_permission($@) {
    my ($request, @permissions) = @_;
    return 1 if grep { allowed($request, $_) } @permissions;
    raise('PermissionError', 'error_missing_permission', @permissions);
}

sub is_global_admin_request($) {
    my ($request) = @_;
    return allowed($request, 'is_global_admin');
}

# übersetzte Fehlermeldungen: deny($loc, 'key', @args) / fail($loc, 'key', @args)
sub deny($$@) { _throw_text('PermissionError', &localization::text(@_)) }
sub fail($$@) { _throw_text('UserError', &localization::text(@_)) }

sub _throw_text {
    my ($class, $text) = @_;
    my $e = $class->new(error => $text);
    $e->{is_translated} = 1;
    $e->rethrow;
}

# Fehlermeldung mit Textschlüssel aus errors.json, wo Sprache bzw. $loc nicht bekannt sind (Bibliothek):
#   uac::raise('ParamError', 'error_duration_range', 1, 1440)
# Übersetzt wird erst bei der Ausgabe (user_message); im Server-Log stehen Schlüssel und Werte.
sub raise($$@) {
    my ($class, $key, @args) = @_;
    my $e = $class->new(error => join(' ', $key, map { $_ // '' } @args));
    $e->{text_key}  = $key;
    $e->{text_args} = [@args];
    $e->rethrow;
}

# Text eines Fehlers für den Nutzer, in seiner Sprache: Texte von deny/fail unverändert, Schlüssel von raise übersetzt,
# alles andere (technische Fehler der Bibliothek, englisch) mit einer allgemeinen Meldung davor.
sub user_message {
    my ($config, $user, $e) = @_;
    my $object = blessed $e && !$e->isa('APR::Request::Error') ? $e : undef;
    my $detail = $object ? ($object->can('error') ? $object->error : undef) // "$e"
        : blessed $e ? $e->{func} // "$e" : "$e";
    $detail =~ s/\s+at \S+ line \d+\.?\s*\z//;
    $detail =~ s/\s+\z//;
    return $detail if $object && $object->{is_translated};

    my $loc = eval { localization::get($config, { user => $user, file => 'errors' }) } or return $detail;
    if ($object && (my $key = $object->{text_key})) {
        my @args = @{ $object->{text_args} };
        if ($key eq 'error_missing_permission') {
            # Namen der Rechte wie auf der Rollenseite; auch "recht (Projekt/Studio)" aus takeovers.pm
            my $roles = eval { localization::get($config, { user => $user, file => 'roles' }) } // {};
            @args = join ', ', map { s/^(\w+)/$roles->{"label_$1"} \/\/ $1/er } @args;
        }
        return localization::text($loc, $key, @args);
    }
    return localization::text($loc, 'error_permission') if $object && $object->isa('PermissionError');
    return localization::text($loc, 'error_database')   if $object && $object->isa('DatabaseError');
    return localization::text($loc, 'error_technical', $detail);
}

# ---- Seitenaufbau ----

# Seitenkopf: Templates mit Menü-Texten (menu.json) und Rechten (.allow.*) ausgeben.
#   uac::page_header($config, $session, $request)                                   -> default.html
#   uac::page_header($config, $session, $request, 'default.html', 'x-header.html')  -> beide nacheinander
#   uac::page_header($config, $session, $request, 'series-header.html')             -> bindet default.html selbst ein
#   erstes Argument nach $request optional { loc => 'menu,calendar' } für zusätzliche Textdateien
sub page_header($$$@) {
    my ($config, $session, $request, @templates) = @_;
    my $options = ref $templates[0] eq 'HASH' ? shift @templates : {};
    @templates = ('default.html') unless @templates;
    my $params = $request->{params}->{checked} //= {};
    my $header_params = set_template_permissions($request->{permissions}, $params);
    # Sitzungsdauer fuer js/default.js (Session): Hinweis vor Ablauf, danach zum Anmelden
    $header_params->{session_timeout} = $session->{timeout} // '';
    $header_params->{loc} = localization::get($config, {
        user => $session->{user} // $request->{user},
        file => $options->{loc} // 'menu'
    });
    # Einstellungen der Oberflaeche (js/user-prefs.js); beim Rollenwechsel nicht, sonst aenderte man die des anderen
    my $user = $session->{user} // $request->{user};
    if ($user && !defined $session->{real_user}) {
        $header_params->{ui_user}  = $user;
        $header_params->{ui_prefs} = JSON->new->canonical->encode(user_settings::get_pref($config, $user, 'ui'));
    }
    return join '', map { template::process($config, template::check($config, $_), $header_params) } @templates;
}

# Aktion aufrufen: uac::dispatch($request, { list => \&list, save => \&save }, $config, @args)
# unbekannte Aktion -> ActionError; Aufruf: $handler->($config, $request, @args)
sub dispatch($$$@) {
    my ($request, $actions, $config, @args) = @_;
    my $action = $request->{params}->{checked}->{action} // '';
    my $handler = $actions->{$action};
    ActionError->throw(error => "invalid action <$action>") unless $handler;
    return $handler->($config, $request, @args);
}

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
    my ($config, $request, $user);     # auch im catch: Meldungen in der Sprache des Nutzers
    try {
        my ($params, $fh) = params::get($r, $options);
        $config = config::get('../config/config.cgi');
        my $error ;
        my $session = try {
            return auth::get_session($config, $params);
        } catch {
            if (blessed $_ and $_->isa('LogoutDone')) {
                # Redirect wurde bereits ausgegeben (auth::logout, auth::end_impersonation) - keine zweite Antwort anhängen,
                # sonst landet das Anmeldeformular samt Kopfzeilen als Text im Body
                $error = ' ';
            } elsif (blessed $_ and ($_->isa('AuthError') or $_->isa('SessionError'))) {
                # kein Cookie (please_login) oder Sitzung serverseitig abgelaufen (SessionError).
                # JSON: 401, die Seite leitet dann einmalig zum Anmelden um (js/context.js, Session).
                if (params::is_json) {
                    $error = "Status: 401\n" . uac::json({ error => 'login_required' });
                } else {
                    my $message = $_->isa('SessionError') ? 'session_expired' : ($_->message // $_->error);
                    $error = auth::show_login_form($config, '', $message);
                }
            } else {
                # technischer Fehler schon bei der Anmeldung (z. B. Datenbank nicht erreichbar): Ursache ins
                # Server-Log; die Antwort braucht Kopfzeilen und nennt Unangemeldeten keine Einzelheiten
                my $detail = blessed $_ && $_->can('error') ? $_->error // "$_" : "$_";
                $detail =~ s/\s+\z//;
                warn "error: $detail\n";
                $error = "Status: 512\n" . uac::json({ error => 'server error, see the server log for details' });
            }
        };
        return '' if defined $error && $error eq ' ';
        return $error if $error;
        $params = $session->{params};
        $user   = $session->{user};

        # Rollenwechsel: ab hier gilt das Konto, als das der globale Admin arbeitet ($session->{user})
        uac::check_impersonation($config, $session);

        # check valid user
        my $account = uac::get_user($config, $session->{user});
        raise('PermissionError', 'error_account_disabled') if $account->{disabled};

        # the one and only validation of project_id / studio_id
        my $user_presets = uac::get_user_presets($config, {
            user       => $session->{user},
            project_id => $params->{project_id},
            studio_id  => $params->{studio_id},
            context    => $options->{context},
        });
        $user_presets->{impersonated_by} = $session->{real_user} if defined $session->{real_user};

        my $checked = $check_params->($config, $params);

        # schreibende Aktionen nur per POST
        # options->{post}: Liste der Aktionen, die POST verlangen, oder '*' fuer jede Anfrage
        if (my $post = $options->{post}) {
            my $action = $checked->{action} // '';
            my $needs_post = ref $post ? (grep { $_ eq $action } @$post) : 1;
            if ($needs_post && params::method($r) ne 'POST') {
                return "Status: 405\nAllow: POST\n"
                  . uac::json({ error => "action <$action> requires POST" });
            }
        }
        # Rollenwechsel: schreibende Anfragen im Server-Log dem angemeldeten Admin zuordnen
        warn sprintf("impersonation: %s as %s: %s action=%s\n", $session->{real_user}, $session->{user},
            (split m{/}, $0)[-1], $checked->{action} // '')
            if defined $session->{real_user} && params::method($r) eq 'POST';

        if (defined $user_presets->{project_id}) {
            # validated values are authoritative, whatever check_params did
            $checked->{project_id}   = $user_presets->{project_id};
            $checked->{studio_id}    = $user_presets->{studio_id};
            $checked->{context_mode} = $user_presets->{context_mode};
        }

        $request = {
            url    => $ENV{QUERY_STRING} || '',
            params => { original => $params, checked => $checked },
        };
        $request = uac::prepare_request($request, $user_presets);
        return $main->($config, $session, $params, $user_presets, $request, $fh);
    } catch {
        my $e = $_;
        return context::error_response($e) if blessed $e && $e->isa('ContextError');
        # Text länger als die Spalte (db::check_lengths): Meldung über Textschlüssel
        if (blessed $e && $e->isa('LengthError') && $config && $request) {
            my $loc = try { localization::for_request($config, $request) } catch { +{} };
            my $message = localization::text($loc, 'error_field_too_long', $e->column, $e->max);
            @_ = (\$message);     # error_handler: Text als Skalar-Referenz
        } elsif ($config && $user && !(blessed $e && $e->isa('APR::Error'))) {
            my $message = user_message($config, $user, $e);
            warn 'error: ' . (blessed $e && $e->can('error') ? $e->error // $e : $e) . "\n";     # Original ins Log
            @_ = (\$message);
        }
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
