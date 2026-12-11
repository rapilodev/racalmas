#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use utf8;

use Exception::Class qw(ActionError ParamError PermissionError UserError);

use params();
use config();
use entry();
use template();
use auth();
use uac();
use help_texts();
use user_settings();
use localization();

binmode STDOUT, ":utf8";

# vor uac::init festlegen: main laeuft beim Aufruf von uac::init, also vor allem, was danach steht
our $MAX_LENGTH = 1000;

# Bereiche (Tabellen) mit ihren Feldern in Anzeigereihenfolge.
# po: Datei mit den Bezeichnungen wie im jeweiligen Editor; [feld => schluessel]
our @SECTIONS = (
    {   table  => 'calcms_events',
        po     => 'broadcast.po',
        fields => [
            [ title          => 'label_title' ],
            [ user_title     => 'label_title_extension' ],
            [ episode        => 'label_episode' ],
            [ start_date     => 'label_when' ],
            [ duration       => 'label_duration' ],
            [ end_date       => 'label_end' ],
            [ live           => 'label_live' ],
            [ published      => 'label_published' ],
            [ playout        => 'label_playout' ],
            [ archived       => 'label_archived' ],
            [ rerun          => 'label_rerun' ],
            [ draft          => 'label_draft' ],
            [ excerpt        => 'label_excerpt' ],
            [ user_excerpt   => 'label_excerpt_extension' ],
            [ topic          => 'label_topics' ],
            [ content        => 'label_description' ],
            [ content_format => 'label_content_format' ],
            [ image          => 'label_image' ],
            [ podcast_url    => 'label_podcast_url' ],
            [ archive_url    => 'label_archive_url' ],
        ],
    },
    {   table  => 'calcms_series',
        po     => 'series.po',
        fields => [
            [ series_name      => 'template_series' ],
            [ title            => 'template_title' ],
            [ default_duration => 'template_duration' ],
            [ image            => 'label_image' ],
            [ excerpt          => 'template_excerpt' ],
            [ topic            => 'template_topic' ],
            [ content          => 'template_content' ],
            [ live             => 'template_live' ],
            [ count_episodes   => 'template_count_episodes' ],
            [ podcast_url      => 'template_podcast_url' ],
            [ archive_url      => 'template_archive_url' ],
            [ comment          => 'template_comments' ],
            [ predecessor_id   => 'template_predecessor_id' ],
            [ content_format   => 'template_content_format' ],
        ],
    },
    {   table  => 'calcms_series_schedule',
        po     => 'series.po',
        fields => [
            [ exclude       => 'exception' ],
            [ start         => 'schedule_start' ],
            [ duration      => 'duration' ],
            [ period_type   => 'period_type' ],
            [ end           => 'schedule_end' ],
            [ frequency     => 'frequency' ],
            [ week_of_month => 'week_of_month' ],
            [ weekday       => 'weekday' ],
            [ month         => 'every_month' ],
            [ nextDay       => 'nextDay' ],
        ],
    },
);
our %FIELD = map { my $t = $_->{table}; map { ("$t.$_->[0]" => 1) } @{ $_->{fields} } } @SECTIONS;
our @TABLES = map { $_->{table} } @SECTIONS;

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

# Hilfetexte zu den Feldern von Sendungen, Sendereihen und ihren Sendeplaenen,
# global fuer alle Projekte und Studios, je Sprache. Sie erscheinen im jeweiligen Editor
# als Tooltip am Feld. Bearbeiten nur globale Admins.
#
# GET  help-texts.cgi                          Seite (Geruest), die Liste baut js/edit-help-texts.js
# GET  help-texts.cgi?action=get&table=...     Texte fuer einen Editor: { feld => text }
#                                              table: calcms_events (Standard), calcms_series, calcms_series_schedule
#                                              (Sprache des Nutzers, sonst Englisch, sonst eine andere)
# GET  help-texts.cgi?json=1&action=list       alle Bereiche mit Feldern, Bezeichnung und Text (nur globale Admins)
# POST help-texts.cgi json=1 action=save       table, column, text; leerer Text loescht den Hilfetext
# POST help-texts.cgi json=1 action=delete     table, column
#
# Gespeichert wird immer in der Sprache des Anwenders (Benutzereinstellungen).


sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    my $action = $params->{action} // '';

    return uac::json(get_texts($config, $request)) if $action eq 'get';
    if ($params->{json}) {
        return uac::json(list_texts($config, $request))  if $action eq 'list';
        return uac::json(save_text($config, $request))   if $action eq 'save';
        return uac::json(delete_text($config, $request)) if $action eq 'delete';
        ActionError->throw(error => 'invalid action');
    }

    my $headerParams = uac::set_template_permissions($request->{permissions}, $params);
    $headerParams->{loc} = localization::get($config, { user => $session->{user}, file => 'menu.po' });
    my $out = template::process($config, template::check($config, 'default.html'), $headerParams);
    return $out . show_page($config, $request);
}

# ---------------------------------------------------------------- helpers

sub get_loc {
    my ($config, $request) = @_;
    return localization::get($config, { user => $request->{user}, file => 'help-texts.po,all.po' });
}

