#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use utf8;

use Scalar::Util qw(blessed);
use Try::Tiny;
use Exception::Class qw(ActionError PermissionError);

use config();
use entry();
use log();
use template();
use auth();
use uac();
use db();
use project();
use studios();
use params();
use user_settings();
use user_stats();
use localization();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

# GET user-stats.cgi?action=show-user-stats               Aktivitaeten im gewaehlten Projekt/Studio (Seite)
# GET user-stats.cgi?action=show-active-users             Logins aller Nutzer (nur globale Admins)
# dieselben mit json=1 liefern die Daten; die Tabellen baut js/user-stats.js im Browser
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    my $action = $params->{action} // '';
    ActionError->throw(error => 'Invalid action')
        unless $action eq 'show-active-users' || $action eq 'show-user-stats';

    check_permissions($request, $action);
    if ($params->{json}) {
        return uac::json({ view => 'stats',  rows => get_stats($config, $params) })  if $action eq 'show-user-stats';
        return uac::json({ view => 'active', rows => get_active($config) });
    }

    my $headerParams = uac::set_template_permissions($request->{permissions}, $params);
    $headerParams->{loc} = localization::get($config, { user => $session->{user}, file => 'menu.po' });
    my $out = template::process($config, template::check($config, 'default.html'), $headerParams);
    return $out . show_page($config, $request, $action);
}

sub check_permissions {
    my ($request, $action) = @_;
    my $permissions = $request->{permissions};
    PermissionError->throw(error => 'Missing permission to read_user_stats')
        unless ($permissions->{read_user_stats} // '') eq '1';
    PermissionError->throw(error => 'active users of all projects: global admins only')
        if $action eq 'show-active-users' && !$permissions->{is_global_admin};
}

# nur das Geruest: Menue, Seitenleiste, Texte
sub show_page {
    my ($config, $request, $action) = @_;
    my $params = $request->{params}->{checked};
    $params->{loc} = localization::get($config, { user => $request->{user}, file => 'user-stats.po' });
    $params->{view} = $action eq 'show-active-users' ? 'active' : 'stats';
    $params->{ 'is_' . $params->{view} } = 1;
    uac::set_template_permissions($request->{permissions}, $params);
    my $out = template::process($config, template::check($config, 'user-stats'), $params);
    return $out . qq{</main></body></html>};
}

# Aktivitaeten, nur fuer das validierte Projekt/Studio; Name und Status aus der Nutzertabelle
sub get_stats {
    my ($config, $params) = @_;
    my $stats = user_stats::get_stats($config, {
        project_id => $params->{project_id}, studio_id => $params->{studio_id} });
    my %user = map { $_->{name} => $_ } @{ uac::get_users($config) };
    my @columns = qw(user modified_at score create_events update_events delete_events
        create_series update_series delete_series);
    return [ map {
        my $row = $_;
        my $u   = $user{ $row->{user} } // {};
        +{ (map { $_ => $row->{$_} } @columns),
           full_name => $u->{full_name} // '', disabled => $u->{disabled} ? 1 : 0 };
    } @$stats ];
}

sub get_active {
    my ($config) = @_;
    return [ map { $_->{disabled} = $_->{disabled} ? 1 : 0; $_ } @{ user_stats::get_active_users($config) } ];
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};

    $checked->{action} = entry::element_of($params->{action},
        ['show-user-stats', 'show-active-users']
    );

    entry::set_numbers($checked, $params, [
        'project_id', 'default_studio_id', 'studio_id', 'series_id', 'json']);

    return $checked;
}

#do not delete last line!
1;
