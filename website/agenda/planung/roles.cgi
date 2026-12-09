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

binmode STDOUT, ":utf8";

# Konstanten stehen VOR uac::init: das Skript laeuft von oben nach unten, main() wird in uac::init aufgerufen.
our %META = map { $_ => 1 } qw(id role level admin project_id studio_id created_at modified_at);
our %GLOBAL_ONLY = map { $_ => 1 } qw(create_project delete_project assign_project_studio create_studio delete_studio);

# Rechte inhaltlich gruppiert, in sinnvoller Reihenfolge (ansehen, anlegen, bearbeiten, loeschen).
# Rechte, die hier fehlen (neue Spalten), landen in "other".
our @GROUPS = (
    [ event => [qw(read_event create_event create_event_of_series create_event_from_schedule
                   update_event_of_series update_event_of_others update_event_time
                   update_event_after_day update_event_after_week delete_event)] ],
    [ event_content => [qw(update_event_field_title update_event_field_title_extension update_event_field_episode
                   update_event_field_excerpt update_event_field_excerpt_extension update_event_field_description
                   update_event_field_content update_event_field_content_format update_event_field_topic
                   update_event_field_image update_event_field_podcast_url update_event_field_archive_url)] ],
    [ event_status => [qw(update_event_status_draft update_event_status_published update_event_status_live
                   update_event_status_rerun update_event_status_playout update_event_status_archived
                   update_event_status_disable_event_sync)] ],
    [ series => [qw(read_series create_series update_series update_series_template delete_series)] ],
    [ series_team => [qw(assign_series_member remove_series_member)] ],
    [ planning => [qw(read_schedule update_schedule delete_schedule assign_series_events scan_series_events
                   read_studio_timeslot_schedule update_studio_timeslot_schedule)] ],
    [ image => [qw(read_image create_image update_image_own update_image_others delete_image_own delete_image_others)] ],
    [ audio => [qw(read_playout create_download upload_audio_recordings delete_audio_recordings)] ],
    [ comment => [qw(read_comment update_comment_status_read update_comment_status_lock)] ],
    [ user => [qw(read_user create_user update_user disable_user delete_user read_user_stats)] ],
    [ role => [qw(read_role update_role read_user_role update_user_role)] ],
    [ structure => [qw(read_studio update_studio create_studio delete_studio
                   read_project update_project create_project delete_project assign_project_studio)] ],
    [ other => [qw(read_changes undo_changes edit_help_texts)] ],
);

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

