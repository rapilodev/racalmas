package user_overview;

use strict;
use warnings;
no warnings 'redefine';

use db();
use event_fields();
use time();
use uac();
use event_status();
use series();
use series_dates();
use schedule_extension();

# Daten für "Meine Übersicht" (my-overview.cgi): die Dinge des angemeldeten Nutzers im gewählten Projekt/Studio.
# Nur lesen. Welche Teile ein Nutzer sieht, entscheidet das CGI anhand der Rechte.
#
# $ctx: { config, user, project_id, studio_id, now => 'YYYY-MM-DD HH:MM:SS', days, urgent_days }
# Zeitraum: von jetzt bis jetzt + days; dringend: Beginn vor jetzt + urgent_days.
# Sendungen gehören zum Studio über calcms_series_events (wie series_dates::getDatesWithoutEvent).

our @EXPORT_OK = qw(user_info my_series events open_schedule_dates plans_ending);

sub _till   { my ($ctx, $days) = @_; return time::add_days_to_datetime($ctx->{now}, $days) }
sub _urgent { my ($ctx, $start) = @_; return ($start lt _till($ctx, $ctx->{urgent_days})) ? 1 : 0 }
sub _name   { my ($row) = @_; return join(' - ', grep { defined $_ && $_ ne '' } @$row{qw(series_name title)}) }

