#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use params();
use config();
use entry();
use template();
use auth();
use uac();
use project();
use series();
use localization();
binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict', post => [ 'set_members' ]});

# Redaktion einer Sendereihe: wer zur Sendereihe gehört (Mitglieder). Bearbeitet wird im Dialog
# (js/series-members.js, Zuordnungsliste wie bei Rollen und Studios).
#
# GET  series-members.cgi?series_id=..                 Seite
# GET  series-members.cgi?action=list_members          JSON: Nutzer des Studios und Mitglieder, was geändert werden darf
# POST series-members.cgi action=set_members user_ids=1,2,3   Mitglieder setzen (leer = alle entfernen)
#
# Rechte: read_series (Seite, Liste), assign_series_member (hinzufügen), remove_series_member (entfernen)
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    my $action = $params->{action} || 'show';

    return uac::json(uac::dispatch($request, {
        list_members => \&list_members,
        set_members  => \&set_members,
    }, $config)) if $action ne 'show';

    return uac::page_header($config, $session, $request, 'series-header.html', 'series-members-header.html')
        . show_members($config, $request);
}

sub check_request {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    ParamError->throw(error => "missing $_") for uac::missing($params, 'project_id', 'studio_id', 'series_id');
    AssignError->throw(error => 'series is not assigned to project!')
        unless project::is_series_assigned($config, $params) == 1;
}

# Nutzer des Studios und Mitglieder: (Nutzer nach id, Mitglieder, im Studio)
sub member_data {
    my ($config, $params) = @_;
    my %ids = map { $_ => $params->{$_} } qw(project_id studio_id series_id);
    my $members = series::get_users($config, \%ids);
    my $studio  = uac::get_users_by_studio($config, { project_id => $ids{project_id}, studio_id => $ids{studio_id} }) // [];
    my %member    = map { (0 + $_->{id}) => 1 } @$members;
    my %in_studio = map { (0 + $_->{id}) => 1 } @$studio;
    my %user      = map { (0 + $_->{id}) => $_ } @$studio, @$members;
    return (\%user, \%member, \%in_studio);
}

sub list_members {
    my ($config, $request) = @_;
    uac::require_permission($request, 'read_series');
    check_request($config, $request);

    my ($user, $member, $in_studio) = member_data($config, $request->{params}->{checked});
    my @users = map { +{
            id        => 0 + $_,
            name      => $user->{$_}->{name} // '',
            full_name => $user->{$_}->{full_name} // '',
            member    => $member->{$_} ? 1 : 0,
            in_studio => $in_studio->{$_} ? 1 : 0,
        } }
        sort { lc($user->{$a}->{full_name} || $user->{$a}->{name} // '') cmp lc($user->{$b}->{full_name} || $user->{$b}->{name} // '') }
        keys %$user;
    return {
        users => \@users,
        can   => {
            add    => uac::allowed($request, 'assign_series_member'),
            remove => uac::allowed($request, 'remove_series_member'),
        },
    };
}

# Hinzufügen braucht assign_series_member, Entfernen remove_series_member
sub set_members {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    check_request($config, $request);
    ParamError->throw(error => 'missing user_ids') unless defined $params->{user_ids};

    my ($user, $member, $in_studio) = member_data($config, $params);
    my ($add, $remove) = entry::diff_ids([ keys %$member ], $params->{user_ids});

    uac::require_permission($request, 'assign_series_member') if @$add;
    uac::require_permission($request, 'remove_series_member') if @$remove;
    for my $id (@$add) {
        AssignError->throw(error => 'user is not a member of this studio') unless $in_studio->{$id};
    }

    local $config->{access}->{write} = 1;
    my %ids = map { $_ => $params->{$_} } qw(project_id studio_id series_id);
    series::remove_user($config, { %ids, user_id => $_ }) for @$remove;
    series::add_user($config, { %ids, user_id => $_, user => $request->{user} }) for @$add;
    return { status => 'members saved', added => scalar @$add, removed => scalar @$remove };
}

# Seite: Liste der Mitglieder
sub show_members {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    uac::require_permission($request, 'read_series');
    check_request($config, $request);

    my $serie = series::get($config, { uac::set($params, 'project_id', 'studio_id', 'series_id') })->[0]
        // AssignError->throw(error => 'series not assigned to studio');
    $params->{$_} = $serie->{$_} for qw(series_name title has_single_events);

    my $members = series::get_users($config, { uac::set($params, 'project_id', 'studio_id', 'series_id') });
    $params->{series_users}  = [ sort { lc($a->{full_name} || $a->{name} // '') cmp lc($b->{full_name} || $b->{name} // '') } @$members ];
    $params->{count_members} = scalar @$members;
    $params->{allow}->{edit_members} = 1
        if uac::allowed($request, 'assign_series_member') || uac::allowed($request, 'remove_series_member');
    $params->{series_page_members} = 1;    # Navigation (series-nav.html)

    $params->{loc} = localization::get($config, { user => $params->{presets}->{user}, file => 'all,series.po' });
    return template::process($config, $params->{template}, $params);
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};
    $checked->{template} = template::check($config, $params->{template}, 'series-members');
    $checked->{action}   = entry::element_of($params->{action}, [ 'show', 'list_members', 'set_members' ]);
    entry::set_numbers($checked, $params, [ 'project_id', 'studio_id', 'series_id' ]);
    # Mitglieder: user_ids=1,2,3 (leer = alle entfernen)
    $checked->{user_ids} = entry::id_set($params->{user_ids});
    return $checked;
}
