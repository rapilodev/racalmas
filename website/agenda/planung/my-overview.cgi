#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';
use utf8;

use Exception::Class qw(ActionError ParamError PermissionError UserError);

use params();
use config();
use entry();
use template();
use uac();
use time();
use localization();
use series();
use user_overview();

binmode STDOUT, ":utf8";

# vor uac::init festlegen: main laeuft beim Aufruf von uac::init
our $DAYS        = 7;     # Zeitraum ab jetzt
our $URGENT_DAYS = 3;     # dringend: beginnt innerhalb dieser Tage
our $PLAN_DAYS   = 28;    # Plaene: Hinweis, wenn das spaeteste Enddatum davor liegt

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

# Meine Uebersicht: Einstiegsseite mit den Dingen des angemeldeten Nutzers im gewaehlten Projekt/Studio.
#
# GET my-overview.cgi                   Seite (Geruest), den Inhalt baut js/my-overview.js
# GET my-overview.cgi?action=list       JSON: user, days, urgent_days und je Recht
#                                       series (read_series), events (read_event),
#                                       audio (Audio hochladen: upload_audio_recordings und Redaktion der Sendereihe
#                                       oder Planung, series::upload_audio_scope),
#                                       schedule (create_event_from_schedule),
#                                       plans.series (update_schedule), plans.timeslots (update_studio_timeslot_schedule)
# Fehlt ein Recht, fehlt nur der Teil dazu.
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    if (params::is_json()) {
        $params->{action} //= 'list';
        return uac::json(uac::dispatch($request, { list => \&list }, $config));
    }

    my $out = uac::page_header($config, $session, $request);
    $params->{loc} = localization::for_request($config, $request, 'my-overview.po');
    uac::set_template_permissions($request->{permissions}, $params);
    return $out . template::process($config, $params->{template}, $params);
}

sub list {
    my ($config, $request) = @_;
    my $p   = $request->{params}->{checked};
    my $ctx = {
        config      => $config,
        user        => $request->{user},
        project_id  => $p->{project_id},
        studio_id   => $p->{studio_id},
        now         => time::time_to_datetime(),
        days        => $DAYS,
        urgent_days => $URGENT_DAYS,
    };
    my $result = {
        user        => user_overview::user_info($ctx, $request->{permissions}),
        project     => $request->{project}->{name} // '',
        studio      => $request->{studio}->{name}  // '',
        days        => $DAYS,
        urgent_days => $URGENT_DAYS,
    };

    my $series = uac::allowed($request, 'read_series') ? user_overview::my_series($ctx) : [];
    $result->{series} = $series if uac::allowed($request, 'read_series');
    my %mine = map { $_->{series_id} => 1 } @$series;

    my $upload_scope = series::upload_audio_scope($request->{permissions});
    if (uac::allowed($request, 'read_event') || $upload_scope ne 'none') {
        my $events = user_overview::events($ctx, \%mine, $upload_scope);
        $result->{events} = [ grep { $_->{mine} } @$events ] if uac::allowed($request, 'read_event');
        $result->{audio}  = [ grep { grep { $_ eq 'audio_missing' } @{ $_->{issues} } } @$events ]
            if $upload_scope ne 'none';
    }
    $result->{schedule} = user_overview::open_schedule_dates($ctx, \%mine)
        if uac::allowed($request, 'create_event_from_schedule');

    my %plans;
    $plans{series}    = user_overview::plans_ending($ctx, 'series', $PLAN_DAYS)
        if uac::allowed($request, 'update_schedule');
    $plans{timeslots} = user_overview::plans_ending($ctx, 'timeslots', $PLAN_DAYS)
        if uac::allowed($request, 'update_studio_timeslot_schedule');
    $result->{plans} = { map { $_ => $plans{$_} } grep { $plans{$_} } keys %plans }
        if uac::allowed($request, 'update_schedule') || uac::allowed($request, 'update_studio_timeslot_schedule');
    $result->{plan_days} = $PLAN_DAYS if $result->{plans};
    return $result;
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};
    $checked->{template} = template::check($config, $params->{template}, 'my-overview');
    entry::set_numbers($checked, $params, [ 'project_id', 'studio_id' ]);
    $checked->{action} = entry::element_of($params->{action}, ['list']);
    return $checked;
}

#do not delete last line!
1;
