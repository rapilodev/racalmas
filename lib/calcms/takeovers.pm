package takeovers;

use strict;
use warnings;
no warnings 'redefine';

use db();
use time();
use uac();
use project();
use studios();
use series();
use images();
use series_events();
use eventOps();
use audio_recordings();
use events();

# Uebernahmen: Sendeplaene mit Quelle (calcms_series_schedule.source_project_id/_studio_id/_series_id).
# Zu jedem Plantermin gehoert die letzte Erstsendung der Quelle davor (keine Wiederholung, kein Entwurf,
# hoechstens source_max_days Tage frueher, noch nicht von einem anderen Termin desselben Plans uebernommen).
# Quelle kann eine andere Sendereihe (auch in anderem Projekt/Studio) oder dieselbe Sendereihe sein
# (zeitversetzte Wiederholung im selben Studio).
#
# calcms_event_takeovers merkt sich je uebernommener Sendung die Quelle; dadurch ist der Abgleich beliebig
# oft wiederholbar, ohne doppelt anzulegen. locked=1: Sendung wurde von Hand bearbeitet, Text wird nicht
# mehr ueberschrieben (nur noch fehlendes Audio ergaenzt), ausser beim Abgleich mit force.
#
# Audio: der aktive Eintrag der Quelle wird mit demselben Pfad uebernommen (die Playouts laden die Datei
# ueber die Sendung); der Playout-Status wird nie uebernommen.

our @SOURCE_PERMISSIONS = qw(read_series read_event);
our @TARGET_PERMISSIONS = qw(read_series create_event update_event_of_others update_event_status_rerun upload_audio_recordings);

# Inhalt, der von der Quelle uebernommen wird (dazu immer die Folge und die ID der Erstsendung, copy_content);
# nie Angaben externer Prozesse (archive_url, Playout-Status)
our @CONTENT = qw(
  title user_title excerpt user_excerpt content topic image image_label
  series_image series_image_label podcast_url content_format
);

# fehlende Rechte des Nutzers fuer eine Uebernahme von $source nach $target ({project_id, studio_id})
sub missing_permissions($$$$) {
    my ($config, $user, $target, $source) = @_;
    my @missing;
    for my $check ([ $target, \@TARGET_PERMISSIONS ], [ $source, \@SOURCE_PERMISSIONS ]) {
        my ($ctx, $perms) = @$check;
        for my $perm (@$perms) {
            push @missing, "$perm ($ctx->{project_id}/$ctx->{studio_id})"
                unless uac::has_permission($config, $user, $ctx->{project_id}, $ctx->{studio_id}, $perm);
        }
    }
    return @missing;
}

sub assert_permissions($$$$) {
    my ($config, $user, $target, $source) = @_;
    my @missing = missing_permissions($config, $user, $target, $source);
    uac::raise('PermissionError', 'error_missing_permission', @missing) if @missing;
    return 1;
}

