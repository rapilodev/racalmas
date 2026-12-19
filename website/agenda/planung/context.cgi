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
    my $context = context::get_user_context($config, $session->{user});
    # Rollenwechsel: js/context.js bietet in der Auswahl den Weg zurueck zum eigenen Konto an
    $context->{impersonated_by} = $session->{real_user} if defined $session->{real_user};
    return uac::json($context);
}

sub check_params {return {}}