sub deny {
    my ($loc, $key) = @_;
    PermissionError->throw(error => $loc->{$key} // $key);
}

# Hilfetexte gelten global, daher bearbeiten sie nur globale Admins
sub assert_editor {
    my ($config, $request) = @_;
    deny(get_loc($config, $request), 'error_not_allowed')
        unless ($request->{permissions}->{is_global_admin} // '') eq '1';
}

sub language {
    my ($config, $request) = @_;
    my $settings = user_settings::get($config, { user => $request->{user} }) // {};
    my $lang = $settings->{language} // '';
    return $lang =~ /^[a-z]{2}(?:_[A-Z]{2})?$/ ? $lang : 'en';
}

# alle Texte eines Bereichs: { feld => { sprache => text } }
sub texts_by_column {
    my ($config, $table) = @_;
    my %texts;
    for my $row (@{ help_texts::get($config, { table => $table }) }) {
        next unless $FIELD{ "$table." . ($row->{column} // '') };
        $texts{ $row->{column} }->{ $row->{lang} // '' } = $row->{text};
    }
    return \%texts;
}

# Text in der gewuenschten Sprache, sonst Englisch, sonst irgendeine
sub pick {
    my ($by_lang, $lang) = @_;
    return undef unless $by_lang && %$by_lang;
    return $by_lang->{$lang} // $by_lang->{en} // $by_lang->{ (sort keys %$by_lang)[0] };
}

sub checked_table {
    my ($request) = @_;
    return $request->{params}->{checked}->{table} // 'calcms_events';
}

sub checked_column {
    my ($config, $request) = @_;
    my $table  = checked_table($request);
    my $column = $request->{params}->{checked}->{column} // '';
    UserError->throw(error => get_loc($config, $request)->{error_field_unknown} // 'unknown field')
        unless $FIELD{"$table.$column"};
    return $column;
}

# ---------------------------------------------------------------- actions

# fuer die Editoren (jeder angemeldete Nutzer)
sub get_texts {
    my ($config, $request) = @_;
    my $lang  = language($config, $request);
    my $texts = texts_by_column($config, checked_table($request));
    my %out;
    for my $column (keys %$texts) {
        my $text = pick($texts->{$column}, $lang);
        $out{$column} = $text if defined $text && $text ne '';
    }
    return \%out;
}

sub list_texts {
    my ($config, $request) = @_;
    assert_editor($config, $request);
    my $lang = language($config, $request);
    my $loc  = get_loc($config, $request);
    my %labels_of;
    my @sections;
    for my $section (@SECTIONS) {
        my $table  = $section->{table};
        my $texts  = texts_by_column($config, $table);
        my $labels = $labels_of{ $section->{po} } //= localization::get($config, { user => $request->{user}, file => $section->{po} });
        my @fields;
        for my $f (@{ $section->{fields} }) {
            my ($column, $label) = @$f;
            my $by_lang = $texts->{$column} // {};
            my $own     = $by_lang->{$lang};
            my %others  = map { $_ => $by_lang->{$_} } grep { $_ ne $lang } keys %$by_lang;
            push @fields, {
                column => $column,
                label  => $labels->{$label} // $loc->{$label} // $column,
                text   => $own // '',
                # Vorlage aus einer anderen Sprache, solange es keinen eigenen Text gibt
                (defined $own || !%others ? () : (fallback => pick(\%others, 'en'))),
            };
        }
        push @sections, { table => $table, label => $loc->{"section_$table"} // $table, fields => \@fields };
    }
    return { lang => $lang, max_length => $MAX_LENGTH, sections => \@sections };
}

sub save_text {
    my ($config, $request) = @_;
    assert_editor($config, $request);
    my $column = checked_column($config, $request);
    my $text   = $request->{params}->{checked}->{text} // '';
    $text =~ s/\r\n?/\n/g;
    $text =~ s/^\s+|\s+$//g;
    return delete_text($config, $request) if $text eq '';

    my $loc = get_loc($config, $request);
    UserError->throw(error => ($loc->{error_too_long} // 'text too long, max {0} characters') =~ s/\{0\}/$MAX_LENGTH/r)
        if length($text) > $MAX_LENGTH;

    local $config->{access}->{write} = 1;
    my $table = checked_table($request);
    help_texts::save($config, { lang => language($config, $request), table => $table, column => $column, text => $text });
    return { status => 'saved', table => $table, column => $column, text => $text };
}

sub delete_text {
    my ($config, $request) = @_;
    assert_editor($config, $request);
    my $column = checked_column($config, $request);
    local $config->{access}->{write} = 1;
    my $table = checked_table($request);
    help_texts::delete($config, { lang => language($config, $request), table => $table, column => $column });
    return { status => 'deleted', table => $table, column => $column, text => '' };
}

# ---------------------------------------------------------------- html

sub show_page {
    my ($config, $request) = @_;
    assert_editor($config, $request);
    my $params = $request->{params}->{checked};
    $params->{loc} = get_loc($config, $request);
    uac::set_template_permissions($request->{permissions}, $params);
    return template::process($config, $params->{template}, $params);
}

sub check_params {
    my ($config, $params) = @_;
    my $checked = {};
    # "edit" war der fruehere Name der Seite (Menue-Links, Lesezeichen)
    $checked->{action} = entry::element_of($params->{action}, ['get', 'edit', 'list', 'save', 'delete']);
    entry::set_numbers($checked, $params, ['project_id', 'studio_id', 'default_studio_id', 'json']);
    entry::set_strings($checked, $params, ['column', 'text']);
    $checked->{table} = entry::element_of($params->{table}, \@TABLES);
    $checked->{template} = template::check($config, $params->{template}, 'edit-help-texts');
    return $checked;
}

#do not delete last line!
1;
