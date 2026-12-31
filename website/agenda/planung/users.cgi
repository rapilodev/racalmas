#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use utf8;

use Data::Dumper;
use Scalar::Util qw(blessed);
use Try::Tiny;
use List::Util qw(max);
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
use ldap_auth();
use Session::Token();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict', post => [ 'save', 'assign', 'delete', 'admin', 'impersonate' ]});

# GET  users.cgi                                  Seite (Geruest), Nutzer kommen per JSON
# GET  users.cgi?action=edit&uid=          Seite zum Bearbeiten eines Nutzers
# GET  users.cgi?action=list               Nutzer, Rollen und Rechte des aktuellen Projekts/Studios
# POST users.cgi action=save               Nutzer anlegen (ohne user_id) oder aendern
# POST users.cgi action=assign             Rollen des Nutzers im aktuellen Studio setzen (role_ids=1,2,3)
# POST users.cgi action=delete             Nutzer loeschen (nur globale Admins)
# POST users.cgi action=admin              Admin fuer Projekt/Studio setzen (user_id, scope=project|studio, on=0|1)
# POST users.cgi action=impersonate        Rollenwechsel: als Nutzer user_id arbeiten (nur globale Admins);
#                                          zurueck mit authAction=end_impersonation (auth.pm)
#
# Alle Rechte gelten fuer das validierte Projekt/Studio (uac::init, context strict).
# Die Entscheidungen werden hier im Server getroffen; das JSON enthaelt nur, was der Browser anzeigen darf.
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    if (params::is_json()) {
        $params->{action} //= 'list';
        return uac::json(uac::dispatch($request, {
            list   => \&list_users,
            save   => \&save_user,
            assign => \&assign_roles,
            delete => \&delete_user,
            admin  => \&set_admin,
            impersonate => \&impersonate,
        }, $config, $session));
    }

    my $out = uac::page_header($config, $session, $request);

    return $out . show_users($config, $request);
}

# ---------------------------------------------------------------- helpers

# Texte dieser Seite (users.json + all.json); Helfer: localization::text, uac::deny, uac::fail, uac::allowed
sub get_loc { return localization::for_request($_[0], $_[1], 'users') }

# Mitglieder verwalten: Reichweite = hoechste Rolle mit manage_members (Admins: Admin-Rang)
sub manage_rank {
    my ($request) = @_;
    return $request->{permissions}->{manage_rank} // 0;
}

sub can_read_members {
    my ($request) = @_;
    return (uac::allowed($request, 'read_members') || manage_rank($request) > 0 || uac::allowed($request, 'is_admin')) ? 1 : 0;
}

