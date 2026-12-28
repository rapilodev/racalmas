#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use utf8;

use config();
use entry();
use uac();
use user_settings();
use JSON();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'none', post => [ 'save' ]});

# Einstellungen der Oberflaeche des angemeldeten Nutzers (js/user-prefs.js), unabhaengig von Projekt und Studio
# POST user-prefs.cgi action=save value={"calcms.theme":"dark","calcms.size":null}   null entfernt den Wert
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    return uac::json(uac::dispatch($request, { save => \&save }, $config));
}

sub save {
    my ($config, $request) = @_;
    my $changes = eval { JSON->new->decode($request->{params}->{checked}->{value} // q{}) };
    ParamError->throw(error => 'value must be a JSON object') unless ref $changes eq 'HASH';
    user_settings::merge_ui($config, $request->{user}, $changes);
    return { status => 'saved' };
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};
    $checked->{action} = entry::element_of($params->{action}, ['save']);
    # JSON-Text; geprueft in save und user_settings::merge_ui
    $checked->{value} = $params->{value} if defined $params->{value} && length $params->{value} <= $user_settings::MAX_PREFS_LENGTH;
    return $checked;
}

#do not delete last line!
1;
