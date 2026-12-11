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
use params();
use log();
use template();
use auth();
use uac();
use db();
use project();
use studios();
use series();
use localization();
binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'project'});

# GET  studios.cgi                          Seite (Geruest), Studios kommen per JSON
# GET  studios.cgi?json=1&action=list       Studios des aktuellen Projekts mit Rechten je Studio
# POST studios.cgi json=1 action=save       Studio anlegen (ohne id) oder aendern
# POST studios.cgi json=1 action=delete     Studio aus dem Projekt entfernen; geloescht wird es erst,
#                                           wenn es keinem anderen Projekt mehr zugeordnet ist
#
# Alle Entscheidungen fallen hier im Server; das JSON enthaelt nur, was der Browser anzeigen darf.
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    if ($params->{json}) {
        my $action = $params->{action} // 'list';
        return uac::json(list_studios($config, $request))  if $action eq 'list';
        return uac::json(save_studio($config, $request))   if $action eq 'save';
        return uac::json(delete_studio($config, $request)) if $action eq 'delete';
        ActionError->throw(error => 'invalid action');
    }

    my $headerParams = uac::set_template_permissions($request->{permissions}, $params);
    $headerParams->{loc} = localization::get($config, { user => $session->{user}, file => 'menu.po' });
    my $out = template::process($config, template::check($config, 'default.html'), $headerParams);
    return $out . show_studios($config, $request);
}

# ---------------------------------------------------------------- helpers

sub get_loc {
    my ($config, $request) = @_;
    return localization::get($config, { user => $request->{user}, file => 'studios.po,all.po' });
}

# Fehlertext aus studios.po; {0}, {1} werden ersetzt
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

