#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';
use utf8;

use Exception::Class qw(ActionError ParamError PermissionError UserError ExistError);

use params();
use config();
use entry();
use template();
use db();
use auth();
use uac();
use time();
use series();
use localization();
use mail();
use user_settings();

binmode STDOUT, ":utf8";

# vor uac::init festlegen: main laeuft beim Aufruf von uac::init
our @DAYS         = (1, 3, 7, 14, 28);
our $MAX_SUBJECT  = 200;
our $MAX_CONTENT  = 10000;

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict', post => [ 'send' ]});

# Redaktionen an ihre naechsten Sendungen erinnern (Recht notify_events).
#
# GET  notify-events.cgi                         Seite (Geruest), die Liste baut js/notify-events.js
# GET  notify-events.cgi?action=list&next_days=7
#                                                Sendungen ab heute mit Empfaengern, Mail-Vorschlag, bisherigen Erinnerungen
# POST notify-events.cgi action=send      series_id, event_id, user_ids=1,2, subject, content, copy_me=0|1
#                                                subject/content leer: Vorschlag des Servers (Senden direkt aus der Liste)
#
# Empfaenger: Mitglieder der Sendereihe und weitere Nutzer dieses Studios (jeweils mit E-Mail-Adresse);
# freie Adressen sind nicht moeglich.
# Absender, Antwort-an und Kopie: event_sender_email aus der Konfiguration. Jeder Versand wird protokolliert.
sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};

    if (params::is_json()) {
        $params->{action} //= 'list';
        return uac::json(uac::dispatch($request, {
            list => \&list_events,
            send => \&send_mail,
        }, $config));
    }

    my $out = uac::page_header($config, $session, $request);
    assert_allowed($config, $request);
    $params->{loc} = get_loc($config, $request);
    uac::set_template_permissions($request->{permissions}, $params);
    return $out . template::process($config, $params->{template}, $params);
}

# ---------------------------------------------------------------- helpers

# Texte dieser Seite (notify-events.json + all.json); Helfer: localization::text, uac::deny, uac::fail, uac::allowed
sub get_loc { return localization::for_request($_[0], $_[1], 'notify-events') }

sub assert_allowed {
    my ($config, $request) = @_;
    uac::deny(get_loc($config, $request), 'error_not_allowed')
        unless uac::allowed($request, 'notify_events') && uac::allowed($request, 'read_event');
}

