package schedule_extension;

use strict;
use warnings;
no warnings 'redefine';

use db();
use studio_timeslot_schedule();
use studio_timeslot_dates();
use series_schedule();
use series_dates();

# Sammel-Verlängerung: Studiozeiten bzw. Sendepläne, die am selben Tag enden, auf ein neues Enddatum setzen
# und ihre Termine neu berechnen (wie beim Speichern eines Plans).
#
# $kind:  timeslots -> calcms_studio_timeslot_schedule.end_date (wiederholen bis)
#         series    -> calcms_series_schedule.end (nur Wiederholungen; Einzeltermine haben kein Enddatum)
# $scope: { project_id => 1, studios => [studio ids] }
#
# Sendetermine entstehen nur innerhalb der Studiozeiten (series_dates::update). Beim Verlängern von Studiozeiten
# werden daher auch die Sendetermine der Sendereihen dieser Studios neu berechnet, deren Pläne über das bisherige
# Enddatum hinausgehen - so entstehen Termine, die vorher außerhalb der Studiozeiten lagen.

our @EXPORT_OK = qw(end_dates find extend timeslot_end);

my %TABLE = (
    timeslots => { table => 'calcms_studio_timeslot_schedule', end => 'end_date', recurring => '1=1' },
    series    => { table => 'calcms_series_schedule', end => '`end`', recurring => "coalesce(period_type, '')<>'single'" },
);

sub _kind($) {
    my ($kind) = @_;
    return $TABLE{$kind} // die "unknown kind $kind";
}

# "studio_id in (?,?)" samt Werten; ohne Studios: keine Treffer
sub _in($$) {
    my ($column, $ids) = @_;
    return ('0=1', []) unless $ids && @$ids;
    return ("$column in (" . join(',', ('?') x @$ids) . ')', [@$ids]);
}

# die letzten $limit Enddaten mit der Zahl der Pläne, spätestes zuerst (auch längst vergangene: ein Studio,
# dessen Plan Ende 2025 auslief, soll sich weiter verlängern lassen)
# -> [ { end => '2026-12-31', count => 12 }, ... ]
sub end_dates($$$$) {
    my ($config, $kind, $scope, $limit) = @_;
    my $t = _kind($kind);
    my ($in, $bind) = _in('studio_id', $scope->{studios});
    return db::get(db::connect($config), qq{
        select $t->{end} end, count(*) count
        from   $t->{table}
        where  project_id=? and $in and $t->{end} is not null and $t->{recurring}
        group  by $t->{end}
        order  by $t->{end} desc
        limit  @{[ int($limit) ]}
    }, [ $scope->{project_id}, @$bind ]);
}

# spätestes Ende der Studiozeiten in den Studios (für den Hinweis bei Sendeplänen)
sub timeslot_end($$) {
    my ($config, $scope) = @_;
    my ($in, $bind) = _in('studio_id', $scope->{studios});
    my $row = db::get(db::connect($config), qq{
        select max(end_date) end from calcms_studio_timeslot_schedule where project_id=? and $in
    }, [ $scope->{project_id}, @$bind ])->[0];
    return $row ? $row->{end} : undef;
}

# Pläne, die am Tag $end enden
sub find($$$$) {
    my ($config, $kind, $scope, $end) = @_;
    my $dbh = db::connect($config);
    my ($in, $bind) = _in('sc.studio_id', $scope->{studios});
    my $rows = $kind eq 'timeslots'
        ? db::get($dbh, qq{
            select sc.*, st.name studio_name
            from   calcms_studio_timeslot_schedule sc
            left   join calcms_studios st on st.id=sc.studio_id
            where  sc.project_id=? and $in and sc.end_date=?
            order  by st.name, sc.start
        }, [ $scope->{project_id}, @$bind, $end ])
        : db::get($dbh, qq{
            select sc.*, se.series_name, se.title, st.name studio_name
            from   calcms_series_schedule sc
            left   join calcms_series se  on se.id=sc.series_id
            left   join calcms_studios st on st.id=sc.studio_id
            where  sc.project_id=? and $in and sc.`end`=? and coalesce(sc.period_type, '')<>'single'
            order  by se.series_name, se.title, sc.start
        }, [ $scope->{project_id}, @$bind, $end ]);
    $_->{schedule_id} = delete $_->{id} for @$rows;
    return $rows;
}

