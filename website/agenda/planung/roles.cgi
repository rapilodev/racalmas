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
use params();
use entry();
use log();
use template();
use auth();
use uac();
use db();
use localization();
use role_groups();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

# Rollen eines Studios. Rollen verwalten nur Admins (Studio, Projekt, global).
#
# GET  roles.cgi                          Seite (Geruest), Rollen kommen per JSON
# GET  roles.cgi?json=1&action=list       Rollen des Studios (von oben nach unten), Rechte nach Bereichen gruppiert
# POST roles.cgi json=1 action=save       Rolle anlegen (ohne id, unten angefuegt) oder aendern (role, permissions=a,b,c)
# POST roles.cgi json=1 action=order      Reihenfolge setzen (ids=oberste,...,unterste); daraus ergibt sich der Rang
# POST roles.cgi json=1 action=delete     Rolle loeschen (nur ohne zugeordnete Nutzer)
# POST roles.cgi json=1 action=defaults   Standardrollen anlegen (nur, wenn das Studio noch keine Rollen hat)
#
# Der Rang (calcms_roles.level, 1..99) folgt der Position in der Liste: oben = hoechster Rang.
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    if ($params->{json}) {
        my $action = $params->{action} // 'list';
        return uac::json(list_roles($config, $request))    if $action eq 'list';
        return uac::json(save_role($config, $request))     if $action eq 'save';
        return uac::json(order_roles($config, $request))   if $action eq 'order';
        return uac::json(delete_role($config, $request))   if $action eq 'delete';
        return uac::json(default_roles($config, $request)) if $action eq 'defaults';
        ActionError->throw(error => 'invalid action');
    }

    my $headerParams = uac::set_template_permissions($request->{permissions}, $params);
    $headerParams->{loc} = localization::get($config, { user => $session->{user}, file => 'menu.po' });
    my $out = template::process($config, template::check($config, 'default.html'), $headerParams);
    return $out . show_roles($config, $request);
}

# ---------------------------------------------------------------- helpers

sub get_loc {
    my ($config, $request) = @_;
    return localization::get($config, { user => $request->{user}, file => 'roles.po,all.po' });
}

sub text {
    my ($loc, $key, @args) = @_;
    my $text = $loc->{$key} // $key;
    $text =~ s/\{(\d+)\}/$args[$1] \/\/ ''/ge;
    return $text;
}

sub deny { PermissionError->throw(error => text(@_)) }
sub fail { UserError->throw(error => text(@_)) }

