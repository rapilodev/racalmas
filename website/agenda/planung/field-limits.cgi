#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use params();
use entry();
use db();
use uac();

binmode STDOUT, ":utf8";

# Tabellen, deren Felder in Editoren bearbeitet werden (data-limits in Templates bzw. showFormDialog limits)
our @TABLES = qw(
    calcms_events calcms_series calcms_images calcms_studios calcms_projects calcms_roles calcms_work_schedule
);

my $r = shift;
print uac::init($r, \&check_params, \&main, { context => 'none' });

# Höchstlänge (Zeichen) der Textspalten aus der Datenbank, für maxlength im Browser (js/forms.js applyFieldLimits).
# GET field-limits.cgi?tables=calcms_events,calcms_series  ->  { "limits": { "calcms_events": { "title": 200, ... } } }
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    my $dbh = db::connect($config);
    return uac::json({ limits => { map { $_ => db::text_limits($dbh, $_) } @{ $params->{tables} } } });
}

sub check_params {
    my ($config, $params) = @_;
    my %allowed = map { $_ => 1 } @TABLES;
    return { tables => [ grep { $allowed{$_} } split /,/, $params->{tables} // '' ] };
}
