### Admin interface (`/agenda/planung/`)

The scripts of the admin interface are called by the pages themselves (`website/agenda/planung/js/`).
Every script reads its parameters in `check_params`; `uac::init` checks login, context and the
HTTP method before the script runs. The public API is described in [agenda-api.md](agenda-api.md).

#### Conventions

**Context and other studios**
- `project_id`, `studio_id`: the current context. They are required by almost every script and
  checked against the permissions of the user (`uac::get_user_presets`).
- `pid`, `sid`: another project or studio than the context, e.g. the studio whose series are
  shown in a selection, the studio being edited in the studio administration, or the studio a
  timeslot belongs to. They are never mixed up with `project_id`/`studio_id`.
- `source_project_id`, `source_studio_id`, `source_series_id`: origin of a takeover or copy. In
  series and schedules they are stored with the record (columns of the same name).

**Names**
- Parameters and actions are written in `snake_case`. Exception: fields that are stored 1:1 keep
  the name of their database column (`nextDay`).
- Ids: `{entity}_id`; lists of ids: `{entity}_ids=1,2,3` (empty = remove all).

**Time**
| Kind | Name | Format |
|---|---|---|
| point in time of a record | `start`, `end` | `YYYY-MM-DD HH:MM` or `YYYY-MM-DDTHH:MM` |
| date range of a list | `from_date`, `till_date` (optional `from_time`, `till_time`) | `YYYY-MM-DD`, `HH:MM` |
| relative range | `last_hours`, `last_days`, `next_days` | number |
| year | `year` | `YYYY` |

Record fields with a date only keep their column name (`start_date`, `end_date` of a project,
`end` of a schedule).

Reading of dates and times in a request: a date may also be `D.M.YYYY`, month, day and hour may have one digit, a time
may have seconds. An empty value or a zero date (`0000-00-00`) counts as not given. Any other text which is not a date
or time, also a day that does not exist (30 February), is answered with an error; so is such an entry in a list of
`id@YYYY-MM-DD HH:MM:SS` (`dates`, `keys`).

All times are wall time of the configured time zone. In the night the clocks go forward, a time of the skipped hour is
read as the end of that hour (`02:30` -> `03:00`); a schedule omits the date that would start in it. In the night they
go back, a time of the repeated hour means the first one.

**Old names**

Old names are still accepted and mapped in `check_params` (`entry::alias`, `entry::alias_action`):

| Script | Old | New |
|---|---|---|
| `select-series.cgi`, `select-event.cgi` | `p_id`, `s_id`, `resultElemId`, `selectProjectStudio`, `selectSeries` | `pid`, `sid`, `result_elem_id`, `select_project_studio`, `select_series` |
| `studios.cgi` | `id` | `sid` |
| `studio-timeslots.cgi` | `schedule_studio_id`, `show_date` | `sid`, `year` |
| `broadcast.cgi` | `start_date`, `from`, `till` (`YYYY-MM-DD HH:MM`), `setImage` | `start`, `from_date` + `from_time`, `till_date` + `till_time`, `set_image` |
| `series.cgi` | `setImage` | `set_image` |
| `calendar-content.cgi` | `from`, `till` | `from_date`, `till_date` |
| `playout.cgi` | `start_date` | `start` |
| `comment.cgi` | `age`, `readStatus`, `lockStatus`, actions `setLock`, `setRead` | `last_hours`, `read_status`, `lock_status`, `set_lock`, `set_read` |
| `notify-events.cgi` | `days`, `duration` | `next_days` |
| `series-schedule.cgi` | `days` | `next_days` |
| `user-stats.cgi` | actions `show-user-stats`, `show-active-users` | `show_user_stats`, `show_active_users` |

#### Requests and responses

- **JSON:** a request with `Accept: application/json` (as sent by `getJson`/`postJson` in
  `js/default.js`) or with `json=1` gets JSON, also for errors. An expired session then answers
  `401 {"error":"login_required"}` instead of the login form; the page redirects once to the login.
