#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use utf8;

use Data::Dumper;
use Scalar::Util qw(blessed);
use Try::Tiny;
use Exception::Class qw(ActionError ParamError PermissionError UserError);

use config();
use entry();
use params();
use log();
use template();
use auth();
use uac();
use db();
use project();
use studios();
use series();
use localization();
use time();
binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'project', post => [ 'save', 'studios', 'delete', 'extend' ]});

# GET  projects.cgi                          Seite (Geruest), Projekte kommen per JSON
# GET  projects.cgi?action=edit&pid=  Seite zum Bearbeiten eines Projekts (ohne pid: neu anlegen)
# GET  projects.cgi?action=list       Projekte mit Studios und Rechten je Projekt
# POST projects.cgi action=save       Projekt anlegen (ohne pid) oder aendern
# POST projects.cgi action=studios    Studios eines Projekts setzen (pid, studio_ids=1,2,3)
# POST projects.cgi action=extend     Laufzeit verlaengern (pid): Ende auf den 31.12. des Folgejahres
# POST projects.cgi action=delete     Projekt loeschen (nur ohne Studios)
#
# pid ist das bearbeitete Projekt, project_id/studio_id der Kontext der Seite.
# Alle Entscheidungen fallen hier im Server; das JSON enthaelt nur, was der Browser anzeigen darf.
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    if (params::is_json()) {
        $params->{action} //= 'list';
        return uac::json(uac::dispatch($request, {
            list    => \&list_projects,
            save    => \&save_project,
            studios => \&set_studios,
            delete  => \&delete_project,
            extend  => \&extend_project,
        }, $config));
    }

    my $out = uac::page_header($config, $session, $request);
    return $out . show_projects($config, $request);
}

# ---------------------------------------------------------------- helpers

# Texte dieser Seite (projects.json + all.json); Helfer: localization::text, uac::deny, uac::fail, uac::allowed
sub get_loc { return localization::for_request($_[0], $_[1], 'projects') }