# GET  roles.cgi                          Seite (Geruest), Rollen kommen per JSON
# GET  roles.cgi?json=1&action=list       Rollen des Studios, Rechte gruppiert, was der Anwender aendern darf
# POST roles.cgi json=1 action=save       Rolle anlegen (ohne id) oder aendern (role, level, admin, permissions=a,b,c)
# POST roles.cgi json=1 action=delete     Rolle loeschen (nur ohne zugeordnete Nutzer)
#
# Regeln (unveraendert gegenueber der bisherigen Seite):
#  - aendern braucht update_role; Nicht-Admins nur Rollen unter dem eigenen Level und nur Rechte, die sie selbst haben
#  - das Admin-Kennzeichen setzen nur Admins
#  - Rechte, die nur fuer globale Admins wirken (Projekte/Studios anlegen ...), werden ueber Rollen nicht vergeben
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    if ($params->{json}) {
        my $action = $params->{action} // 'list';
        return uac::json(list_roles($config, $request))  if $action eq 'list';
        return uac::json(save_role($config, $request))   if $action eq 'save';
        return uac::json(delete_role($config, $request)) if $action eq 'delete';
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

sub allowed {
    my ($request, $permission) = @_;
    return (($request->{permissions}->{$permission} // '') eq '1') ? 1 : 0;
}

sub permission_keys {
    my ($config) = @_;
    return [ grep { !$META{$_} } sort keys %{ uac::get_role_columns($config) } ];
}

# darf der Anwender eine Rolle dieses Levels aendern?
sub level_ok {
    my ($request, $level) = @_;
    my $perm = $request->{permissions};
    return 1 if $perm->{is_admin};
    return (($perm->{level} // 0) > ($level // 0)) ? 1 : 0;
}

# Gruppe und Position eines Rechts laut @GROUPS
sub group_index {
    our %POS;
    unless (%POS) {
        for my $g (@GROUPS) { my $i = 0; $POS{$_} = [ $g->[0], $i++ ] for @{ $g->[1] } }
    }
    return $POS{ $_[0] } // [ 'other', 1000 ];
}

sub studio_roles {
    my ($config, $request) = @_;
    my $p = $request->{params}->{checked};
    return uac::get_roles($config, { project_id => $p->{project_id}, studio_id => $p->{studio_id} });
}

# ---------------------------------------------------------------- list

sub list_roles {
    my ($config, $request) = @_;
    my $loc  = get_loc($config, $request);
    deny($loc, 'error_not_allowed') unless allowed($request, 'read_role');

    my $perm = $request->{permissions};
    my $p    = $request->{params}->{checked};
    my $keys = permission_keys($config);
    my $roles = studio_roles($config, $request);

    my %users = map { $_->{role_id} => 0 + $_->{n} } @{ db::get(db::connect($config),
        'select role_id, count(*) n from calcms_user_roles where project_id=? and studio_id=? group by role_id',
        [ $p->{project_id}, $p->{studio_id} ]) };

    my $can_update = allowed($request, 'update_role');
    my @roles = map {
        my $r = $_;
        +{
            id          => 0 + $r->{id},
            role        => $r->{role} // '',
            level       => 0 + ($r->{level} // 0),
            admin       => $r->{admin} ? 1 : 0,
            permissions => [ grep { $r->{$_} } @$keys ],
            users       => $users{ $r->{id} } // 0,
            can_update  => ($can_update && level_ok($request, $r->{level})) ? 1 : 0,
        }
    } sort { ($b->{level} // 0) <=> ($a->{level} // 0) || lc($a->{role}) cmp lc($b->{role}) } @$roles;

    # Rechte inhaltlich gruppiert, mit Text aus roles.po ("Text (Hinweis)" wird im Browser getrennt)
    my %group;
    for my $key (@$keys) {
        my ($g, $pos) = @{ group_index($key) };
        push @{ $group{$g} }, {
            key         => $key,
            pos         => $pos,
            label       => $loc->{"label_$key"} // $key,
            global_only => $GLOBAL_ONLY{$key} ? 1 : 0,
            # Nicht-Admins koennen nur Rechte vergeben, die sie selbst haben
            grantable   => ($GLOBAL_ONLY{$key} || !($perm->{is_admin} || allowed($request, $key))) ? 0 : 1,
        };
    }
    my @groups = map {
        my $g = $_->[0];
        $group{$g}
            ? +{ key => $g, label => $loc->{"group_$g"} // $g, hint => $loc->{"group_${g}_hint"} // '',
                 permissions => [ map { delete $_->{pos}; $_ } sort { $a->{pos} <=> $b->{pos} || $a->{key} cmp $b->{key} } @{ $group{$g} } ] }
            : ()
    } @GROUPS;

    return {
        project_id => $p->{project_id},
        studio_id  => $p->{studio_id},
        can        => {
            update   => $can_update,
            create   => $can_update,
            admin    => $perm->{is_admin} ? 1 : 0,
            my_level => $perm->{is_admin} ? 100 : 0 + ($perm->{level} // 0),
        },
        groups => \@groups,
        roles  => \@roles,
    };
}

# ---------------------------------------------------------------- save

sub save_role {
    my ($config, $request) = @_;
    my $loc  = get_loc($config, $request);
    my $perm = $request->{permissions};
    my $p    = $request->{params}->{checked};
    my $id   = $p->{id};

    deny($loc, 'error_not_allowed') unless allowed($request, 'update_role');

    my $roles = studio_roles($config, $request);
    my ($old) = defined $id ? grep { $_->{id} == $id } @$roles : ();
    deny($loc, 'error_role_not_found') if defined $id && !$old;
    deny($loc, 'error_role_level') if $old && !level_ok($request, $old->{level});

    # Name und Level
    my $name = $p->{role} // '';
    fail($loc, 'error_name_missing') if $name eq '';
    fail($loc, 'error_too_long', $loc->{label_role} // 'role', 40) if length($name) > 40;
    for my $r (@$roles) {
        fail($loc, 'error_name_exists', $name) if lc($r->{role}) eq lc($name) && (!$old || $r->{id} != $old->{id});
    }
    my $level = $p->{level} // ($old ? $old->{level} : 0);
    fail($loc, 'error_level_invalid') unless $level =~ /^\d+$/ && $level <= 99;
    deny($loc, 'error_role_level') unless level_ok($request, $level);

    # Rechte: was der Anwender nicht vergeben darf, bleibt wie bisher
    my %wanted = map { $_ => 1 } grep { /^[a-z_]+$/ } split /,/, ($p->{permissions} // '');
    my $keys   = permission_keys($config);
    my %known  = map { $_ => 1 } @$keys;
    fail($loc, 'error_permission_unknown', $_) for grep { !$known{$_} } sort keys %wanted;

    my $entry = {
        project_id => $p->{project_id},
        studio_id  => $p->{studio_id},
        role       => $name,
        level      => 0 + $level,
    };
    for my $key (@$keys) {
        my $before = ($old && $old->{$key}) ? 1 : 0;
        my $may    = !$GLOBAL_ONLY{$key} && ($perm->{is_admin} || allowed($request, $key));
        $entry->{$key} = $may ? ($wanted{$key} ? 1 : 0) : $before;
    }
    # Admin-Kennzeichen nur durch Admins
    $entry->{admin} = $perm->{is_admin}
        ? (($p->{admin} // 0) ? 1 : 0)
        : (($old && $old->{admin}) ? 1 : 0);

    local $config->{access}->{write} = 1;
    if ($old) {
        $entry->{id} = $old->{id};
        uac::update_role($config, $entry);
        return { status => 'updated', id => 0 + $old->{id} };
    }
    uac::insert_role($config, $entry);
    my ($new) = grep { $_->{role} eq $name } @{ studio_roles($config, $request) };
    return { status => 'created', id => $new ? 0 + $new->{id} : undef };
}

# ---------------------------------------------------------------- delete

sub delete_role {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    my $p   = $request->{params}->{checked};
    my $id  = $p->{id};

    deny($loc, 'error_not_allowed') unless allowed($request, 'update_role');
    my ($old) = defined $id ? grep { $_->{id} == $id } @{ studio_roles($config, $request) } : ();
    deny($loc, 'error_role_not_found') unless $old;
    deny($loc, 'error_role_level') unless level_ok($request, $old->{level});

    my $users = db::get(db::connect($config), 'select count(*) n from calcms_user_roles where role_id=?', [$id])->[0]->{n} // 0;
    fail($loc, 'error_role_in_use', $old->{role}, $users) if $users;

    local $config->{access}->{write} = 1;
    uac::delete_role($config, $id);
    return { status => 'deleted', id => 0 + $id };
}

# ---------------------------------------------------------------- html

# nur das Geruest: Menue, Texte; Karten, Dialoge und Vergleich baut js/roles.js
sub show_roles {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    my $loc    = get_loc($config, $request);
    deny($loc, 'error_not_allowed') unless allowed($request, 'read_role');

    $params->{loc} = $loc;
    uac::set_template_permissions($request->{permissions}, $params);
    return template::process($config, $params->{template}, $params);
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};

    $checked->{template} = template::check($config, $params->{template}, 'roles');
    $checked->{action}   = entry::element_of($params->{action}, ['list', 'save', 'delete']);

    entry::set_numbers($checked, $params, [ 'project_id', 'studio_id', 'default_studio_id', 'id', 'json', 'admin' ]);
    entry::set_strings($checked, $params, [ 'role', 'level', 'permissions' ]);
    return $checked;
}

#do not delete last line!
1;