# Mitglieder der Sendereihe; nur wer eine E-Mail-Adresse hat, kann Empfaenger sein
sub members {
    my ($config, $event) = @_;
    my $users = series::get_users($config,
        { project_id => $event->{project_id}, studio_id => $event->{studio_id}, series_id => $event->{series_id} });
    my (@with, @without);
    for my $u (sort { lc($a->{full_name} || $a->{name}) cmp lc($b->{full_name} || $b->{name}) } @$users) {
        my $m = { id => 0 + $u->{id}, name => $u->{full_name} || $u->{name}, email => $u->{email} // '' };
        if ($m->{email} =~ /\@/) { push @with, $m } else { push @without, $m->{name} }
    }
    return (\@with, \@without);
}

# weitere moegliche Empfaenger: Nutzer mit Rolle in diesem Studio oder Studio-Admins, aktiv, mit E-Mail-Adresse
sub studio_users {
    my ($config, $request) = @_;
    my $p = $request->{params}->{checked};
    my $rows = db::get(db::connect($config), q{
        select distinct u.id, u.name, u.full_name, u.email
        from   calcms_users u
        where  coalesce(u.disabled, 0) = 0 and u.email like '%@%'
        and   (u.id in (select user_id from calcms_user_roles    where project_id=? and studio_id=?)
            or u.id in (select user_id from calcms_studio_admins where project_id=? and studio_id=?))},
        [ $p->{project_id}, $p->{studio_id}, $p->{project_id}, $p->{studio_id} ]);
    return [ map { +{ id => 0 + $_->{id}, name => $_->{full_name} || $_->{name}, email => $_->{email} } }
             sort { lc($a->{full_name} || $a->{name}) cmp lc($b->{full_name} || $b->{name}) } @$rows ];
}

sub first_name {
    my ($name) = @_;
    return (split /\s+/, $name // '')[0] // '';
}

# Vorschlag fuer Betreff und Text (Sprache des Absenders)
sub proposal {
    my ($config, $request, $loc, $event, $recipients) = @_;
    my $me    = uac::get_user($config, $request->{user});
    my $names = join(' ' . localization::text($loc, 'mail_and') . ' ', map { first_name($_->{name}) } @$recipients);
    my $language = user_settings::get_language($config, $request->{user});
    my $date  = time::date_format($config, $event->{start_date} // $event->{start}, $language);
    # Wochentag in derselben Sprache; weekday_name aus events.pm folgt der Sprache der Konfiguration
    my $weekday = time::format_datetime_parts($event->{start}, $config->{date}->{time_zone},
        time::get_locale($language))->{weekday_long};
    my $time  = time::time_part($event->{start});
    my $url   = ($event->{source_base_url} // '') . ($event->{widget_render_url} // '')
              . '/' . ($config->{controllers}->{event} // 'sendung') . "/$event->{event_id}.html";
    $url =~ s{(?<!:)/{2,}}{/}g;
    return {
        subject => "$date $time – $event->{full_title}",
        content => localization::text($loc, 'mail_greeting', $names || localization::text($loc, 'mail_all')) . "\n\n"
            . localization::text($loc, 'mail_reminder', $weekday, $date, $time, $event->{series_name} // $event->{full_title}) . "\n\n"
            . "$url\n\n"
            . localization::text($loc, 'mail_regards') . "\n"
            . ($me->{full_name} || $me->{name}) . "\n",
    };
}

# bisherige Erinnerungen je Sendung
sub sent_by_event {
    my ($config, $request, $event_ids) = @_;
    return {} unless @$event_ids;
    my $p = $request->{params}->{checked};
    my $in = join(',', map { '?' } @$event_ids);
    my $rows = db::get(db::connect($config), qq{
        select event_id, sent_at, sent_by, recipients
        from   calcms_event_notifications
        where  project_id=? and studio_id=? and event_id in ($in)
        order  by sent_at desc}, [ $p->{project_id}, $p->{studio_id}, @$event_ids ]);
    my %sent;
    push @{ $sent{ $_->{event_id} } }, { sent_at => $_->{sent_at}, sent_by => $_->{sent_by}, recipients => $_->{recipients} } for @$rows;
    return \%sent;
}

# ---------------------------------------------------------------- list

sub list_events {
    my ($config, $request) = @_;
    assert_allowed($config, $request);
    my $p    = $request->{params}->{checked};
    my $loc  = get_loc($config, $request);
    my $days = $p->{next_days} // 7;

    # Kalendertage ab heute 00:00, auch die Nachtsendungen des ersten und letzten Tages
    my $today  = time::time_to_date();
    my $events = series::get_events($config, {
        visible_only => 1,
        project_id   => $p->{project_id},
        studio_id    => $p->{studio_id},
        start_from   => $today,
        start_before => time::add_days_to_date($today, $days + 1),
        draft        => 0,
    }) // [];
    my $sent = sent_by_event($config, $request, [ map { $_->{event_id} } @$events ]);

    my @out;
    for my $event (sort { $a->{start} cmp $b->{start} } @$events) {
        my ($with, $without) = members($config, $event);
        push @out, {
            event_id   => 0 + $event->{event_id},
            series_id  => 0 + $event->{series_id},
            start      => time::strip_seconds($event->{start}),
            title      => $event->{full_title} // '',
            series     => $event->{series_name} // '',
            live       => $event->{live} ? 1 : 0,
            playout    => $event->{playout} ? 1 : 0,
            recipients => $with,
            no_email   => $without,
            mail       => proposal($config, $request, $loc, $event, $with),
            sent       => $sent->{ $event->{event_id} } // [],
        };
    }
    my $me = uac::get_user($config, $request->{user});
    return {
        users      => studio_users($config, $request),
        next_days  => $days,
        day_values => \@DAYS,
        from       => $config->{locations}->{event_sender_email} // '',
        my_email   => $me->{email} // '',
        events     => \@out,
    };
}

# ---------------------------------------------------------------- send

sub send_mail {
    my ($config, $request) = @_;
    assert_allowed($config, $request);
    my $p   = $request->{params}->{checked};
    my $loc = get_loc($config, $request);

    for my $attr ('series_id', 'event_id') {
        ParamError->throw(error => "missing $attr") unless defined $p->{$attr};
    }
    # Sendung muss zum aktuellen Projekt/Studio gehoeren
    my $events = series::get_events($config, {
        visible_only => 1,
        project_id => $p->{project_id},
        studio_id  => $p->{studio_id},
        series_id  => $p->{series_id},
        event_id   => $p->{event_id},
        draft      => 0,
    });
    uac::fail($loc, 'error_event_not_found') unless $events && @$events == 1;
    my $event = $events->[0];

    # Empfaenger: Mitglieder der Sendereihe und Nutzer dieses Studios, jeweils mit E-Mail-Adresse
    my ($members) = members($config, $event);
    my %member = map { $_->{id} => $_ } @{ studio_users($config, $request) }, @$members;
    my @ids = grep { /^\d+$/ } split /,/, ($p->{user_ids} // '');
    my %seen;
    my @to = map { $member{$_} } grep { !$seen{$_}++ } @ids;
    uac::fail($loc, 'error_recipient') unless @to;
    uac::fail($loc, 'error_recipient_invalid') if grep { !defined } @to;

    # ohne eigenen Text: Vorschlag (Senden direkt aus der Liste)
    my $proposal = proposal($config, $request, $loc, $event, $members);
    my $subject = ($p->{subject} // '') =~ /\S/ ? $p->{subject} : $proposal->{subject};
    $subject =~ s/[\r\n]+/ /g;                     # keine zusaetzlichen Kopfzeilen
    $subject =~ s/^\s+|\s+$//g;
    my $content = ($p->{content} // '') =~ /\S/ ? $p->{content} : $proposal->{content};
    $content =~ s/\r\n?/\n/g;
    uac::fail($loc, 'error_subject') if $subject eq '' || db::char_length($subject) > $MAX_SUBJECT;
    uac::fail($loc, 'error_content') if $content !~ /\S/ || db::char_length($content) > $MAX_CONTENT;

    my $sender = $config->{locations}->{event_sender_email}
        or uac::fail($loc, 'error_no_sender');
    my @cc = ($sender);
    if ($p->{copy_me}) {
        my $me = uac::get_user($config, $request->{user});
        push @cc, $me->{email} if ($me->{email} // '') =~ /\@/ && !grep { lc($_->{email}) eq lc($me->{email}) } @to;
    }

    mail::send($config, {
        'From'     => $sender,
        'To'       => join(', ', map { $_->{email} } @to),
        'Cc'       => join(', ', @cc),
        'Reply-To' => $sender,
        'Subject'  => $subject,
        'Data'     => $content,
    });

    my $entry = {
        project_id => $p->{project_id},
        studio_id  => $p->{studio_id},
        series_id  => $event->{series_id},
        event_id   => $event->{event_id},
        sent_at    => time::time_to_datetime(time()),
        sent_by    => $request->{user},
        recipients => join(', ', map { $_->{name} } @to),
        subject    => $subject,
    };
    {
        local $config->{access}->{write} = 1;
        db::insert(db::connect($config), 'calcms_event_notifications', $entry);
    }
    return { status => 'sent', event_id => 0 + $event->{event_id},
             sent => { map { $_ => $entry->{$_} } qw(sent_at sent_by recipients) } };
}

sub check_params {
    my ($config, $params) = @_;
    # next_days: Zeitraum in Tagen (frueher days bzw. duration im Menue-Link)
    entry::alias($params, days => 'next_days', duration => 'next_days');
    my $checked = {};
    $checked->{template} = template::check($config, $params->{template}, 'notify-events');
    entry::set_numbers($checked, $params, [ 'event_id', 'project_id', 'studio_id', 'series_id', 'copy_me' ]);
    my $days = $params->{next_days} // '';
    $checked->{next_days} = (grep { $_ eq $days } @DAYS) ? $days : 7;
    $checked->{user_ids} = $1 if ($params->{user_ids} // '') =~ /^([\d,]*)$/;
    # Betreff und Text unveraendert uebernehmen (Zeilenumbrueche im Text bleiben)
    for my $key ('subject', 'content') {
        $checked->{$key} = $params->{$key} if defined $params->{$key};
    }
    $checked->{action} = entry::element_of($params->{action}, ['list', 'send']);
    return $checked;
}

#do not delete last line!
1;
