# Putting the programme into a website

calcms delivers the programme as self-contained web components. The host (WordPress, another CMS
or a static file) provides the page and its design and places tags; calcms loads the content,
fills the tags and styles them. Each component lives in its own Shadow DOM, so the CSS of the host
and of the programme do not affect each other.

| Way | Use it when |
|---|---|
| [Web components](#web-components) | any page you can add scripts and tags to |
| [WordPress theme](#wordpress-theme) | the site runs WordPress |
| [Aggregation](#aggregation) | the programme should already be in the HTML, without waiting for scripts |

## Web components

### Scripts

All scripts are in `/agenda/js/`. Include them in this order; `defer` is recommended, plain script
elements at the end of the page work too. jQuery is not required.

```html
<link rel="stylesheet" href="/agenda/css/calcms.css">
<script src="/agenda/js/calcms-player.js" defer></script>
<script src="/agenda/js/calcms-widgets.js" defer></script>
<script src="/agenda/js/calcms.js" defer></script>
<script src="/agenda/js/calcms.cust.js" defer></script>
<script src="/agenda/js/calcms-schedule.js" defer></script>
```

| You use | You need |
|---|---|
| `<calcms-audio-player>`, `<calcms-recording>` | `calcms-player.js` |
| `<calcms-calendar>`, `-upcoming`, `-newest-comments`, `-menu`, `-now`, `-search` | `calcms-widgets.js` |
| search results in the page | also the scripts for `<calcms-schedule>` |
| `<calcms-schedule>` | `calcms-widgets.js`, `calcms.js`, `calcms.cust.js`, `calcms-schedule.js`; add `calcms-player.js` if it has a header with player |

### Components

Text or a link inside a tag stays visible until the component has loaded.

| Tag | Shows | Attributes |
|---|---|---|
| `<calcms-schedule>` | programme list, show page with comments, search results | `days`, `dynamic`, `compact`, `noheader` |
| `<calcms-calendar>` | month calendar | `compact` |
| `<calcms-upcoming>` | next shows | `studio-id`, `project-id`, `compact` |
| `<calcms-menu>` | today's shows | `compact` |
| `<calcms-newest-comments>` | latest comments | `compact` |
| `<calcms-now>` | the running show; invisible if there is none | `studio-id`, `project-id`, `label` (default `Jetzt:`) |
| `<calcms-search>` | search field | `live`, `compact` |
| `<calcms-audio-player>` | play button and stream link, or a bar with the running show | `src`, `label`, `now-url`, `bar`, `float`, `live` |
| `<calcms-recording>` | controls for one recording in the design of the page; wraps an `<audio controls src>` which stays usable without the script | none |

```html
<calcms-schedule days>Loading …</calcms-schedule>
<calcms-calendar></calcms-calendar>
<calcms-upcoming studio-id="1"></calcms-upcoming>
<calcms-now><a href="/programm/">Programme</a></calcms-now>
<calcms-audio-player src="https://example.org/stream.mp3" label="Listen live"
                     now-url="/agenda/event/running/json/">
  <a href="https://example.org/stream.mp3">Listen live</a>
</calcms-audio-player>
```

**Schedule attributes**

- `days`: day bar (30 days before to 60 days after today, scrolls sideways). The buttons to load
  earlier and later shows below and above the list are switched off (`LOAD_BUTTONS` in
  `js/calcms.cust.js`). On programme pages (`/programm/…`) a calendar beside
  the list is scrolled to the top of the window after loading.
- `dynamic`: everything stays on this page; the selection is kept in the address (`?sendung=`,
  `?tag=`, `?von=&bis=`, `&wochentag=`, `?suche=&archiv=`), so it can be shared and "back" works.
  Without it, links lead to the programme pages (`/programm/…`). On a foreign domain the schedule
  is always dynamic.
- `compact`: flat design (`css/compact.css`), for use inside another design. Rows show start and end,
  the running show is labelled "LIVE NOW" and gets a play button for the first
  `<calcms-audio-player>` of the page (no player, no button).
- `noheader`: without the header line that shows the running show (and a player, if `calcms.cust.js`
  sets a `stream_url`).

The running show is marked in the list and updated every minute.

"Frühere Sendungen" and "Spätere Sendungen" load two days each. If these are empty, the following days are
searched in the same click, seven days at most; if all are empty, a note replaces the button.

**Search.** Results appear in the `<calcms-schedule>` of the page. Without one, the search opens the
programme page. With `live` it searches while typing and offers past or upcoming shows; without a
schedule on the page, the Enter key opens the programme page.

**Player.** Works without calcms (leave out `now-url`). Several players may be on one page; starting
one stops the others. `now-url` returns either the name of the running show as plain text, or JSON
with `events` (`/agenda/event/running/json/` or `/agenda/playlist/utc/`, both
usable from other domains). The show appears inside the button below the label. The width of the
element decides how much of it is shown; below 220 px only the label remains.

| Attribute | Effect |
|---|---|
| `bar` | a bar instead of the button: play button, "series - title: episode title #episode", start and end, elapsed time, progress, `label` at the end |
| `float` | while the player is out of view, the bar slides in and floats at an edge: `bottom` (default), `top`, `bottom-left`, `bottom-right`, `top-left`, `top-right`; it can be closed until the next page load |
| `live` | a "LIVE" badge in the bar; `live="ON AIR"` sets another text |

Times and progress need JSON; with plain text the bar shows the name only. With JSON from
`/agenda/event/running/json/` the times are those of the station, with `/agenda/playlist/utc/` those of the
visitor. A click anywhere on the bar, except on the close button, starts or stops the stream.
The bar grows with the title as far as there is room; then the title wraps, up to three lines.
A narrow bar drops the label first, then the elapsed time, the LIVE badge, at last start and end. Style it
with `--calcms-surface`, `--calcms-text`, `--calcms-muted`, `--calcms-line`, `--calcms-live` and
`::part(bar|live|play|title|times|progress|end|close)`.

```html
<calcms-audio-player src="https://example.org/stream.mp3" label="FR-BB Berlin" live float="bottom"
    now-url="/agenda/event/running/json/">
</calcms-audio-player>
```

### A broadcast day

A day starts at `date/day_starting_hour` of the configuration (for example 6:00), not at midnight.
Before that hour "today" is still the previous day, in the calendar and in the day bar. The date
headings in the list show the calendar date.

### Addresses

The components derive all addresses from the address of their script: `…/agenda/js/…` gives the
API at `…/agenda/` and the programme pages at `…/programm/`. To change this, set before the scripts:

```html
<script>
window.calcmsConfig = {
    agendaUrl: 'https://example.org/agenda/',
    programUrl: 'https://example.org/programm/',
    privacyUrl: '/privacy/',          // empty: no privacy note at the comment form
    audioArchiveUrl: '/mediathek/',
    schedule: 'compact noheader'      // see below
};
</script>
```

If a page only contains an element `<div id="calcms_list"></div>` (for example in the text of a CMS
page) and no `<calcms-schedule>` tag, `schedule` turns it into one with these attributes.
With `compact` also give `<body>` the class `calcms-compact`: content already in that element then
stays invisible until the narrow design applies.

### On another domain

Load the scripts from the calcms server and use the tags as above:

```html
<script src="https://radio.example.org/agenda/js/calcms-widgets.js" defer></script>
<calcms-upcoming></calcms-upcoming>
```

Links and images then point to the calcms server. The font that calcms ships does not apply there;
set `--calcms-font` or the system font is used.

### Styling

A component follows the `color-scheme` of the host (light or dark). A host without one gets the
light design. Set custom properties on the page to adapt it:

```css
:root {
    --calcms-accent: #2f627c;
    --calcms-link: #2f627c;
    --calcms-radius: 4px;
    --calcms-font: Inter, sans-serif;
}
```

| Property | Used for |
|---|---|
| `--calcms-bg`, `--calcms-surface` | background, calendar background |
| `--calcms-text`, `--calcms-muted`, `--calcms-link` | text, secondary text, links |
| `--calcms-accent`, `--calcms-accent-text` | buttons, today, running show |
| `--calcms-line` | borders |
| `--calcms-live`, `--calcms-live-label` | colour and text of the "LIVE NOW" label (`compact`) |
| `--calcms-card`, `--calcms-card-hover`, `--calcms-soft`, `--calcms-raised` | surfaces |
| `--calcms-field`, `--calcms-hover` | form fields, hovered elements |
| `--calcms-radius`, `--calcms-inset`, `--calcms-font` | corners, inner side padding, font |

The player offers `::part(button)`, `::part(link)` and `::part(now)`; `<calcms-now>` offers
`::part(label)` and `::part(link)`.

## WordPress theme

The theme `calcms-wordpress-theme/` (installed as `calcms-radio`) includes the scripts and offers
one widget per component. Installation and settings: [README of the theme](../calcms-wordpress-theme/README.md).

| Widget | Tag | Options | Appears by default |
|---|---|---|---|
| calcms: Programmliste | `<calcms-schedule compact noheader>` (`days` on the programme page) | title, open shows on this page (`dynamic`) | every page |
| calcms: Kalender | `<calcms-calendar compact>` | title | programme page |
| calcms: Kommende Sendungen | `<calcms-upcoming compact>` | title | programme page |
| calcms: Neue Kommentare | `<calcms-newest-comments compact>` | title | programme page |
| calcms: Sendungssuche | `<calcms-search compact live>` | title | programme page |
| calcms: Jetzt läuft | `<calcms-now>` | title, studio ID, project ID | every page |
| calcms: Seitensuche | WordPress search (magnifier in a header area) | title | all but the programme page |
| calcms: Audio-Stream-Player | `<calcms-audio-player>` | label, stream address, running show, bar, floating position, LIVE | every page |

Every calcms widget can be set to all pages, programme page only, all but the programme page or
selected pages. The programme page is chosen in the Customizer (section `calcms`); without a choice it
is the page titled `Programm`. The address `/calcms/` counts as programme page. Each calcms widget is
shown once
per page; player widgets can be added once per stream. In posts and pages use
`[audio_player url="https://…" label="…" now="1"]`.

calcms must be served from the same domain as WordPress (`/agenda/`, `/programm/`).

## Aggregation

`aggregate.cgi` builds a complete programme page on the server: it takes a page skeleton and puts the
content into it. This is optional; without it the components load their content in the browser.

```
skeleton (agenda/index.html)  ──  aggregate.cgi  ──>  page with list, menu, calendar, comments
```

### Skeleton

The skeleton is `index.html` in the agenda directory (`locations/base_dir`). It is either edited by
hand or fetched from the website, so the programme gets the design of the site. It contains the
script elements and the empty targets:

| Target | Filled with |
|---|---|
| `<calcms-schedule …></calcms-schedule>` | programme list or show |
| `<calcms-menu></calcms-menu>` | menu of the day |
| `<calcms-calendar></calcms-calendar>` | calendar |
| `<calcms-newest-comments></calcms-newest-comments>` | latest comments |
| `<span id="calcms_title"></span>` | project title |

A target tag may contain text, which is replaced, but no elements. Instead of a tag, an element with
the matching ID (`calcms_list`, `calcms_menu`, `calcms_calendar`, `calcms_newest_comments`) works
too: a `div` or `span` with `id` as first attribute, start and end tag on one line and no elements
inside. The `<title>` of the page is set from the shown content. A component that finds its content
already there uses it instead of loading it.

### Running it

`/programm/` and the addresses below it call `aggregate.cgi` through the rewrite rules of
`website/programm/.htaccess`; see [agenda-api.md](agenda-api.md). A static copy of today's page can
be written regularly, for example every five minutes by cron:

```bash
#!/bin/sh
cd /path/to/website/agenda || exit 1
curl -s -o index.html https://example.org/calcms/    # skeleton: a page of the website
perl aggregate.cgi date=today > programm.html
```

Here `/calcms/` is a page of the website with the same design as the programme. The WordPress theme
serves it itself, without a page to create. Another website needs such a page, for example one
containing `<div id="calcms_list"></div>`.

`tools/update_page.sh` does the same with `tools/get_source_page.pl`, which reads the address from
`locations/source_url_http` of the configuration; adjust the paths in the script.

After changing the theme or the scripts, write the skeleton again, otherwise it keeps the old markup.

## Installing an update

Apache keeps the Perl modules in memory (mod_perl): reload it after changing files in `lib/`.