# Nutzer, die der Anwender in diesem Projekt/Studio sieht:
#  - globaler Admin: alle
#  - Projekt-Admin: Nutzer mit Rolle im Projekt, Admins des Projekts und seiner Studios, selbst angelegte
#  - sonst:        Nutzer mit Rolle in diesem Studio, Studio-Admins dieses Studios, selbst angelegte
# Projekt- und globale Admins erscheinen in Studio-Listen nicht automatisch.
sub scope_users {
    my ($config, $request) = @_;
    my $perm = $request->{permissions};
    my $p    = $request->{params}->{checked};
    my $dbh  = db::connect($config);
    my $cols = 'u.id, u.name, u.full_name, u.email, u.disabled, u.created_by';

    return db::get($dbh, "select $cols from calcms_users u", [])
        if $perm->{is_global_admin};

    my (@or, @bind);
    if ($perm->{is_project_admin}) {
        push @or,   'u.id in (select user_id from calcms_user_roles where project_id=?)';
        push @or,   'u.id in (select user_id from calcms_studio_admins where project_id=?)';
        push @or,   'u.id in (select user_id from calcms_project_admins where project_id=?)';
        push @bind, ($p->{project_id}) x 3;
    } else {
        push @or,   'u.id in (select user_id from calcms_user_roles where project_id=? and studio_id=?)';
        push @or,   'u.id in (select user_id from calcms_studio_admins where project_id=? and studio_id=?)';
        push @bind, $p->{project_id}, $p->{studio_id}, $p->{project_id}, $p->{studio_id};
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

sub get_user_by_id {
    my ($config, $user_id) = @_;
    return undef unless ($user_id // '') =~ /^\d+$/;
    return db::get(db::connect($config), 'select id, name, disabled from calcms_users where id=?', [$user_id])->[0];
}

# Rollen fuer das aktuelle Studio duerfen auch Nutzern gegeben werden, die hier noch keine haben
# (Nutzer arbeiten in mehreren Projekten/Studios). Globale Admins bekommen keine Rollen.
sub user_assignable {
    my ($config, $request, $user_id) = @_;
    my $u = get_user_by_id($config, $user_id) or return 0;
    return uac::global_admin_names($config)->{ $u->{name} } ? 0 : 1;
}

sub my_user_id {
    my ($config, $request) = @_;
    return uac::get_user_id($config, $request->{user});
}

# ---------------------------------------------------------------- list

sub list_users {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    uac::deny($loc, 'error_not_allowed') unless can_read_members($request);

    my $perm   = $request->{permissions};
    my $p      = $request->{params}->{checked};
    my ($pid, $sid) = ($p->{project_id}, $p->{studio_id});
    my $manage = manage_rank($request);
    my $my_id  = my_user_id($config, $request);

    my $roles = uac::get_roles($config, { project_id => $pid, studio_id => $sid });
    my %level_of = map { $_->{id} => $_->{level} // 0 } @$roles;
    my @roles_out = map {
        +{
            id         => 0 + $_->{id},
            role       => $_->{role},
            level      => 0 + ($_->{level} // 0),
            assignable => (($_->{level} // 0) < $manage) ? 1 : 0,
        }
    } sort { ($b->{level} // 0) <=> ($a->{level} // 0) || $a->{role} cmp $b->{role} } @$roles;

    my $dbh  = db::connect($config);
    my $rows = db::get($dbh,
        'select user_id, role_id from calcms_user_roles where project_id=? and studio_id=?', [ $pid, $sid ]);
    my %role_ids;
    push @{ $role_ids{ $_->{user_id} } }, 0 + $_->{role_id} for grep { exists $level_of{ $_->{role_id} } } @$rows;

    my %global_name   = %{ uac::global_admin_names($config) };
    my %project_admin = map { $_ => 1 } @{ uac::get_project_admins($config, $pid) };
    my %studio_admin  = map { $_ => 1 } @{ uac::get_studio_admins($config, $pid, $sid) };

    my @scope = @{ scope_users($config, $request) };
    my %in_scope = map { $_->{id} => 1 } @scope;
    # weitere Nutzer (ohne Rechte in diesem Studio), nur auf Wunsch und nur fuer Anwender, die Mitglieder verwalten
    my @others;
    if ($p->{others} && $manage > 0) {
        @others = grep { !$in_scope{ $_->{id} } && !$global_name{ $_->{name} } } @{ db::get($dbh,
            'select id, name, full_name, disabled from calcms_users where coalesce(disabled,0)=0', []) };
    }

    # Sendereihen der Nutzer in diesem Projekt/Studio (nur mit Recht read_series)
    my %series_of;
    if (uac::allowed($request, 'read_series')) {
        my $rows = db::get($dbh, q{
            select us.user_id, s.id series_id, s.series_name, s.title, s.has_single_events
            from calcms_user_series us, calcms_series s
            where us.series_id=s.id and us.project_id=? and us.studio_id=?}, [ $pid, $sid ]);
        for my $row (sort { lc($a->{series_name} // $a->{title} // '') cmp lc($b->{series_name} // $b->{title} // '') } @$rows) {
            push @{ $series_of{ $row->{user_id} } }, {
                id     => 0 + $row->{series_id},
                name   => join(' - ', grep { defined $_ && $_ ne '' } @$row{qw(series_name title)}),
                single => $row->{has_single_events} ? 1 : 0,
            };
        }
    }

    my @users;
    for my $u (@scope, @others) {
        my $other  = $in_scope{ $u->{id} } ? 0 : 1;
        my $ids    = $role_ids{ $u->{id} } // [];
        my $self   = (defined $my_id && $my_id == $u->{id}) ? 1 : 0;
        my $global = $global_name{ $u->{name} } ? 1 : 0;
        my $admin  = $global ? 'global' : $project_admin{ $u->{id} } ? 'project' : $studio_admin{ $u->{id} } ? 'studio' : '';
        my $rank   = $global ? uac::RANK_GLOBAL_ADMIN()
                   : $project_admin{ $u->{id} } ? uac::RANK_PROJECT_ADMIN()
                   : $studio_admin{ $u->{id} }  ? uac::RANK_STUDIO_ADMIN()
                   : max(0, map { $level_of{$_} } @$ids);
        my $manage_user = $other ? 0 : (uac::can_manage_user($config, $perm, $request->{user}, $u->{id}) ? 1 : 0);
        my $item = {
            id          => 0 + $u->{id},
            name        => $u->{name},
            full_name   => $u->{full_name} // '',
            disabled    => $u->{disabled} ? 1 : 0,
            self        => $self,
            role_ids    => $ids,
            series      => $series_of{ $u->{id} } // [],
            can_update  => $manage_user,
            can_disable => ($manage_user && !$self) ? 1 : 0,
            can_delete  => ($perm->{is_global_admin} && !$self && !$global) ? 1 : 0,
            can_roles   => ($manage > 0 && !$self && !$global && $rank < $manage) ? 1 : 0,
            can_studio_admin  => ($perm->{is_project_admin} && !$self && !$global && $admin ne 'project') ? 1 : 0,
            can_project_admin => ($perm->{is_global_admin} && !$self && !$global) ? 1 : 0,
            can_impersonate   => ($perm->{is_global_admin} && !$self && !$global && !$u->{disabled}) ? 1 : 0,
            studio_admin  => $studio_admin{ $u->{id} } ? 1 : 0,
            project_admin => $project_admin{ $u->{id} } ? 1 : 0,
        };
        $item->{lock_reason} = $self ? 'own' : $global ? 'global' : ($rank >= $manage && $manage > 0) ? 'rank' : '';
        $item->{admin} = $admin if $admin;
        $item->{other} = 1 if $other;
        $item->{email} = $u->{email} if $manage_user || $perm->{is_global_admin};
        push @users, $item;
    }

    return {
        project_id => $pid,
        studio_id  => $sid,
        ldap       => ldap_auth::is_enabled($config) ? 1 : 0,
        can        => {
            create_user    => ($manage > 0) ? 1 : 0,
            manage_members => ($manage > 0) ? 1 : 0,
            studio_admin   => $perm->{is_project_admin} ? 1 : 0,
            project_admin  => $perm->{is_global_admin} ? 1 : 0,
        },
        roles => \@roles_out,
        users => [ sort { lc($a->{name}) cmp lc($b->{name}) } @users ],
    };
}

# ---------------------------------------------------------------- roles

# prueft alle Aenderungen, bevor etwas geschrieben wird; $user_id ist undef bei neuen Nutzern
#  - eigene Rollen aendert niemand selbst
#  - nur Rollen unterhalb der eigenen Verwaltungsrolle, nur bei Nutzern unterhalb davon
sub plan_role_changes {
    my ($config, $request, $user_id, $wanted) = @_;
    my $loc  = get_loc($config, $request);
    my $perm = $request->{permissions};
    my $p    = $request->{params}->{checked};
    uac::deny($loc, 'error_not_allowed') unless manage_rank($request) > 0;

    my $roles = uac::get_roles($config, { project_id => $p->{project_id}, studio_id => $p->{studio_id} });
    my %role_by_id = map { $_->{id} => $_ } @$roles;
    for my $id (keys %$wanted) {
        uac::deny($loc, 'error_role_unknown') unless $role_by_id{$id};      # nur Rollen dieses Studios
    }

    my %current;
    if (defined $user_id) {
        my $user_roles = uac::get_user_roles($config,
            { project_id => $p->{project_id}, studio_id => $p->{studio_id}, user_id => $user_id });
        %current = map { $_->{id} => $_ } @$user_roles;
    }

    my ($add, $remove) = entry::diff_ids([ keys %current ], $wanted);
    my @add    = @$add;
    my @remove = grep { $role_by_id{$_} } @$remove;
    return { add => [], remove => [] } unless @add || @remove;

    my $me = my_user_id($config, $request);
    uac::deny($loc, 'error_own_roles') if defined $user_id && defined $me && $me == $user_id;
    for my $id (@add, @remove) {
        my $role = $role_by_id{$id};
        uac::deny($loc, 'error_role_level', $role->{role})
            unless uac::can_assign_role($config, $perm, $me, $user_id, $role->{level});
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
    uac::deny($loc, 'error_not_allowed') unless manage_rank($request) > 0;
    uac::deny($loc, 'error_user_not_found') unless user_assignable($config, $request, $p->{user_id});
    my $plan = plan_role_changes($config, $request, $p->{user_id}, $p->{role_ids} // {});
    execute_role_changes($config, $request, $p->{user_id}, $plan);
    return { status => 'assigned', user_id => $p->{user_id} };
}

# ---------------------------------------------------------------- admins

# Admin fuer das aktuelle Projekt (nur globale Admins) oder das aktuelle Studio (Admins des Projekts)
sub set_admin {
    my ($config, $request) = @_;
    my $loc  = get_loc($config, $request);
    my $p    = $request->{params}->{checked};
    my $perm = $request->{permissions};
    my $scope = $p->{scope} // '';
    my $on    = $p->{on} ? 1 : 0;

    if ($scope eq 'project') {
        uac::deny($loc, 'error_not_allowed') unless $perm->{is_global_admin};
    } elsif ($scope eq 'studio') {
        uac::deny($loc, 'error_not_allowed') unless $perm->{is_project_admin};
    } else {
        uac::fail($loc, 'error_invalid_scope');
    }
    my $u = get_user_by_id($config, $p->{user_id}) or uac::deny($loc, 'error_user_not_found');
    uac::deny($loc, 'error_not_allowed') if uac::global_admin_names($config)->{ $u->{name} };
    uac::fail($loc, 'error_self_action') if (my_user_id($config, $request) // -1) == $u->{id};

    local $config->{access}->{write} = 1;
    if ($scope eq 'project') {
        uac::set_project_admin($config, $p->{project_id}, $u->{id}, $on);
    } else {
        uac::deny($loc, 'error_not_allowed')
            if scalar grep { $_ == $u->{id} } @{ uac::get_project_admins($config, $p->{project_id}) };
        uac::set_studio_admin($config, $p->{project_id}, $p->{studio_id}, $u->{id}, $on);
    }
    return { status => 'saved', user_id => 0 + $u->{id}, scope => $scope, on => $on };
}

# ---------------------------------------------------------------- Rollenwechsel

# Globale Admins sehen und bedienen calcms als ein anderer Nutzer, um dessen Einschraenkungen und
# Fehlermeldungen nachzuvollziehen. Ab der naechsten Anfrage gelten dessen Rechte und Sprache; was er
# speichert, steht unter dem Namen des Nutzers (das Server-Log nennt den Admin, uac::init).
# Nicht fuer globale Admins, gesperrte Konten und sich selbst; kein Wechsel aus einem Wechsel heraus.
sub impersonate {
    my ($config, $request, $session) = @_;
    my $loc = get_loc($config, $request);
    my $p   = $request->{params}->{checked};

    uac::deny($loc, 'error_not_allowed') unless uac::is_global_admin_request($request);
    uac::deny($loc, 'error_not_allowed') if defined $session->{real_user};
    my $u = get_user_by_id($config, $p->{user_id}) or uac::deny($loc, 'error_user_not_found');
    uac::deny($loc, 'error_impersonate_admin') if uac::global_admin_names($config)->{ $u->{name} };
    uac::fail($loc, 'error_self_action') if (my_user_id($config, $request) // -1) == $u->{id};
    uac::fail($loc, 'error_impersonate_disabled') if $u->{disabled};

    auth::start_impersonation($config, $session, $u->{name});
    return { status => 'impersonating', user_id => 0 + $u->{id}, user => $u->{name} };
}

# ---------------------------------------------------------------- create / update / delete

sub check_user_fields {
    my ($loc, $config, $p, $user_id) = @_;
    my $email = $p->{user_email} // '';
    uac::fail($loc, 'error_email_invalid')
        unless $email =~ /^[a-zA-Z0-9._%+\-]+@([a-zA-Z0-9\-]+\.)+[A-Za-z]{2,}$/ && length($email) <= 300;
    for my $u (@{ uac::get_users($config, { email => $email }) }) {
        uac::fail($loc, 'error_email_exists') if !defined $user_id || $u->{id} != $user_id;
    }
    uac::fail($loc, 'error_full_name_invalid') if db::char_length($p->{user_full_name} // '') > 30;
}

sub save_user {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    my $p   = $request->{params}->{checked};
    my $id  = $p->{user_id};

    return (defined $id && $id ne '')
        ? update_user($config, $request, $loc)
        : create_user($config, $request, $loc);
}

sub create_user {
    my ($config, $request, $loc) = @_;
    my $p = $request->{params}->{checked};
    uac::deny($loc, 'error_not_allowed') unless manage_rank($request) > 0;

    my $name = $p->{user_name} // '';
    uac::fail($loc, 'error_name_invalid') unless $name =~ /^[A-Za-z0-9._@\-]{2,30}$/;
    uac::fail($loc, 'error_name_exists') if @{ uac::get_users($config, { name => $name }) };
    # Namen der globalen Admins vergibt nur ein globaler Admin
    uac::deny($loc, 'error_name_reserved')
        if uac::is_reserved_name($config, $name) && !$request->{permissions}->{is_global_admin};
    check_user_fields($loc, $config, $p, undef);

    my $password = $p->{user_password};
    if (ldap_auth::is_ldap_user($config, $name)) {
        # Passwort kommt aus dem LDAP: zufaelliges, unbekanntes Passwort speichern (Spalte ist Pflicht)
        $password = Session::Token->new->get;
    } else {
        if (my $problem = password_requests::password_problem($password)) { uac::fail($loc, $problem) }
        uac::fail($loc, 'error_password_mismatch') if $password ne ($p->{user_password2} // '');
    }

    # Rollen zuerst pruefen, damit kein halb angelegter Nutzer entsteht
    my $plan;
    my $wanted = $p->{role_ids} // {};
    if (%$wanted) {
        $plan = plan_role_changes($config, $request, undef, $wanted);
    }

    my $crypt = auth::crypt_password($password);
    my $user = {
        name       => $name,
        full_name  => $p->{user_full_name} // '',
        email      => $p->{user_email},
        salt       => $crypt->{salt},
        pass       => $crypt->{crypt},
        created_by => $request->{user},
        disabled   => $p->{disabled} ? 1 : 0,
    };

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

    uac::deny($loc, 'error_user_not_found') unless user_in_scope($config, $request, $id);
    uac::deny($loc, 'error_not_allowed') unless uac::can_manage_user($config, $perm, $request->{user}, $id);
    check_user_fields($loc, $config, $p, $id);

    my $user = { id => $id, full_name => $p->{user_full_name} // '', email => $p->{user_email} };
    if (defined $p->{disabled}) {
        my $disable = $p->{disabled} ? 1 : 0;
        uac::fail($loc, 'error_self_action') if $disable && (my_user_id($config, $request) // -1) == $id;
        $user->{disabled} = $disable;
    }
    local $config->{access}->{write} = 1;
    uac::update_user($config, $user);
    return { status => 'updated', user_id => $id };
}

# Nutzerkonten loescht nur ein globaler Admin
sub delete_user {
    my ($config, $request) = @_;
    my $loc  = get_loc($config, $request);
    my $p    = $request->{params}->{checked};
    my $perm = $request->{permissions};
    my $id   = $p->{user_id};

    uac::deny($loc, 'error_not_allowed') unless $perm->{is_global_admin};
    my $u = get_user_by_id($config, $id) or uac::deny($loc, 'error_user_not_found');
    uac::deny($loc, 'error_not_allowed') if uac::global_admin_names($config)->{ $u->{name} };
    uac::fail($loc, 'error_self_action') if (my_user_id($config, $request) // -1) == $id;

    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    db::put($dbh, 'delete from calcms_user_roles where user_id=?',     [$id]);
    db::put($dbh, 'delete from calcms_project_admins where user_id=?', [$id]);
    db::put($dbh, 'delete from calcms_studio_admins where user_id=?',  [$id]);
    uac::delete_user($config, $id);
    return { status => 'deleted', user_id => $id };
}

# ---------------------------------------------------------------- html

# nur das Geruest: Menue, Farben, Texte; Liste und Dialoge baut js/users.js
sub show_users {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    my $loc    = get_loc($config, $request);
    uac::deny($loc, 'error_not_allowed') unless can_read_members($request);

    $params->{loc} = $loc;
    uac::set_template_permissions($request->{permissions}, $params);
    $params->{allow}->{create_user} = 1 if manage_rank($request) > 0;
    $params->{allow}->{manage_members} = 1 if manage_rank($request) > 0;
    my $template = ($params->{action} // '') eq 'edit' ? template::check($config, 'user-edit') : $params->{template};
    my $out = template::process($config, $template, $params);
    $out .= qq{</main></body></html>};
    return $out;
}


sub check_params {
    my ($config, $params) = @_;
    my $checked = {};

    $checked->{template} = template::check($config, $params->{template}, 'users');

    entry::set_numbers($checked, $params, [
        'project_id', 'user_id', 'studio_id', 'disabled', 'others', 'on']);
    $checked->{scope} = entry::element_of($params->{scope}, ['project', 'studio']);

    entry::set_strings($checked, $params,
        [ 'user_name', 'user_full_name', 'user_email', 'user_password', 'user_password2' ]
    );
    for my $key ('user_name', 'user_full_name', 'user_email') {
        next unless defined $checked->{$key};
        $checked->{$key} =~ s/^\s+|\s+$//g;
    }

    $checked->{action} = entry::element_of($params->{action},
        ['list', 'edit', 'save', 'assign', 'delete', 'admin', 'impersonate']);

    # role_ids=1,2,3 (leer = alle Rollen entfernen); fehlt der Parameter, bleibt role_ids undef
    $checked->{role_ids} = entry::id_set($params->{role_ids});
    return $checked;
}

#do not delete last line!
1;
