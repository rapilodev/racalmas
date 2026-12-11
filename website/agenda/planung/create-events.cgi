#!/usr/bin/perl

# Geplante Sendungen anlegen: Termine aus den Sendeplänen (calcms_series_dates), für die im Studio
# noch keine Sendung existiert, als Sendungen anlegen.
#
# Aktionen
#   show_events    Seite
#   get_events     JSON: offene Termine im Zeitraum (heute .. heute + duration Tage)
#   create_events  JSON: ausgewählte Termine anlegen (dates = "series_id@YYYY-MM-DD HH:MM:SS,...")
#
# Rechte: read_event, assign_series_events und create_event_from_schedule (wie der Menüeintrag)

use strict;
use warnings;
no warnings 'redefine';

use Scalar::Util qw(blessed);
use Try::Tiny;

use params();
use config();
use entry();
use template();
use auth();
use uac();
use time();

use series();
use eventOps();

use series_dates();
use localization();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    my $permissions = $request->{permissions};
    for my $permission ('read_event', 'assign_series_events', 'create_event_from_schedule') {
        PermissionError->throw(error => "Missing permission to $permission")
            unless ($permissions->{$permission} // 0) == 1;
    }
    for my $param ('project_id', 'studio_id') {
        ParamError->throw(error => "missing $param") unless $params->{$param};
    }

    my %actions = (
        create_events => \&create_events,
        get_events    => \&get_events,
        show_events   => \&show_events
    );
    my $action = $actions{$params->{action}};
    return $action->($config, $request, $session) if defined $action;
    ActionError->throw(error => "invalid action <$params->{action}>");
}

sub show_events {
    my ($config, $request, $session) = @_;

    my $params = $request->{params}->{checked};
    my $headerParams = uac::set_template_permissions($request->{permissions}, $params);
    $headerParams->{loc} = localization::get($config, { user => $session->{user}, file => 'menu.po' });
    my $header = template::process($config,
        template::check($config, 'create-events-header.html'), $headerParams
    );

    $params->{loc} = localization::get($config, {
        user => $params->{presets}->{user},
        file => 'create-events.po'
    });
    return $header . template::process($config, $params->{template}, $params);
}

sub get_events {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};
    my ($from_date, $till_date) = get_time_range($params->{duration});
    return uac::json({
        from   => $from_date,
        till   => $till_date,
        events => get_dates($config, $request),
    });
}

# Zeitraum: ab jetzt (volle Stunde) bis heute + duration Tage
sub get_time_range {
    my ($duration) = @_;
    my $from = time::time_to_datetime();
    $from = "$1:00" if $from =~ /^(\d\d\d\d-\d\d-\d\d \d\d)/;
    my $till = time::add_days_to_datetime($from, $duration);
    $from = $1 if $from =~ /^(\d\d\d\d-\d\d-\d\d)/;
    $till = $1 if $till =~ /^(\d\d\d\d-\d\d-\d\d)/;
    return ($from, $till);
}

# offene Termine (ohne Sendung im Studio), je Reihe und Beginn nur einmal
sub get_dates {
    my ($config, $request) = @_;

    my $params = $request->{params}->{checked};
    my ($from_date, $till_date) = get_time_range($params->{duration});

    my $dates = series_dates::getDatesWithoutEvent($config, {
        uac::set($params, 'project_id', 'studio_id'),
        $params->{series_id} ? (series_id => $params->{series_id}) : (),
        from => $from_date,
        till => $till_date,
    });
    my $series = series::get($config, { uac::set($params, 'project_id', 'studio_id') });
    my %series_by_id = map { $_->{series_id} => $_ } @$series;

    my %seen;
    my @result;
    for my $date (@$dates) {
        next if $seen{"$date->{series_id}\@$date->{start}"}++;
        my $serie = $series_by_id{ $date->{series_id} } // {};
        push @result, {
            series_id         => $date->{series_id},
            series_name       => $serie->{series_name} // '',
            title             => $serie->{title} // '',
            has_single_events => $serie->{has_single_events} ? 1 : 0,
            start             => $date->{start},
            end               => $date->{end},
            key               => "$date->{series_id}\@$date->{start}",
        };
    }
    return \@result;
}

sub create_events {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};

    # nur Termine, die tatsaechlich offen sind; Auswahl ueber "dates"
    my %wanted = map { $_ => 1 } grep { length } split /,/, $params->{dates} // '';
    ParamError->throw(error => 'no dates selected') unless %wanted;
    my @dates = grep { $wanted{ $_->{key} } } @{ get_dates($config, $request) };

    my ($created, @failed) = (0);
    for my $date (@dates) {
        try {
            create_event($config, $request, { %$date, uac::set($params, 'project_id', 'studio_id') });
            $created++;
        } catch {
            my $error = blessed($_) && $_->can('error') ? $_->error : "$_";
            $error =~ s/\s+at \S+ line \d+.*//s;
            push @failed, { start => $date->{start}, series_name => $date->{series_name}, error => $error };
        };
    }
    return uac::json({
        created  => $created,
        failed   => \@failed,
        # nicht mehr offen (inzwischen angelegt oder Plan geaendert)
        skipped  => scalar(keys %wanted) - scalar(@dates),
    });
}

sub create_event {
    my ($config, $request, $date) = @_;

    my $entry = {
        uac::set($date, 'project_id', 'studio_id', 'series_id'),
        start_date => $date->{start},
        show_new_event_from_schedule => 1,
    };
    my $event = eventOps::getNewEvent($config, $entry, 'show_new_event_from_schedule');
    EventError->throw(error => 'cannot prepare event') unless defined $event;

    $event->{start_date} = $event->{start};
    eventOps::createEvent($request, $event, 'create_event_from_schedule');
    return $event;
}

sub check_params {
    my ($config, $params) = @_;

    my $checked = {};
    $checked->{action} = entry::element_of($params->{action},
        ['get_events', 'create_events', 'show_events']) // '';

    $checked->{exclude}  = 0;
    entry::set_numbers($checked, $params, [
        'id', 'project_id', 'studio_id', 'series_id', 'duration']);
    # 1 Tag .. 1 Jahr, Standard 4 Wochen
    $checked->{duration} = 28 unless ($checked->{duration} // 0) >= 1 && $checked->{duration} <= 366;

    # "series_id@YYYY-MM-DD HH:MM:SS" durch Komma getrennt
    $checked->{dates} = join ',', grep { /^\d+\@\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/ }
        split /,/, $params->{dates} // '';

    $checked->{template} = template::check($config, $params->{template}, 'create-events');

    return $checked;
}
