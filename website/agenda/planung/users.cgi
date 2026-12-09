#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use utf8;

use Data::Dumper;
use Scalar::Util qw(blessed);
use Try::Tiny;
use Exception::Class qw(ActionError ParamError PermissionError UserError);

use config();
use entry();
use log();
use time();
use template();
use auth();
use uac();
use db();
use studios();
use params();
use localization();
use password_requests();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

# GET  users.cgi                                  Seite (Geruest), Nutzer kommen per JSON
# GET  users.cgi?json=1&action=list               Nutzer, Rollen und Rechte des aktuellen Projekts/Studios
# POST users.cgi json=1 action=save               Nutzer anlegen (ohne user_id) oder aendern
# POST users.cgi json=1 action=assign             Rollen des Nutzers im aktuellen Studio setzen (role_ids=1,2,3)
# POST users.cgi json=1 action=delete             Nutzer loeschen
#
# Alle Rechte gelten fuer das validierte Projekt/Studio (uac::init, context strict).
# Die Entscheidungen werden hier im Server getroffen; das JSON enthaelt nur, was der Browser anzeigen darf.
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    if ($params->{json}) {
        my $action = $params->{action} // 'list';
        return uac::json(list_users($config, $request)) if $action eq 'list';
        return uac::json(save_user($config, $request))  if $action eq 'save';
        return uac::json(assign_roles($config, $request)) if $action eq 'assign';
        return uac::json(delete_user($config, $request)) if $action eq 'delete';
        ActionError->throw(error => 'invalid action');
    }

    my $headerParams = uac::set_template_permissions($request->{permissions}, $params);
    $headerParams->{loc} = localization::get($config, { user => $session->{user}, file => 'menu.po' });
    my $out = template::process($config, template::check($config, 'default.html'), $headerParams);

    if (($params->{action} // '') eq 'change_password') {
        return $out . change_password($config, $request, $session->{user});
    }
    return $out . show_users($config, $request);
}

# ---------------------------------------------------------------- helpers

sub get_loc {
    my ($config, $request) = @_;
    return localization::get($config, { user => $request->{user}, file => 'users.po,all.po' });
}

# Fehlertext kommt aus der po-Datei (users.po); fehlt der Schluessel, erscheint der Schluessel
sub deny {
    my ($loc, $key, @args) = @_;
    my $text = $loc->{$key} // $key;
    $text =~ s/\{(\d+)\}/$args[$1] \/\/ ''/ge;
    PermissionError->throw(error => $text);
}

sub fail {
    my ($loc, $key, @args) = @_;
    my $text = $loc->{$key} // $key;
    $text =~ s/\{(\d+)\}/$args[$1] \/\/ ''/ge;
    UserError->throw(error => $text);
}

