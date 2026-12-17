#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';
use utf8;

use Data::Dumper;
use Scalar::Util qw(blessed);
use Image::Magick();
use Image::Magick::Square;
use Try::Tiny;
use Digest::MD5();

use config();
use params();
use entry();
use auth();
use uac();
use template();
use images();
use localization();
binmode STDOUT, ":utf8";

my $r = shift;
my $config = config::get('../config/config.cgi');
my $upload_limit = config::parse_size($config->{permissions}->{image_upload_limit});
print uac::init($r, \&check_params, \&main, {upload => {limit => $upload_limit}, post => [ 'upload', 'delete' ]});

sub main {
    my ($config, $session, $params, $user_presets, $request, $fh) = @_;
    $params = $request->{params}->{checked};

    if ($params->{action} eq 'upload') {
        uac::require_permission($request, 'create_image');
        # Titel ist Pflicht (gleiche Regel wie im Browser), vor der Verarbeitung der Datei prüfen
        uac::fail(localization::for_request($config, $request, 'image.po'), 'error_title_missing')
            unless ($params->{name} // '') =~ /\S/;
        my $file_info= upload_file($config, $request, $session->{user}, $fh);
        my $result = update_database($config, $params, $file_info, $session->{user});
        return uac::json {
            status   => 'uploaded',
            filename => $result->{filename},
            image_id => $result->{image_id},
            existing => $result->{existing} ? 1 : 0,   # gleiche Datei war schon vorhanden (Name = MD5 des Inhalts)
        };
    }
    ActionError->throw(error => "invalid action");
}

sub upload_file {
    my ($config, $request, $user, $fh) = @_;

    my $params = $request->{params}->{checked};
    my $filename = $params->{upload} // die "missing filename in param 'upload'\n";
    my $extension = get_extension($filename);

    binmode $fh;
    my $content = '';
    while (defined(my $n = read($fh, my $buf, 65536))) {
        last if $n == 0;
        $content .= $buf;
    }
    die "empty upload\n" unless length $content;

    my $md5_filename = Digest::MD5::md5_base64($content);
    $md5_filename =~ s/[\/\+]/_/gi;
    return process_image($config, $filename, $extension, $md5_filename, $content);
}

sub update_database {
    my ($config, $params, $file_info, $user) = @_;

    $params->{upload_path}     = $file_info->{upload_path};
    $params->{upload_filename} = $file_info->{upload_filename};
    $params->{filename}        = $file_info->{filename};
    $params->{thumb_path}      = $file_info->{thumb_path};
    $params->{image_path}      = $file_info->{image_path};
    $params->{icon_path}       = $file_info->{icon_path};
    $params->{local_media_url} = $config->{locations}->{local_media_url};

    my $name = $params->{name} // '';

    my $image = {
        filename    => $params->{filename},
        name        => $name,
        description => $params->{description},
        modified_by => $user,
        project_id  => $params->{project_id},
        studio_id   => $params->{studio_id},
        licence     => $params->{licence}
    };

    # filename = md5 of the content: one row per file, origin and owner are never overwritten
    my $entries = images::get($config, { filename => $image->{filename} });
    if (@$entries) {
        $params->{image_id} = $entries->[0]->{id};
        $params->{existing} = 1;
    } else {
        $image->{created_by} = $user;
        $params->{image_id} = images::insert($config, $image);
    }
    $params->{action_result} = 'done!';
    return $params;
}

sub get_extension {
    my ($filename) = @_;
    if (($filename//'') =~ /\.([a-zA-Z]{3,5})$/) {
        my $extension = lc $1;
        my %valid = map { $_ => 1 } qw(png jpeg jpg gif bmp webp);
        die 'Following file formats are supported: ' . join(",", sort keys %valid) . "!\n"
            unless $valid{$extension};
        return $extension;
    }
    die "Invalid filename!\n";
}

sub process_image {
    my ($config, $filename, $extension, $md5_filename, $content) = @_;

    my $upload_path =
      images::getInternalPath($config, { type => 'upload', filename => $md5_filename . '.' . $extension });
    my $thumb_path = images::getInternalPath($config, { type => 'thumbs', filename => $md5_filename . '.jpg' });
    my $icon_path  = images::getInternalPath($config, { type => 'icons',  filename => $md5_filename . '.jpg' });
    my $image_path = images::getInternalPath($config, { type => 'images', filename => $md5_filename . '.jpg' });

    my $result = images::writeFile($upload_path, $content);
    die $result->{error} if defined $result->{error};

    my $image = new Image::Magick;
    # read first image only (animations)
    my $err = $image->Read("$upload_path\[0]");
    $image->AutoOrient();

    die "Could not read image: $err\n" if $err && $err =~ /(\d+)/ && $1 >= 400;
    my $x = $image->Get('width')  || 0;
    my $y = $image->Get('height') || 0;
    if (($x == 0) || ($y == 0)) {
        die "Could not read image!\n";
    }

    if ($x > 0 && $y > 0) {
        if ($x > $y) {
            $image->Resize(width => '600', height => int(600 * $y / $x));
        } else {
            $image->Resize(width => int(600 * $x / $y), height => '600');
        }
    }
    $image->Write('jpg:' . $image_path);
    die "Could not create image file!\n" unless -e $image_path;

    my $thumb = $image->Clone();
    $thumb->Trim2Square;
    $thumb->Resize(width => 150, height => 150);
    $thumb->Write('jpg:' . $thumb_path);
    die "Could not create thumb file!\n" unless -e $thumb_path;

    my $icon = $image->Clone();
    $icon->Trim2Square;
    $icon->Resize(width => 25, height => 25);
    $icon->Write('jpg:' . $icon_path);
    die "Could not create icon file!\n"  unless -e $icon_path;

    return {
        upload_filename => $filename,
        filename        => $md5_filename . '.jpg',
        thumb_path      => $thumb_path,
        icon_path       => $icon_path,
        image_path      => $image_path,
    };
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};

    entry::set_numbers($checked, $params, ['project_id', 'studio_id']);
    entry::set_strings($checked, $params, [ 'name', 'description', 'licence', 'upload' ]);
    $checked->{action} = entry::element_of($params->{action}, ['upload', 'delete', 'show'])
        or ActionError->throw(error => "invalid or missing action");
    return $checked;
}
