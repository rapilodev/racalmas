#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use Data::Dumper;
use ModPerl::Util ();
use File::Temp();
use Scalar::Util qw(blessed);
use Try::Tiny;

use config();
use params();
use time();
use log();
use entry();
use localization();
use auth();
use uac();
use studios();
use series();
use template();
use audio_recordings();
use series_events();
use events();
use audio();
use takeovers();

binmode STDOUT, ":utf8";

# erlaubte Dateiendungen beim Hochladen (auch Vorgabe fuer das Dateifeld im Browser)
our @AUDIO_EXTENSIONS = qw(mp3 mp2 m4a aac ogg oga opus flac wav aif aiff);

my $r = shift;
print uac::init($r, \&check_params, \&main, {
    context => 'strict',
    upload => {limit => 700_000_000},
    post => [ 'upload', 'delete', 'copy' ]
});

sub main {
    my ($config, $session, $params, $user_presets, $request, $fh) = @_;

    $params = $request->{params}->{checked};

    if ($params->{action} eq 'show') {
        my $out = uac::page_header($config, $session, $request, { loc => 'menu.po,audio-recordings.po' },
            'default.html', params::is_json() ? () : 'audio-recordings-header.html');
        $params = show_audio_recording($config, $request);
        print STDERR "$0 ERROR: " . $params->{error} . "\n"
            if $params->{error} ne '';
        # series.po: Texte des Untermenues der Sendereihe (series-nav.html)
        $params->{loc} = localization::get($config,
            {user => $params->{presets}->{user}, file => 'all,series.po,audio-recordings.po'});
        $out .= template::process($config, $params->{template}, $params);
        print STDERR "$0 ERROR2: " . $params->{action} . "\n$out";
        return $out;

    } elsif ($params->{action} eq 'upload') {
        return upload_recording($config, $request, $session->{user}, $fh);
    } elsif ($params->{action} eq 'delete') {
        return delete_recording($config, $request);
    } elsif ($params->{action} eq 'copy') {
        return copy_recording($config, $request);
    }
    ActionError->throw(error => "invalid action");

}

sub upload_recording {
    my ($config, $request, $user, $fh) = @_;
    my $params      = $request->{params}->{checked};

    uac::require_permission($request, 'upload_audio_recordings');

    for my $attr ('project_id', 'studio_id', 'series_id', 'event_id') {
        ParamError->throw(error => "missing $attr to upload productions")
            unless defined $params->{$attr};
    }
    series_events::check_permission($request, {
        permission => 'upload_audio_recordings',
        check_for  => ['studio','user','events'],
        uac::set($params,'project_id','studio_id','series_id','event_id'),
    });
    # nur Redaktion der Sendereihe oder Planung (series::can_user_upload_audio)
    uac::deny(localization::for_request($config, $request, 'audio-recordings.po'), 'error_upload_not_allowed')
        unless series::can_user_upload_audio($request, { uac::set($params, 'project_id', 'studio_id', 'series_id') });

    local $config->{access}->{write} = 1;
    uac::raise('ParamError', 'error_upload_failed') unless defined $fh;
    print STDERR "start upload\n";

    my ($event, $start, $end) = get_event($config, $request);
    my $window = upload_window($start, $end);
    uac::raise('AppError', "error_upload_$window") if $window ne '';
    uac::raise('ParamError', 'error_upload_type', join(', ', @AUDIO_EXTENSIONS))
        unless defined audio_extension($params->{upload});

    my $previous_status = $event->{upload_status} // '';
    events::set_upload_status($config, {
        event_id => $params->{event_id},
        upload_status => 'uploading'
    });

    eval {
        my $fileInfo = upload_file($config, $fh, $params, $user, $params->{upload});
        $params->{size} = $fileInfo->{size};
        update_database($config, $params, $user);
        1;
    } or do {
        my $error = $@;
        # nichts Halbes zuruecklassen: Datei und Eintrag entfernen, Status wie vorher
        eval { discard_upload($config, $params, $previous_status); 1 }
            or print STDERR "upload cleanup failed: $@\n";
        die $error;
    };

    events::set_upload_status($config, {
        event_id => $params->{event_id},
        upload_status => 'uploaded'
    });
    # Übernahmen dieser Sendung bekommen die Datei gleich mit (Rechte des Nutzers im Ziel-Studio);
    # ein Fehler darf den Upload nicht scheitern lassen
    eval { takeovers::sync_audio_from_source($config, $user, $params->{event_id}); 1 }
        or print STDERR "takeover audio sync failed: $@\n";
    return uac::json{status=>"uploaded"};
}

