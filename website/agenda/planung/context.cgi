#!/usr/bin/perl
use strict;
use warnings;
no warnings 'redefine';

use params();
use config();
use auth();
use uac();
use context();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'none'});

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    return uac::json(context::get_user_context($config, $session->{user}));
}

sub check_params {return {}}
