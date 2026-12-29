package audio_pool;

# Audio-Pool: je Sendereihe ein Verzeichnis, in das Dateien z. B. per rsync kopiert werden.
# Eine gewaehlte Datei wird per Hardlink ins Recording-Verzeichnis verknuepft, sie bleibt also im Pool.
# <pool>/<Projekt>-<id>/<Studio>-<id>/<Sendereihe>-<id>/<datei>
# Massgeblich ist die id am Ende: ein vorhandenes Verzeichnis behaelt nach Umbenennungen seinen Namen.

use strict;
use warnings;
no warnings 'redefine';

use Encode ();
use File::Basename qw(dirname);
use Unicode::Normalize qw(NFD);
use db();

# so lange muss eine Datei unveraendert sein (scp/sftp schreiben direkt in die Zieldatei)
our $QUIET_SECONDS = 60;

# local_audio_pool_dir, sonst "pool" neben dem Recording-Verzeichnis; leer: kein Pool
sub root($) {
    my ($config) = @_;
    my $dir = $config->{locations}->{local_audio_pool_dir};
    unless (defined $dir) {
        my $recordings = $config->{locations}->{local_audio_recordings_dir} // '';
        return '' if $recordings eq '';
        $recordings =~ s!/+$!!;
        $dir = dirname($recordings) . '/pool';
    }
    $dir =~ s!//+!/!g;    # z. B. aus BASE_DIR mit Schraegstrich am Ende
    $dir =~ s!/$!!;
    return $dir;
}

# lesbarer Verzeichnisname ohne Leer- und Sonderzeichen: Umlaute umschrieben, Akzente entfernt, sonst "-"
sub readable($) {
    my ($name) = @_;
    $name //= '';
    $name =~ s/([\x{e4}\x{f6}\x{fc}\x{c4}\x{d6}\x{dc}\x{df}])/{"\x{e4}"=>'ae',"\x{f6}"=>'oe',"\x{fc}"=>'ue',"\x{c4}"=>'Ae',"\x{d6}"=>'Oe',"\x{dc}"=>'Ue',"\x{df}"=>'ss'}->{$1}/ge;
    $name = NFD($name);
    $name =~ s/\p{Mn}//g;
    $name =~ s/[^A-Za-z0-9_]+/-/g;
    $name = substr($name, 0, 60);
    $name =~ s/^-+|-+$//g;
    return $name;
}

# Namen von Projekt, Studio und Sendereihe aus der Datenbank
sub names($$) {
    my ($config, $c) = @_;
    my $dbh = db::connect($config);
    my $one = sub {
        my ($query, $id) = @_;
        return db::get($dbh, $query, [$id])->[0] // {};
    };
    my $series = $one->('select series_name, title from calcms_series where id=?', $c->{series_id});
    return (
        $one->('select name from calcms_projects where project_id=?', $c->{project_id})->{name},
        $one->('select name from calcms_studios where id=?', $c->{studio_id})->{name},
        series_label(@$series{qw(series_name title)}),
    );
}

