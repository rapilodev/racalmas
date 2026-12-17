#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';
use utf8;
use Data::Dumper;
use Scalar::Util qw(blessed);
use Try::Tiny;
use Exception::Class qw(ActionError ParamError PermissionError UserError);

use File::stat();
use Time::localtime();
use URI::Escape();

use images();
use params();
use config();
use entry();
use log();
use template();
use db();
use auth();
use uac();
use project();
use time();
use markup();
use studios();
use series();
use localization();

binmode STDOUT, ":encoding(utf8)";

my $r = shift;

print uac::init($r, \&check_params, \&main, {context => 'strict', post => [ 'save', 'delete', 'assign' ]});

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    my $local_media_dir = $config->{locations}->{local_media_dir};
    my $local_media_url = $config->{locations}->{local_media_url};

    PermissionError->throw(error=>"cannot locate media dir $local_media_dir") unless -e $local_media_dir;
    PermissionError->throw(error=>'Missing permission to read from local media dir') unless -r $local_media_dir;
    PermissionError->throw(error=>'Missing permission to write to local media dir' . $local_media_dir)   unless -w $local_media_dir;

    my $action = $params->{action} or ParamError->throw("invalid action");
    return show($config, $request, $session->{user}, $local_media_url)   if $action eq 'show';
    return get_image($config, $request, $session->{user}, $local_media_url) if $action eq 'get';
    return delete_image( $config, $request, $session->{user}, $local_media_dir) if $action eq 'delete';
    return save_image( $config, $request, $session->{user} ) if $action eq 'save';
    return assign_image($config, $request, $session->{user}) if $action eq 'assign';
    return image_usage($config, $request) if $action eq 'usage';
}

# Texte der Bildverwaltung (image.po + all.po) für Meldungen (uac::fail)
sub get_loc { return localization::for_request($_[0], $_[1], 'image.po') }

sub show {
    my ($config, $request, $user, $local_media_url) = @_;

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};
    ParamError->throw(error => "missing project id") unless defined $params->{project_id};
    ParamError->throw(error => "missing studio id") unless defined $params->{studio_id};
    uac::require_permission($request, 'read_image');

    $params->{loc} = localization::get($config, {user => $params->{presets}->{user}, file => 'image' });
    my $label_key = 'label_assign_to_'.$params->{target};
    $params->{label_assign_to_by_label} = $params->{loc}->{$label_key};
    $label_key = 'label_warn_not_public_'.$params->{target};
    $params->{label_warn_not_public_by_label} = $params->{loc}->{$label_key};

    # set global values for update and delete, per image values are evaluated later
    $params = uac::set_template_permissions($permissions, $params);
    $params->{allow}->{update_image} =
      $params->{allow}->{update_image_own} || $params->{allow}->{update_image_others};
    $params->{allow}->{delete_image} =
      $params->{allow}->{delete_image_own} || $params->{allow}->{delete_image_others};
    return template::process($config, $params->{template}, $params);
}