# Name, Rollen in diesem Studio, Admin-Stufe
sub user_info($$) {
    my ($ctx, $permissions) = @_;
    my $config = $ctx->{config};
    my $user   = uac::get_user($config, $ctx->{user}) // {};
    my $roles  = uac::get_user_roles($config,
        { user => $ctx->{user}, project_id => $ctx->{project_id}, studio_id => $ctx->{studio_id} });
    my $admin = $permissions->{is_global_admin} ? 'global'
              : $permissions->{is_project_admin} ? 'project'
              : $permissions->{is_studio_admin}  ? 'studio' : '';
    return {
        name      => $ctx->{user},
        full_name => $user->{full_name} // '',
        roles     => [ map { $_->{role} } sort { ($b->{level} // 0) <=> ($a->{level} // 0) || $a->{role} cmp $b->{role} } @$roles ],
        ($admin ? (admin => $admin) : ()),
    };
}

# Sendereihen, deren Redaktion der Nutzer in diesem Studio ist, mit der nächsten Sendung
sub my_series($) {
    my ($ctx) = @_;
    my $dbh  = db::connect($ctx->{config});
    my $rows = db::get($dbh, q{
        select s.id series_id, s.series_name, s.title, s.has_single_events
        from   calcms_user_series us
        join   calcms_users  u on u.id = us.user_id
        join   calcms_series s on s.id = us.series_id
        where  binary u.name = ? and us.project_id = ? and us.studio_id = ?
        order  by s.has_single_events desc, s.series_name, s.title
    }, [ $ctx->{user}, $ctx->{project_id}, $ctx->{studio_id} ]);
    return [] unless @$rows;

    my @ids = map { $_->{series_id} } @$rows;
    my $in  = join(',', ('?') x @ids);
    my $next = db::get($dbh, qq{
        select se.series_id, e.id event_id, e.start, e.title, e.episode
        from   calcms_series_events se
        join   calcms_events e on e.id = se.event_id
        where  se.project_id = ? and se.studio_id = ? and se.series_id in ($in) and e.end > ?
        and    e.start = (
            select min(e2.start)
            from   calcms_series_events se2
            join   calcms_events e2 on e2.id = se2.event_id
            where  se2.project_id = se.project_id and se2.studio_id = se.studio_id
            and    se2.series_id  = se.series_id  and e2.end > ?)
        order  by e.id
    }, [ $ctx->{project_id}, $ctx->{studio_id}, @ids, $ctx->{now}, $ctx->{now} ]);
    my %next_of;
    $next_of{ $_->{series_id} } //= $_ for @$next;

    return [ map {
        my $n = $next_of{ $_->{series_id} };
        +{
            series_id => 0 + $_->{series_id},
            name      => _name($_),
            single    => $_->{has_single_events} ? 1 : 0,
            next      => $n ? { event_id => 0 + $n->{event_id}, start => $n->{start}, title => $n->{title} // '',
                                urgent => _urgent($ctx, $n->{start}) } : undef,
        }
    } @$rows ];
}

# Sendungen des Studios im Zeitraum mit offenen Punkten (event_status) und mine = Sendereihe des Nutzers.
# "Audio fehlt" gilt nur, wo der Nutzer Audio hochladen darf ($upload_scope aus series::upload_audio_scope:
# all = alle Sendereihen, own = eigene, none = keine); sonst fehlt der Punkt in issues.
sub events($$$) {
    my ($ctx, $mine, $upload_scope) = @_;
    my $rows = db::get(db::connect($ctx->{config}), q{
        select e.id event_id, se.series_id, e.start, e.end, e.series_name, e.title, e.user_title, e.episode,
               e.live, e.rerun, e.playout, e.upload_status, e.draft, e.published,
               (coalesce(e.excerpt, '') <> '' or coalesce(e.content, '') <> '') has_text,
               (coalesce(e.image, '')   <> '' or coalesce(e.series_image, '') <> '') has_image,
               s.has_single_events
        from   calcms_series_events se
        join   calcms_events e on e.id = se.event_id
        join   calcms_series s on s.id = se.series_id
        where  se.project_id = ? and se.studio_id = ? and e.end > ? and e.start < ?
        order  by e.start, e.id
    }, [ $ctx->{project_id}, $ctx->{studio_id}, $ctx->{now}, _till($ctx, $ctx->{days}) ]);

    my $hidden = event_fields::get_hidden($ctx->{config}, $ctx->{project_id}, $ctx->{studio_id});

    return [ map {
        my $is_mine    = $mine->{ $_->{series_id} } ? 1 : 0;
        my $can_upload = $upload_scope eq 'all' || ($upload_scope eq 'own' && $is_mine);
        my $issues = event_status::issues($_, $ctx->{now});
        $issues = [ grep { $_ ne 'audio_missing' } @$issues ] unless $can_upload;
        +{
            event_id    => 0 + $_->{event_id},
            series_id   => 0 + $_->{series_id},
            start       => $_->{start},
            end         => $_->{end},
            series_name => $_->{series_name} // '',
            title       => join(': ', grep { defined $_ && $_ ne '' } $_->{title}, $hidden->{user_title} ? '' : $_->{user_title}),
            episode     => $hidden->{episode} ? '' : $_->{episode} // '',
            single      => $_->{has_single_events} ? 1 : 0,
            live        => ($_->{live}  // '') eq '1' ? 1 : 0,
            rerun       => ($_->{rerun} // '') eq '1' ? 1 : 0,
            issues      => $issues,
            level       => event_status::level($issues),
            urgent      => _urgent($ctx, $_->{start}),
            mine        => $is_mine,
        }
    } @$rows ];
}

# Plantermine im Zeitraum, für die noch keine Sendung angelegt ist
sub open_schedule_dates($$) {
    my ($ctx, $mine) = @_;
    my $rows = series_dates::getDatesWithoutEvent($ctx->{config}, {
        project_id => $ctx->{project_id}, studio_id => $ctx->{studio_id},
        from => $ctx->{now}, till => _till($ctx, $ctx->{days}),
    });
    return [] unless @$rows;
    my %series_ids = map { $_->{series_id} => 1 } @$rows;
    my $in = join(',', ('?') x keys %series_ids);
    my %series = map { $_->{id} => $_ } @{ db::get(db::connect($ctx->{config}),
        "select id, series_name, title, has_single_events from calcms_series where id in ($in)", [ keys %series_ids ]) };
    return [ map {
        my $s = $series{ $_->{series_id} } // {};
        +{
            series_id => 0 + $_->{series_id},
            start     => $_->{start},
            end       => $_->{end},
            name      => _name($s),
            single    => $s->{has_single_events} ? 1 : 0,
            urgent    => _urgent($ctx, $_->{start}),
            mine      => $mine->{ $_->{series_id} } ? 1 : 0,
        }
    } @$rows ];
}

# Pläne dieses Studios, deren spätestes Enddatum vor jetzt + $days liegt (auch schon abgelaufene).
# $kind: series (Sendepläne) | timeslots (Studiozeiten), wie schedule_extension
sub plans_ending($$$) {
    my ($ctx, $kind, $days) = @_;
    my $last = schedule_extension::end_dates($ctx->{config}, $kind,
        { project_id => $ctx->{project_id}, studios => [ $ctx->{studio_id} ] }, 1)->[0];
    return undef unless $last && defined $last->{end};
    my $end   = time::date_part($last->{end});
    my $today = time::date_part($ctx->{now});
    return undef if $end ge time::add_days_to_date($today, $days);
    my $left = time::days_between($today, $end);
    return {
        end       => $end,
        count     => 0 + $last->{count},
        days_left => $left // 0,
        urgent    => (($left // 0) < $ctx->{urgent_days}) ? 1 : 0,
    };
}

#do not delete last line!
1;
