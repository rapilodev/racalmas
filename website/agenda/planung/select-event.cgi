#!/usr/bin/perl
use strict;
use warnings;
use time();
no warnings 'redefine';
use Data::Dumper;
use Scalar::Util qw(blessed);
use Try::Tiny;
use params();
use config();
use entry();
use log();
use template();
use auth();
use uac();
use series();
use localization();
use user_selected_events();
binmode STDOUT, ":utf8";
my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    $params = uac::set_template_permissions($request->{permissions}, $params);
    $params->{loc} = localization::get($config, { user => $session->{user}, file => 'select-event' });
    return show_events($config, $request);
}
#TODO: filter by published, draft
sub show_events {
    my ($config, $request) = @_;
    my $params      = $request->{params}->{checked};
    uac::require_permission($request, 'read_event');
    my $user_studios = [ map { +{
            %{ $_->{studio} },
            project_id   => $_->{project}->{project_id},
            project_name => $_->{project}->{name},
            logo         => $_->{studio}->{image} || $_->{project}->{image} || '',
        } } @{ uac::get_accessible_studios($config, $request->{user}, 'read_event') } ];
    # gemerkte Auswahl, nur beim Oeffnen: waehlt der Nutzer Studio oder Sendereihe selbst, gilt seine Wahl
    my $preset = $params->{ignore_preset} ? undef : user_selected_events::get($config, {
        user                    => $request->{user},
        project_id              => $params->{pid},
        studio_id               => $params->{sid},
        series_id               => $params->{series_id},
        filter_project_studio   => $params->{select_project_studio},
        filter_series           => $params->{select_series},
    });
    # gemerktes Studio ohne Leserecht (Rolle entzogen, Studio geloescht): Auswahl verwerfen
    undef $preset if $preset && !grep {
        $_->{project_id} eq $preset->{selected_project} && $_->{id} eq $preset->{selected_studio}
    } @$user_studios;
    # the preset is user-writable: check the studio that is really used
    my ($eff_p, $eff_s) = $preset
        ? ($preset->{selected_project}, $preset->{selected_studio})
        : ($params->{pid}, $params->{sid});
    uac::assert_permission($config, $request->{user}, $eff_p, $eff_s, 'read_event');
    for my $studio (@$user_studios) {
        my $project_id = $studio->{project_id};
        my $studio_id  = $studio->{id};
        if ($preset) {
            $studio->{selected} = 1 if $project_id eq $preset->{selected_project} and $studio_id eq $preset->{selected_studio};
        } else {
            $studio->{selected} = 1 if $project_id eq $params->{pid} and $studio_id eq $params->{sid};
        }
    }
    # get series
    my $options = {};
    if ($preset){
        $options->{project_id} = $preset->{selected_project};
        $options->{studio_id}  = $preset->{selected_studio};
    }else{
        $options->{project_id} = $params->{pid} if defined $params->{pid};
        $options->{studio_id}  = $params->{sid} if defined $params->{sid};
    }
    my $series = series::get($config, $options);
    for my $serie (@$series) {
        if (defined $params->{series_id}){
            if ($preset){
                $serie->{selected} = 1 if $serie->{series_id} eq $preset->{selected_series};
            } else {
                $serie->{selected} = 1 if $serie->{series_id} eq $params->{series_id};
            }
        }
        $serie->{series_name} = 'Einzelsendung' if $serie->{series_name} eq '_single_';
    }
    # get events
    if ($preset){
        $options->{series_id} = $preset->{selected_series};
    }else{
        $options->{series_id} = $params->{series_id} if defined $params->{series_id};
    }
    $options->{from_date} = $params->{from_date} if defined $params->{from_date};
    $options->{till_date} = $params->{till_date} if defined $params->{till_date};
    $options->{set_no_listen_keys} = 1;
    # no drafts from foreign studios
    $options->{draft} = 0 unless $eff_p == $request->{project_id} && $eff_s == $request->{studio_id};
    $options->{visible_only} = 1;
    my $events = series::get_events($config, $options);
    # die Sendung, die gerade bearbeitet wird, ist keine Vorlage fuer sich selbst
    @$events = grep { $_->{id} != $params->{exclude_event_id} } @$events if $params->{exclude_event_id};
    for my $event (@$events) {
        $event->{selected} = 1 if $preset and $preset->{selected_event} eq $event->{id};
    }
    # keine Jahresauswahl mehr: die Sendungsauswahl hat eine eingebaute Suche
    $params->{studios} = $user_studios;
    $params->{series}  = $series;
    $params->{events}  = $events;
    return template::process($config, $params->{template}, $params);
}
sub check_params {
    my ($config, $params) = @_;
    entry::alias($params, p_id => 'pid', s_id => 'sid',
        selectProjectStudio => 'select_project_studio', selectSeries => 'select_series');
    my $checked = {};
    # pid/sid: das Studio, dessen Sendungen angezeigt werden (Standard: der aktuelle Kontext)
    entry::set_numbers($checked, $params, [ 'project_id', 'studio_id', 'series_id', 'pid', 'sid', 'exclude_event_id' ]);
    entry::set_bools($checked, $params, [ 'select_project_studio', 'select_series', 'ignore_preset' ]);
    # immer 0 oder 1: sonst faende die Auswahl "diese Sendereihe" auch die gemerkte Auswahl von "andere Sendung"
    $checked->{$_} //= 0 for 'select_project_studio', 'select_series';
    for my $param ('from_date', 'till_date') {
        $checked->{$param} = time::find_date($params->{$param}) if defined time::find_date($params->{$param});
    }
    $checked->{sid} //= $params->{studio_id}  or die "missing sid or studio_id";
    $checked->{pid} //= $params->{project_id} or die "missing pid or project_id";
    $checked->{template} = template::check($config, $params->{template}, 'select-event');
    return $checked;
}
