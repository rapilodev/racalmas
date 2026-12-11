#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';
use utf8;
use Data::Dumper;
use Scalar::Util qw(blessed);
use Try::Tiny;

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

print uac::init($r, \&check_params, \&main, {context => 'strict'});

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
}

sub show {
    my ($config, $request, $user, $local_media_url) = @_;

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};
    ParamError->throw(error => "missing project id") unless defined $params->{project_id};
    ParamError->throw(error => "missing studio id") unless defined $params->{studio_id};
    PermissionError->throw(error => "Missing permission to read image") if $permissions->{read_image} ne '1';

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

sub get_image {
    my ($config, $request, $user, $local_media_url) = @_;
    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions};
    if ($permissions->{read_image} ne '1') {
        PermissionError->throw(error => "Missing permission to read image");
        return 0;
    }

    my $images;
    if (defined $params->{series_id}) {
        die "empty series_id" if defined $params->{series_id} && $params->{series_id} !~ /\S/;
        $images = series::get_images( $config, {
            project_id => $params->{project_id},
            studio_id  => $params->{studio_id},
            series_id  => $params->{series_id}
        });

    } else {
        for my $field (qw(sid pid search filename)) {
            die "empty $field" if defined $params->{$field} && $params->{$field} !~ /\S/;
        }
        my %conds;
        $conds{filename}   = $params->{filename} if $params->{filename};
        $conds{search}     = $params->{search} if $params->{search};
        $conds{project_id} = $params->{pid} if $params->{pid};
        $conds{studio_id}  = $params->{sid} if $params->{sid};
        $conds{created_by} = $user if $params->{mine};
        $conds{limit}      = $params->{limit};
        $images = images::get($config, \%conds);
        # Bilder anderer Studios nur mit Leserecht im Herkunftsstudio
        my %can_read;
        $images = [ grep {
            my $key = ($_->{project_id} // '') . '_' . ($_->{studio_id} // '');
            $can_read{$key} //= uac::has_permission($config, $user, $_->{project_id}, $_->{studio_id}, 'read_image');
        } @$images ];
    }
    my $results = modify_results($config, $request, $images, $local_media_url);
    return uac::json({images => $results});
}

sub get_image_row {
    my ($config, $filename) = @_;
    my $rows = images::get($config, { filename => $filename });
    ParamError->throw(error => 'image not found') unless @$rows;
    return (sort { ($a->{created_at} // '') cmp ($b->{created_at} // '') } @$rows)[0];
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
    my $old = get_image_row($config, $params->{filename});
    PermissionError->throw(error => 'missing permission to update image')
        unless image_permissions($config, $request, $old, {})->{update_image};
    my $image = {
        filename => $old->{filename}, project_id => $old->{project_id}, studio_id => $old->{studio_id},  # Herkunft bleibt
        name => $params->{name} // 'new', description => $params->{description},
        licence => $params->{licence}, public => $params->{public}, modified_by => $user,
    };
    $image->{name} = 'new' if $image->{name} eq '';
    images::checkLicence($config, $image);
    images::update($config, $image);
    images::publish($config, $image->{filename})   if $image->{public} == 1 && $old->{public} == 0;
    images::depublish($config, $image->{filename}) if $image->{public} == 0 && $old->{public} == 1;
    return uac::json({ result => 'saved' });
}

sub delete_image {
    my ($config, $request, $user) = @_;
    my $old = get_image_row($config, $request->{params}{checked}{filename});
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

    $checked->{action} = entry::element_of($params->{action}, ['show', 'get', 'save', 'delete']);

    entry::set_numbers($checked, $params, [
        'project_id', 'studio_id', 'series_id', 'event_id', 'pid', 'sid', 'default_studio_id', 'limit'
    ]);
    $checked->{limit} //= 100;
    $checked->{limit} = 100 if $checked->{limit} < 0 or $checked->{limit} > 100;

    entry::set_strings($checked, $params, [
        'name', 'description', 'licence', 'filename', 'target', 'search' ]);

    entry::set_bools($checked, $params, [ 'public', 'mine' ]);
    return $checked;
}