sub can_edit_project {
    my ($request, $pid) = @_;
    return 0 unless ($pid // '') =~ /^\d+$/;
    return uac::is_global_admin_request($request);
}

# Projekte, die der Anwender sehen darf: globaler Admin alle, sonst nur das aktuelle
sub visible_projects {
    my ($config, $request) = @_;
    my $projects = project::get($config);
    return $projects if $request->{permissions}->{is_global_admin};
    my $pid = $request->{params}->{checked}->{project_id} // 0;
    return [ grep { $_->{project_id} == $pid } @$projects ];
}

# Kontext fuer show-image.cgi: Bilddateien sind global, es braucht nur ein gueltiges Projekt/Studio
sub image_context {
    my ($config, $request) = @_;
    my $p = $request->{params}->{checked};
    my $sid = $p->{studio_id} // 0;
    unless ($sid > 0) {
        my $first = project::get_studio_assignments($config, { project_id => $p->{project_id} })->[0];
        $sid = $first ? $first->{studio_id} : 0;
    }
    return { project_id => $p->{project_id}, studio_id => $sid };
}

# Was haengt an einem Studio in einem Projekt? {pid}{sid} = { series => n, events => n }
#  series: eigene Sendereihen (ohne die automatisch angelegte Reihe fuer Einzelsendungen)
#  events: Sendungen (auch Einzelsendungen)
# Ein Studio mit Sendereihen oder Sendungen kann nicht aus dem Projekt entfernt werden.
sub studio_usage {
    my ($config) = @_;
    my $dbh = db::connect($config);
    my %n;
    my $series = db::get($dbh, q{
        select ps.project_id, ps.studio_id, count(*) n
        from   calcms_project_series ps, calcms_series s
        where  s.id=ps.series_id and coalesce(s.has_single_events,0)=0
        group  by ps.project_id, ps.studio_id}, []);
    $n{ $_->{project_id} }{ $_->{studio_id} }{series} = 0 + $_->{n} for @$series;
    my $events = db::get($dbh,
        'select project_id, studio_id, count(*) n from calcms_series_events group by project_id, studio_id', []);
    $n{ $_->{project_id} }{ $_->{studio_id} }{events} = 0 + $_->{n} for @$events;
    return \%n;
}

sub in_use { my ($u) = @_; return ($u && (($u->{series} // 0) || ($u->{events} // 0))) ? 1 : 0 }

# beim Entfernen eines Studios: die (leere) Reihe fuer Einzelsendungen aufraeumen;
# ist sie noch anderswo zugeordnet, wird sie hier nur ausgetragen
sub remove_single_series {
    my ($config, $pid, $sid) = @_;
    my $rows = db::get(db::connect($config), q{
        select ps.series_id
        from   calcms_project_series ps, calcms_series s
        where  s.id=ps.series_id and s.has_single_events=1 and ps.project_id=? and ps.studio_id=?}, [ $pid, $sid ]);
    for my $row (@$rows) {
        my %ids = (project_id => $pid, studio_id => $sid, series_id => $row->{series_id});
        if (@{ project::get_series_assignments($config, { series_id => $row->{series_id} }) } > 1) {
            project::unassign_series($config, \%ids);
        } else {
            series::delete($config, \%ids);
        }
    }
}

# Neues Ende beim Verlaengern: 31.12. des Folgejahres (bezogen auf heute).
# Leer, wenn das Projekt seit mehr als einem Jahr beendet ist oder schon so lange laeuft.
sub extend_to {
    my ($end) = @_;
    my $today    = time::time_to_date();    # heute in der Zeitzone der Anwendung
    my $year     = time::current_year();
    my $end_date = time::parse_date(time::date_part($end)) // return '';
    return '' if time::add_months_to_date($end_date, 12) lt $today;       # seit mehr als einem Jahr beendet
    return '' if $end_date gt time::array_to_date($year, 12, 31);         # laeuft schon bis ins Folgejahr
    return time::array_to_date($year + 1, 12, 31);
}

# ---------------------------------------------------------------- list

sub list_projects {
    my ($config, $request) = @_;
    my $loc  = get_loc($config, $request);
    uac::deny($loc, 'error_not_allowed') unless uac::allowed($request, 'read_project');

    my $perm = $request->{permissions};
    my $p    = $request->{params}->{checked};

    # Studios: globaler Admin sieht alle (zum Zuordnen), sonst nur die des aktuellen Projekts
    my $studios = $perm->{is_global_admin}
        ? studios::get($config)
        : studios::get($config, { project_id => $p->{project_id} });
    my %studio_name  = map { $_->{id} => $_->{name} } @$studios;
    my %studio_image = map { $_->{id} => $_->{image} // '' } @$studios;

    my $usage = studio_usage($config);
    my $assignments = project::get_studio_assignments($config, {});
    my %assigned;
    push @{ $assigned{ $_->{project_id} } }, $_->{studio_id} for @$assignments;

    my $can_delete = uac::is_global_admin_request($request);
    my $can_assign = uac::is_global_admin_request($request);
    my @out;
    for my $pr (@{ visible_projects($config, $request) }) {
        my $pid = $pr->{project_id};
        my @st = map { +{
                id     => 0 + $_,
                name   => $studio_name{$_} // "#$_",
                image  => $studio_image{$_} // '',
                series => $usage->{$pid}{$_}{series} // 0,
                events => $usage->{$pid}{$_}{events} // 0,
            } }
            sort { lc($studio_name{$a} // '') cmp lc($studio_name{$b} // '') }
            grep { exists $studio_name{$_} || $perm->{is_global_admin} } @{ $assigned{$pid} // [] };
        push @out, {
            pid        => 0 + $pid,
            name       => $pr->{name}       // '',
            title      => $pr->{title}      // '',
            subtitle   => $pr->{subtitle}   // '',
            start_date => $pr->{start_date} // '',
            end_date   => $pr->{end_date}   // '',
            email      => $pr->{email}      // '',
            image      => $pr->{image}      // '',
            current    => ($pid == ($p->{project_id} // 0)) ? 1 : 0,
            studios    => \@st,
            can_update => can_edit_project($request, $pid),
            extend_to  => can_edit_project($request, $pid) ? extend_to($pr->{end_date}) : '',
            can_assign => $can_assign,
            can_delete => $can_delete,
        };
    }

    return {
        project_id => $p->{project_id},
        studio_id  => $p->{studio_id},
        image      => image_context($config, $request),
        can        => {
            create_project        => uac::is_global_admin_request($request),
            assign_project_studio => $can_assign,
            read_image            => uac::allowed($request, 'read_image'),
        },
        studios  => [ map { +{ id => 0 + $_->{id}, name => $_->{name}, image => $_->{image} // '' } } sort { lc($a->{name}) cmp lc($b->{name}) } @$studios ],
        projects => [ sort { $b->{end_date} cmp $a->{end_date} || lc($a->{title}) cmp lc($b->{title}) } @out ],
    };
}

# ---------------------------------------------------------------- save

sub check_fields {
    my ($config, $loc, $entry) = @_;
    uac::fail($loc, 'error_name_missing') if $entry->{name} eq '';
    uac::fail($loc, 'error_title_missing') if $entry->{title} eq '';
    uac::fail($loc, 'error_too_long', $loc->{label_name}, 32)      if db::char_length($entry->{name})     > 32;
    uac::fail($loc, 'error_too_long', $loc->{label_title}, 100)    if db::char_length($entry->{title})    > 100;
    uac::fail($loc, 'error_too_long', $loc->{label_subtitle}, 100) if db::char_length($entry->{subtitle}) > 100;
    uac::fail($loc, 'error_too_long', $loc->{label_email}, 100)    if db::char_length($entry->{email})    > 100;
    uac::fail($loc, 'error_too_long', $loc->{label_image}, 100)    if db::char_length($entry->{image})    > 100;
    uac::fail($loc, 'error_email_invalid')
        if $entry->{email} ne '' && $entry->{email} !~ /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    for my $k ('start_date', 'end_date') {
        $entry->{$k} = time::parse_date($entry->{$k})
            // uac::fail($loc, 'error_date_invalid', $loc->{"label_$k"});
    }
    uac::fail($loc, 'error_date_order') if $entry->{end_date} lt $entry->{start_date};

    # Name eindeutig (auch beim Umbenennen)
    for my $pr (@{ project::get($config, { name => $entry->{name} }) }) {
        uac::fail($loc, 'error_name_exists', $entry->{name})
            if !defined $entry->{project_id} || $pr->{project_id} != $entry->{project_id};
    }
}

sub save_project {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    my $p   = $request->{params}->{checked};
    my $pid = $p->{pid};

    if (defined $pid) {
        uac::deny($loc, 'error_not_allowed') unless can_edit_project($request, $pid);
        uac::deny($loc, 'error_project_not_found') unless @{ project::get($config, { project_id => $pid }) };
    } else {
        uac::deny($loc, 'error_not_allowed') unless uac::is_global_admin_request($request);
    }

    my $entry = { map { $_ => $p->{$_} // '' } qw(name title subtitle start_date end_date email image) };
    $entry->{project_id} = $pid if defined $pid;
    check_fields($config, $loc, $entry);

    local $config->{access}->{write} = 1;
    if (defined $pid) {
        project::update($config, $entry);
        return { status => 'updated', pid => $pid };
    }
    my $id = project::insert($config, $entry);
    return { status => 'created', pid => $id };
}

# ---------------------------------------------------------------- extend

sub extend_project {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    my $pid = $request->{params}->{checked}->{pid};

    uac::deny($loc, 'error_not_allowed') unless can_edit_project($request, $pid);
    my $project = project::get($config, { project_id => $pid })->[0];
    uac::deny($loc, 'error_project_not_found') unless $project;
    my $end = extend_to($project->{end_date});
    uac::fail($loc, 'error_extend_expired') if $end eq '';

    local $config->{access}->{write} = 1;
    project::update($config, { %$project, end_date => $end });
    return { status => 'extended', pid => $pid, end_date => $end };
}

# ---------------------------------------------------------------- studios

# setzt die Studios eines Projekts; Studios mit Sendereihen oder Sendungen in diesem Projekt bleiben (Daten haengen daran)
sub set_studios {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    my $p   = $request->{params}->{checked};
    my $pid = $p->{pid};

    uac::deny($loc, 'error_not_allowed') unless uac::is_global_admin_request($request);
    uac::deny($loc, 'error_project_not_found') unless defined $pid && @{ project::get($config, { project_id => $pid }) };

    my %wanted  = %{ $p->{studio_ids} // {} };
    my %known   = map { $_->{id} => $_->{name} } @{ studios::get($config) };
    my @current = map { $_->{studio_id} } @{ project::get_studio_assignments($config, { project_id => $pid }) };
    my $usage   = studio_usage($config)->{$pid} // {};

    for my $sid (keys %wanted) { uac::fail($loc, 'error_studio_unknown') unless exists $known{$sid} }
    my ($add, $remove) = entry::diff_ids(\@current, \%wanted);
    my @add    = @$add;
    my @remove = @$remove;
    for my $sid (@remove) {
        uac::fail($loc, 'error_studio_in_use', $known{$sid} // $sid, $usage->{$sid}{series} // 0, $usage->{$sid}{events} // 0)
            if in_use($usage->{$sid});
    }
    # Studios eines Projekts brauchen verschiedene IDs (location)
    my %removed  = map { $_ => 1 } @remove;
    my @members  = ((grep { !$removed{$_} } @current), @add);
    my %location = map { $_->{id} => $_->{location} } @{ studios::get($config) };
    for my $sid (@add) {
        my $other = studios::location_conflict($config, $location{$sid}, \@members, $sid) or next;
        uac::fail($loc, 'error_location_exists', $location{$sid}, $other->{name});
    }

    local $config->{access}->{write} = 1;
    for my $sid (@remove) {
        remove_single_series($config, $pid, $sid);
        project::unassign_studio($config, { project_id => $pid, studio_id => $sid });
        db::put(db::connect($config), 'delete from calcms_studio_admins where project_id=? and studio_id=?', [ $pid, $sid ]);
    }
    for my $sid (@add) {
        project::assign_studio($config, { project_id => $pid, studio_id => $sid });
        uac::create_default_roles($config, $pid, $sid);
    }
    return { status => 'assigned', pid => $pid, added => scalar @add, removed => scalar @remove };
}

# ---------------------------------------------------------------- delete

sub delete_project {
    my ($config, $request) = @_;
    my $loc = get_loc($config, $request);
    my $p   = $request->{params}->{checked};
    my $pid = $p->{pid};

    uac::deny($loc, 'error_not_allowed') unless uac::is_global_admin_request($request);
    uac::deny($loc, 'error_project_not_found') unless defined $pid && @{ project::get($config, { project_id => $pid }) };
    uac::fail($loc, 'error_delete_current') if $pid == ($p->{project_id} // 0);
    # an Studios haengen Sendereihen, Sendungen und Rechte: erst die Studios entfernen
    uac::fail($loc, 'error_project_has_studios')
        if @{ project::get_studio_assignments($config, { project_id => $pid }) };

    local $config->{access}->{write} = 1;
    db::put(db::connect($config), 'delete from calcms_project_admins where project_id=?', [$pid]);
    db::put(db::connect($config), 'delete from calcms_studio_admins where project_id=?', [$pid]);
    project::delete($config, { project_id => $pid });
    return { status => 'deleted', pid => $pid };
}

# ---------------------------------------------------------------- html

# nur das Geruest: Menue, Texte; Karten und Formular baut js/projects.js
sub show_projects {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    my $loc    = get_loc($config, $request);
    uac::deny($loc, 'error_not_allowed') unless uac::allowed($request, 'read_project');

    $params->{loc} = $loc;
    uac::set_template_permissions($request->{permissions}, $params);
    my $template = ($params->{action} // '') eq 'edit' ? template::check($config, 'project-edit') : $params->{template};
    return template::process($config, $template, $params);
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};

    $checked->{template} = template::check($config, $params->{template}, 'projects');
    $checked->{action}   = entry::element_of($params->{action}, ['list', 'edit', 'save', 'studios', 'delete', 'extend']);

    entry::set_numbers($checked, $params, [ 'project_id', 'studio_id', 'pid' ]);
    entry::set_strings($checked, $params, [ 'name', 'title', 'subtitle', 'start_date', 'end_date', 'image', 'email' ]);

    # studio_ids=1,2,3 (leer = alle entfernen)
    $checked->{studio_ids} = entry::id_set($params->{studio_ids});
    return $checked;
}

#do not delete last line!
1;