- **Errors:** `{"error": "…"}` with status 512 (exception), 409 (invalid context) or 405 (wrong
  method).
- **POST:** actions that change data are accepted only per POST (`uac::init` option `post`);
  a GET answers `405`. Reading actions accept GET and POST.
- **Login:** **POST** `authAction=login` with `user`, `password`, `uri`; redirects to `uri` if it is a path or
  an address on this host, otherwise to the called script without parameters (`auth::login_target`).

#### Scripts

Context parameters (`project_id`, `studio_id`) are not listed again. **POST** marks actions that
change data.

| Script | Action | Parameters |
|---|---|---|
| `assign-series.cgi` | `get` | page: assign a series of another studio |
| | **POST** `assign_series`, `unassign_series` | `series_id` |
| `audio-recordings.cgi` | `show` | `series_id`, `event_id` |
| | **POST** `upload` | `series_id`, `event_id`, `upload` (audio file: `@AUDIO_EXTENSIONS`; at any time until the end of the event); `upload_audio_recordings` and editorial team of the series or `update_event_of_others` (`series::can_user_upload_audio`) |
| | `pool_list` | `series_id`, `event_id`; files in the series folder of the audio pool: `dir`, `files` (`key`, `name`, `size`, `modified`, `ready`, `state` = `here`/`newer`/`used`/empty); rights as `upload` |
| | **POST** `pool_add` | `series_id`, `event_id`, `pool_file` (`key` from `pool_list`); hard link into the recordings directory, then as `upload` |
| | **POST** `delete` | `series_id`, `event_id`, `path` |
| | **POST** `copy` | target `series_id`, `event_id`, origin `source_project_id`, `source_studio_id`, `source_series_id`, `source_event_id`; assigns the active recording of the origin (same file); same rights as `upload`, plus `read_event` at the origin |
| `broadcast.cgi` | `edit` | `series_id`, `event_id` |
| | `show_new_event`, `show_new_event_from_schedule` | `series_id`, `start`, `duration` |
| | `get_json` | `series_id`, `event_id`, `get_rerun`, origin `source_project_id`, `source_studio_id`, `source_series_id` |
| | `list` | `from_date`, `till_date`, optional `from_time`, `till_time`, `details`; includes drafts (`draft` = 1); events carry `audio_missing` (rule in `event_status.pm`) |
| | `download`, `download_audio` | `series_id`, `event_id` |
| | **POST** `save` | `series_id`, `event_id`, event fields (`title`, `excerpt`, `content`, `topic`, `episode`, `image`, `series_image`, `user_title`, `user_excerpt`, `podcast_url`, `archive_url`, `content_format`, `live`, `published`, `archived`, `rerun`, `draft`; `playout` is set by the playout sync only), `start`, `duration`; `source_event_id` marks the event as rerun of that event (stores the original in `recurrence`, takes its episode) |
| | **POST** `create_event`, `create_event_from_schedule` | as `save`; `duration` (elapsed minutes) must be above 0, also for `save` if the user may change times |
| | **POST** `delete` | `series_id`, `event_id` |
| `calendar.cgi` | – | page; `date`, `from_date`, `till_date`, `range` (days or `month`) |
| `calendar-content.cgi` | – | `part` (`schedule`, `grid`, `work`, `playout`), `from_date`, `till_date`; `schedule` entries of series with an image have `series_image` and `series_thumb_url`, `series_icon_url`, `series_image_url` |
| `comment.cgi` | `show` | `event_id`, `comment_id`, `last_hours`, `search`, `fragment` |
| | **POST** `set_lock` | `event_id`, `comment_id`, `lock_status` (`blocked`, `show`) |
| | **POST** `set_read` | `event_id`, `comment_id`, `read_status` (`received`, `unread`) |
| `context.cgi` | – | the projects and studios of the user; `ended` = 1 on a project whose `end_date` is before today |
| `create-events.cgi` | `show_events`, `get_events` | `series_id`, `duration` (days) or `till` (last day); open dates starting on these calendar days, from today 00:00; each date of the answer that overlaps other open dates of the studio (also of other series) has `conflicts` = list of `series_name`, `title`, `has_single_events`, `start`, `end` |
| | **POST** `create_events` | `dates` (`series_id@YYYY-MM-DD HH:MM:SS`, comma separated) |
| `event-history.cgi` | `show`, `diff` | `series_id`, `event_id`, `v1`, `v2` |
| `extend-schedules.cgi` | `end_dates`, `preview` | `kind` (`series`, `timeslots`), `end` |
| | **POST** `extend` | `kind`, `end`, `new_end`, `schedule_ids` |
| `user-prefs.cgi` | **POST** `save` | `value` = JSON object `{key: text or null}`: interface settings of the logged-in user (appearance, widths, filters, last context); no project/studio needed |
| `field-limits.cgi` | – | `tables` (comma separated: `calcms_events`, `calcms_series`, `calcms_images`, `calcms_studios`, `calcms_projects`, `calcms_roles`, `calcms_work_schedule`); answer `limits.<table>.<column>` = maximum characters of the text columns from the database (`db::text_limits`), used as `maxlength` (`data-limits`, js/forms.js) |
| `help.cgi` | – | help page |
| `help-texts.cgi` | – (page), `get`, `list` | `table` (`calcms_events`, `calcms_series`, `calcms_series_schedule`); the page shows one editor and is linked from the submenu of that editor |
| | **POST** `save`, `delete` | `table`, `column`, `text` |
| `image.cgi` | `show`, `get` | `get` searches all images of the current project (every studio, so images of taken-over shows are found too); `filename` (one image, also from another project with `read_image` there), `search`, `sid` (only this studio), `in_series` + `series_id` (images of the series template and its shows), `mine`, `public_only`, `limit` (max 100, default 60), `offset`, `target`; answer `images`, `more` (further pages), `assign` (user may edit the `target`) |
| | `usage` | `filename`; answer `usage.events`, `usage.series` (in the current project and in projects without an own entry of the file), `usage.studios`, `usage.projects` (shown before unpublishing) |
| | **POST** `save` | `filename`, `name` (required), `description`, `licence`, `public` (publishing requires `licence`); needs the right to update the image; changes the entry of the current project; answer `still_public` (unpublished here, but another project keeps the file public) |
| | **POST** `assign` | `filename`, `target` (`broadcast`, `event`, `series`, `studio`, `project`), `licence`; whoever may edit the target adds a missing licence, the image is published; an image of another project is first copied into the current project (`images::copy_to_project`); answer `image`. The editor of the target stores the filename |
| | **POST** `delete` | `filename` |
| `image-upload.cgi` | `show` | – |
| | **POST** `upload`, `delete` | `upload` (file), `name` (required), `description`, `licence`; answer `filename`, `image_id`, `existing` (same file was already there, its details are kept) |
| `list-events.cgi` | `list`, `search` | `series_id` or `search`; events carry `audio_missing` (rule in `event_status.pm`) |
| `localization.cgi` | – | `usecase` |
| `logout.cgi` | – | redirects to `my-overview.cgi?authAction=logout`, which ends the session (for bookmarks and old links) |
| `my-overview.cgi` | – (page), `list` | start page of the user (replaces `index.html`): `user`, `project`, `studio`, `days` (7), `urgent_days` (3) and, per permission, `series` (`read_series`), `events` (`read_event`), `audio` (may upload audio: `upload_audio_recordings` and editorial team of the series or `update_event_of_others`, `series::upload_audio_scope`), `schedule` (`create_event_from_schedule`), `plans.series` (`update_schedule`), `plans.timeslots` (`update_studio_timeslot_schedule`), `plan_days` (28); data from `user_overview.pm` |
| `notify-events.cgi` | `list` | `next_days`; shows starting from today 00:00 until the end of the calendar day `next_days` days ahead |
| | **POST** `send` | `series_id`, `event_id`, `user_ids`, `subject`, `content`, `copy_me` |
| `permissions.cgi` | – | permissions of the user in the context |
| `playout.cgi` | **POST** `delete` | `start` |
| `projects.cgi` | `list` | – |
| | **POST** `save` | `pid` (empty = new), `name`, `title`, `subtitle`, `start_date`, `end_date`, `image`, `email` |
| | **POST** `studios` | `pid`, `studio_ids` |
| | **POST** `delete` | `pid` |
| | **POST** `extend` | `pid` → `end_date`: end set to 31 December of next year. Refused if the project ended more than a year ago or already runs that long; `list` returns the target per project as `extend_to` (empty = not possible) |
| | `edit` (HTML page) | `pid` (empty = new project) |
| `request-password.cgi` | – | `user` (send token), `token`, `lang` (page language if the link is no longer valid); **POST** `change` with `user_password`, `user_password2` |
| `roles.cgi` | `list` | – |
| | **POST** `save`, `delete` | `id` (role), `role`, `permissions` |
| | **POST** `order` | `ids` |
| | **POST** `defaults` | – |
| `select-event.cgi` | – | fragment: `pid`, `sid`, `series_id`, `from_date`, `till_date`, `exclude_event_id`, `select_project_studio`, `select_series`, `ignore_preset` (ignore the remembered selection) |
| `select-series.cgi` | – | fragment: `pid`, `sid`, `series_id`, `result_elem_id`, `select_project_studio`, `select_series` |
| `series.cgi` | `list_series`, `show_series`, `preview_rebuild_episodes` | `series_id` |
| | **POST** `create_series`, `save_series` | `series_id`, series fields (`series_name`, `title`, `excerpt`, `content`, `topic`, `image`, `set_image`, `comment`, `assign_event_series_name`, `assign_event_title`, `default_duration`, `live`, `count_episodes`, `predecessor_id`, `podcast_url`, `archive_url`, `content_format`); `save_series` requires `series_name`, `title`, `excerpt` and `content` (not for single events) |
| | **POST** `create_takeover_series` | as `create_series`, plus `source_project_id`, `source_studio_id`, `source_series_id` |
| | **POST** `delete_series`, `set_rebuild_episodes` | `series_id` |
| | **POST** `assign_event`, `unassign_event` | `series_id`, `event_id` |
| | **POST** `reassign_event` | `series_id`, `event_id`, `new_series_id` |
| `series-members.cgi` | `show`, `list_members` | `series_id` |
| | **POST** `set_members` | `series_id`, `user_ids` |
| `series-schedule.cgi` | `show` | `series_id`, `start`, `exclude`, `show_hint_to_add_schedule` |
| | `get_dates` | `series_id` → `{ timeslot_end, schedules, dates: [{ schedule_id, start, end, status, past, outside, event_id, event_series_id, event_title }] }`; all dates of the schedules, also outside the timeslots (`outside`: `time`, `end`); `status`: `event`, `open`, `busy`, `none`, `outside`, `excluded`, `duplicate`, `exclude`, `exclude_unused` |
| | `preview_schedule` | like `save_schedule`, stores nothing → dates of this schedule as in `get_dates` |
| | `plan_takeovers` | `series_id`, `next_days` |
| | **POST** `save_schedule` | `series_id`, `schedule_id` (empty = new), `start`, `duration`, `end`, `period_type` (`single`, `days`, `week_of_month`), `frequency`, `weekday`, `week_of_month`, `month`, `nextDay`, `exclude`, `source_project_id`, `source_studio_id`, `source_series_id`, `source_max_days`, `confirm_outside`; all upcoming dates outside the timeslots: error, some: `{ status: "confirm_outside", upcoming, outside, after_end, timeslot_end }`, saved with `confirm_outside=1` |
| | **POST** `delete_schedule` | `series_id`, `schedule_id` |
| | **POST** `apply_takeovers` | `series_id`, `next_days`, `keys`, `force` |
| `set-user-day-start.cgi` | **POST** | `day_start` |
| `show-image.cgi` | – | `filename`, `type`: `icons` (25×25 px), `thumbs` (100×100 px, default), `images` (600×600 px); `icon`, `thumb`, `image` are accepted too |
| `studios.cgi` | `list` | – |
| | **POST** `save` | `sid` (empty = new), `name` (required), `description`, `location` (required, unique within the project), `stream`, `image` → `moved_events`: events that took over a changed `location` |
| | **POST** `delete` | `sid` |
| | `edit` (HTML page) | `sid` (empty = new studio) |
| | `fields` | `sid` (studio admin or higher) → `{ total, fields: [{ name, fixed, visible, events }] }`; `events` = events of the studio with the field filled |
| | `field_events` | `sid`, `field` (studio admin or higher) → `{ events: [{ event_id, series_id, start, series_name, title, value }] }`, newest 200 |
| | **POST** `save_fields` | `sid`, `hidden` (comma separated; `title` and `content` cannot be hidden). Hidden fields stay stored but appear neither in the UI (editors, lists, history) nor in events output by `events::get`, and are not required (`save_series` keeps their stored values) |
| `studio-timeslots.cgi` | `show` | `year` |
| | `get_dates` | `year` → `{ dates: [{ studio_id, studio_name, start, end }] }` |
| | **POST** `save_schedule` | `schedule_id` (empty = new), `sid`, `start`, `end_time`, `end`, `period_type`, `frequency`, `weekday`, `week_of_month`, `month` → `series_dates: { added, removed, outside, series_count }` (series dates of the studio are recalculated) |
| | **POST** `delete_schedule` | `schedule_id` → `series_dates` as above |
| `user-selected-event.cgi` | **POST** | `series_id`, `filter_project_studio`, `filter_series`, `selected_project`, `selected_studio`, `selected_series`, `selected_event` |
| `user-settings.cgi` | `get`, `get_pref` | `name`; `get` answers `password_ldap` = 1 if the password is managed in LDAP (`password` is refused then), `event_columns` (chosen columns of the event lists, or null) and `hide_episode`; `set_pref` with `name=event_list` keeps the keys that are not sent |
| | `confirm_email` | `token` (link in the mail) |
| | **POST** `profile`, `email`, `email_cancel`, `language`, `password`, `set_pref` | `full_name`, `email`, `language`, `current_password`, `user_password`, `user_password2`, `name`, `value` |
| `user-stats.cgi` | `show_user_stats`, `show_active_users` | – |
| `users.cgi` | `list` | `others`; answer `ldap` = 1 if passwords are checked via LDAP |
| | **POST** `save` | `user_id` (empty = new), `user_name`, `user_full_name`, `user_email`, `user_password`, `user_password2` (ignored for accounts checked via LDAP), `disabled` |
| | **POST** `assign` | `user_id`, `role_ids` |
| | **POST** `delete` | `user_id` |
| | **POST** `admin` | `user_id`, `scope` (`project`, `studio`), `on` |
| | **POST** `impersonate` | `user_id` – global admins only: from the next request on, the session acts as this user (permissions, language); not for global admins, disabled accounts or oneself. Ended by `authAction=end_impersonation` on any page (redirects to `users.cgi`) or by logging out; meanwhile `context.cgi` returns `impersonated_by` (the logged-in admin) |
| `work-time.cgi` | `show` | `schedule_id`, `start` |
| | `get_dates` | – → `{ dates: [{ schedule_id, start, end, title, type, exclude }] }` (from today) |
| | **POST** `save_schedule` | `schedule_id`, `title`, `type`, `start`, `duration`, `end`, `period_type`, `frequency`, `weekday`, `week_of_month`, `month`, `exclude` |
| | **POST** `delete_schedule` | `schedule_id` |
