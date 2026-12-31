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
use event_fields();
use series();
use localization();
binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'project', post => [ 'save', 'delete', 'save_fields' ]});

# GET  studios.cgi                          Seite (Geruest), Studios kommen per JSON
# GET  studios.cgi?action=edit&sid=   Seite zum Bearbeiten eines Studios (ohne sid: neu anlegen)
# GET  studios.cgi?action=list       Studios des aktuellen Projekts mit Rechten je Studio
# POST studios.cgi action=save       Studio anlegen (ohne sid) oder aendern (sid); eine neue ID (location) gilt auch
#                                           fuer die Sendungen des Studios (moved_events: Anzahl)
# POST studios.cgi action=delete     Studio aus dem Projekt entfernen; geloescht wird es erst,
#                                           wenn es keinem anderen Projekt mehr zugeordnet ist
#
# GET  studios.cgi?action=fields     Sichtbarkeit der Sendungsfelder eines Studios (sid) mit Nutzung je Feld
# GET  studios.cgi?action=field_events  Sendungen eines Studios (sid), in denen field gefuellt ist
# POST studios.cgi action=save_fields ausgeblendete Felder speichern (hidden: kommagetrennt)
#                                           beides ab Studio-Admin fuer (Projekt, sid)
#
# Alle Entscheidungen fallen hier im Server; das JSON enthaelt nur, was der Browser anzeigen darf.
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    if (params::is_json()) {
        $params->{action} //= 'list';
        return uac::json(uac::dispatch($request, {
            list   => \&list_studios,
            save   => \&save_studio,
            delete => \&delete_studio,
            fields      => \&show_fields,
            save_fields => \&save_fields,
            field_events => \&show_field_events,
        }, $config));
    }

    my $out = uac::page_header($config, $session, $request);
    return $out . show_studios($config, $request);
}

# ---------------------------------------------------------------- helpers

# Texte dieser Seite (studios.json + all.json); Helfer: localization::text, uac::deny, uac::fail, uac::allowed
sub get_loc { return localization::for_request($_[0], $_[1], 'studios') }

sub can_edit_studio {
    my ($config, $request, $sid) = @_;
    my $p = $request->{params}->{checked};
    return 0 unless ($sid // '') =~ /^\d+$/;
    return 0 unless project::is_studio_assigned($config, { project_id => $p->{project_id}, studio_id => $sid });
    return uac::is_global_admin_request($request);
}

# Sichtbarkeit der Felder: Studio-Admin oder hoeher im Projekt, fuer das Studio
sub can_edit_fields {
    my ($config, $request, $sid) = @_;
    my $pid = $request->{params}->{checked}->{project_id};
    return 0 unless ($sid // '') =~ /^\d+$/;
    return 0 unless project::is_studio_assigned($config, { project_id => $pid, studio_id => $sid });
    return uac::admin_rank(uac::get_admin_scope($config, $request->{user}), $pid, $sid) > 0 ? 1 : 0;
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
    uac::deny($loc, 'error_not_allowed') unless uac::allowed($request, 'read_studio');

    my $p   = $request->{params}->{checked};
    my $pid = $p->{project_id};

    my $studios = studios::get($config, { project_id => $pid });

    # in wie vielen anderen Projekten ist ein Studio noch eingetragen? (fuer den Loeschdialog)
    my $dbh = db::connect($config);
    my %shared = map { $_->{studio_id} => $_->{n} } @{ db::get($dbh,
        'select studio_id, count(*) n from calcms_project_studios where project_id<>? group by studio_id', [$pid]) };

    my $can_delete = uac::is_global_admin_request($request);
    my $can_image  = uac::allowed($request, 'read_image');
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
            can_fields      => can_edit_fields($config, $request, $sid),
        };
    }

    return {
        project_id => $pid,
        studio_id  => $p->{studio_id},
        can        => { create_studio => uac::is_global_admin_request($request), read_image => $can_image },
        studios    => [ sort { lc($a->{name}) cmp lc($b->{name}) } @out ],
    };
}

# ---------------------------------------------------------------- save