# Bilder suchen. Sichtbar sind alle Bilder des aktuellen Projekts (jedes Studio des Projekts, auch übernommene
# Sendungen); ein einzelnes Bild per filename auch aus anderen Projekten, wenn es veröffentlicht ist oder dort
# gelesen werden darf.
# Filter: search (Titel, Beschreibung, Datei, Ersteller), sid (dieses Studio), in_series (Bilder der Sendereihe
# series_id), mine (eigene), public_only (veröffentlichte). Seiten: limit, offset; "more" = es gibt weitere.
sub get_image {
    my ($config, $request, $user, $local_media_url) = @_;
    my $params      = $request->{params}->{checked};
    uac::require_permission($request, 'read_image');

    my %conds = (limit => $params->{limit} + 1, offset => $params->{offset} // 0);
    if ($params->{filename}) {
        $conds{filename} = $params->{filename};
    } else {
        $conds{project_id} = $params->{project_id};
        $conds{studio_id}  = $params->{sid} if $params->{sid};
        $conds{search}     = $params->{search} if $params->{search};
        $conds{created_by} = $user if $params->{mine};
        $conds{public}     = 1 if $params->{public_only};
        $conds{filenames}  = images::series_filenames($config, {
            project_id => $params->{project_id}, studio_id => $params->{studio_id}, series_id => $params->{series_id} })
            if $params->{in_series} && $params->{series_id};
    }
    my $images = images::get($config, \%conds);
    my $more = @$images > $params->{limit};
    pop @$images if $more;
    # ein Bild per filename: gibt es einen Eintrag im aktuellen Projekt, nur diesen
    if ($params->{filename}) {
        my @own = grep { ($_->{project_id} // '') eq ($params->{project_id} // '') } @$images;
        $images = [ $own[0] ] if @own;
    }
    # anderes Projekt (nur bei filename, z. B. Bild einer projektübergreifend übernommenen Sendung):
    # veröffentlichte Bilder sind ohnehin öffentlich, sonst Leserecht im Herkunftsstudio nötig
    my %can_read;
    $images = [ grep {
        ($_->{project_id} // '') eq ($params->{project_id} // '') or $_->{public} or do {
            my $key = ($_->{project_id} // '') . '_' . ($_->{studio_id} // '');
            $can_read{$key} //= uac::has_permission($config, $user, $_->{project_id}, $_->{studio_id}, 'read_image');
        }
    } @$images ];
    my $results = modify_results($config, $request, $images, $local_media_url);
    # assign: darf an das Ziel (target) gehängt werden; dabei Lizenz nachtragen und veröffentlichen
    return uac::json({ images => $results, more => $more ? 1 : 0,
        assign => can_assign_target($request, $params->{target}) });
}

# Eintrag eines Bildes: der des aktuellen Projekts (Kopie nach Übernahme, siehe images::copy_to_project),
# sonst der älteste
sub get_image_row {
    my ($config, $filename, $project_id) = @_;
    my $rows = images::get($config, { filename => $filename });
    ParamError->throw(error => 'image not found') unless @$rows;
    my @own = grep { ($_->{project_id} // '') eq ($project_id // '') } @$rows;
    return (sort { ($a->{created_at} // '') cmp ($b->{created_at} // '') } (@own ? @own : @$rows))[0];
}

# update: uploader (update_image_own here), or admin / update_image_others at the image's origin studio
# delete: only the uploader (delete_image_own here) or an admin of the image's origin
sub image_permissions {
    my ($config, $request, $image, $cache) = @_;
    my $user = $request->{user};
    my $o = $cache->{ ($image->{project_id} // '') . '_' . ($image->{studio_id} // '') } //=
        uac::get_user_permissions($config, {
            user => $user, project_id => $image->{project_id}, studio_id => $image->{studio_id} });
    my $own = (($image->{created_by} // '') eq $user);
    my $cur = $request->{permissions};
    return {
        update_image => ($o->{is_admin} || ($o->{update_image_others} // '') eq '1'
                         || ($own && ($cur->{update_image_own} // '') eq '1')) ? 1 : 0,
        delete_image => ($o->{is_admin}
                         || ($own && ($cur->{delete_image_own} // '') eq '1')) ? 1 : 0,
    };
}

sub save_image {
    my ($config, $request, $user) = @_;
    my $params = $request->{params}{checked};
    my $old = get_image_row($config, $params->{filename}, $params->{project_id});
    PermissionError->throw(error => 'missing permission to update image')
        unless image_permissions($config, $request, $old, {})->{update_image};
    my $loc = get_loc($config, $request);
    my $image = {
        filename => $old->{filename}, project_id => $old->{project_id}, studio_id => $old->{studio_id},  # Herkunft bleibt
        name => $params->{name} // '', description => $params->{description},
        licence => $params->{licence}, public => $params->{public}, modified_by => $user,
    };
    uac::fail($loc, 'error_title_missing') unless $image->{name} =~ /\S/;
    uac::fail($loc, 'error_licence_missing') if $image->{public} && ($image->{licence} // '') !~ /\S/;
    images::checkLicence($config, $image);
    images::update($config, $image);
    images::publish($config, $image->{filename})   if $image->{public} == 1 && $old->{public} == 0;
    # die öffentliche Datei gibt es nur einmal: sie bleibt, solange ein anderes Projekt das Bild veröffentlicht hat
    my $still_public = 0;
    if ($image->{public} == 0 && $old->{public} == 1) {
        $still_public = images::is_public_anywhere($config, $image->{filename});
        images::depublish($config, $image->{filename}) unless $still_public;
    }
    return uac::json({ result => 'saved', still_public => $still_public });
}

# Darf der Nutzer das Ziel bearbeiten, an das das Bild gehängt wird? (gleiche Rechte wie die Editoren)
sub can_assign_target {
    my ($request, $target) = @_;
    $target //= '';
    return uac::allowed($request, 'update_event_field_image') if $target eq 'broadcast' || $target eq 'event';
    return uac::allowed($request, 'update_series_template') || uac::allowed($request, 'update_event_field_image')
        if $target eq 'series';
    return uac::is_global_admin_request($request) if $target eq 'studio' || $target eq 'project' || $target eq 'projects';
    return 0;
}

# Bild an ein Objekt hängen: wer das Objekt bearbeiten darf, trägt eine fehlende Lizenz nach und veröffentlicht das
# Bild dabei (Voraussetzung für die Übernahme). Eine vorhandene Lizenz wird nicht überschrieben.
# Das eigentliche Speichern am Objekt macht dessen Editor (Rückgabe: das Bild).
sub assign_image {
    my ($config, $request, $user) = @_;
    my $params = $request->{params}->{checked};
    my $loc    = get_loc($config, $request);
    uac::deny($loc, 'error_not_allowed') unless can_assign_target($request, $params->{target});
    my $old = get_image_row($config, $params->{filename}, $params->{project_id});
    uac::deny($loc, 'error_not_allowed')
        unless ($old->{project_id} // '') eq ($params->{project_id} // '') || $old->{public};

    # Bild aus einem anderen Projekt: als eigenen Eintrag übernehmen, dann gilt es hier wie ein eigenes
    if (($old->{project_id} // '') ne ($params->{project_id} // '')) {
        images::copy_to_project($config, { project_id => $params->{project_id}, studio_id => $params->{studio_id},
            source_project_id => $old->{project_id}, user => $user, filenames => [ $old->{filename} ] });
        $old = get_image_row($config, $params->{filename}, $params->{project_id});
    }
    my $licence = ($old->{licence} // '') =~ /\S/ ? $old->{licence} : ($params->{licence} // '');
    uac::fail($loc, 'error_licence_missing') unless $licence =~ /\S/;
    if (!$old->{public} || ($old->{licence} // '') ne $licence) {
        images::update($config, {
            filename => $old->{filename}, project_id => $old->{project_id}, studio_id => $old->{studio_id},
            licence  => $licence, public => 1, modified_by => $user,
        });
        images::publish($config, $old->{filename}) unless $old->{public};
    }
    my $image = get_image_row($config, $params->{filename}, $params->{project_id});
    return uac::json({ result => 'assigned', image => modify_results($config, $request, [$image],
        $config->{locations}->{local_media_url})->[0] });
}

# Verwendung eines Bildes (Hinweis vor dem Depublizieren)
sub image_usage {
    my ($config, $request) = @_;
    uac::require_permission($request, 'read_image');
    my $params = $request->{params}->{checked};
    ParamError->throw(error => 'missing filename') unless $params->{filename};
    return uac::json({ usage => images::usage($config, $params->{filename}, $params->{project_id}) });
}

sub delete_image {
    my ($config, $request, $user) = @_;
    my $old = get_image_row($config, $request->{params}{checked}{filename}, $request->{params}{checked}{project_id});
    PermissionError->throw(error => 'Missing permission to delete image')
        unless image_permissions($config, $request, $old, {})->{delete_image};
    images::delete($config, { map { $_ => $old->{$_} } qw(project_id studio_id filename) });
    return uac::json({ result => 'deleted' });
}

sub modify_results {
    my ($config, $request, $results, $local_media_url) = @_;
    my $cache = {};
    for my $result (@$results) {
        unless (defined $result->{filename}) {
            $result = undef;
            next;
        }
        $result->{image_url} = $local_media_url . '/images/' . $result->{filename};
        $result->{thumb_url} = $local_media_url . '/thumbs/' . $result->{filename};
        $result->{icon_url}  = $local_media_url . '/icons/' . $result->{filename};

        #reduce
        $result->{missing_licence} = 1 if (!defined $result->{licence}) || ($result->{licence} !~ /\S/);
        $result->{permissions} = image_permissions($config, $request, $result, $cache);
    }
    return $results;
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {
        template => template::check( $config, $params->{template}, 'image.html' )
    };

    $checked->{action} = entry::element_of($params->{action}, ['show', 'get', 'save', 'delete', 'assign', 'usage']);

    entry::set_numbers($checked, $params, [
        'project_id', 'studio_id', 'series_id', 'pid', 'sid', 'limit', 'offset'
    ]);
    $checked->{limit} //= 60;
    $checked->{limit} = 60 if $checked->{limit} < 1 or $checked->{limit} > 100;

    entry::set_strings($checked, $params, [
        'name', 'description', 'licence', 'filename', 'target', 'search' ]);

    entry::set_bools($checked, $params, [ 'public', 'mine', 'in_series', 'public_only' ]);
    return $checked;
}