# Name der Sendereihe und Titel, sofern er etwas anderes sagt
sub series_label($$) {
    my ($name, $title) = map { $_ // '' } @_;
    return $name if lc $title eq lc $name;
    return join(' ', grep { $_ ne '' } $name, $title);
}

# Unterverzeichnis "<Name>-<id>": vorhandenes mit dieser id verwenden, sonst anlegen
sub ensure_subdir($$$) {
    my ($parent, $name, $id) = @_;
    return '' unless ($id // '') =~ /^\d+$/;
    opendir my $dh, $parent or return '';
    my ($found) = sort grep { /^(?:.*-)?$id$/ && -d "$parent/$_" && !-l "$parent/$_" } readdir $dh;
    closedir $dh;
    my $readable = readable($name);
    my $wanted = $readable eq '' ? "$id" : "$readable-$id";
    utf8::downgrade($wanted);    # nur ASCII
    if (defined $found) {
        # frueher nur nach der id benannt
        return "$parent/$wanted" if $found eq $id && $wanted ne $id && rename("$parent/$id", "$parent/$wanted");
        return "$parent/$found";
    }
    return make_dir("$parent/$wanted");
}

# gruppenschreibbar, setgid
sub make_dir($) {
    my ($dir) = @_;
    return $dir if -d $dir;
    unless (mkdir $dir) {
        return $dir if -d $dir;
        warn "audio pool: cannot create $dir: $!";
        return '';
    }
    chmod 02775, $dir;
    return $dir;
}

# Verzeichnis der Sendereihe, angelegt falls noetig; '' wenn es nicht geht
sub ensure_dir($$) {
    my ($config, $c) = @_;
    my $dir = root($config);
    return '' if $dir eq '';
    utf8::encode($dir) if utf8::is_utf8($dir);
    my $new = !-d $dir;
    return '' if make_dir($dir) eq '';
    protect($dir) if $new;

    my @names = names($config, $c);
    for my $key (qw(project_id studio_id series_id)) {
        $dir = ensure_subdir($dir, shift @names, $c->{$key});
        return '' if $dir eq '';
    }
    return $dir;
}

# der Pool wird nicht ueber den Webserver ausgeliefert
sub protect($) {
    my ($dir) = @_;
    open my $fh, '>', "$dir/.htaccess" or return warn "audio pool: cannot write $dir/.htaccess: $!";
    print $fh "Require all denied\n";
    close $fh;
}

# Audiodateien im Verzeichnis, neueste zuerst. Versteckte Dateien (rsync uebertraegt noch) und Links fehlen.
# key: Dateiname hexadezimal, unabhaengig von der Zeichenkodierung
sub list($$) {
    my ($dir, $extensions) = @_;
    return [] if ($dir // '') eq '';
    utf8::encode($dir) if utf8::is_utf8($dir);    # sonst findet stat Namen mit Umlauten nicht
    opendir my $dh, $dir or return [];
    my $pattern = join '|', @$extensions;
    my @files;
    for my $file (readdir $dh) {
        next if $file =~ /^\./ || $file !~ /\.(?:$pattern)$/i;
        my $path = "$dir/$file";
        next if -l $path;
        my @stat = stat $path or next;
        next unless -f _ && $stat[7] > 0;
        push @files, {
            key   => unpack('H*', $file),
            name  => Encode::decode('UTF-8', "$file"),
            file  => $file,
            path  => $path,
            dev   => $stat[0],
            inode => $stat[1],
            links => $stat[3],
            size  => $stat[7],
            mtime => $stat[9],
            ready => abs(time() - $stat[9]) >= $QUIET_SECONDS ? 1 : 0,
        };
    }
    closedir $dh;
    return [ sort { $b->{mtime} <=> $a->{mtime} || $a->{name} cmp $b->{name} } @files ];
}

# Name im Recording-Verzeichnis endet auf den bereinigten Originalnamen (wie beim Hochladen)
sub recording_suffix($) {
    my ($file) = @_;
    my ($base, $extension) = $file =~ /^(.*)\.([^.]*)$/ or return '';
    $base =~ s/[^a-zA-Z0-9\.\-\_]//g;
    return '-' . $base . '.' . lc $extension;
}

# Zustand bezogen auf die Aufnahmen der Sendung (Pfade relativ zum Recording-Verzeichnis):
#   here  ist schon Aufnahme dieser Sendung    newer  neue Version einer Aufnahme dieser Sendung
#   used  Aufnahme einer anderen Sendung       ''     noch nicht verwendet
sub file_state($$$) {
    my ($file, $recordings_dir, $paths) = @_;
    for my $path (@$paths) {
        my @stat = stat "$recordings_dir/$path" or next;
        return 'here' if $stat[0] == $file->{dev} && $stat[1] == $file->{inode};
    }
    return 'used' if $file->{links} > 1;
    my $suffix = recording_suffix($file->{file});
    return 'newer' if $suffix ne '' && grep { substr($_, -length $suffix) eq $suffix } @$paths;
    return '';
}

#do not delete last line!
1;