sub assert_admin {
    my ($loc, $request) = @_;
    deny($loc, 'error_not_allowed') unless ($request->{permissions}->{manage_roles} // '') eq '1';
}

sub permission_keys {
    my ($config) = @_;
    return [ grep { !$role_groups::META{$_} } sort keys %{ uac::get_role_columns($config) } ];
}

# Rollen des Studios, von oben (hoechster Rang) nach unten
sub studio_roles {
    my ($config, $request) = @_;
    my $p = $request->{params}->{checked};
    my $roles = uac::get_roles($config, { project_id => $p->{project_id}, studio_id => $p->{studio_id} });
    return [ sort { ($b->{level} // 0) <=> ($a->{level} // 0) || lc($a->{role}) cmp lc($b->{role}) } @$roles ];
}

sub set_order {
    my ($config, $request, $ids) = @_;
    my $p = $request->{params}->{checked};
    uac::reorder_roles($config, $p->{project_id}, $p->{studio_id}, $ids);
}

# ---------------------------------------------------------------- list

sub list_roles {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    assert_admin($loc, $request);
    my $p    = $request->{params}->{checked};
    my $keys = permission_keys($config);
    my %known = map { $_ => 1 } @$keys;
    my $roles = studio_roles($config, $request);

    my %users = map { $_->{role_id} => 0 + $_->{n} } @{ db::get(db::connect($config),
        'select role_id, count(*) n from calcms_user_roles where project_id=? and studio_id=? group by role_id',
        [ $p->{project_id}, $p->{studio_id} ]) };

    my @roles = map {
        my $r = $_;
        +{
            id          => 0 + $r->{id},
            role        => $r->{role} // '',
            level       => 0 + ($r->{level} // 0),
            permissions => [ grep { $r->{$_} } @$keys ],
            users       => $users{ $r->{id} } // 0,
        }
    } @$roles;

    # Bereiche; Rechte ohne Bereich (neue Spalten) landen in "other"
    my %grouped;
    my @groups;
    for my $g (@role_groups::GROUPS) {
        my @perms;
        for my $part (qw(read edit delete other)) {
            for my $key (@{ $g->{$part} // [] }) {
                next unless $known{$key};
                $grouped{$key} = 1;
                push @perms, { key => $key, part => $part, label => $loc->{"label_$key"} // $key };
            }
        }
        if ($g->{key} eq 'other') {
            push @perms, map { +{ key => $_, part => 'other', label => $loc->{"label_$_"} // $_ } }
                grep { !$grouped{$_} } @$keys;
        }
        next unless @perms;
        push @groups, {
            key         => $g->{key},
            label       => $loc->{"group_$g->{key}"} // $g->{key},
            hint        => $loc->{"group_$g->{key}_hint"} // '',
            permissions => \@perms,
        };
    }

    return {
        project_id => $p->{project_id},
        studio_id  => $p->{studio_id},
        can        => { update => 1, create => 1, defaults => @roles ? 0 : 1 },
        groups     => \@groups,
        roles      => \@roles,
    };
}

# ---------------------------------------------------------------- save

sub save_role {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    assert_admin($loc, $request);
    my $p  = $request->{params}->{checked};
    my $id = $p->{id};

    my $roles = studio_roles($config, $request);
    my ($old) = defined $id ? grep { $_->{id} == $id } @$roles : ();
    deny($loc, 'error_role_not_found') if defined $id && !$old;

    my $name = $p->{role} // '';
    $name =~ s/^\s+|\s+$//g;
    fail($loc, 'error_name_missing') if $name eq '';
    fail($loc, 'error_too_long', $loc->{label_role} // 'role', 40) if length($name) > 40;
    for my $r (@$roles) {
        fail($loc, 'error_name_exists', $name) if lc($r->{role}) eq lc($name) && (!$old || $r->{id} != $old->{id});
    }
    fail($loc, 'error_too_many_roles') if !$old && @$roles >= 99;

    my %wanted = map { $_ => 1 } grep { /^[a-z_]+$/ } split /,/, ($p->{permissions} // '');
    my $keys   = permission_keys($config);
    my %known  = map { $_ => 1 } @$keys;
    fail($loc, 'error_permission_unknown', $_) for grep { !$known{$_} } sort keys %wanted;

    my $entry = {
        project_id => $p->{project_id},
        studio_id  => $p->{studio_id},
        role       => $name,
        level      => $old ? $old->{level} : 1,
    };
    $entry->{$_} = $wanted{$_} ? 1 : 0 for @$keys;

    local $config->{access}->{write} = 1;
    if ($old) {
        $entry->{id} = $old->{id};
        uac::update_role($config, $entry);
        return { status => 'updated', id => 0 + $old->{id} };
    }
    uac::insert_role($config, $entry);
    my $new_id = uac::get_role_id($config, $name, $p->{project_id}, $p->{studio_id});
    # neue Rolle unten anfuegen
    set_order($config, $request, [ (map { $_->{id} } @$roles), $new_id ]) if defined $new_id;
    return { status => 'created', id => defined $new_id ? 0 + $new_id : undef };
}

# ---------------------------------------------------------------- order

sub order_roles {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    assert_admin($loc, $request);
    my $p = $request->{params}->{checked};

    my @ids = grep { /^\d+$/ } split /,/, ($p->{ids} // '');
    my %mine = map { $_->{id} => 1 } @{ studio_roles($config, $request) };
    my %seen;
    for my $id (@ids) {
        deny($loc, 'error_role_not_found') unless $mine{$id};
        fail($loc, 'error_order_invalid') if $seen{$id}++;
    }
    fail($loc, 'error_order_invalid') unless scalar(@ids) == scalar(keys %mine);

    local $config->{access}->{write} = 1;
    set_order($config, $request, \@ids);
    return { status => 'ordered' };
}

# ---------------------------------------------------------------- delete

sub delete_role {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    assert_admin($loc, $request);
    my $p  = $request->{params}->{checked};
    my $id = $p->{id};

    my ($old) = defined $id ? grep { $_->{id} == $id } @{ studio_roles($config, $request) } : ();
    deny($loc, 'error_role_not_found') unless $old;
    my $users = db::get(db::connect($config), 'select count(*) n from calcms_user_roles where role_id=?', [$id])->[0]->{n} // 0;
    fail($loc, 'error_role_in_use', $old->{role}, $users) if $users;

    local $config->{access}->{write} = 1;
    uac::delete_role($config, $id);
    my @rest = map { $_->{id} } @{ studio_roles($config, $request) };
    set_order($config, $request, \@rest) if @rest;
    return { status => 'deleted', id => 0 + $id };
}

# ---------------------------------------------------------------- defaults

sub default_roles {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    assert_admin($loc, $request);
    my $p = $request->{params}->{checked};
    fail($loc, 'error_has_roles') if @{ studio_roles($config, $request) };

    local $config->{access}->{write} = 1;
    my $n = uac::create_default_roles($config, $p->{project_id}, $p->{studio_id});
    return { status => 'created', count => $n };
}

# ---------------------------------------------------------------- html

# nur das Geruest: Menue, Texte; Tabelle und Dialoge baut js/roles.js
sub show_roles {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    my $loc    = get_loc($config, $request);
    assert_admin($loc, $request);
    $params->{loc} = $loc;
    uac::set_template_permissions($request->{permissions}, $params);
    return template::process($config, $params->{template}, $params);
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};
    $checked->{template} = template::check($config, $params->{template}, 'roles');
    $checked->{action}   = entry::element_of($params->{action}, ['list', 'save', 'order', 'delete', 'defaults']);
    entry::set_numbers($checked, $params, [ 'project_id', 'studio_id', 'default_studio_id', 'id', 'json' ]);
    entry::set_strings($checked, $params, [ 'role', 'permissions', 'ids' ]);
    return $checked;
}

#do not delete last line!
1;
