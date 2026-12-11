#!/usr/bin/perl

use strict;
use warnings;
no warnings 'redefine';

use utf8;

use JSON;
use Data::Dumper;
use URI::Escape();
use DateTime();
use Scalar::Util qw(blessed);
use Try::Tiny;
use Exception::Class qw(
  ActionError AppError AssignError AuthError ConfigError DatabaseError
  DateTimeError  DbError EventError EventExistError ExistError InsertError
  InvalidIdError LocalizationError  LoginError ParamError PermissionError
  ProjectError SeriesError SessionError StudioError  TimeCalcError UacError
  UpdateError UserError
);

use params();
use config();
use entry();
use time();
use log();
use entry();
use template();
use auth();
use uac();
use calendar_table();
use localization();
use user_settings();
use user_day_start();

binmode STDOUT, ":utf8";

my $r = shift;
print uac::init($r, \&check_params, \&main, {context => 'strict'});

sub main {
    my ($config, $session, $params, $user_presets, $request) = @_;
    $params = $request->{params}->{checked};
    $params->{expires} = $session->{expires};

    $params = $request->{params}->{checked};
    my $headerParams =
      uac::set_template_permissions($request->{permissions}, $params);
    $headerParams->{loc} =
      localization::get($config, {user => $session->{user}, file => 'menu.po'});

    my $orig = $request->{params}->{original};
    unless (defined $orig->{day_start} && $orig->{day_start} ne '') {
        my $presets = $params->{presets} // {};
        if ($request->{user} && $params->{project_id} && $params->{studio_id}) {
            my $start = user_day_start::get($config, {
                user       => $request->{user},
                project_id => $params->{project_id},
                studio_id  => $params->{studio_id},
            });
            $params->{day_start} = $start->{day_start} % 24 if $start;
        }
    }

    my $start_of_day = $params->{day_start};
    my $end_of_day   = $start_of_day;
    $end_of_day += 24 if ($end_of_day <= $start_of_day);
    my $hour_height = 60;
    my $yzoom       = 1.5;

    my $out = $session->{header} if $session->{header};
    $out .=
      template::process($config,
        template::check($config, 'calendar-header.html'),
        $headerParams);
    return $out
      . showCalendar(
        $config, $request,
        {
            hour_height  => $hour_height,
            yzoom        => $yzoom,
            start_of_day => $start_of_day,
            end_of_day   => $end_of_day,
        }
      );
}

sub showCalendar {
    my ($config, $request, $cal_options) = @_;

    my $hour_height  = $cal_options->{hour_height};
    my $yzoom        = $cal_options->{yzoom};
    my $start_of_day = $cal_options->{start_of_day};
    my $end_of_day   = $cal_options->{end_of_day};

    my $params      = $request->{params}->{checked};
    my $permissions = $request->{permissions} || {};
    PermissionError->throw(error => 'Missing permission to read_series')
        unless $permissions->{read_series};

    # Zeitraum: aus der URL; sonst waehlt js/calendar.js (im Browser je Projekt/Studio gemerkt)
    my $user_settings =
      user_settings::get($config, {user => $params->{presets}->{user}});
    $params->{cal_range} = $params->{range} // '';
    $params->{range} //= 28;

    # Farben gelten global (css/default.css)
    my $out = '';

    $params->{loc} =
      localization::get($config,
        {user => $params->{presets}->{user}, file => 'all,calendar.po'});
    my $language = $user_settings->{language} || 'en';
    $params->{language} = $language;
    $out .= localization::getJavascript($params->{loc});

    my $calendar = calendar_table::getCalendar($config, $params, $language);

    $out .= getSidebar($config, $params, $calendar);
    $out .= qq{<div id="calendarTable"> </div>};
    $out .= qq{
            </main>
    };
    # time has to be set when events come in
    $out .= calendar_table::getJavascript($config, $permissions, $params,
        $cal_options);
    $out .= qq{</body></html>};
    return $out;
}

sub getSidebar {
    my ($config, $params, $calendar) = @_;
    my $day_start = $params->{day_start} || '';
    my $range = $params->{cal_range} // '';
    my $year_month = "$calendar->{month} $calendar->{year}";
    return "<script>
        var day_start='$day_start';
        var cal_range='$range';
        var year_month='$year_month';
    </script>\n";
}

sub check_params {
    my ($config, $params) = @_;

    my $checked  = {};
    my $template = '';
    $checked->{template} =
      template::check($config, $params->{template}, 'calendar');

    #numeric values
    $checked->{list}     = 0;
    $checked->{open_end} = 1;
    entry::set_numbers(
        $checked, $params,
        [
            'id',        'project_id',
            'studio_id', 'default_studio_id',
            'user_id',   'series_id',
            'event_id',  'list',
            'day_start', 'open_end'
        ]
    );

    $checked->{day_start} = $config->{date}->{day_starting_hour};
    $checked->{day_start} %= 24;

    for my $param ('expires') {
        $checked->{$param} = time::check_datetime($params->{$param});
    }

    #scalars
    $checked->{filter} = '';

    for my $param ('date', 'from_date', 'till_date') {
        $checked->{$param} = time::check_date($params->{$param});
    }

    entry::set_strings(
        $checked, $params,
        [
            'filter',  'range',   'series_name',
            'title',  'excerpt', 'content', 'program',
            'image',  'user_content'
        ]
    );

    # Zeitraum: Tage (1..365) oder "month"; wird in ein Script eingesetzt, daher streng pruefen
    delete $checked->{range};
    $checked->{range} = $1 if ($params->{range} // '') =~ /^(month|[1-9]\d{0,2})$/;

    $checked->{action} = entry::element_of(
        $params->{action},
        [
            'add_user', 'remove_user', 'delete',     'save',
            'details',  'show',        'edit_event', 'save_event'
        ]
    );

    return $checked;
}


