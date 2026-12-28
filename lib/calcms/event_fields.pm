package event_fields;

use strict;
use warnings;
no warnings 'redefine';

use db();

# Sichtbarkeit der Sendungsfelder je Projekt und Studio (calcms_project_studios.hidden_fields).
# Unabhaengig von den Rechten: die Rollen regeln nur, wer ein sichtbares Feld lesen und aendern darf.
# Ausgeblendete Felder bleiben in der Datenbank, erscheinen aber weder im Editor noch im Programm.
# Titel und Beschreibung sind immer sichtbar.
# Neue Studios: Standardwert der Spalte (install/create.sql).

our @FIELDS = qw(user_title episode excerpt user_excerpt topic image podcast_url archive_url);
our @FIXED  = qw(title content);

# Spalten von calcms_events, die zu einem Feld gehoeren
my %COLUMNS = (
    topic => [qw(topic html_topic)],
    image => [qw(image image_label)],
);

# Liste (Text aus der Datenbank oder Formular) => { feld => 1 }, unbekannte Namen fallen weg
sub parse {
    my ($text) = @_;
    my %known = map { $_ => 1 } @FIELDS;
    return { map { $_ => 1 } grep { $known{$_} } split /[\s,]+/, $text // '' };
}

sub get_hidden {
    my ($config, $project_id, $studio_id) = @_;
    return {} unless ($project_id // '') =~ /^\d+$/ && ($studio_id // '') =~ /^\d+$/;
    my $row = db::get(db::connect($config),
        'select hidden_fields from calcms_project_studios where project_id=? and studio_id=?',
        [ $project_id, $studio_id ])->[0];
    return parse($row->{hidden_fields});
}

sub save_hidden {
    my ($config, $project_id, $studio_id, $hidden) = @_;
    my $text = join ',', grep { $hidden->{$_} } @FIELDS;
    local $config->{access}->{write} = 1;
    db::put(db::connect($config),
        'update calcms_project_studios set hidden_fields=? where project_id=? and studio_id=?',
        [ $text, $project_id, $studio_id ]);
    return $text;
}

# Zahl der Sendungen des Studios und je Feld die Zahl der Sendungen, in denen es gefuellt ist
sub usage {
    my ($config, $project_id, $studio_id) = @_;
    my $columns = join ', ', map {
        my $filled = $_ eq 'episode' ? "e.$_ > 0" : "e.$_ <> ''";
        "count(distinct case when $filled then e.id end) $_"
    } (@FIXED, @FIELDS);
    return db::get(db::connect($config), qq{
        select count(distinct e.id) total, $columns
        from   calcms_series_events se inner join calcms_events e on e.id = se.event_id
        where  se.project_id = ? and se.studio_id = ?
    }, [ $project_id, $studio_id ])->[0];
}

# SQL-Bedingung zur Tabelle calcms_events (ohne Alias oder als e): Feld beim Studio der Sendung sichtbar
sub sql_visible {
    my ($field) = @_;
    die "unknown field $field" unless grep { $_ eq $field } @FIELDS;
    return "not exists (select 1 from calcms_series_events vse, calcms_project_studios vps"
        . " where vse.event_id = e.id and vps.project_id = vse.project_id and vps.studio_id = vse.studio_id"
        . " and find_in_set('$field', vps.hidden_fields))";
}

# Sendungen des Studios, in denen das Feld gefuellt ist (neueste zuerst), zum Nachsehen und Korrigieren.
# Gefuellt wie in usage(), damit Zahl und Liste zusammenpassen
sub events_with {
    my ($config, $project_id, $studio_id, $field, $limit) = @_;
    die "unknown field $field" unless grep { $_ eq $field } (@FIXED, @FIELDS);
    my $filled = $field eq 'episode' ? "e.$field > 0" : "e.$field <> ''";
    $limit = int($limit || 200);
    return db::get(db::connect($config), qq{
        select distinct e.id event_id, se.series_id, e.start, s.series_name, e.title, left(e.$field, 120) value
        from   calcms_series_events se
        inner join calcms_events e on e.id = se.event_id
        left join calcms_series s on s.id = se.series_id
        where  se.project_id = ? and se.studio_id = ? and $filled
        order by e.start desc
        limit  $limit
    }, [ $project_id, $studio_id ]);
}

# ausgeblendete Felder aus einem Datensatz entfernen (nur fuer die Anzeige, nicht vor dem Speichern)
sub strip {
    my ($event, $hidden) = @_;
    for my $field (keys %$hidden) {
        for my $column (@{ $COLUMNS{$field} // [$field] }) {
            next unless exists $event->{$column};
            if ($field eq 'image' || $field eq 'episode') {
                $event->{$column} = undef;
            } else {
                $event->{$column} = '';
            }
        }
    }
    return $event;
}

# { event_id => { feld => 1 } } nach dem Studio, dem die Sendung zugeordnet ist
sub hidden_by_event {
    my ($dbh, $event_ids) = @_;
    my @ids = grep { defined $_ && /^\d+$/ } @$event_ids;
    return {} unless @ids;
    my $marks = join ',', ('?') x @ids;
    my $rows = db::get($dbh, qq{
        select se.event_id, ps.hidden_fields
        from   calcms_series_events se
        inner join calcms_project_studios ps on ps.project_id = se.project_id and ps.studio_id = se.studio_id
        where  ps.hidden_fields <> '' and se.event_id in ($marks)
    }, \@ids);
    return { map { $_->{event_id} => parse($_->{hidden_fields}) } @$rows };
}

# Sendungen (Schluessel event_id oder id) fuer die Anzeige bereinigen
sub strip_events {
    my ($dbh, $events) = @_;
    my $hidden = hidden_by_event($dbh, [ map { $_->{event_id} // $_->{id} } @$events ]);
    for my $event (@$events) {
        my $h = $hidden->{ $event->{event_id} // $event->{id} // '' };
        strip($event, $h) if $h;
    }
    return $hidden;
}

#do not delete last line!
1;
