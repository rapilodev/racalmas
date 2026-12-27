package studios;

use strict;
use warnings;
no warnings 'redefine';

use Data::Dumper;
use images();

sub get_columns($) {
    my ($config) = @_;

    my $dbh = db::connect($config);
    return db::get_columns_hash($dbh, 'calcms_studios');
}
sub get($;$) {
    my ($config, $condition) = @_;
    $condition ||= {};

    my @conditions  = ();
    my @bind_values = ();

    if ((defined $condition->{studio_id}) && ($condition->{studio_id} ne '')) {
        push @conditions,  's.id=?';
        push @bind_values, $condition->{studio_id};
    }

    if ((defined $condition->{name}) && ($condition->{name} ne '')) {
        push @conditions,  's.name=?';
        push @bind_values, $condition->{name};
    }

    if ((defined $condition->{location}) && ($condition->{location} ne '')) {
        push @conditions,  's.location=?';
        push @bind_values, $condition->{location};
    }

    my $limit = '';
    if ((defined $condition->{limit}) && ($condition->{limit} ne '')) {
        $limit = 'limit ' . $condition->{limit};
    }

    my $query = '';
    unless ((defined $condition->{project_id}) && ($condition->{project_id} ne '')) {
        my $conditions = '';
        $conditions = " where " . join(" and ", @conditions) if (scalar @conditions > 0);
        $query = qq{
            select    *
            from     calcms_studios s
            $conditions
            $limit
        };
    } else {
        push @conditions,  's.id=ps.studio_id';
        push @conditions,  'ps.project_id=?';
        push @bind_values, $condition->{project_id};

        my $conditions = " where " . join(" and ", @conditions);
        $query = qq{
            select    *
            from     calcms_studios s, calcms_project_studios ps
            $conditions
            $limit
        };
    }
    my $dbh = db::connect($config);
    my $studios = db::get($dbh, $query, \@bind_values);
    return $studios;
}

# Ist die ID (location) eines Studios als Filter brauchbar? Sie grenzt die Sendungen im Kalender auf das Studio ein;
# events.pm trennt am Komma und entfernt Leerzeichen und Apostrophe: Bliebe nichts uebrig, entfiele der Filter.
sub has_location($) {
    my ($studio) = @_;
    return ($studio->{location} // '') =~ /[^\s,;']/ ? 1 : 0;
}

# Studio aus der Liste $studio_ids, das die ID (location) $location schon verwendet, ohne $own_id; sonst undef.
# Innerhalb eines Projekts muss die ID eindeutig sein, sonst zeigt der Kalender beider Studios dieselben Sendungen.
sub location_conflict($$$;$) {
    my ($config, $location, $studio_ids, $own_id) = @_;
    my @ids = grep { !defined $own_id || $_ != $own_id } @$studio_ids;
    return undef unless @ids;
    return db::get(db::connect($config), 'select id, name, location from calcms_studios where location=? and id in ('
        . join(',', ('?') x @ids) . ') order by name limit 1', [ $location, @ids ])->[0];
}

# ID (location) eines Studios geaendert: seine Sendungen mitziehen, sonst fehlen sie im Kalender. Das sind die Sendungen
# seiner Sendereihen und, wenn kein anderes Studio die alte ID verwendet, auch die ohne Sendereihe.
# modified_at bleibt (Abgleich der Uebernahmen). Liefert die Zahl der Sendungen.
sub move_events($$$$) {
    my ($config, $studio_id, $old, $new) = @_;
    local $config->{access}->{write} = 1;
    return db::put(db::connect($config), q{
        update calcms_events e
        set    e.location = ?, e.modified_at = e.modified_at
        where  e.location = ?
        and (
            exists (select 1 from calcms_series_events se where se.event_id = e.id and se.studio_id = ?)
            or (
                not exists (select 1 from calcms_series_events se where se.event_id = e.id)
                and not exists (select 1 from calcms_studios s where s.location = ? and s.id <> ?)
            )
        )
    }, [ $new, $old, $studio_id, $old, $studio_id ]) // 0;
}

sub getImageById($$) {
    my ($config, $conditions) = @_;

    for ('project_id', 'studio_id') {
        ParamError->throw(error => "getImageById: missing $_") unless defined $conditions->{$_}
    };
    my $studios = studios::get($config, $conditions);
    return undef if scalar(@$studios) != 1;
    return $studios->[0]->{image};
}

sub insert ($$) {
    my ($config, $entry) = @_;

    $entry->{created_at}  = time::time_to_datetime(time());
    $entry->{modified_at} = time::time_to_datetime(time());
    $entry->{image}       = images::normalizeName($entry->{image}) if defined $entry->{image};

    my $dbh = db::connect($config);
    # Eingaben nicht länger als die Spalten (db.pm, Browser: maxlength)
    db::check_lengths($dbh, 'calcms_studios', $entry);
    my $id = db::insert($dbh, 'calcms_studios', $entry);
    return $id;
}

sub update ($$) {
    my ($config, $studio) = @_;

    $studio->{modified_at} = time::time_to_datetime(time());

    my $columns = get_columns($config);
    my $entry   = {};
    for my $column (keys %$columns) {
        $entry->{$column} = $studio->{$column} if defined $studio->{$column};
    }
    $entry->{image} = images::normalizeName($entry->{image}) if defined $entry->{image};

    # Eingaben nicht länger als die Spalten (db.pm, Browser: maxlength)
    db::check_lengths(db::connect($config), 'calcms_studios', $entry);
    my @keys = sort keys %$entry;
    my $values = join(",", map { $_ . '=?' } @keys);
    my @bind_values = map { $entry->{$_} } @keys;
    push @bind_values, $entry->{id};

    my $query = qq{
        update calcms_studios
        set $values
        where id=?
    };

    my $dbh = db::connect($config);
    return db::put($dbh, $query, \@bind_values);
}

sub delete ($$) {
    my ($config, $studio) = @_;
    my $dbh = db::connect($config);
    return db::put($dbh, 'delete from calcms_studios where id=?', [ $studio->{id} ]);
}

#TODO rename to check
sub check_studio($$) {
    my ($config, $options) = @_;
    return check($config, $options);
}

sub check ($$) {
    my ($config, $options) = @_;
    ParamError->throw(error => "missing studio_id") unless defined $options->{studio_id};
    ParamError->throw(error => "Please select a studio") if ($options->{studio_id} eq '-1');
    ParamError->throw(error => "Please select a studio") if ($options->{studio_id} eq '');
    my $studios = studios::get($config, { studio_id => $options->{studio_id} });
    StudioError->throw(error => "unknown studio") unless defined $studios;
    StudioError->throw(error => "unknown studio") unless scalar @$studios == 1;
}

#do not delete last line!
1;