# Hochladen geht ab einer Woche vor Beginn bis zum Ende der Sendung: '', 'early' oder 'over'
sub upload_window {
    my ($start, $end) = @_;
    my $now = time();
    return 'over'  if $now > $end;
    return 'early' if $now + 7 * 24 * 60 * 60 < $start;
    return '';
}

# Dateiendung in Kleinbuchstaben, wenn sie eine erlaubte Audio-Endung ist, sonst undef
sub audio_extension {
    my ($filename) = @_;
    my ($extension) = ($filename // '') =~ /\.([A-Za-z0-9]+)$/ or return undef;
    $extension = lc $extension;
    return (grep { $_ eq $extension } @AUDIO_EXTENSIONS) ? $extension : undef;
}

# abgebrochenen Upload rueckgaengig machen
sub discard_upload {
    my ($config, $params, $previous_status) = @_;
    if (($params->{path} // '') ne '') {
        delete_file($config->{locations}->{local_audio_recordings_dir} . '/' . $params->{path});
        audio_recordings::delete($config, { uac::set($params, 'project_id', 'studio_id', 'event_id', 'path') });
    }
    events::set_upload_status($config, {
        event_id => $params->{event_id},
        upload_status => $previous_status
    });
}

# "Sendung einfügen": aktive Aufnahme der Quellsendung der Zielsendung zuordnen (gleicher Pfad, ohne Playout-Status)
sub copy_recording {
    my ($config, $request) = @_;
    my $params = $request->{params}->{checked};

    uac::require_permission($request, 'upload_audio_recordings');
    for my $attr (map { ($_, "source_$_") } 'project_id', 'studio_id', 'series_id', 'event_id') {
        ParamError->throw(error => "missing $attr to copy productions")
            unless defined $params->{$attr};
    }
    series_events::check_permission($request, {
        permission => 'upload_audio_recordings',
        check_for  => ['studio','user','events'],
        uac::set($params,'project_id','studio_id','series_id','event_id'),
    });
    uac::deny(localization::for_request($config, $request, 'audio-recordings.po'), 'error_upload_not_allowed')
        unless series::can_user_upload_audio($request, { uac::set($params, 'project_id', 'studio_id', 'series_id') });

    my $source = { map { $_ => $params->{"source_$_"} } 'project_id', 'studio_id', 'series_id', 'event_id' };
    uac::assert_permission($config, $request->{user}, $source->{project_id}, $source->{studio_id}, 'read_event');
    AssignError->throw(error => 'event is not assigned to the given series')
        unless series_events::is_event_assigned($config, $source);

    my (undef, $start, $end) = get_event($config, $request);
    uac::raise('AppError', 'error_upload_over') if upload_window($start, $end) eq 'over';

    my $recording = takeovers::active_recording($config, $source->{event_id});
    return uac::json({ status => 'none' }) unless $recording;
    my $existing = audio_recordings::get($config, { event_id => $params->{event_id}, path => $recording->{path} });
    return uac::json({ status => 'none' }) if @$existing;

    local $config->{access}->{write} = 1;
    takeovers::copy_audio($config, { uac::set($params, 'project_id', 'studio_id') },
        $recording, $params->{event_id}, undef);
    events::set_upload_status($config, { event_id => $params->{event_id}, upload_status => 'uploaded' });
    return uac::json({ status => 'copied' });
}

sub delete_file {
    my ($file) = @_;
    ConfigError->throw(error => "missing file") unless $file;
    if (-e $file) {
        if (-w $file) {
            unlink $file
                or PermissionError->throw(
                    error => "could not delete audio file '$file', $!\n");
        } else {
            PermissionError->throw(error =>
                    "cannot delete audio file '$file', missing permissions\n");
        }
    }
}

sub delete_recording {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};

    uac::require_permission($request, 'delete_audio_recordings');

    for my $attr (
        'project_id', 'studio_id', 'event_id', 'path'
    ) {
        ParamError->throw(error => "missing " . $attr . " to delete production")
            unless defined $params->{$attr};
    }

    series_events::check_permission($request, {
        permission => 'delete_audio_recordings',
        check_for  => ['studio','user','events'],
        uac::set($params,'project_id','studio_id','series_id','event_id'),
    });

    my $audioRecordings = audio_recordings::get($config, {
        project_id => $params->{project_id},
        studio_id  => $params->{studio_id},
        event_id   => $params->{event_id},
        path       => $params->{path}
    });

    uac::raise('ParamError', 'error_recording_not_found')
        unless defined $audioRecordings && scalar @$audioRecordings > 0;

    my $targetDir = $config->{locations}->{local_audio_recordings_dir};
    ConfigError->throw(
        error => "local_audio_recordings_dir' is not configured.")
        unless defined $targetDir;
    ConfigError->throw(error => "audio dir '$targetDir' does not exist")
        unless -d $targetDir;
    my $file = $targetDir . '/' . $params->{path};

    # Die Datei kann von Uebernahmen/Wiederholungen mitgenutzt werden (gleicher Pfad, andere Sendung):
    # dann nur den Eintrag dieser Sendung entfernen, die Datei bleibt fuer die anderen.
    my $users = audio_recordings::get($config, { path => $params->{path} }) // [];
    my $shared = grep { $_->{event_id} != $params->{event_id} } @$users;
    delete_file($file) if !$shared && -e $file;

    local $config->{access}->{write} = 1;
    $audioRecordings = audio_recordings::delete($config, {
        project_id => $params->{project_id},
        studio_id  => $params->{studio_id},
        event_id   => $params->{event_id},
        path       => $params->{path},
    });
    return uac::json{status=>"deleted"};
}

sub get_event {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    my $event = series::get_event($config,{
        project_id => $params->{project_id},
        studio_id  => $params->{studio_id},
        series_id  => $params->{series_id},
        event_id   => $params->{event_id}
    });
    uac::raise('AppError', 'error_event_not_found') unless defined $event;
    my $timeZone = $config->{date}->{time_zone};
    my $start    = time::datetime_to_epoch($event->{start}, $timeZone);
    my $end      = time::datetime_to_epoch($event->{end}, $timeZone);
    return ($event, $start, $end);
}

sub show_audio_recording {
    my ($config, $request) = @_;

    my $params      = $request->{params}->{checked};
    for my $attr ('project_id', 'studio_id', 'series_id', 'event_id') {
        ParamError->throw(error => "missing $attr to show productions")
            unless defined $params->{$attr};
    }

    # Liste lesen: read_event genuegt (Lesende sehen alles zur Sendung); Hochladen/Loeschen pruefen upload/delete
    my $loc = localization::for_request($config, $request, 'audio-recordings.po');
    uac::deny($loc, 'error_read_event') unless uac::allowed($request, 'read_event');
    uac::deny($loc, 'error_event_not_in_series')
        unless series_events::is_event_assigned($config, { uac::set($params, 'project_id', 'studio_id', 'series_id', 'event_id') });

    my ($event, $start, $end) = get_event($config, $request);
    # ausserhalb des Zeitfensters zeigt die Seite statt des Formulars eine Erklaerung
    my $window = upload_window($start, $end);
    $params->{upload_over}  = $window eq 'over'  ? 1 : 0;
    $params->{upload_early} = $window eq 'early' ? 1 : 0;
    $params->{audio_accept} = join(',', map { ".$_" } @AUDIO_EXTENSIONS);

    my $audioRecordings = audio_recordings::get($config, {
        project_id => $params->{project_id},
        studio_id  => $params->{studio_id},
        event_id   => $params->{event_id},
    });
    for my $recording (@$audioRecordings) {
        # Werte zum Sortieren (data-sort): gleich lang, Lautheit (negativ) verschoben
        $recording->{sort_size}      = sprintf('%015d', $recording->{size} || 0);
        $recording->{sort_duration}  = sprintf('%010.1f', $recording->{audioDuration} || 0);
        $recording->{sort_rms_left}  = $recording->{rmsLeft}  ? sprintf('%08.2f', 1000 + $recording->{rmsLeft})  : '';
        $recording->{sort_rms_right} = $recording->{rmsRight} ? sprintf('%08.2f', 1000 + $recording->{rmsRight}) : '';
        $recording->{is_processed}   = $recording->{processed} ? 1 : 0;
        $recording->{is_mastered}    = $recording->{mastered}  ? 1 : 0;

        $recording->{size} =~ s/(\d)(\d\d\d)$/$1\.$2/g;
        $recording->{size} =~ s/(\d)(\d\d\d\.\d\d\d)$/$1\.$2/g;

        $recording->{processed} = $recording->{processed} ? 'yes' : 'no';
        $recording->{mastered}  = $recording->{mastered}  ? 'yes' : 'no';

        $recording->{audioDuration} = audio::formatDuration(
            $recording->{audioDuration},
            $recording->{eventDuration},
            time::array_to_time_hm($recording->{audioDuration}/60, $recording->{audioDuration}%60)
        );
        $recording->{eventDuration} = time::array_to_time_hm($recording->{eventDuration}/60, $recording->{eventDuration}%60);

        $recording->{rmsLeft}  = audio::formatLoudness($recording->{rmsLeft}, 'L:');
        $recording->{rmsRight} = audio::formatLoudness($recording->{rmsRight}, 'R:');
    }

    $params->{event}            = $event;
    events::set_page_head($params, $event);
    $params->{tab_title}        = events::get_tab_title($event);      # Browser-Tab
    $params->{audio_recordings} = $audioRecordings;
    # Untermenue der Sendereihe (series-nav.html): Aufnahmen gehoeren zu "Sendungen"
    my $serie = series::get($config, { uac::set($params, 'project_id', 'studio_id', 'series_id') })->[0] // {};
    $params->{has_single_events}  = $serie->{has_single_events} ? 1 : 0;
    $params->{series_page_events} = 1;
    # Hochladen nur fuer Redaktion der Sendereihe oder Planung (wie upload_recording)
    $params->{can_upload} = series::can_user_upload_audio($request, { uac::set($params, 'project_id', 'studio_id', 'series_id') }) ? 1 : 0;
    return $params;
}

sub get_duration_hmsm {
    my $duration = shift;
    my $hour     = int($duration / 3600);
    $duration -= $hour * 3600;

    my $minutes = int($duration / 60);
    $duration -= $minutes * 60;

    my $seconds = int($duration);
    $duration -= $seconds;

    my $milli = int(100 * $duration);
    return sprintf("%02d:%02d:%02d.%02d", $hour, $minutes, $seconds, $milli);
}

sub upload_file {
    my $config   = $_[0];
    my $fh       = $_[1];
    my $params   = $_[2];
    my $eventId  = $params->{event_id};
    my $user     = $_[3] || '';
    my $filename = $_[4] || '';

    # check target directory
    my $targetDir = $config->{locations}->{local_audio_recordings_dir};
    ConfigError->throw(error => "local_audio_recordings_dir not configured")
        unless defined $targetDir;
    ConfigError->throw(error => "local_audio_recordings_dir does not exist")
        unless -e $targetDir;
    print STDERR Dumper("upload $fh");;

    # save file to disk
    my $userName = $user;
    $userName =~ s/[^a-zA-Z0-9\.\-\_]//g;

    my $time = time::time_to_datetime();
    $time =~ s/\:/\-/g;
    $time =~ s/\s/\_/g;
    $time =~ s/[^a-zA-Z0-9\.\-\_]//g;

    my $extension = audio_extension($filename);    # vorher in upload_recording geprueft
    $filename     =~ s/\.[^.]*$//;

    $filename = join('-', ($time, 'id' . $eventId, $userName, $filename));
    $filename =~ s/[^a-zA-Z0-9\.\-\_]//g;
    $filename .= '.' . $extension;

    my $tempFile = "$targetDir/$filename";
    $params->{path} = $filename;    # schon vor dem Schreiben: discard_upload entfernt auch halbe Dateien
    print STDERR "tempFile=$tempFile\n";

    my $start = time();
    open my $out, '>', $tempFile
        or do { warn "could not save upload $tempFile: $!"; uac::raise('AppError', 'error_upload_failed') };
    binmode $out;
    my $buffer='';
    print $out $buffer while read($fh, $buffer, 4096);
    close $out
        or do { warn "could not save upload $tempFile: $!"; uac::raise('AppError', 'error_upload_failed') };

    my $size = (stat($tempFile))[7];
    return {
        dir  => $targetDir,
        path => $filename,
        size => $size,
    };

}

sub update_database {
    my ($config, $params, $user) = @_;

    my $eventDuration = get_event_duration($config, $params->{event_id});

    my $entry = {
        project_id    => $params->{project_id},
        studio_id     => $params->{studio_id},
        event_id      => $params->{event_id},
        path          => $params->{path},
        size          => $params->{size},
        created_by    => $user,
        eventDuration => $eventDuration
    };

    #connect
    my $entries = audio_recordings::get($config,{
        project_id => $entry->{project_id},
        studio_id  => $entry->{studio_id},
        event_id   => $entry->{event_id},
        path       => $entry->{path}
    });

    if ((defined $entries) && (scalar @$entries > 0)) {
        print STDERR "update\n";
        audio_recordings::update($config, $entry);
        my $entry = $entries->[0];
        $params->{id} = $entry->{id};
    } else {
        print STDERR "insert\n";
        $entry->{created_by}    = $user;
        $entry->{processed}     = 0;
        $entry->{mastered}      = 0;
        $entry->{rmsLeft}       = 0.0;
        $entry->{rmsRight}      = 0.0;
        $entry->{audioDuration} = 0.0;
        $entry->{modified_at}   = time();
        $entry->{id} = audio_recordings::insert($config, $entry);
        $params->{id} = $entry->{id};
    }
    call_hooks($config, $entry, $params);
    $params->{action_result} = 'done!';
    return $params;
}

sub call_hooks {
    my ($config, $entry, $params) = @_;
    print STDERR Dumper($config->{"audio-upload-hooks"});

    $entry = audio_recordings::get($config, {
        project_id => $entry->{project_id},
        studio_id  => $entry->{studio_id},
        event_id   => $entry->{event_id},
        path       => $entry->{path}
    })->[0] or AppError->throw(error=>"Cannot find recording");

    for my $cmd (sort values %{$config->{"audio-upload-hooks"}}) {
        my $audio_file = $config->{locations}->{local_audio_recordings_dir} . '/' . $entry->{path};
        open(my $fh, '-|', $cmd, $audio_file)
            or AppError->throw(error=> "Failed to execute hook: $!");
        while (defined (my $line = (<$fh>))) {
            if ($line =~ m/^calcms_audio_recordings\.([a-zA-Z0-9_-]+)\s*=\s*(\S+)/) {
                my ($key, $value) = ($1, $2);
                $entry->{$key} = $value;
                DbError->throw(error => "invalid column $key for table calcms_audio_recordings")
                    unless exists audio_recordings::get_columns($config)->{$key};
                audio_recordings::update($config, $entry);
            } elsif ($line =~ m/^calcms_events\.([a-zA-Z0-9_-]+)\s*=\s*(\S+)/) {
                my ($key, $value) = ($1, $2);
                DbError->throw(error => "invalid column $key for calcms_events\n")
                    unless exists {map {$_ => 1}
                        series_events::get_content_columns($config)}->{$key};
                series_events::save_content($config, {
                    id   => $entry->{event_id},
                    $key => $value
                });
    }
        }
        close $fh or AppError->throw(error => "error in hook $cmd");
    }
}

# return event duration in seconds
sub get_event_duration {
    my ($config, $eventId) = @_;

    AppError->throw(error => "invalid eventId $eventId\n") if $eventId < 1;
    my $request = {
        params => {
            checked => events::check_params(
                $config, {
                    event_id => $eventId,
                    template => 'no',
                    limit    => 1,
                }
            )
        },
        config => $config
    };
    $request->{params}->{checked}->{published} = 'all';
    $request->{params}->{checked}->{draft}     = 'all';
    my $events = events::get($config, $request);
    AppError->throw(error =>
            "events::get: no event found with event_id=$eventId\n")
        if scalar @$events == 0;
    my $event = $events->[0];
    my $duration = time::get_duration_sec($event->{start}, $event->{end},
        $config->{date}->{time_zone});
    return $duration;
}

sub check_params {
    my ($config, $params) = @_;

    my $checked = {};
    $checked->{error} = '';
    $checked->{template} = template::check($config, $params->{template}, 'upload-audio-recordings');

    entry::set_numbers($checked, $params, [ 'project_id', 'studio_id', 'series_id', 'event_id', 'id',
        'source_project_id', 'source_studio_id', 'source_series_id', 'source_event_id' ]);

    $checked->{action} = entry::element_of($params->{action}, ['upload', 'delete', 'show', 'copy'])
        or ActionError->throw(error => "invalid or missing action");

    entry::set_strings($checked, $params, ['path']);

    $checked->{upload} = $params->{upload};
    return $checked;
}
