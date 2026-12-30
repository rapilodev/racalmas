### Public API

The public API is served from `/agenda/` (`website/agenda/`). Most routes are rewrite rules in
`website/agenda/.htaccess` that call `events.cgi` with a template and preset parameters; the
programme pages under `/programm/` use `aggregate.cgi` (rules in `website/programm/.htaccess`).
How to put the programme into a website is described in [integration.md](integration.md).

The parameters of `events.cgi` are described in [event-api.md](event-api.md). The admin
interface under `/agenda/planung/` is described in [planung-api.md](planung-api.md).

#### Passing parameters

- Parameters may be appended to the path (`/agenda/events/today/limit=5`) or given as query
  (`/agenda/events/today/?limit=5`). The rules use `[QSA]`, so both reach the script.
- Values set by a rule come first; if a name appears twice, the value of the rule wins.
- `json=1` or the request header `Accept: application/json` returns the data of the page as JSON
  instead of the rendered template (also for errors).

Series names, project names and search terms may contain spaces, `&`, `%` and umlauts. The rules
for these routes use the `RewriteRule` flags `B= ?&%` and `BNP` and need Apache 2.4.26 or newer.
Apache does not let an encoded `/` through in a path: pass such a name as query
(`/agenda/events/?template=event_list.html&series_name=AC%2FDC`).

Invalid values and contradictory parameters are answered with status `400`, see
[event-api.md](event-api.md).

#### Broadcast day

A day starts at `date/day_starting_hour` of the configuration. `today` means the running broadcast
day: before that hour it is still the previous calendar day. The calendar highlights this day.
The list of the running broadcast day, asked as `today` or by its date, also contains an event which
began before `day_starting_hour` and is still running.
The calendar (`cal.cgi`) uses it without a date too, and counts `date=tomorrow` and `date=yesterday`
from it.

#### Events

| Route | Result |
|---|---|
| `/events/today/` | today's events (`date=today`) |
| `/events/{date}/` | events of a day |
| `/events/{from_date}/{till_date}/` | events of a date range |
| `/events/{from_date}/{till_date}/{weekday}/` | the same, only broadcast days of one weekday (1 = Monday … 7 = Sunday) |
| `/events/json/` | events as JSON |
| `/events/…` | `events.cgi` with the given parameters |
| `/event/{event_id}/` | details of one event (`event_details.html`) |
| `/event/running/` | the running event (`event_running.html`) |
| `/event/running/id/` | the running event (`event_running_id.html`) |
| `/event/running/rds/` | the running event as RDS text (`event_rds.txt`) |
| `/event/running/json/` | the running event as JSON |
| `/event/…` | `events.cgi` with the given parameters |

Event lists carry these values, as fields in JSON and as `data-` attributes of
`div.events-base` in HTML:

| JSON | HTML | Meaning |
|---|---|---|
| `first_date`, `last_date` | `data-first-date`, `data-last-date` | broadcast day of the first and last event (absent or empty without events) |
| `day_start` | `data-day-start` | hour at which a broadcast day starts |
| `time_zone` | `data-time-zone` | time zone of the station |

Dates are `YYYY-MM-DD`. A day which does not exist (`2026-02-31`) is an error.

#### Playlists and menus

| Route | Result |
|---|---|
| `/playlist/` | next 5 events (`event_playlist.html`) |
| `/playlist/long/` | next 20 events (`event_playlist_long.html`) |
| `/playlist/show/` | next 3 events (`event_playlist_show.html`) |
| `/playlist/utc/` | next event as JSON with UTC times (`event_utc_time.json`) |
| `/menu/today/`, `/menu/{date}/`, `/menu/{from_date}/{till_date}/[{weekday}/]` | event menu (`event_menu.html`) |
| `/menu/…` | event menu with the given parameters |

#### Projects, series and search

| Route | Result |
|---|---|
| `/project/{project}/` | events of a project |
| `/project/{project}/phase/{upcoming\|completed}/` | upcoming or past events of a project |
| `/project/{project}/series/{series_name}/[phase/{upcoming\|completed}/]` | events of a series in a project |
| `/series/{series_name}/[phase/{upcoming\|completed}/]` | events of a series |
| `/series/events/{project}/{series_name}/` | events of a series in a project |
| `/series/events/{project}/{series_name}/show/` | redirect to the next event of the series (`event_redirect.html`) |
| `/series/` | list of series names (`series_names.cgi`) |
| `/search/{term}/` | search |
| `/search/{term}/phase/{upcoming\|completed}/` | search, upcoming or past events |
| `/search/{term}/project/{project}/[series/{series_name}/][phase/{upcoming\|completed}/]` | search within a project (and series) |
| `/search/{term}/series/{series_name}/[phase/{upcoming\|completed}/]` | search within a series |