sub check_fields {
    my ($config, $loc, $entry, $project_id) = @_;
    uac::fail($loc, 'error_name_missing') if $entry->{name} eq '';
    uac::fail($loc, 'error_location_missing') unless studios::has_location($entry);
    uac::fail($loc, 'error_too_long', $loc->{label_name}, 32)         if db::char_length($entry->{name})     > 32;
    uac::fail($loc, 'error_too_long', $loc->{label_location}, 100)    if db::char_length($entry->{location}) > 100;
    uac::fail($loc, 'error_too_long', $loc->{label_stream}, 100)      if db::char_length($entry->{stream})   > 100;
    uac::fail($loc, 'error_too_long', $loc->{label_image}, 200)       if db::char_length($entry->{image})    > 200;
    uac::fail($loc, 'error_stream_invalid')
        if $entry->{stream} ne '' && $entry->{stream} !~ m{^https?://\S+$}i;

    # Name ist in der Tabelle eindeutig (auch beim Umbenennen pruefen)
    for my $s (@{ studios::get($config, { name => $entry->{name} }) }) {
        uac::fail($loc, 'error_name_exists', $entry->{name})
            if !defined $entry->{id} || $s->{id} != $entry->{id};
    }

    # ID ist in jedem Projekt eindeutig, zu dem das Studio gehoert
    my @project_ids = defined $entry->{id}
        ? map { $_->{project_id} } @{ project::get_studio_assignments($config, { studio_id => $entry->{id} }) }
        : $project_id;
    my @studio_ids = map { $_->{studio_id} } map { @{ project::get_studio_assignments($config, { project_id => $_ }) } } @project_ids;
    if (my $other = studios::location_conflict($config, $entry->{location}, \@studio_ids, $entry->{id})) {
        uac::fail($loc, 'error_location_exists', $entry->{location}, $other->{name});
    }
}

sub save_studio {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    my $p   = $request->{params}->{checked};
    my $id  = $p->{sid};

    if (defined $id) {
        uac::deny($loc, 'error_not_allowed') unless can_edit_studio($config, $request, $id);
    } else {
        uac::deny($loc, 'error_not_allowed') unless uac::is_global_admin_request($request);
    }

    my $entry = { map { $_ => $p->{$_} // '' } qw(name description location stream image) };
    $entry->{id} = $id if defined $id;
    check_fields($config, $loc, $entry, $p->{project_id});

    local $config->{access}->{write} = 1;
    my $status = 'updated';
    my $moved  = 0;
    if (defined $id) {
        # Sendungen vor dem Studio umstellen: bricht es dazwischen ab, holt erneutes Speichern den Rest nach
        my $old = studios::get($config, { studio_id => $id })->[0]->{location};
        $moved = studios::move_events($config, $id, $old, $entry->{location}) if $old ne $entry->{location};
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
            content_format    => 'markdown',
            modified_by       => $request->{user},
        });
    }
    return { status => $status, id => $id, moved_events => $moved };
}

# ---------------------------------------------------------------- delete

sub delete_studio {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    my $p   = $request->{params}->{checked};
    my $id  = $p->{sid};

    uac::deny($loc, 'error_not_allowed') unless uac::is_global_admin_request($request);
    uac::deny($loc, 'error_studio_not_found')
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

# ---------------------------------------------------------------- fields

sub assert_edit_fields {
    my ($config, $request) = @_;
    my $p = $request->{params}->{checked};
    uac::deny(get_loc($config, $request), 'error_not_allowed')
        unless can_edit_fields($config, $request, $p->{sid});
    return ($p->{project_id}, $p->{sid});
}

sub show_fields {
    my ($config, $request) = @_;
    my ($pid, $sid) = assert_edit_fields($config, $request);
    my $hidden = event_fields::get_hidden($config, $pid, $sid);
    my $usage  = event_fields::usage($config, $pid, $sid);
    my %fixed  = map { $_ => 1 } @event_fields::FIXED;
    return {
        total  => 0 + $usage->{total},
        fields => [ map { {
            name    => $_,
            fixed   => $fixed{$_}  ? 1 : 0,
            visible => $hidden->{$_} ? 0 : 1,
            events  => 0 + $usage->{$_},
        } } qw(title user_title episode excerpt user_excerpt topic content image podcast_url archive_url) ],
    };
}

sub show_field_events {
    my ($config, $request) = @_;
    my ($pid, $sid) = assert_edit_fields($config, $request);
    my $field = $request->{params}->{checked}->{field} // '';
    ParamError->throw(error => 'unknown field')
        unless grep { $_ eq $field } (@event_fields::FIXED, @event_fields::FIELDS);
    return { events => event_fields::events_with($config, $pid, $sid, $field) };
}

sub save_fields {
    my ($config, $request) = @_;
    my ($pid, $sid) = assert_edit_fields($config, $request);
    my $hidden = event_fields::parse($request->{params}->{checked}->{hidden});
    event_fields::save_hidden($config, $pid, $sid, $hidden);
    return { status => 'updated', id => $sid };
}

# ---------------------------------------------------------------- html

# nur das Geruest: Menue, Texte; Karten und Dialoge baut js/studios.js
sub show_studios {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    my $loc    = get_loc($config, $request);
    uac::deny($loc, 'error_not_allowed') unless uac::allowed($request, 'read_studio');

    $params->{loc} = $loc;
    uac::set_template_permissions($request->{permissions}, $params);
    my $template = ($params->{action} // '') eq 'edit' ? template::check($config, 'studio-edit') : $params->{template};
    return template::process($config, $template, $params);
}

sub check_params {
    my ($config, $params) = @_;
    # sid: das bearbeitete Studio (nicht der Kontext studio_id)
    entry::alias($params, id => 'sid');
    my $checked = {};

    $checked->{template} = template::check($config, $params->{template}, 'studios');
    $checked->{action}   = entry::element_of($params->{action}, ['list', 'edit', 'save', 'delete', 'fields', 'save_fields', 'field_events']);

    entry::set_numbers($checked, $params, [ 'project_id', 'studio_id', 'sid' ]);
    entry::set_strings($checked, $params, [ 'name', 'description', 'location', 'stream', 'image', 'hidden', 'field' ]);
    return $checked;
}

#do not delete last line!
1;