# Quelle eines Sendeplans pruefen (beim Speichern): Sendereihe gehoert zu Projekt/Studio der Quelle, Rechte
sub check_source($$$) {
    my ($config, $user, $schedule) = @_;
    my $source = {
        project_id => $schedule->{source_project_id},
        studio_id  => $schedule->{source_studio_id},
        series_id  => $schedule->{source_series_id},
    };
    ParamError->throw(error => "takeover source: missing $_")
        for grep { !(($source->{$_} // '') =~ /^\d+$/) } keys %$source;
    AssignError->throw(error => 'takeover source series is not assigned to its project/studio')
        unless project::is_series_assigned($config, $source) == 1;
    assert_permissions($config, $user, { map { $_ => $schedule->{$_} } qw(project_id studio_id) }, $source);
    return $source;
}

# lesbarer Name einer Quelle: "Projekt / Studio / Sendereihe"; $single_label fuer die Einzelsendungen
sub source_label($$;$) {
    my ($config, $source, $single_label) = @_;
    return '' unless ($source->{source_series_id} // '') =~ /^\d+$/;
    my $project = eval { project::get($config, { project_id => $source->{source_project_id} })->[0] } // {};
    my $studio  = eval { studios::get($config, { project_id => $source->{source_project_id},
        studio_id => $source->{source_studio_id} })->[0] } // {};
    my $serie   = eval { series::get($config, { project_id => $source->{source_project_id},
        studio_id => $source->{source_studio_id}, series_id => $source->{source_series_id} })->[0] } // {};
    my $name = ($serie->{has_single_events} // '') eq '1' ? ($single_label // '_single_')
             : join(' - ', grep { ($_ // '') ne '' } $serie->{series_name}, $serie->{title});
    return join(' / ', grep { ($_ // '') ne '' } $project->{name}, $studio->{name}, $name || "#$source->{source_series_id}");
}

sub get($$) {
    my ($config, $condition) = @_;
    my (@where, @bind);
    for my $key (qw(event_id source_event_id schedule_id)) {
        next unless defined $condition->{$key};
        push @where, "$key=?";
        push @bind,  $condition->{$key};
    }
    my $where = @where ? 'where ' . join(' and ', @where) : '';
    my $dbh = db::connect($config);
    return db::get($dbh, "select * from calcms_event_takeovers $where", \@bind);
}

sub save($$) {
    my ($config, $entry) = @_;
    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    my $old = get($config, { event_id => $entry->{event_id} })->[0];
    if ($old) {
        my @keys = grep { $_ ne 'event_id' } sort keys %$entry;
        db::put($dbh, 'update calcms_event_takeovers set ' . join(',', map {"$_=?"} @keys) . ' where event_id=?',
            [ (map { $entry->{$_} } @keys), $entry->{event_id} ]);
        return $old->{id};
    }
    return db::insert($dbh, 'calcms_event_takeovers', $entry);
}

# im Editor von Hand gespeichert: nicht mehr automatisch ueberschreiben
sub lock_event($$) {
    my ($config, $event_id) = @_;
    return unless ($event_id // '') =~ /^\d+$/;
    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    db::put($dbh, 'update calcms_event_takeovers set locked=1 where event_id=?', [$event_id]);
}

# Plantermine mit Quelle einer Sendereihe im Zeitraum [from, till)
sub get_dates($$) {
    my ($config, $c) = @_;
    my $dbh = db::connect($config);
    my $schedule_cond = $c->{schedule_id} ? 'and s.id=?' : '';
    return db::get($dbh, qq{
        select sd.start, sd.end, sd.series_schedule_id schedule_id,
               s.source_project_id, s.source_studio_id, s.source_series_id, s.source_max_days
        from   calcms_series_dates sd
        join   calcms_series_schedule s on s.id = sd.series_schedule_id
        where  sd.project_id=? and sd.studio_id=? and sd.series_id=?
        and    sd.exclude != 1
        and    s.source_series_id is not null
        and    sd.start >= ? and sd.start < ?
        $schedule_cond
        order by sd.start
    }, [ @$c{qw(project_id studio_id series_id from till)}, $c->{schedule_id} ? $c->{schedule_id} : () ]);
}

# letzte Erstsendung der Quelle vor $start, fuer die $is_used->(event_id) nicht wahr ist
sub find_source($$$$) {
    my ($config, $date, $start, $is_used) = @_;
    my $days = $date->{source_max_days} || 14;
    my $dbh = db::connect($config);
    my $events = db::get($dbh, q{
        select e.id event_id, e.start, e.end, e.modified_at, e.title, e.series_name, e.episode,
               e.recurrence
        from   calcms_events e
        join   calcms_series_events se on se.event_id = e.id
        where  se.project_id=? and se.studio_id=? and se.series_id=?
        and    e.start < ? and e.start >= ?
        and    coalesce(e.rerun, 0) = 0
        and    e.draft = 0
        order by e.start desc
        limit 20
    }, [ $date->{source_project_id}, $date->{source_studio_id}, $date->{source_series_id},
         $start, time::add_days_to_datetime($start, -$days) ]);
    for my $event (@$events) {
        return $event unless $is_used->($event->{event_id});
    }
    return undef;
}

# Sendung der Ziel-Sendereihe genau zum Termin
sub find_target($$$) {
    my ($config, $c, $start) = @_;
    my $dbh = db::connect($config);
    return db::get($dbh, q{
        select e.id event_id, e.start, e.title
        from   calcms_events e
        join   calcms_series_events se on se.event_id = e.id
        where  se.project_id=? and se.studio_id=? and se.series_id=? and e.start=?
    }, [ @$c{qw(project_id studio_id series_id)}, $start ])->[0];
}

# aktive Aufnahme einer Sendung, deren Datei noch vorhanden ist
sub active_recording($$) {
    my ($config, $event_id) = @_;
    my $recordings = audio_recordings::get($config, { event_id => $event_id }) // [];
    my ($active) = grep { $_->{active} } @$recordings;
    return undef unless $active;
    my $dir = $config->{locations}->{local_audio_recordings_dir} // '';
    return undef unless $dir ne '' && -e "$dir/$active->{path}";
    return $active;
}

# Audio der Uebernahme: 'copy' (fehlt), 'replace' (frueher kopierte Datei, Quelle hat neue), '' (nichts)
sub audio_action($$$$) {
    my ($config, $source_rec, $target_event_id, $takeover) = @_;
    return '' unless $source_rec;
    return 'copy' unless $target_event_id;
    my $recordings = audio_recordings::get($config, { event_id => $target_event_id }) // [];
    return 'copy' unless @$recordings;
    return '' if grep { $_->{path} eq $source_rec->{path} } @$recordings;
    my $copied = $takeover ? ($takeover->{audio_path} // '') : '';
    return 'replace' if $copied ne '' && grep { $_->{path} eq $copied } @$recordings;
    return '';    # eigene Aufnahme der Zielsendung bleibt
}

# Vorschau: je Termin Quelle, Zielsendung und Aktion
#   create  Sendung anlegen          update  Inhalt/Quelle abgleichen   audio  nur Audio ergaenzen
#   ok      aktuell                  locked  von Hand geaendert          manual Sendung ohne Uebernahme
#   no_source keine passende Erstsendung
sub plan($$) {
    my ($config, $c) = @_;
    my $now = time::time_to_datetime();
    my $from = ($c->{from} // '') gt $now ? $c->{from} : $now;
    my $dates = get_dates($config, { %$c, from => $from });
    # vergebene Quellen je Plan: source_event_id => Zielsendung (gespeichert) bzw. Termin (dieser Lauf)
    my %taken;
    my @items;
    for my $date (@$dates) {
        my $target = find_target($config, $c, $date->{start});
        my $takeover = $target ? get($config, { event_id => $target->{event_id} })->[0] : undef;
        my $taken = $taken{ $date->{schedule_id} } //= {
            map { $_->{source_event_id} => "event:$_->{event_id}" }
            @{ get($config, { schedule_id => $date->{schedule_id} }) }
        };
        my $mine = $target ? "event:$target->{event_id}" : '';
        my $source = find_source($config, $date, $date->{start}, sub {
            my $owner = $taken->{ $_[0] };
            return defined $owner && $owner ne $mine && $owner ne "date:$date->{start}";
        });
        $taken->{ $source->{event_id} } //= "date:$date->{start}" if $source;

        my $item = {
            start       => $date->{start},
            end         => $date->{end},
            schedule_id => $date->{schedule_id},
            key         => "$date->{schedule_id}\@$date->{start}",
            $source ? (source => $source) : (),
            $target ? (target_event_id => $target->{event_id}) : (),
            locked      => $takeover && $takeover->{locked} ? 1 : 0,
        };
        my $source_rec = $source ? active_recording($config, $source->{event_id}) : undef;
        $item->{audio} = audio_action($config, $source_rec, $item->{target_event_id}, $takeover);

        if (!$source) {
            $item->{action} = 'no_source';
        } elsif (!$target) {
            $item->{action} = 'create';
        } elsif (!$takeover) {
            $item->{action} = 'manual';
        } elsif ($takeover->{locked}) {
            $item->{action} = $item->{audio} ? 'audio' : 'locked';
        } elsif ($takeover->{source_event_id} != $source->{event_id}
            || ($source->{modified_at} // '') gt ($takeover->{source_modified_at} // ''))
        {
            $item->{action} = 'update';
        } else {
            $item->{action} = $item->{audio} ? 'audio' : 'ok';
        }
        push @items, $item;
    }
    return \@items;
}

# Inhalt der Quelle in die Uebernahme. Eine Wiederholung ist keine neue Folge: sie behaelt die Nummer der Quelle
sub copy_content($$) {
    my ($source_event, $event) = @_;
    $event->{$_} = $source_event->{$_} for grep { exists $source_event->{$_} } @CONTENT;
    $event->{episode}    = $source_event->{episode} || 0;
    $event->{rerun}      = 1;
    $event->{live}       = 0;
    $event->{draft}      = 0;
    $event->{recurrence} = eventOps::getRecurrenceBaseId($source_event);
    return $event;
}

sub get_full_event($$) {
    my ($config, $event_id) = @_;
    return eval { series::get_event($config, { allow_any => 1, event_id => $event_id }) };    # undef, wenn es sie nicht gibt
}

# Eingefuegte Wiederholung: Audio der Quelle, sonst der Erstsendung, falls die Datei noch da ist.
# Gleiche Rechte wie auf der Audio-Seite; eigene Aufnahmen und vergangene Sendungen bleiben unberuehrt. 1: zugeordnet
sub attach_audio($$$) {
    my ($request, $target, $source_event_id) = @_;
    my $config = $request->{config};
    return 0 unless uac::allowed($request, 'upload_audio_recordings');
    return 0 unless series::can_user_upload_audio($request,
        { map { $_ => $target->{$_} } qw(project_id studio_id series_id) });
    my $event = get_full_event($config, $target->{event_id}) or return 0;
    return 0 if ($event->{end} // '') le time::time_to_datetime();
    return 0 if @{ audio_recordings::get($config, { event_id => $target->{event_id} }) // [] };

    my $recording;
    for my $id ($source_event_id, $event->{recurrence}) {
        next unless $id && $id != $target->{event_id};
        last if $recording = active_recording($config, $id);
    }
    return 0 unless $recording;

    local $config->{access}->{write} = 1;
    copy_audio($config, $target, $recording, $target->{event_id}, undef);
    events::set_upload_status($config, { event_id => $target->{event_id}, upload_status => 'uploaded' });
    return 1;
}

sub copy_audio($$$$$) {
    my ($config, $c, $source_rec, $event_id, $takeover) = @_;
    local $config->{access}->{write} = 1;
    if ($takeover && ($takeover->{audio_path} // '') ne '') {
        # frueher kopierte Datei ersetzen (nur den Eintrag; die Datei gehoert ggf. noch der Quelle)
        my $dbh = db::connect($config);
        db::put($dbh, 'delete from calcms_audio_recordings where event_id=? and path=?',
            [ $event_id, $takeover->{audio_path} ]);
    }
    my $event = get_full_event($config, $event_id) // {};
    my $duration = ($event->{start} && $event->{end})
        ? time::get_duration_min($event->{start}, $event->{end}, $config->{date}->{time_zone}) * 60
        : $source_rec->{eventDuration};
    audio_recordings::insert($config, {
        project_id    => $c->{project_id},
        studio_id     => $c->{studio_id},
        event_id      => $event_id,
        path          => $source_rec->{path},
        size          => $source_rec->{size},
        created_by    => $source_rec->{created_by},
        eventDuration => $duration,
        audioDuration => $source_rec->{audioDuration},
        rmsLeft       => $source_rec->{rmsLeft},
        rmsRight      => $source_rec->{rmsRight},
        processed     => $source_rec->{processed},
        mastered      => $source_rec->{mastered},
    });
    return $source_rec->{path};
}

# Abgleich ausfuehren. $c: project_id, studio_id, series_id, from, till, keys (Auswahl "schedule@start",
# leer = alle), force (auch von Hand geaenderte ueberschreiben). Rechte: je Quelle und Ziel des Nutzers.
sub apply($$$) {
    my ($config, $request, $c) = @_;
    my $user = $request->{user};
    my %wanted = map { $_ => 1 } @{ $c->{keys} // [] };
    my $items = plan($config, $c);
    my %result = (created => 0, updated => 0, audio => 0, failed => []);
    my %checked;

    for my $item (@$items) {
        next if %wanted && !$wanted{ $item->{key} };
        my $action = $item->{action};
        # force: auch von Hand geaenderte bzw. von Hand angelegte Sendungen am Termin uebernehmen
        $action = 'update' if $c->{force} && $item->{source} && grep { $_ eq $action } qw(locked audio ok manual);
        next unless grep { $_ eq $action } qw(create update audio);
        my $source = $item->{source};
        eval {
            my $date = get_dates($config, { %$c, schedule_id => $item->{schedule_id},
                from => $item->{start}, till => time::add_days_to_datetime($item->{start}, 1) })->[0]
                or die "schedule date not found\n";
            my $src_ctx = { project_id => $date->{source_project_id}, studio_id => $date->{source_studio_id} };
            my $ck = "$src_ctx->{project_id}_$src_ctx->{studio_id}";
            $checked{$ck} //= [ missing_permissions($config, $user, $c, $src_ctx) ];
            die 'missing permissions: ' . join(', ', @{ $checked{$ck} }) . "\n" if @{ $checked{$ck} };

            my $source_event = get_full_event($config, $source->{event_id}) or die "source event not found\n";
            $source_event->{episode} = eventOps::getEpisode($config, $source->{event_id});
            my $takeover = $item->{target_event_id} ? get($config, { event_id => $item->{target_event_id} })->[0] : undef;
            my $event_id = $item->{target_event_id};

            if ($action eq 'create') {
                my $event = eventOps::getNewEvent($config, {
                    (map { $_ => $c->{$_} } qw(project_id studio_id series_id)),
                    start_date => $item->{start},
                }, 'show_new_event_from_schedule');
                copy_content($source_event, $event);
                $event->{start_date} = $event->{start};
                $event_id = eventOps::createEvent($request, $event, 'create_event_from_schedule');
                # Felder, die series_events::insert_event nicht schreibt
                my %rest = map { $_ => $event->{$_} } grep { defined $event->{$_} } qw(image_label series_image series_image_label);
                series_events::save_content($config, { id => $event_id, %rest }) if %rest;
                $result{created}++;
            } elsif ($action eq 'update') {
                my $event = copy_content($source_event, { id => $event_id });
                $event->{modified_by} = $user;
                my %target = map { $_ => $c->{$_} } qw(project_id studio_id series_id);
                delete $event->{episode} if (series::get($config, \%target)->[0] // {})->{has_single_events};
                series_events::save_content($config, $event);
                series::update_recurring_events($config, { %target, event_id => $event_id });
                $result{updated}++;
            }
            # Bilder aus einem anderen Projekt als eigene Einträge ins Zielprojekt übernehmen (images::copy_to_project)
            images::copy_to_project($config, {
                project_id => $c->{project_id}, studio_id => $c->{studio_id}, user => $user,
                source_project_id => $src_ctx->{project_id},
                filenames => [ grep { defined && /\S/ } @$source_event{qw(image series_image)} ],
            }) if $action eq 'create' || $action eq 'update';

            my $entry = {
                event_id           => $event_id,
                project_id         => $c->{project_id},
                studio_id          => $c->{studio_id},
                series_id          => $c->{series_id},
                schedule_id        => $item->{schedule_id},
                source_event_id    => $source->{event_id},
                synced_at          => time::time_to_datetime(),
                synced_by          => $user,
            };
            if ($action ne 'audio') {
                $entry->{source_modified_at} = $source->{modified_at};
                $entry->{locked} = 0;
            }
            my $source_rec = active_recording($config, $source->{event_id});
            my $audio = $action eq 'create' ? ($source_rec ? 'copy' : '')
                      : audio_action($config, $source_rec, $event_id, $takeover);
            if ($audio) {
                $entry->{audio_path} = copy_audio($config, $c, $source_rec, $event_id,
                    $audio eq 'replace' ? $takeover : undef);
                $result{audio}++;
            }
            save($config, $entry);
            1;
        } or do {
            my $error = uac::user_message($config, $request->{user}, $@);
            $error =~ s/\s+at \S+ line \d+.*//s;
            chomp $error;
            push @{ $result{failed} }, { start => $item->{start}, error => $error };
        };
    }
    return \%result;
}

# nach dem Hochladen bei einer Quellsendung: Audio an kuenftige Uebernahmen weitergeben, sofern der Nutzer
# dort die Rechte hat (sonst holt es der naechste Abgleich). Fehler brechen den Upload nicht ab.
sub sync_audio_from_source($$$) {
    my ($config, $user, $source_event_id) = @_;
    my $source_rec = active_recording($config, $source_event_id) or return 0;
    my $now = time::time_to_datetime();
    my $count = 0;
    for my $takeover (@{ get($config, { source_event_id => $source_event_id }) }) {
        my $event = get_full_event($config, $takeover->{event_id}) or next;
        next if ($event->{start} // '') le $now;
        my $c = { map { $_ => $takeover->{$_} } qw(project_id studio_id series_id) };
        next unless uac::has_permission($config, $user, $c->{project_id}, $c->{studio_id}, 'upload_audio_recordings');
        my $audio = audio_action($config, $source_rec, $takeover->{event_id}, $takeover) or next;
        my $path = copy_audio($config, $c, $source_rec, $takeover->{event_id}, $audio eq 'replace' ? $takeover : undef);
        save($config, { event_id => $takeover->{event_id}, audio_path => $path,
            synced_at => time::time_to_datetime(), synced_by => $user });
        $count++;
    }
    return $count;
}

#do not delete last line!
1;
