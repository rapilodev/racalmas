package images;

use strict;
use warnings;
no warnings 'redefine';

use config();
use db();
use time();

our @EXPORT_OK = qw(get insert update insert_or_update delete delete_files);

#column 'created_at' will be set at insert
#column 'modified_at' will be set by default (do not update)
# get project columns
sub get_columns ($) {
    my ($config) = @_;
    my $dbh = db::connect($config);
    return db::get_columns_hash($dbh, 'calcms_images');
}

sub get($$) {
    my ($config, $options) = @_;

    my @cond        = ();
    my $bind_values = [];
    if ((defined $options->{project_id}) && ($options->{project_id} ne '')) {
        push @cond,         'project_id = ?';
        push @$bind_values, $options->{project_id};
    }
    if ((defined $options->{studio_id}) && ($options->{studio_id} ne '')) {
        push @cond,         'studio_id = ?';
        push @$bind_values, $options->{studio_id};
    }
    if ((defined $options->{filename}) && ($options->{filename} ne '')) {
        push @cond,         'filename = ?';
        push @$bind_values, $options->{filename};
    }
    if ((defined $options->{from}) && ($options->{from} ne '')) {
        push @cond,         'date(created_at) >= ?';
        push @$bind_values, $options->{from};
    }
    if ((defined $options->{till}) && ($options->{till} ne '')) {
        push @cond,         'date(created_at) <= ?';
        push @$bind_values, $options->{till};
    }
    if ((defined $options->{created_by}) && ($options->{created_by} ne '')) {
        push @cond,         'created_by = ?';
        push @$bind_values, $options->{created_by};
    }
    if ((defined $options->{modified_by}) && ($options->{modified_by} ne '')) {
        push @cond,         'modified_by = ?';
        push @$bind_values, $options->{modified_by};
    }
    if ((defined $options->{licence}) && ($options->{licence} ne '')) {
        push @cond,         'licence = ?';
        push @$bind_values, $options->{licence};
    }
    if ((defined $options->{public}) && ($options->{public} ne '')) {
        push @cond,         'public = ?';
        push @$bind_values, $options->{public};
    }
    # nur diese Dateien (z. B. Bilder einer Sendereihe, series_filenames); leere Liste = kein Treffer
    if (ref $options->{filenames} eq 'ARRAY') {
        my @f = @{ $options->{filenames} };
        push @cond, @f ? 'filename in (' . join(',', ('?') x @f) . ')' : '0';
        push @$bind_values, @f;
    }

    if ((defined $options->{search}) && ($options->{search} ne '')) {
        push @cond,
          '(filename    like ?' . ' or name        like ?' . ' or description like ?' . ' or created_by  like ?' . ')';
        my $search = '%' . $options->{search} . '%';
        push @$bind_values, $search;
        push @$bind_values, $search;
        push @$bind_values, $search;
        push @$bind_values, $search;
    }

    my $where = '';
    if (@cond > 0) {
        $where = 'where ' . join(' and ', @cond);
    }

    my $limit = '';
    if ((defined $options->{limit}) && ($options->{limit} =~ /(\d+)/)) {
        $limit = ' limit ' . $1;
        $limit .= ' offset ' . $1 if ($options->{offset} // '') =~ /^(\d+)$/;
    }

    my $query = qq{
        select    *
        from     calcms_images
        $where
        order by created_at desc, id desc
        $limit
    };

    my $dbh = db::connect($config);
    my $results = db::get($dbh, $query, $bind_values);

    #print STDERR @$results."\n";
    return $results;
}

# Dateinamen der Bilder einer Sendereihe: Bild der Vorlage und Bilder ihrer Sendungen (Filter der Bildverwaltung)
sub series_filenames($$) {
    my ($config, $o) = @_;
    my $dbh = db::connect($config);
    my $rows = db::get($dbh, q{
        select e.image from calcms_events e
        join   calcms_series_events se on se.event_id = e.id
        where  se.project_id = ? and se.studio_id = ? and se.series_id = ? and e.image is not null and e.image <> ''
        union
        select s.image from calcms_series s
        where  s.id = ? and s.image is not null and s.image <> ''
    }, [ $o->{project_id}, $o->{studio_id}, $o->{series_id}, $o->{series_id} ]);
    my %seen;
    return [ grep { !$seen{$_}++ } map { (my $f = $_->{image}) =~ s{.*/}{}; $f } @$rows ];
}

# Wo wird ein Bild verwendet? { events => n, series => n, studios => n, projects => n } (Hinweis vor dem Depublizieren)
# Sendungen und Sendereihen zählen im Projekt des Bildes (siehe _project_scope), Studios und Projekte überall.
sub usage($$;$) {
    my ($config, $filename, $project_id) = @_;
    my $dbh = db::connect($config);
    my %usage;
    my ($match, @mb) = _image_match('e.image', $filename);
    my ($scope, @sb) = defined $project_id ? _project_scope($project_id, $filename) : ('1');
    $usage{events} = db::get($dbh, qq{select count(distinct e.id) n from calcms_events e
        join calcms_series_events se on se.event_id = e.id where $match and $scope}, [ @mb, @sb ])->[0]->{n} // 0;
    ($match, @mb) = _image_match('s.image', $filename);
    $usage{series} = db::get($dbh, qq{select count(distinct s.id) n from calcms_series s
        join calcms_project_series se on se.series_id = s.id where $match and $scope}, [ @mb, @sb ])->[0]->{n} // 0;
    for my $t ([ studios => 'calcms_studios' ], [ projects => 'calcms_projects' ]) {
        my ($key, $table) = @$t;
        ($match, @mb) = _image_match('image', $filename);
        $usage{$key} = db::get($dbh, "select count(*) n from $table where $match", \@mb)->[0]->{n} // 0;
    }
    return \%usage;
}

# Ist die Datei in irgendeinem Projekt veröffentlicht? (die öffentliche Datei gibt es nur einmal)
sub is_public_anywhere($$) {
    my ($config, $filename) = @_;
    my $dbh = db::connect($config);
    return db::get($dbh, 'select 1 from calcms_images where filename = ? and public = 1 limit 1', [$filename])->[0] ? 1 : 0;
}

# Bei der Übernahme einer Sendung aus einem anderen Projekt: ihre Bilder als eigene Einträge ins Zielprojekt kopieren
# (Titel, Beschreibung, Lizenz, Status). Die Datei bleibt dieselbe. Vorhandene Einträge im Zielprojekt bleiben unverändert.
# Danach findet die Bildsuche des Zielprojekts nur diese übernommenen Bilder, nicht die übrigen des Quellprojekts.
sub copy_to_project($$) {
    my ($config, $o) = @_;
    for ('project_id', 'studio_id', 'source_project_id', 'user') {
        ParamError->throw(error => "copy_to_project: missing $_") unless defined $o->{$_};
    }
    return 0 if $o->{project_id} == $o->{source_project_id};
    my $copied = 0;
    my %seen;
    for my $file (@{ $o->{filenames} // [] }) {
        (my $filename = $file // '') =~ s{.*/}{};
        next if $filename eq '' || $seen{$filename}++;
        my $rows = get($config, { filename => $filename });
        next if !@$rows || grep { ($_->{project_id} // '') eq $o->{project_id} } @$rows;
        my ($src) = grep { ($_->{project_id} // '') eq $o->{source_project_id} } @$rows;
        $src //= $rows->[-1];    # sonst der älteste Eintrag
        insert($config, {
            filename    => $filename,
            project_id  => $o->{project_id},
            studio_id   => $o->{studio_id},
            name        => $src->{name},
            description => $src->{description},
            licence     => $src->{licence} // '',
            public      => $src->{public},
            created_by  => $src->{created_by},
            modified_by => $o->{user},
        });
        $copied++;
    }
    return $copied;
}

sub insert_or_update($$) {
    my ($config, $image) = @_;

    $image->{name} = 'new' if $image->{name} eq '';
    my $entry = get_by_filename($config, $image->{filename});
    if (defined $entry) {
        update($config, $image);
    } else {
        insert($config, $image);
    }
}

sub insert ($$) {
    my ($config, $image) = @_;

    for ('studio_id', 'project_id', 'created_by', 'filename') {
        ParamError->throw(error => "missing $_") unless defined $image->{$_};
    };

    $image->{modified_at} = time::time_to_datetime();
    $image->{created_at} //= $image->{modified_at};
    for my $attr ('public') {
        $image->{$attr} = 0 unless (defined $image->{$attr}) && ($image->{$attr} eq '1');
    }

    # Eingaben nicht länger als die Spalten (db.pm, Browser: maxlength); Dateiname vergibt der Server
    db::check_lengths(db::connect($config), 'calcms_images', $image, qw(name licence description));
    my @sql_columns = sort keys %{get_columns($config)};
    my $query = q{
        insert into calcms_images(
            } . join(',', @sql_columns) . qq{
        )
        values(} . join(', ', (map { '?' } @sql_columns)) . q{)
    };
    my @bind_values = map { $image->{$_} } @sql_columns;
    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    my $result = db::put($dbh, $query, \@bind_values);

    images::setSeriesLabels($config, $image);
    images::setEventLabels($config, $image);

    return $result;
}

sub update($$) {
    my ($config, $image) = @_;
    for ('studio_id', 'project_id', 'filename') {
        ParamError->throw(error => "missing $_") unless defined $image->{$_}
    };

    $image->{modified_at} = time::time_to_datetime();
    for my $attr ('public') {
        $image->{$attr} = 0 unless (defined $image->{$attr}) && ($image->{$attr} eq '1');
    }

    # Eingaben nicht länger als die Spalten (db.pm, Browser: maxlength)
    db::check_lengths(db::connect($config), 'calcms_images', $image);
    my @sql_columns = sort keys %{get_columns($config)};
    my @set         = ();
    my $bind_values = [];
    for my $column (@sql_columns) {
        if (defined $image->{$column}) {
            push @set,          $column . ' = ?';
            push @$bind_values, $image->{$column};
        }
    }

    #conditions
    my $conditions = ['filename=?'];
    push @$bind_values, $image->{filename};

    push @$conditions, 'project_id=?';
    push @$bind_values, $image->{project_id} || 0;

    push @$conditions, 'studio_id=?';
    push @$bind_values, $image->{studio_id} || 0;

    return if (@set == 0);

    my $set = join(",", @set);
    $conditions = join(' and ', @$conditions);
    my $query = qq{
        update calcms_images
        set       $set
        where  $conditions
    };
    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    my $result = db::put($dbh, $query, $bind_values);

    images::setSeriesLabels($config, $image);
    images::setEventLabels($config, $image);

    return $result;
}

sub delete($$) {
    my ($config, $image) = @_;

    for ('studio_id', 'project_id', 'filename') {
        ParamError->throw(error => "missing $_") unless defined $image->{$_}
    };

    my $project_id = $image->{project_id};
    my $studio_id  = $image->{studio_id};
    my $filename   = $image->{filename};

    my $conditions  = ['filename=?'];
    my $bind_values = [$filename];

    push @$conditions,  'project_id=?';
    push @$bind_values, $project_id;

    push @$conditions,  'studio_id=?';
    push @$bind_values, $studio_id;

    $conditions = join(' and ', @$conditions);
    my $query = qq{
        delete from calcms_images
        where  $conditions
    };
    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    return db::put($dbh, $query, $bind_values);
}

# deactivated
sub delete_files($$$$$) {
    my ($config, $local_media_dir, $filename, $action_result, $errors) = @_;

    return undef;

    print log::error($config, 'missing permissions on writing into local media dir') unless (-w $local_media_dir);

    if ($filename =~ /[^a-zA-Z0-9\.\_\-]/) {
        log::error($config, "invalid filename: '$filename'");
        return;
    }
    if ($filename =~ /\.\./ || $filename =~ /^\// || $filename =~ /\//) {
        log::error($config, "invalid filename: '$filename'");
        return;
    }

    log::error($config, 'missing permissions on writing into local_media_dir/images/')
      unless (-w $local_media_dir . 'images/');
    log::error($config, 'missing permissions on writing into local_media_dir/thumbs/')
      unless (-w $local_media_dir . 'thumbs/');
    log::error($config, 'missing permissions on writing into local_media_dir/icons/')
      unless (-w $local_media_dir . 'icons/');

    my $path = $local_media_dir . '/upload/' . $filename;

    #delete_file($path,"Upload $filename",$action_result,$errors);

    $path = $local_media_dir . '/images/' . $filename;
    delete_file($path, "Image $filename", $action_result, $errors);

    $path = $local_media_dir . '/thumbs/' . $filename;
    delete_file($path, "Thumb $filename", $action_result, $errors);

    $path = $local_media_dir . '/icons/' . $filename;
    delete_file($path, "Icon $filename", $action_result, $errors);
}

# deactivated
sub delete_file ($$$$) {
    my $path          = $_[0];
    my $type          = $_[1];
    my $action_result = $_[2];
    my $errors        = $_[3];

    return undef;

    unless (-e $path) {
        $errors .= qq{Error: File does not exist!<br>};
        return;
    }

    unless (-w $path) {
        $errors .= qq{Error: Cannot write $type<br>};
        return;
    }

    unlink($path);
    if ($? == 0) {
        $action_result .= qq{$type deleted<br>};
    } else {
        $errors .= qq{Error on deleting $type<br>};
    }
}

sub getPath {
    my ($config, $options) = @_;

    my $dir = $config->{locations}->{local_media_dir};
    return undef unless defined $dir;
    return undef unless -e $dir;

    my $filename = $options->{filename};
    return undef unless defined $filename;
    $filename =~ s/^.*\///g;

    my $type = 'thumbs';
    $type = $options->{type} if (defined $options->{type}) && ($options->{type} =~ /^(images|thumbs|icons)$/);

    my $path = $dir . '/' . $type . '/' . $filename;
    $path =~ s/\/+/\//g;
    return $path;
}

sub getInternalPath ($$) {
    my ($config, $options) = @_;

    my $dir = $config->{locations}->{local_media_dir};
    return undef unless defined $dir;
    return undef unless -e $dir;

    my $filename = $options->{filename};
    return undef unless defined $filename;
    $filename =~ s/^.*\///g;

    my $type = 'thumbs';
    $type = $options->{type} if ($options->{type}//'') =~ /^(?:images|thumbs|icons|upload)$/;

    my $path = $dir . '/internal/' . $type . '/' . $filename;
    $path =~ s/\/+/\//g;
    return $path;
}

sub normalizeName (;$) {
    my ($name) = @_;

    return undef unless defined $name;
    $name =~ s/.*\///g;
    return $name;
}

sub readFile($) {
    my ($path) = @_;

    open my $fh, '<:raw', $path or return { error => "could not open '$path': $!" };
    binmode $fh;
    my $content;
    {local $/; $content = <$fh>}
    return { content => $content };
}

sub writeFile ($$) {
    my ($path, $content) = @_;
    warn "id:".qx{id -a};
    print STDERR "save '$path'\n";
    open my $fh, '> :raw', $path or return { error => 'could not save image. ' . $! . " $path" };
    binmode $fh;
    print $fh $content;
    close $fh;
    return {};
}

sub deleteFile($) {
    my ($path) = @_;

    return { error => "source '$path' does not exist" } unless -e $path;

    #unlink $path;
    return {};

}

sub copyFile ($$$) {
    my ($source, $target, $errors) = @_;

    my $read = images::readFile($source);
    return $read if defined $read->{error};

    my $write = images::writeFile($target, $read->{content});
    return $write;
}

sub publish($$) {
    my ($config, $filename) = @_;

    print STDERR "publish\n";
    return undef unless defined $config;
    return undef unless defined $filename;
    my $errors = [];
    for my $type ('images', 'thumbs', 'icons') {
        my $source = getInternalPath($config, { filename => $filename, type => $type });
        my $target = getPath($config, { filename => $filename, type => $type });
        my $result = copyFile($source, $target, $errors);
        if (defined $result->{error}) {
            push @$errors, $result->{error};
            print STDERR "error on copy '$source' to '$target': $result->{error}\n";
        }
    }
    return $errors;
}

sub depublish ($$) {
    my ($config, $filename) = @_;

    print STDERR "depublish\n";
    die unless defined $config;
    die unless defined $filename;
    my $errors = [];
    for my $type ('images', 'thumbs', 'icons') {
        my $path = getPath($config, { filename => $filename, type => $type });
        next unless defined $path;
        print STDERR "remove '$path'\n";
        unlink $path;

        #push @$errors, $result->{error} if defined $result->{error};
    }
    return $errors;
}

sub checkLicence ($$) {
    my ($config, $result) = @_;

    print STDERR "depublish\n";
    return undef unless defined $config;
    return undef unless defined $result;

    return if ($result->{licence}//'') =~ /\S/;
    if ((defined $result->{public}) && ($result->{public} eq '1')) {
        depublish($config, $result->{filename});
        $result->{public} = 0;
    }
}

# Sendungen, die ein Bild verwenden: Spalte enthält den Dateinamen oder einen Pfad davor (/media/images/x.jpg)
sub _image_match($$) {
    my ($column, $filename) = @_;
    (my $like = $filename) =~ s/([\\%_])/\\$1/g;
    return ("($column = ? or $column like ?)", $filename, '%/' . $like);
}

# Bedingung "Sendung gehört zum Projekt des Bildes": Sendungen des Projekts und Sendungen in Projekten ohne eigenen
# Eintrag für diese Datei (z. B. vor copy_to_project übernommen). Projekte mit eigener Kopie pflegen ihre Lizenz selbst.
sub _project_scope($$) {
    my ($project_id, $filename) = @_;
    return ('(se.project_id = ? or not exists (select 1 from calcms_images i where i.filename = ? and i.project_id = se.project_id))',
        $project_id, $filename);
}

# Lizenz als Bildunterschrift (image_label bzw. series_image_label) in die Sendungen schreiben
sub _set_labels($$$) {
    my ($config, $image, $column) = @_;
    for ('licence', 'filename', 'project_id') {
        ParamError->throw(error => "missing $_") unless defined $image->{$_}
    };
    my ($match, @mb) = _image_match("e.$column", $image->{filename});
    my ($scope, @sb) = _project_scope($image->{project_id}, $image->{filename});
    my $query = qq{
        update calcms_events e
        join   calcms_series_events se on se.event_id = e.id
        set    e.${column}_label = ?
        where  $match and $scope
    };
    local $config->{access}->{write} = 1;
    my $dbh = db::connect($config);
    return db::put($dbh, $query, [ $image->{licence}, @mb, @sb ]);
}

sub setEventLabels($$) { return _set_labels($_[0], $_[1], 'image') }

sub setSeriesLabels($$) { return _set_labels($_[0], $_[1], 'series_image') }

#do not delete last line!
1;