sub allowed {
    my ($request, $permission) = @_;
    return (($request->{permissions}->{$permission} // '') eq '1') ? 1 : 0;
}

# Nutzer, die der Anwender in diesem Projekt/Studio verwalten bzw. einsehen darf:
#  - globaler Admin: alle
#  - Projekt-Admin: Nutzer mit Rolle im Projekt, selbst angelegte
#  - sonst:        Nutzer mit Rolle in diesem Studio, selbst angelegte
#  - Admins (global, dieses Projekt) sind fuer alle sichtbar, aber nur lesbar (Admins haben keine Rollenzeilen)
sub scope_users {
    my ($config, $request) = @_;
    my $perm = $request->{permissions};
    my $p    = $request->{params}->{checked};
    my $dbh  = db::connect($config);
    my $cols = 'u.id, u.name, u.full_name, u.email, u.disabled, u.created_by, u.global_admin';

    return db::get($dbh, "select $cols from calcms_users u", [])
        if $perm->{is_global_admin};

    my (@or, @bind);
    push @or,   'u.global_admin=1';
    push @or,   'u.id in (select user_id from calcms_project_admins where project_id=?)';
    push @bind, $p->{project_id};
    if ($perm->{is_project_admin}) {
        push @or,   'u.id in (select user_id from calcms_user_roles where project_id=?)';
        push @bind, $p->{project_id};
    } else {
        push @or,   'u.id in (select user_id from calcms_user_roles where project_id=? and studio_id=?)';
        push @bind, $p->{project_id}, $p->{studio_id};
    }
    push @or,   'u.created_by=?';
    push @bind, $request->{user};
    my $where = join(' or ', @or);
    return db::get($dbh, "select $cols from calcms_users u where $where", \@bind);
}

# darf der Anwender diesen Nutzer in diesem Kontext ueberhaupt sehen/bearbeiten?
sub user_in_scope {
    my ($config, $request, $user_id) = @_;
    return 0 unless ($user_id // '') =~ /^\d+$/;
    return scalar(grep { $_->{id} == $user_id } @{ scope_users($config, $request) }) ? 1 : 0;
}

# Rechte fuer das aktuelle Studio duerfen auch Nutzern gegeben werden, die hier noch keine haben
# (Nutzer arbeiten in mehreren Projekten/Studios). Admins brauchen keine Rollen.
sub user_assignable {
    my ($config, $request, $user_id) = @_;
    return 0 unless ($user_id // '') =~ /^\d+$/;
    my $dbh = db::connect($config);
    my $u = db::get($dbh, 'select global_admin from calcms_users where id=?', [$user_id])->[0] or return 0;
    return 0 if $u->{global_admin};
    my $pa = db::get($dbh, 'select 1 from calcms_project_admins where user_id=? and project_id=?',
        [ $user_id, $request->{params}->{checked}->{project_id} ]);
    return @$pa ? 0 : 1;
}

sub my_user_id {
    my ($config, $request) = @_;
    return uac::get_user_id($config, $request->{user});
}

# ---------------------------------------------------------------- list

sub list_users {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    deny($loc, 'error_not_allowed') unless allowed($request, 'read_user');

    my $perm = $request->{permissions};
    my $p    = $request->{params}->{checked};
    my ($pid, $sid) = ($p->{project_id}, $p->{studio_id});
    my $my_level = $perm->{level} // 0;
    my $is_admin = $perm->{is_admin} ? 1 : 0;
    my $my_id    = my_user_id($config, $request);

    my $roles = uac::get_roles($config, { project_id => $pid, studio_id => $sid });
    my %level_of = map { $_->{id} => $_->{level} // 0 } @$roles;
    my @roles_out = map {
        +{
            id         => $_->{id},
            role       => $_->{role},
            level      => $_->{level} // 0,
            admin      => $_->{admin} ? 1 : 0,
            assignable => ($is_admin || (!$_->{admin} && ($_->{level} // 0) < $my_level)) ? 1 : 0,
        }
    } sort { ($b->{level} // 0) <=> ($a->{level} // 0) || $a->{role} cmp $b->{role} } @$roles;

    my $dbh  = db::connect($config);
    my $rows = db::get($dbh,
        'select user_id, role_id from calcms_user_roles where project_id=? and studio_id=?', [ $pid, $sid ]);
    my %role_ids;
    push @{ $role_ids{ $_->{user_id} } }, $_->{role_id} for grep { exists $level_of{ $_->{role_id} } } @$rows;

    my $can_update_user = allowed($request, 'update_user');
    my $can_delete_user = allowed($request, 'delete_user');
    my $can_disable     = allowed($request, 'disable_user');
    my $can_roles       = allowed($request, 'update_user_role');

    my %project_admin = map { $_->{user_id} => 1 }
        @{ db::get($dbh, 'select user_id from calcms_project_admins where project_id=?', [$pid]) };

    my @scope = @{ scope_users($config, $request) };
    my %in_scope = map { $_->{id} => 1 } @scope;
    # weitere Nutzer (ohne Rechte in diesem Studio), nur auf Wunsch und nur fuer Anwender, die Rechte vergeben duerfen
    my @others;
    if ($p->{others} && $can_roles) {
        @others = grep { !$in_scope{ $_->{id} } } @{ db::get($dbh,
            'select id, name, full_name, disabled, global_admin from calcms_users where global_admin=0 and coalesce(disabled,0)=0', []) };
    }

    # Sendereihen der Nutzer in diesem Projekt/Studio (nur mit Recht read_series)
    my %series_of;
    if (allowed($request, 'read_series')) {
        my $rows = db::get($dbh, q{
            select us.user_id, s.id series_id, s.series_name, s.title, s.has_single_events
            from calcms_user_series us, calcms_series s
            where us.series_id=s.id and us.project_id=? and us.studio_id=?}, [ $pid, $sid ]);
        for my $row (sort { lc($a->{series_name} // $a->{title} // '') cmp lc($b->{series_name} // $b->{title} // '') } @$rows) {
            push @{ $series_of{ $row->{user_id} } }, {
                id     => $row->{series_id},
                name   => join(' - ', grep { defined $_ && $_ ne '' } @$row{qw(series_name title)}),
                single => $row->{has_single_events} ? 1 : 0,
            };
        }
    }

    my @users;
    for my $u (@scope, @others) {
        my $other = $in_scope{ $u->{id} } ? 0 : 1;
        my $ids = $role_ids{ $u->{id} } // [];
        my $target_level = 0;
        for (@$ids) { $target_level = $level_of{$_} if $level_of{$_} > $target_level }
        my $manage = $other ? 0 : (uac::can_manage_user($config, $perm, $request->{user}, $u->{id}) ? 1 : 0);
        my $admin  = $u->{global_admin} ? 'global' : $project_admin{ $u->{id} } ? 'project' : '';
        my $self   = (defined $my_id && $my_id == $u->{id}) ? 1 : 0;
        my $item = {
            id          => $u->{id},
            name        => $u->{name},
            full_name   => $u->{full_name} // '',
            disabled    => $u->{disabled} ? 1 : 0,
            self        => $self,
            role_ids    => $ids,
            series      => $series_of{ $u->{id} } // [],
            can_update  => ($can_update_user && $manage) ? 1 : 0,
            can_delete  => ($can_delete_user && $manage && !$self) ? 1 : 0,
            can_disable => ($can_disable && $manage && !$self) ? 1 : 0,
            can_roles   => ($can_roles && !$admin && ($is_admin || $target_level < $my_level)) ? 1 : 0,
        };
        $item->{admin} = $admin if $admin;
        $item->{other} = 1 if $other;
        $item->{email} = $u->{email} if $manage;      # e-mail only for accounts inside my scope
        push @users, $item;
    }

    return {
        project_id => $pid,
        studio_id  => $sid,
        can        => { create_user => allowed($request, 'create_user'), update_user_role => $can_roles },
        roles      => \@roles_out,
        users      => [ sort { lc($a->{name}) cmp lc($b->{name}) } @users ],
    };
}

# ---------------------------------------------------------------- roles

# prueft alle Aenderungen, bevor etwas geschrieben wird; $user_id ist undef bei neuen Nutzern
sub plan_role_changes {
    my ($config, $request, $user_id, $wanted) = @_;
    my $loc  = get_loc($config, $request);
    my $perm = $request->{permissions};
    my $p    = $request->{params}->{checked};
    deny($loc, 'error_not_allowed') unless allowed($request, 'update_user_role');

    my $roles = uac::get_roles($config, { project_id => $p->{project_id}, studio_id => $p->{studio_id} });
    my %role_by_id = map { $_->{id} => $_ } @$roles;
    for my $id (keys %$wanted) {
        deny($loc, 'error_role_unknown') unless $role_by_id{$id};      # nur Rollen dieses Studios
    }

    my %current;
    if (defined $user_id) {
        my $user_roles = uac::get_user_roles($config,
            { project_id => $p->{project_id}, studio_id => $p->{studio_id}, user_id => $user_id });
        %current = map { $_->{id} => $_ } @$user_roles;
    }
    my $max_user_level = 0;
    for (values %current) { $max_user_level = $_->{level} if ($_->{level} // 0) > $max_user_level }

    my @add    = grep { !$current{$_} } sort { $a <=> $b } keys %$wanted;
    my @remove = grep { !$wanted->{$_} && $role_by_id{$_} } sort { $a <=> $b } keys %current;

    unless ($perm->{is_admin}) {
        my $my_level = $perm->{level} // 0;
        for my $id (@add, @remove) {
            my $role = $role_by_id{$id};
            deny($loc, 'error_role_level', $role->{role})
                if $role->{admin} || ($role->{level} // 0) >= $my_level || $max_user_level >= $my_level;
        }
    }
    return { add => \@add, remove => \@remove };
}

sub execute_role_changes {
    my ($config, $request, $user_id, $plan) = @_;
    my $p = $request->{params}->{checked};
    local $config->{access}->{write} = 1;
    for my $role_id (@{ $plan->{remove} }) {
        uac::remove_user_role($config,
            { project_id => $p->{project_id}, studio_id => $p->{studio_id}, user_id => $user_id, role_id => $role_id });
    }
    for my $role_id (@{ $plan->{add} }) {
        uac::assign_user_role($config,
            { project_id => $p->{project_id}, studio_id => $p->{studio_id}, user_id => $user_id, role_id => $role_id });
    }
}

sub assign_roles {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    my $p   = $request->{params}->{checked};
    deny($loc, 'error_not_allowed') unless allowed($request, 'update_user_role');
    deny($loc, 'error_user_not_found') unless user_assignable($config, $request, $p->{user_id});
    my $plan = plan_role_changes($config, $request, $p->{user_id}, $p->{role_ids} // {});
    execute_role_changes($config, $request, $p->{user_id}, $plan);
    return { status => 'assigned', user_id => $p->{user_id} };
}

# ---------------------------------------------------------------- create / update / delete

sub check_user_fields {
    my ($loc, $config, $p, $user_id) = @_;
    my $email = $p->{user_email} // '';
    fail($loc, 'error_email_invalid')
        unless $email =~ /^[a-zA-Z0-9._%+\-]+@([a-zA-Z0-9\-]+\.)+[A-Za-z]{2,}$/ && length($email) <= 300;
    for my $u (@{ uac::get_users($config, { email => $email }) }) {
        fail($loc, 'error_email_exists') if !defined $user_id || $u->{id} != $user_id;
    }
    fail($loc, 'error_full_name_invalid') if length($p->{user_full_name} // '') > 30;
}

sub save_user {
    my ($config, $request) = @_;
    my $loc  = get_loc($config, $request);
    my $p    = $request->{params}->{checked};
    my $perm = $request->{permissions};
    my $id   = $p->{user_id};

    return (defined $id && $id ne '')
        ? update_user($config, $request, $loc)
        : create_user($config, $request, $loc);
}

sub create_user {
    my ($config, $request, $loc) = @_;
    my $p = $request->{params}->{checked};
    deny($loc, 'error_not_allowed') unless allowed($request, 'create_user');

    my $name = $p->{user_name} // '';
    fail($loc, 'error_name_invalid') unless $name =~ /^[A-Za-z0-9._@\-]{2,30}$/;
    fail($loc, 'error_name_exists') if @{ uac::get_users($config, { name => $name }) };
    check_user_fields($loc, $config, $p, undef);

    my $error = password_requests::isPasswordInvalid($p->{user_password});
    fail($loc, 'error_password_invalid', $error) if $error;
    fail($loc, 'error_password_mismatch') if ($p->{user_password} // '') ne ($p->{user_password2} // '');

    # Rollen zuerst pruefen, damit kein halb angelegter Nutzer entsteht
    my $plan;
    my $wanted = $p->{role_ids} // {};
    if (%$wanted) {
        $plan = plan_role_changes($config, $request, undef, $wanted);
    }

    my $crypt = auth::crypt_password($p->{user_password});
    my $user = {
        name       => $name,
        full_name  => $p->{user_full_name} // '',
        email      => $p->{user_email},
        salt       => $crypt->{salt},
        pass       => $crypt->{crypt},
        created_by => $request->{user},
    };
    $user->{disabled} = $p->{disabled} ? 1 : 0 if allowed($request, 'disable_user');

    {
        local $config->{access}->{write} = 1;
        uac::insert_user($config, $user);
    }
    my $user_id = uac::get_user_id($config, $name);
    execute_role_changes($config, $request, $user_id, $plan) if $plan && defined $user_id;
    return { status => 'created', user_id => $user_id };
}

sub update_user {
    my ($config, $request, $loc) = @_;
    my $p    = $request->{params}->{checked};
    my $perm = $request->{permissions};
    my $id   = $p->{user_id};

    deny($loc, 'error_not_allowed') unless allowed($request, 'update_user');
    deny($loc, 'error_user_not_found') unless user_in_scope($config, $request, $id);
    deny($loc, 'error_not_allowed') unless uac::can_manage_user($config, $perm, $request->{user}, $id);
    check_user_fields($loc, $config, $p, $id);

    my $user = { id => $id, full_name => $p->{user_full_name} // '', email => $p->{user_email} };
    if (allowed($request, 'disable_user') && defined $p->{disabled}) {
        my $disable = $p->{disabled} ? 1 : 0;
        fail($loc, 'error_self_action') if $disable && (my_user_id($config, $request) // -1) == $id;
        $user->{disabled} = $disable;
    }
    local $config->{access}->{write} = 1;
    uac::update_user($config, $user);
    return { status => 'updated', user_id => $id };
}

sub delete_user {
    my ($config, $request) = @_;
    my $loc  = get_loc($config, $request);
    my $p    = $request->{params}->{checked};
    my $perm = $request->{permissions};
    my $id   = $p->{user_id};

    deny($loc, 'error_not_allowed') unless allowed($request, 'delete_user');
    deny($loc, 'error_user_not_found') unless user_in_scope($config, $request, $id);
    deny($loc, 'error_not_allowed') unless uac::can_manage_user($config, $perm, $request->{user}, $id);
    fail($loc, 'error_self_action') if (my_user_id($config, $request) // -1) == $id;

    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    db::put($dbh, 'delete from calcms_user_roles where user_id=?',     [$id]);
    db::put($dbh, 'delete from calcms_project_admins where user_id=?', [$id]);
    uac::delete_user($config, $id);
    return { status => 'deleted', user_id => $id };
}

# ---------------------------------------------------------------- html

# nur das Geruest: Menue, Farben, Texte; Liste und Dialoge baut js/users.js
sub show_users {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    my $loc    = get_loc($config, $request);
    deny($loc, 'error_not_allowed') unless allowed($request, 'read_user');

    $params->{loc} = $loc;
    uac::set_template_permissions($request->{permissions}, $params);
    my $out = template::process($config, $params->{template}, $params);
    $out .= qq{</main></body></html>};
    return $out;
}

sub change_password {
    my $config   = shift;
    my $request  = shift;
    my $userName = shift;

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};

    my $result = password_requests::changePassword($config, $request, $userName);

    $params->{errors} = $result->{error}   if defined $result->{error};
    $params->{info}   = $result->{success} if defined $result->{success};
    $params->{loc} = localization::get($config, { user => $params->{presets}->{user}, file => 'users.po' });
    uac::set_template_permissions($permissions, $params);

    return template::process($config, template::check($config, 'change-password'), $params);
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};

    $checked->{template} = template::check($config, $params->{template}, 'users');

    entry::set_numbers($checked, $params, [
        'project_id', 'user_id', 'default_studio_id', 'studio_id', 'disabled', 'json', 'others']);

    entry::set_strings($checked, $params,
        [ 'user_name', 'user_full_name', 'user_email', 'user_password', 'user_password2' ]
    );
    for my $key ('user_name', 'user_full_name', 'user_email') {
        next unless defined $checked->{$key};
        $checked->{$key} =~ s/^\s+|\s+$//g;
    }

    $checked->{action} = entry::element_of($params->{action},
        ['list', 'save', 'assign', 'delete', 'change_password']);

    # role_ids=1,2,3 (leer = alle Rollen entfernen); fehlt der Parameter, bleibt role_ids undef
    if (defined $params->{role_ids}) {
        $checked->{role_ids} = { map { $_ => 1 } grep { /^\d+$/ } split /,/, $params->{role_ids} };
    }
    return $checked;
}

#do not delete last line!
1;