# Studio-Stammdaten aendern, anlegen und loeschen nur globale Admins
# (Studios koennen zu mehreren Projekten gehoeren)
sub global_admin {
    my ($request) = @_;
    return (($request->{permissions}->{is_global_admin} // '') eq '1') ? 1 : 0;
}

sub can_edit_studio {
    my ($config, $request, $sid) = @_;
    my $p = $request->{params}->{checked};
    return 0 unless ($sid // '') =~ /^\d+$/;
    return 0 unless project::is_studio_assigned($config, { project_id => $p->{project_id}, studio_id => $sid });
    return global_admin($request);
}

# Bilder liegen global; show-image.cgi braucht aber ein gueltiges Studio im Kontext
# ("alle Studios" = 0 ist dort nicht erlaubt)
sub image_studio_id {
    my ($request, $sid) = @_;
    my $current = $request->{params}->{checked}->{studio_id} // 0;
    return $current > 0 ? $current : $sid;
}

# ---------------------------------------------------------------- list

sub list_studios {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    deny($loc, 'error_not_allowed') unless allowed($request, 'read_studio');

    my $p   = $request->{params}->{checked};
    my $pid = $p->{project_id};

    my $studios = studios::get($config, { project_id => $pid });

    # in wie vielen anderen Projekten ist ein Studio noch eingetragen? (fuer den Loeschdialog)
    my $dbh = db::connect($config);
    my %shared = map { $_->{studio_id} => $_->{n} } @{ db::get($dbh,
        'select studio_id, count(*) n from calcms_project_studios where project_id<>? group by studio_id', [$pid]) };

    my $can_delete = global_admin($request);
    my $can_image  = allowed($request, 'read_image');
    my @out;
    for my $s (@$studios) {
        my $sid = $s->{id};
        push @out, {
            id              => 0 + $sid,
            name            => $s->{name}        // '',
            description     => $s->{description} // '',
            location        => $s->{location}    // '',
            stream          => $s->{stream}      // '',
            image           => $s->{image}       // '',
            image_studio_id => image_studio_id($request, $sid),
            current         => ($sid == ($p->{studio_id} // 0)) ? 1 : 0,
            other_projects  => $shared{$sid} // 0,
            can_update      => can_edit_studio($config, $request, $sid),
            can_delete      => $can_delete,
        };
    }

    return {
        project_id => $pid,
        studio_id  => $p->{studio_id},
        can        => { create_studio => global_admin($request), read_image => $can_image },
        studios    => [ sort { lc($a->{name}) cmp lc($b->{name}) } @out ],
    };
}

# ---------------------------------------------------------------- save

sub check_fields {
    my ($config, $loc, $entry) = @_;
    fail($loc, 'error_name_missing') if $entry->{name} eq '';
    fail($loc, 'error_too_long', $loc->{label_name}, 32)         if length($entry->{name})     > 32;
    fail($loc, 'error_too_long', $loc->{label_location}, 100)    if length($entry->{location}) > 100;
    fail($loc, 'error_too_long', $loc->{label_stream}, 100)      if length($entry->{stream})   > 100;
    fail($loc, 'error_too_long', $loc->{label_image}, 200)       if length($entry->{image})    > 200;
    fail($loc, 'error_stream_invalid')
        if $entry->{stream} ne '' && $entry->{stream} !~ m{^https?://\S+$}i;

    # Name ist in der Tabelle eindeutig (auch beim Umbenennen pruefen)
    for my $s (@{ studios::get($config, { name => $entry->{name} }) }) {
        fail($loc, 'error_name_exists', $entry->{name})
            if !defined $entry->{id} || $s->{id} != $entry->{id};
    }
}

sub save_studio {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    my $p   = $request->{params}->{checked};
    my $id  = $p->{id};

    if (defined $id) {
        deny($loc, 'error_not_allowed') unless can_edit_studio($config, $request, $id);
    } else {
        deny($loc, 'error_not_allowed') unless global_admin($request);
    }

    my $entry = { map { $_ => $p->{$_} // '' } qw(name description location stream image) };
    $entry->{id} = $id if defined $id;
    check_fields($config, $loc, $entry);

    local $config->{access}->{write} = 1;
    my $status = 'updated';
    if (defined $id) {
        studios::update($config, $entry);
    } else {
        $id = $entry->{id} = studios::insert($config, $entry);
        project::assign_studio($config, { project_id => $p->{project_id}, studio_id => $id });
        uac::create_default_roles($config, $p->{project_id}, $id);
        $status = 'created';
    }

    # Sendereihe fuer Einzelsendungen anlegen, falls es sie noch nicht gibt
    my $single = series::get($config,
        { project_id => $p->{project_id}, studio_id => $id, has_single_events => 1 });
    unless (@$single) {
        series::insert($config, {
            project_id        => $p->{project_id},
            studio_id         => $id,
            has_single_events => 1,
            count_episodes    => 0,
            series_name       => '_single_',
            modified_by       => $request->{user},
        });
    }
    return { status => $status, id => $id };
}

# ---------------------------------------------------------------- delete

sub delete_studio {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    my $p   = $request->{params}->{checked};
    my $id  = $p->{id};

    deny($loc, 'error_not_allowed') unless global_admin($request);
    deny($loc, 'error_studio_not_found')
        unless defined $id && project::is_studio_assigned($config, { project_id => $p->{project_id}, studio_id => $id });

    local $config->{access}->{write} = 1;
    project::unassign_studio($config, { project_id => $p->{project_id}, studio_id => $id });
    db::put(db::connect($config), 'delete from calcms_studio_admins where project_id=? and studio_id=?',
        [ $p->{project_id}, $id ]);

    # in anderen Projekten noch in Gebrauch: nur austragen, nicht loeschen
    return { status => 'unassigned', id => $id }
        if @{ project::get_studio_assignments($config, { studio_id => $id }) };

    studios::delete($config, { id => $id });
    return { status => 'deleted', id => $id };
}

# ---------------------------------------------------------------- html

# nur das Geruest: Menue, Texte; Karten und Dialoge baut js/studios.js
sub show_studios {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    my $loc    = get_loc($config, $request);
    deny($loc, 'error_not_allowed') unless allowed($request, 'read_studio');

    $params->{loc} = $loc;
    uac::set_template_permissions($request->{permissions}, $params);
    return template::process($config, $params->{template}, $params);
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};

    $checked->{template} = template::check($config, $params->{template}, 'studios');
    $checked->{action}   = entry::element_of($params->{action}, ['list', 'save', 'delete']);

    entry::set_numbers($checked, $params, [ 'project_id', 'studio_id', 'default_studio_id', 'id', 'json' ]);
    entry::set_strings($checked, $params, [ 'name', 'description', 'location', 'stream', 'image' ]);
    return $checked;
}

#do not delete last line!
1;


