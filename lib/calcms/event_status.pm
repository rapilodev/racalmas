package event_status;

use strict;
use warnings;
no warnings 'redefine';

# Prüfungen an einer Sendung, die mehrere Seiten brauchen (Sendungsliste, Meine Übersicht).
# Nur hier implementiert; der Browser bekommt die Ergebnisse als Felder (audio_missing, issues, level).
#
# $event: Zeile aus calcms_events (mindestens start, end, live, playout, upload_status;
#         für issues zusätzlich draft, published, has_text, has_image)
# $now:   'YYYY-MM-DD HH:MM:SS' (time::time_to_datetime())

our @EXPORT_OK = qw(audio_missing issues level);

# Reihenfolge = Anzeige; level: 2 = rot (fehlt für die Sendung), 1 = gelb (unvollständig)
our @ISSUES = (
    [ audio_missing => 2 ],
    [ draft         => 1 ],
    [ unpublished   => 1 ],
    [ no_text       => 1 ],
    [ no_image      => 1 ],
);
my %LEVEL = map { $_->[0] => $_->[1] } @ISSUES;

sub _on($) { return (($_[0] // '') eq '1') ? 1 : 0 }

# vorproduziert (nicht live), noch nicht vorbei, weder im Playout noch hochgeladen bzw. in Arbeit
sub audio_missing($$) {
    my ($event, $now) = @_;
    return 0 if _on($event->{live}) || _on($event->{playout});
    return 0 if ($event->{upload_status} // '') ne '';
    my $end = $event->{end} || $event->{start} || '';
    return ($end ge $now) ? 1 : 0;
}

# offene Punkte einer kommenden Sendung, in der Reihenfolge von @ISSUES
sub issues($$) {
    my ($event, $now) = @_;
    my %found = (
        audio_missing => audio_missing($event, $now),
        draft         => _on($event->{draft}),
        unpublished   => _on($event->{published}) ? 0 : 1,
        no_text       => $event->{has_text}  ? 0 : 1,
        no_image      => $event->{has_image} ? 0 : 1,
    );
    return [ map { $_->[0] } grep { $found{ $_->[0] } } @ISSUES ];
}

# Ampel: 0 = vollständig, 1 = unvollständig, 2 = es fehlt etwas für die Sendung
sub level($) {
    my ($issues) = @_;
    my $level = 0;
    for my $issue (@$issues) {
        my $l = $LEVEL{$issue} // 0;
        $level = $l if $l > $level;
    }
    return $level;
}

#do not delete last line!
1;
