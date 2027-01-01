### Parameters of the public scripts

Routes are described in [agenda-api.md](agenda-api.md).

#### `events.cgi`

`events.cgi` always sets `exclude_locations=1` and `exclude_projects=1` (see below);
`all-events.cgi` does not.

**Checks.** Invalid values and contradictory combinations are answered with status `400` and a
message naming the parameter (plain text, or `{"error": "…"}` for JSON requests); `cal.cgi` and
`aggregate.cgi` do the same. Unknown parameter names are ignored, empty values count as not given.
These combinations are contradictory:

| Parameter | Cannot be combined with |
|---|---|
| `event_id` | `date`, `from_date`, `till_date`, `from_time`, `till_time`, `month`, `weekday`, `time`, `running_at`, `last_days`, `next_days`, a `phase` other than `all` |
| `date` | `from_date`, `till_date`, `from_time`, `till_time`, `month`, `weekday` |
| `month` | `from_date`, `till_date`, `from_time`, `till_time` |
| `running_at`, `time=HH:MM` | each other, a range, `month`, `weekday`, `last_days`, `next_days`, a `phase` other than `all`, a `limit` other than 1, `order=desc`; `running_at` also `date` |
| `time=now`, `time=future` | `date`, a range, `month`, `weekday`, `last_days`, `next_days`, a `phase` with another meaning |
| `last_days` | `next_days`, `phase=upcoming` or `running` |
| `next_days` | `phase=completed` |
| `project` | a `project_id` of another project |

`from_time` needs `from_date`, `till_time` needs `till_date`, and the start of a range must not be
after its end.

**Time**

| Parameter | Values | Meaning |
|---|---|---|
| `date` | `YYYY-MM-DD`, `today`, `tomorrow`, `yesterday` | events of one broadcast day (starting at `day_starting_hour` of the configuration); the words count from the running broadcast day. For the running broadcast day (`today` or its date) the event still running from the day before is included |
| `from_date`, `till_date` | `YYYY-MM-DD` | date range (`DD.MM.YYYY` is accepted too); a day which does not exist (`2026-02-30`) is an error |
| `from_time`, `till_time` | `HH:MM` | with `from_date`/`till_date`: start and end of the range at this time instead of the start of the broadcast day |
| `date_range_include` | `0` (default), `1` | `0`: only events starting inside the range; `1`: also events that started before and end inside the range |
| `month` | `YYYY-MM`, `this` | the broadcast days of one month |
| `phase` | `upcoming` (also `future`), `running` (also `ongoing`, `now`), `completed` (also `past`), `all` | `upcoming`: not yet ended (including the running one), `completed`: ended; applies to days and ranges too. Default: `all` with `date`, `month`, `from_date` together with `till_date`, `last_days` or `next_days`, else `upcoming` |
| `time` | `now`, `future`, `HH:MM` | short form: `now` = `phase=running`, `future` = `phase=upcoming`, `HH:MM` = `running_at` at this time on `date` (a calendar date, default the current one) |
| `running_at` | `YYYY-MM-DD HH:MM` or `YYYY-MM-DDTHH:MM` | the event running at this moment (start ≤ time < end) |
| `last_days` | number | events of the last N days |
| `next_days` | number | events of the next N days |
| `weekday` | `1` … `7` | only broadcast days of this weekday (1 = Monday): an event before `day_starting_hour` counts for the day before |

The end of a range: without `till_time` the range ends at the start of the broadcast day
`till_date`, i.e. `till_date` itself is not included.

**Filter**

| Parameter | Values | Meaning |
|---|---|---|
| `event_id` | number | one event |
| `project` | project name | events of a project (`all` = no filter) |
| `project_id`, `studio_id` | number | filter by id |
| `series_name` | text | events of the series with this name; if there is none, of all series whose name differs only in blanks, punctuation and special characters |
| `title` | text | events whose title contains this text; punctuation stands for any text |
| `location` | text | events of a location |
| `tag` | text without spaces | events with this tag |
| `search` | text, up to 100 characters | full text search; `%` and `_` are ordinary characters |
| `active_recording` | `1` | with the path of the active audio recording |
| `only_active_recording` | `1` | only events with an active audio recording |
| `exclude_locations` | `1` | exclude the locations of `filter/locations_to_exclude` (configuration) unless `location` is set |
| `exclude_projects` | `1` | exclude the projects of `filter/projects_to_exclude` (configuration) |

**Output**

| Parameter | Values | Meaning |
|---|---|---|
| `template` | template name, `html`, `no` | default `event_list.html` |
| `limit` | number | at most `permissions/result_limit` (configuration, default 100) |
| `order` | `asc`, `desc` | sort order |
| `excerpt` | `none`, `summary`, `detailed` (default) | level of detail |
| `description` | `none`, `text` (default), `html` | format of the description |
| `extern` | `1` | absolute instead of relative links |
| `json_callback` | function name | JSONP callback |
| `json` | `1` | the data as JSON (also with `Accept: application/json`) |

#### `cal.cgi`

| Parameter | Meaning |
|---|---|
| `date`, `from_date`, `till_date` | month or range to show (limited to the date range of the projects) |
| `month_only` | only the month |
| `open_end` | `1`: end up to one year ahead instead of the end of the projects |
| `template` | default `calendar.html` |

#### `comments.cgi` and `add_comment.cgi`

| Parameter | Meaning |
|---|---|
| `event_id`, `event_start` | the event (`event_start` as `YYYY-MM-DDTHH:MM`; a space instead of `T` and seconds are accepted too). Any other value, also a day which does not exist, is answered with status `400`; `add_comment.cgi` also needs it |
| `type` | `list` or `tree` (default) |
| `limit`, `show_max` | number of comments, comments shown per event |
| `sort_order` | `asc` or `desc` (default) |
| `template` | default `comments.html` |

`add_comment.cgi` (POST) also takes `parent_id`, `author`, `email`, `title` and `content`.
New comments are accepted only within `permissions/no_new_comments_before` and
`permissions/no_new_comments_after` days of the event.

#### `aggregate.cgi`

`date` (also `today`), `from_date`, `till_date`, `month` (`YYYY-MM` or `this`), `today=1`,
`event_id`, `next_series`, `previous_series` (event id: the next or previous event of its
series), `time`. `next_series` and `previous_series` cannot be combined with each other or with a
choice of date or event, `today=1` not with another date.

#### `series.cgi`, `series_names.cgi`

- `series.cgi`: `project_id`, `studio_id`, `location`: series of a location.
- `series_names.cgi`: `search` (also `q` or `term`), `template` (default `series_names.html`).
