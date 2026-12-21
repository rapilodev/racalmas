#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';
no warnings 'prototype';
use utf8;

use Scalar::Util qw(blessed);
use Try::Tiny;

use params();
use config();
use entry();
use auth();
use uac();
use images();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    return showImage($config, $request);
}

#TODO: filter by published, draft
sub showImage {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};

    uac::require_permission($request, 'read_image');
    PermissionError->throw(error=>'Missing permission to missing filename') unless defined $params->{filename};

    my $path = images::getInternalPath($config, $params);
    PermissionError->throw(error=>"Missing permission to could not find path") unless defined $path;
    PermissionError->throw(error=>"Missing permission to read $path") unless -e $path;

    my $image = images::readFile($path);
    PermissionError->throw(error=>"Missing permission to read $path, $image->{error}") if defined $image->{error};

    binmode STDOUT;
    # Der Dateiname ist die Pruefsumme des Inhalts (image-upload.cgi): Unter einer Adresse aendert sich ein Bild nie, der
    # Browser darf es behalten und fragt nicht mehr nach. private: nicht in gemeinsamen Zwischenspeichern (Rechte).
    return "Content-Type: image/jpeg\nCache-Control: private, max-age=31536000, immutable\n\n" . $image->{content};
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};

    for my $param ('filename') {
        if ((defined $params->{$param}) && ($params->{$param} =~ /^[A-Za-z\_\-\.\d\/]+$/)) {
            $checked->{$param} = $params->{$param};
            $checked->{$param} =~ s/^.*\///g;
        }
    }

    # Groesse: icons 25x25, thumbs 100x100 (Standard), images 600x600; Einzahl wird auch angenommen
    my $type = $params->{type} // '';
    $type .= 's' if $type =~ /^(icon|thumb|image)$/;
    $checked->{type} = ($type =~ /^(thumbs|images|icons)$/) ? $type : 'thumbs';

    entry::set_numbers($checked, $params, [ 'project_id', 'studio_id' ]);

    return $checked;
}