#### Calendar, feeds, iCal

| Route | Result |
|---|---|
| `/calendar/{date}/`, `/calendar/{from_date}/{till_date}/`, `/calendar/…` | month calendar (`cal.cgi`) |
| `/feed/atom/`, `/feed/rss/` | next 100 events as Atom or RSS |
| `/feed/rss-media/` | events of the last 7 days with an active recording |
| `/ical/{event_id}/` | one event as iCal |
| `/ical/{date}/`, `/ical/{YYYY-MM}/`, `/ical/{from_date}/{till_date}/[{weekday}/]` | events as iCal |
| `/ical/…` | iCal with the given parameters |

#### Comments

| Route | Result |
|---|---|
| `/comments/latest/` | latest comments (`comments_newest.html`) |
| `/comments/feed/` | comments as XML feed (`comments.xml`) |
| `/comments/{event_id}/{event_start}/` | comments of an event (`event_start` as `YYYY-MM-DDTHH:MM`) |
| `POST /comments/add/` | add a comment (`add_comment.cgi`) |

#### Other routes

| Route | Result |
|---|---|
| `/dashboard/event/{event_id}/` | dashboard details of an event |
| `/dashboard/date/{date}/` | dashboard of a day |
| `/dashboard/date/now/` | dashboard of the running event |
| `/freefm.xml`, `/frrapo-programm.html` | feeds for single locations |
| `/redaktionen/{name}` | series of a location (`series.cgi`) |
| `POST /upload_playout_piradio` | playout status of project 1, studio 1 (`upload_playout.cgi`), see below |

#### Compatibility routes

The German routes are rewritten to the routes above: `sendungen/heute/`, `sendungen/`, `sendung/`,
`sendereihen/`, `sendereihe/`, `kalender/`, `menu/heute/`, `suche/{project}/{term}/kommende/`,
`suche/{project}/{term}/vergangene/`, `suche/`, `neueste_kommentare`, `kommentar_neu`,
`kommentare`, `feed_kommentare/`, `dashboard/sendung`, `running_event_id`, `running_event`,
`playlistLong`, `playlistUtc`, `playlist_show`.

#### Programme pages (`/programm/`, `aggregate.cgi`)

| Route | Result |
|---|---|
| `/programm/` | programme of today |
| `kalender/{date}.html`, `sendungen/{date}.html` | programme of a day (`date`) |
| `kalender/{from_date}_{till_date}.html` | programme of a date range |
| `sendungen/{YYYY-MM}.html` | programme of a month (`month`) |
| `sendungen/monat.html`, `sendungen/month.html` | programme of the current month (`month=this`) |
| `sendung/{event_id}.html`, `{event_id}` | one event (`event_id`) |
| `event/next_episode/{event_id}.html` | next public event of the same series (`next_series`); the event itself if there is none |
| `event/previous_episode/{event_id}.html` | previous public event of the same series (`previous_series`); the event itself if there is none |
| `events/{from_date}_{till_date}.html` | event list of a date range (`events.cgi`) |

`aggregate.cgi` also accepts `today=1` (the running broadcast day) and `time`. Without a date, and for
`month=this`, it uses the running broadcast day as well.

#### Playout status (`upload_playout.cgi`)

The playout system posts its status as JSON body; `project_id` and `studio_id` come from the
query. The script has no login of its own and writes to the database, so access must be
restricted in the server configuration (IP or password).

#### Templates

The templates are looked up in `website/agenda/templates/{theme}/` (`config: locations/theme`,
default `default`). The default theme contains `event_list.html`, `event_details.html`,
`event_running.html`, `event_menu.html`, `event_playlist*.html`, `event_redirect.html`,
`event_dashboard*.html*`, `comments.html`, `comments_newest.html`, `calendar.html`, `event.atom.xml`, `event.rss.xml`,
`event_media.rss.xml`, `event_freefm.xml`, `event.ics` and `comments.xml`. The routes also use
`event_running_id.html`, `event_rds.txt` and `event_frrapo.html`; these must exist in the theme of the
installation. `template=event_utc_time.json` (`/playlist/utc/`) reads no template file:
`events::render` builds `{"events":[{"start","end","series_name","title"}]}` itself, `start` and `end`
as Unix time in seconds.

All templates get `absolute_url` (`https://host`) and `absolute_render_url` (`https://host/programm`);
other URLs lose their protocol. iCal texts come escaped in fields ending with `_ical`.
