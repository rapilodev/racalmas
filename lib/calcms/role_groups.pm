package role_groups;

use strict;
use warnings;
no warnings 'redefine';

# Rechte einer Rolle, inhaltlich nach Bereichen gruppiert (Anzeige auf der Rollenseite).
#
# Die Teile read / edit / delete / other dienen nur dazu, die Vorlagen (@TEMPLATES)
# kurz zu beschreiben: "read" = lesen, "edit" = lesen + bearbeiten, delete = loeschen.
# Gespeichert und angezeigt werden immer die Einzelrechte.
# Rechte, die in keiner Gruppe stehen (neue Spalten), landen in "other".

our @GROUPS = (
    { key => 'event',
      read   => [qw(read_event)],
      edit   => [qw(create_event create_event_of_series create_event_from_schedule
                    update_event_of_series update_event_of_others update_event_time
                    update_event_after_day update_event_after_week)],
      delete => [qw(delete_event)],
      other  => [qw(notify_events)] },
    { key => 'event_content',
      edit   => [qw(update_event_field_title update_event_field_title_extension update_event_field_episode
                    update_event_field_excerpt update_event_field_excerpt_extension update_event_field_description
                    update_event_field_content update_event_field_content_format update_event_field_topic
                    update_event_field_image update_event_field_podcast_url update_event_field_archive_url)] },
    { key => 'event_status',
      edit   => [qw(update_event_status_draft update_event_status_published update_event_status_live
                    update_event_status_rerun update_event_status_playout update_event_status_archived
                    update_event_status_disable_event_sync)] },
    { key => 'series',
      read   => [qw(read_series)],
      edit   => [qw(create_series update_series update_series_template)],
      delete => [qw(delete_series)] },
    { key => 'series_team',
      edit   => [qw(assign_series_member remove_series_member)] },
    { key => 'planning',
      read   => [qw(read_schedule read_studio_timeslot_schedule)],
      edit   => [qw(update_schedule assign_series_events scan_series_events update_studio_timeslot_schedule)],
      delete => [qw(delete_schedule)] },
    { key => 'image',
      read   => [qw(read_image)],
      edit   => [qw(create_image update_image_own update_image_others)],
      delete => [qw(delete_image_own delete_image_others)] },
    { key => 'audio',
      read   => [qw(read_playout create_download)],
      edit   => [qw(upload_audio_recordings)],
      delete => [qw(delete_audio_recordings)] },
    { key => 'comment',
      read   => [qw(read_comment)],
      edit   => [qw(update_comment_status_read update_comment_status_lock)] },
    { key => 'members',
      read   => [qw(read_members)],
      edit   => [qw(manage_members)] },
    { key => 'structure',
      read   => [qw(read_project read_studio)] },
    { key => 'other',
      other  => [qw(read_changes undo_changes read_user_stats)] },
);

# Standardrollen fuer neue Studios, von oben nach unten (oben = hoechster Rang).
# Stufen: none, read, edit; 'delete' => 1 setzt den Loesch-Schalter.
our @TEMPLATES = (
    { role => 'Verwaltung',
      stages => { members => 'edit', series => 'read', event => 'read', planning => 'read' } },
    { role => 'Sendeplanung',
      stages => { members => 'read', series => 'edit', event => 'edit', event_content => 'edit',
                  event_status => 'edit', series_team => 'edit', planning => 'edit', image => 'edit',
                  audio => 'read', comment => 'read' },
      delete => [qw(series event planning)],
      rights => [qw(notify_events)] },
    { role => 'Redaktion',
      stages => { series => 'read', event => 'read', event_content => 'edit', planning => 'read',
                  image => 'edit', audio => 'edit', comment => 'read' } },
);

# Spalten von calcms_roles, die keine Rechte sind
our %META = map { $_ => 1 } qw(id role level project_id studio_id created_at modified_at);

sub group_by_key {
    my ($key) = @_;
    for my $g (@GROUPS) { return $g if $g->{key} eq $key }
    return undef;
}

# alle Rechte einer Gruppe
sub group_keys {
    my ($g) = @_;
    return map { @{ $g->{$_} // [] } } qw(read edit delete other);
}

# Einzelrechte, die eine Stufe (+ Loesch-Schalter) einer Gruppe bedeutet
sub stage_keys {
    my ($g, $stage, $delete) = @_;
    my @keys;
    push @keys, @{ $g->{read} // [] } if $stage eq 'read' || $stage eq 'edit';
    push @keys, @{ $g->{edit} // [] } if $stage eq 'edit';
    push @keys, @{ $g->{delete} // [] } if $delete;
    return @keys;
}

# Rechte einer Vorlage als Hash { recht => 1 }
sub template_permissions {
    my ($template) = @_;
    my %delete = map { $_ => 1 } @{ $template->{delete} // [] };
    my %perm;
    for my $g (@GROUPS) {
        my $stage = $template->{stages}->{ $g->{key} } // 'none';
        $perm{$_} = 1 for stage_keys($g, $stage, $delete{ $g->{key} });
    }
    $perm{$_} = 1 for @{ $template->{rights} // [] };    # einzelne Rechte zusaetzlich
    return \%perm;
}

#do not delete last line!
1;