# ausgewählte Pläne von $end auf $new_end verlängern und die Termine neu berechnen; Pläne außerhalb des
# Bereichs oder mit anderem Enddatum werden übergangen.
# -> { extended => Pläne, series_count => Sendereihen, dates => neue Termine, series_dates => neue Sendetermine
#      (nur Studiozeiten), dates_outside => Sendetermine außerhalb der Studiozeiten }
sub extend($$$$$$) {
    my ($config, $kind, $scope, $end, $new_end, $ids) = @_;
    my $t = _kind($kind);

    local $config->{access}->{write} = 1;
    my $dbh    = db::connect($config);
    my $result = { extended => 0, series_count => 0, dates => 0, series_dates => 0, dates_outside => 0 };
    my ($in, $bind) = _in('studio_id', $scope->{studios});
    my (%series, @timeslots);
    for my $id (@$ids) {
        my $row = db::get($dbh, qq{
            select * from $t->{table}
            where  id=? and project_id=? and $t->{end}=? and $t->{recurring} and $in
        }, [ $id, $scope->{project_id}, $end, @$bind ])->[0] or next;
        db::put($dbh, "update $t->{table} set $t->{end}=? where id=?", [ $new_end, $id ]);
        $result->{extended}++;
        if ($kind eq 'timeslots') {
            push @timeslots, $row;
        } else {
            $series{"$row->{studio_id}_$row->{series_id}"} =
                { project_id => $row->{project_id}, studio_id => $row->{studio_id}, series_id => $row->{series_id} };
        }
    }

    # Termine neu berechnen: je Studiozeit bzw. je Sendereihe einmal (alle Pläne der Reihe zusammen);
    # gezählt werden die zusätzlichen Termine
    for my $row (@timeslots) {
        my $count = sub { db::get($dbh, 'select count(*) n from calcms_studio_timeslot_dates where schedule_id=?', [ $row->{id} ])->[0]->{n} };
        my $before = $count->();
        studio_timeslot_dates::update($config,
            { project_id => $row->{project_id}, studio_id => $row->{studio_id}, schedule_id => $row->{id} });
        $result->{dates} += $count->() - $before;
    }
    # Studiozeiten verlängert: Sendereihen dieser Studios, deren Pläne über das bisherige Ende hinausgehen
    my %studios = map { $_->{studio_id} => 1 } @timeslots;
    if (%studios) {
        my ($sin, $sbind) = _in('studio_id', [ sort keys %studios ]);
        for my $row (@{ db::get($dbh, qq{
            select distinct project_id, studio_id, series_id from calcms_series_schedule
            where  project_id=? and $sin
            and    ( `end`>? or date(start)>? or (`end` is null and coalesce(period_type, '')<>'single') )
        }, [ $scope->{project_id}, @$sbind, $end, $end ]) }) {
            $series{"$row->{studio_id}_$row->{series_id}"} = { %$row };
        }
    }

    for my $key (sort keys %series) {
        my $s = $series{$key};
        my $count = sub { db::get($dbh, 'select count(*) n from calcms_series_dates where project_id=? and studio_id=? and series_id=?',
            [ $s->{project_id}, $s->{studio_id}, $s->{series_id} ])->[0]->{n} };
        my $before = $count->();
        my $info = series_dates::update($config, $s) // '';
        $result->{dates_outside} += $1 if $info =~ /^(\d+) dates out of studio times/;
        $result->{ $kind eq 'timeslots' ? 'series_dates' : 'dates' } += $count->() - $before;
    }
    $result->{series_count} = scalar keys %series;
    return $result;
}

#do not delete last line!
1;
