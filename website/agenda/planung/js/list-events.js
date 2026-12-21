if (window.namespace_list_events_js) throw "stop"; window.namespace_list_events_js = true;
"use strict";

window.calcms ??= {};
(() => {

/*
 * Sendungen einer Sendereihe (oder Suchergebnis): list-events.cgi (als JSON-Anfrage) liefert Sendungen, geplante Termine
 * (aus den Sendeplänen, noch ohne Sendung) und je Sendung den Playout-Eintrag (play); die Tabelle baut dieses Skript.
 *
 * - eine Tabelle für kommende und vergangene Sendungen; Standard: absteigend nach Datum, die nächste Sendung hervorgehoben
 * - Sortieren und Spaltenfilter per jQuery tablesorter (Widget "filter"); die Sortierung gehört zu den Einstellungen
 * - Filter in der Seitenleiste (mit Anzahl): kommende, vergangene, anzulegende (kommende Plantermine ohne Sendung),
 *   Playout (Playout-Eintrag als Zeile unter seiner Sendung, wie in der Tagesansicht des Kalenders; standardmäßig aus)
 * - Suche: tippen filtert die geladenen Zeilen, Enter sucht über alle Sendungen (Server)
 * - Spalten wählbar; Spalten, Filter und Sortierung gelten für den Nutzer in jedem Browser; die Spalte "Tag im Jahr"
 *   zeigt auch der Kalender (Tabelle) im Spaltenkopf
 *   (data-prefs der Seite, gespeichert über user-settings.cgi action=set_pref name=event_list)
 * - Zeilen tragen dieselben ids/Klassen wie im Kalender, damit setup_actions() (calendar-tools.js) unverändert greift:
 *   Sendung anklicken = bearbeiten, geplanten Termin anklicken = Sendung anlegen, Rechtsklick = Ausnahme im Sendeplan;
 *   Playout-Zeile anklicken = Details (calcms.playout.dialog)
 */

const LE = { items: [], rows: [], query: '', token: 0, base: null, prefs: {}, colFilters: {} };
const T = (k, ...a) => calText(k, ...a);
const esc = escapeHtml;

// Spalten: key, Überschrift (po-Schlüssel), Standard sichtbar, Zelle,
// sort: Sortierwert (data-sort, Parser "data-sort" aus js/default.js), sonst sorter: tablesorter-Parser für den angezeigten Text
const COLUMNS = [
    { key: 'day_of_year', label: 'label_day_of_year', on: false, cell: r => r.a.doy, sorter: 'digit' },
    { key: 'date',        label: 'label_date',        on: true,  cell: r => esc(r.a.date ? DTF.date(r.a.date) : ''), sort: r => r.start },
    { key: 'time',        label: 'label_time',        on: true,  cell: r => `${r.a.time}–${r.b.time}` },
    { key: 'series',      label: 'label_series',      on: true,  cell: r => esc(r.e.series_name) },
    { key: 'title',       label: 'label_title',       on: true,  cell: r => esc(r.title) },
    { key: 'episode',     label: 'label_episode',     on: true,  cell: r => esc(r.e.episode), sorter: 'digit' },
    // Wiederholung: leer für die Erstsendung, sonst b, c, … (wie events.pm recurrence_count_alpha); kein Badge
    { key: 'recurrence',  label: 'label_recurrence',  on: true,  cell: r => esc(recurrence(r.e)),
      sort: r => recurrence(r.e).padStart(4, ' ') },
    { key: 'status',      label: 'label_status',      on: true,  cell: r => statusBadges(r) },
    { key: 'playout',     label: 'label_playout',     on: true,  cell: r => playoutBadge(r) },
];
const DEFAULT_SORT = { key: 'date', dir: 'desc' };

// Filter der Seitenleiste: Checkbox-id, Einstellung, Standard, Anzahl-id
const FILTERS = [
    { id: 'filter-upcoming', pref: 'show_upcoming', on: true,  count: 'count-upcoming' },
    { id: 'filter-past',     pref: 'show_past',     on: true,  count: 'count-past' },
    { id: 'filter-planned',  pref: 'show_planned',  on: true,  count: 'count-planned' },
    { id: 'filter-playout',  pref: 'show_playout',  on: false, count: 'count-playout' },
];
const shown = pref => LE.prefs[pref] ?? FILTERS.find(f => f.pref === pref).on;

// 0 -> a, 1 -> b ... 26 -> aa (wie markup::base26 im Backend, ab 1)
function base26(n) {
    let s = '';
    while (n > 0) { s = String.fromCharCode(97 + (--n % 26)) + s; n = Math.floor(n / 26); }
    return s;
}

// Kennung der Wiederholung: leer für die Erstsendung, sonst base26(Anzahl + 1); eine Wiederholung ohne Zählung
// (recurrence_count 0, z. B. aus einer anderen Sendereihe) ist mindestens die zweite Ausstrahlung: b
const recurrence = e => {
    const n = +e.recurrence_count || 0;
    if (n > 0) return base26(n + 1);
    return +e.rerun ? base26(2) : '';
};

const badge = (text, cls = '', title = '') =>
    `<span class="badge${cls ? ' ' + cls : ''}"${title ? ` title="${esc(title)}"` : ''}>${esc(text)}</span>`;

function statusBadges(r) {
    const e = r.e, flag = r.flag, out = [];
    if (r.next) out.push(badge(T('label_next_event'), 'badge-accent'));
    if (e.schedule) out.push(badge(T('label_planned'), 'badge-warn', T('hint_planned')));
    if (!e.schedule && (e.series_id ?? '-1') === '-1') out.push(badge(T('label_no_series'), 'badge-warn'));
    if (flag('draft')) out.push(badge(T('label_draft'), 'badge-warn'));
    if (flag('live')) out.push(badge(T('label_live')));
    if (flag('published')) out.push(badge(T('label_published')));
    if (flag('archived')) out.push(badge(T('label_archived')));
    if (e.error) out.push(badge(T('label_event_error'), 'badge-danger', e.error));
    return `<span class="badges">${out.join('')}</span>`;
}

// Playout: geladen / Upload hochgeladen bzw. in Arbeit / fehlt (nur bei kommenden vorproduzierten Sendungen)
function playoutBadge(r) {
    const e = r.e;
    if (e.schedule || r.flag('live')) return '';
    if (r.flag('playout')) return badge(T('label_playout_ok'), 'badge-ok', e.file ? `${T('label_playout')}: ${e.file}` : '');
    if (e.upload_status) return badge(T(e.upload_status === 'uploaded' ? 'label_uploaded' : 'label_upload_processing'), '', e.upload_status);
    return r.noPlayout ? badge(T('label_playout_missing'), 'badge-danger') : '';
}

function rowData(e, now) {
    const p = String(getUrlParameter('project_id') ?? ''), st = String(getUrlParameter('studio_id') ?? '');
    const a = parseStamp(e.start), b = parseStamp(e.end);
    const flag = k => String(e[k] ?? '') === '1';
    const past = (e.end || e.start || '') < now;

    const cls = [e.schedule ? 'schedule' : 'event'];
    if (!e.schedule && e.content_format !== 'markdown') cls.push('creole');
    if (e.scheduled) cls.push('scheduled');
    if (e.error) cls.push('error');
    if (!e.schedule && (e.series_id ?? '-1') === '-1') cls.push('no_series');
    for (const k of ['rerun', 'archived', 'playout', 'published', 'live', 'draft']) if (flag(k)) cls.push(k);
    if (!flag('live')) cls.push('preproduced');
    if (!flag('playout')) cls.push('no_playout');
    if (!flag('rerun')) cls.push('no_rerun');
    if ((e.project_id != null && String(e.project_id) !== p) || (e.studio_id != null && String(e.studio_id) !== st)) cls.push('predecessor');
    if (past) cls.push('past');

    const id = ['event', e.project_id ?? -1, e.studio_id ?? -1, e.series_id ?? -1, e.event_id ?? -1].join('_');
    const title = [e.title, e.user_title].filter(Boolean).join(': ');
    const row = { e, a, b, flag, past, cls, id, title, start: e.start || '' };
    // Filter der Seitenleiste: genau eine Gruppe je Zeile (vergangene Plantermine zählen zu "vergangene")
    row.group = past ? 'past' : e.schedule ? 'planned' : 'upcoming';
    row.planned = !!e.schedule;
    row.play = !e.schedule && e.play?.start ? e.play : null;
    // noch nichts für das Playout: weder geladen noch hochgeladen (vorproduziert, kommend); Regel im Server (event_status.pm)
    row.noPlayout = !e.schedule && flag('audio_missing');
    // Suchtext: sichtbare Texte der Zeile (und Datei des Playouts)
    row.text = [a.date, a.time, b.time, e.series_name, title, recurrence(e), e.episode, row.play?.file].join(' ').toLowerCase();
    return row;
}

function rowHtml(r, columns) {
    const cls = r.next ? [...r.cls, 'next'] : r.cls;
    return `<tr id="${esc(r.id)}" class="${cls.join(' ')}" start="${esc(r.start)}" data-row="${r.idx}">`
        + columns.map(c => `<td class="${c.key}"${c.sort ? ` data-sort="${esc(c.sort(r) ?? '')}"` : ''}>${c.cell(r)}</td>`).join('') + `</tr>`
        + (r.play ? playRowHtml(r, columns.length) : '');
}

// Playout-Eintrag als Kindzeile der Sendung (tablesorter hält sie beim Sortieren und Filtern unter ihr)
function playRowHtml(r, span) {
    const p = r.play, P = calcms.playout;
    return `<tr class="play tablesorter-childRow${r.past ? ' past' : ''}" data-row="${r.idx}" data-play="1" title="${esc(T('label_playout'))}: ${esc(p.file ?? '')}">`
        + `<td colspan="${span}"><div class="play-row">`
        + `<div class="play-head"><span class="play-label">${esc(T('label_playout'))}</span><span class="play-file">${esc(p.file ?? '')}</span></div>`
        + P.rmsImg(p, 'play-rms', true)
        + `<div class="play-meta">${P.details(p, true)}</div>`
        + `</div></td></tr>`;
}

/* ------------------------------------------------------------ Einstellungen (Spalten, Filter, Sortierung) */

function visibleColumns() {
    const chosen = Array.isArray(LE.prefs.columns) ? LE.prefs.columns : null;
    const cols = COLUMNS.filter(c => chosen ? chosen.includes(c.key) : c.on);
    return cols.length ? cols : COLUMNS.filter(c => c.on);
}

let _saveTimer = null;
function savePrefs() {
    clearTimeout(_saveTimer);
    // kurz sammeln, dann speichern (Fehler zeigt postJson)
    // postAction schickt Projekt und Studio mit (ohne sie lehnt user-settings.cgi ab)
    _saveTimer = setTimeout(() => postAction('user-settings.cgi', 'set_pref',
        { name: 'event_list', value: JSON.stringify(LE.prefs) }), 400);
}

function chooseColumns() {
    const current = visibleColumns().map(c => c.key);
    const ui = showFormDialog({
        title: esc(T('label_columns')),
        width: 'min(28rem, 94vw)',
        content: `<p class="hint">${esc(T('hint_columns'))}</p>`
            + COLUMNS.map(c => formCheck('col_' + c.key, T(c.label), current.includes(c.key))).join(''),
        buttons: { [T('button_save')]: () => ui.submit(), [T('button_cancel')]: closeDialog },
    }, form => {
        const keys = COLUMNS.map(c => c.key).filter(k => form.elements['col_' + k]?.checked);
        if (!keys.length) return showError(T('error_no_columns'));
        LE.prefs.columns = keys;
        savePrefs();
        closeDialog();
        renderTable();
    });
}

function initFilters() {
    // Filter früherer Versionen (nur geplante / nur ohne Playout) gibt es nicht mehr
    delete LE.prefs.only_planned;
    delete LE.prefs.only_no_playout;
    for (const f of FILTERS) {
        const box = document.getElementById(f.id);
        if (!box) continue;
        box.checked = shown(f.pref);
        box.addEventListener('change', () => { LE.prefs[f.pref] = box.checked; savePrefs(); applyFilters(); });
    }
    document.getElementById('choose-columns')?.addEventListener('click', chooseColumns);
}

/* ------------------------------------------------------------ Tabelle */

function setCount(id, n) {
    const el = document.getElementById(id);
    if (el) el.textContent = n;
}

// Zeilen ein-/ausblenden (Filter der Seitenleiste und Suche), ohne die Tabelle neu aufzubauen:
// Sortierung und Spaltenfilter (tablesorter) bleiben so erhalten
function applyFilters() {
    const el = document.getElementById('event_list');
    const q = LE.query;
    const match = r => !q || r.text.includes(q);
    const visible = r => match(r) && shown('show_' + r.group);

    const found = LE.rows.filter(match);
    setCount('count-upcoming', found.filter(r => r.group === 'upcoming').length);
    setCount('count-past',     found.filter(r => r.group === 'past').length);
    setCount('count-planned',  found.filter(r => r.group === 'planned').length);
    setCount('count-playout',  found.filter(r => r.play).length);

    if (!el) return;
    const showPlay = shown('show_playout');
    let any = false;
    el.querySelectorAll('tbody tr').forEach(tr => {
        if (tr.classList.contains('empty')) return;
        const r = LE.rows[tr.dataset.row];
        const show = !!r && visible(r) && (!tr.dataset.play || showPlay);
        tr.classList.toggle('le-hidden', !show);
        if (show && !tr.dataset.play) any = true;
    });
    const none = el.querySelector('tr.none');
    if (none) none.hidden = any || !LE.rows.length;
}

// Spaltenfilter (Filterzeile) je Spalte merken, damit ein Neuaufbau (Spalten, Neuladen) sie nicht verwirft
function rememberColumnFilters(table, columns) {
    if (!table?.config || !$.tablesorter?.getFilters) return;
    const values = $.tablesorter.getFilters(table) || [];
    columns.forEach((c, i) => { if (values[i]) LE.colFilters[c.key] = values[i]; else delete LE.colFilters[c.key]; });
}

function renderTable() {
    const el = document.getElementById('event_list');
    if (!el) return;
    const old = el.querySelector('table');
    if (old) rememberColumnFilters(old, LE.columns ?? []);
    const columns = LE.columns = visibleColumns();

    // nächste Sendung: erste kommende angelegte Sendung
    const next = LE.rows.filter(r => !r.past && !r.planned).sort((x, y) => x.start.localeCompare(y.start))[0];
    LE.rows.forEach(r => { r.next = r === next; });

    // vorsortiert absteigend nach Datum (gilt auch, wenn die Datumsspalte ausgeblendet ist); tablesorter sortiert danach um
    const rows = [...LE.rows].sort((x, y) => y.start.localeCompare(x.start));
    const span = columns.length;

    let html = `<table class="list events"><thead><tr>`
        + columns.map(c => `<th class="${c.key}">${esc(T(c.label))}</th>`).join('') + `</tr></thead>`;
    if (!rows.length) {
        html += `<tbody><tr class="empty"><td colspan="${span}">${esc(T('label_no_events'))}</td></tr></tbody>`;
    } else {
        html += `<tbody>${rows.map(r => rowHtml(r, columns)).join('')}</tbody>`
            // alle Zeilen ausgeblendet (Filter/Suche): Hinweis, den tablesorter nicht sortiert
            + `<tbody class="tablesorter-infoOnly"><tr class="empty none" hidden><td colspan="${span}">${esc(T('label_no_events'))}</td></tr></tbody>`;
    }
    el.innerHTML = html + `</table>`;
    applyFilters();
    // ein Fehler in tablesorter (z. B. Plugin passt nicht zur jQuery-Version) darf Filter und Zahlen nicht verhindern
    if (rows.length) try { sortable(el.querySelector('table'), columns); } catch (err) { console.error('tablesorter', err); }
    setColors();
    // nächste Sendung in den sichtbaren Bereich holen (nur beim ersten Aufbau)
    if (!LE.scrolled) { el.querySelector('tr.next:not(.le-hidden)')?.scrollIntoView({ block: 'center' }); LE.scrolled = true; }
}

// jQuery tablesorter (js/jquery.tablesorter.min.js über header-head.html, mit Widget "filter"); die Sortierung
// bleibt beim Neuaufbau (Spalten, Neuladen) erhalten und wird mit den Einstellungen gespeichert
function sortable(table, columns) {
    if (!table || !window.jQuery?.fn?.tablesorter) return;
    addSortValueParser();   // js/default.js
    const headers = {};
    columns.forEach((c, i) => {
        headers[i] = { sorter: c.sort ? 'data-sort' : c.sorter ?? 'text', sortInitialOrder: c.key === 'date' ? 'desc' : 'asc' };
    });
    const s = LE.prefs.sort ?? DEFAULT_SORT;
    const idx = columns.findIndex(c => c.key === s.key);
    const hasFilter = !!$.tablesorter?.filter;
    // gemerkte Spaltenfilter erst setzen, wenn tablesorter die Filterzeile eingerichtet hat (vorher ohne Wirkung)
    const filters = columns.map(c => LE.colFilters[c.key] ?? '');
    if (hasFilter && filters.some(Boolean)) $(table).one('filterInit', () => $.tablesorter.setFilters(table, filters, true));
    $(table)
        .tablesorter({
            headers,
            // ohne sichtbare Sortierspalte bleibt die Vorsortierung (absteigend nach Datum)
            sortList: idx >= 0 ? [[idx, s.dir === 'asc' ? 0 : 1]] : [],
            usNumberFormat: false,
            emptyTo: 'bottom',
            sortLocaleCompare: true,
            cssChildRow: 'tablesorter-childRow',
            widgets: hasFilter ? ['filter'] : [],
            widgetOptions: {
                filter_childRows: false,        // Playout-Zeilen folgen ihrer Sendung
                filter_ignoreCase: true,
                filter_searchDelay: 200,
                filter_hideFilters: false,
                filter_defaultFilter: {},
            },
        })
        .on('sortEnd', function () {
            const l = this.config.sortList[0];
            if (!l || !columns[l[0]]) return;
            const sort = { key: columns[l[0]].key, dir: l[1] ? 'desc' : 'asc' };
            const old = LE.prefs.sort ?? DEFAULT_SORT;
            if (sort.key === old.key && sort.dir === old.dir) return;
            LE.prefs.sort = sort;
            savePrefs();
        })
        .on('filterEnd', function () { rememberColumnFilters(this, columns); });
}

// Parameter der Seite: Serie oder Suche (im Browser-URL)
function listParams() {
    const g = n => getUrlParameter(n);
    const o = { project_id: g('project_id'), studio_id: g('studio_id') };
    if (g('search')) o.search = g('search'); else if (g('series_id')) o.series_id = g('series_id');
    for (const k in o) if (o[k] == null) delete o[k];
    return o;
}

// Browser-Tab: Suchergebnis zeigt den Suchtext, sonst steht dort die Sendereihe (Template)
function updateListTitle() {
    const main = document.getElementById('content');
    if (!main) return;
    LE.tabTitle ??= main.dataset.tabTitle ?? '';
    const search = getUrlParameter('search');
    setTabTitle(search ? `${T('tab_search')}: ${search}` : LE.tabTitle);
}

async function loadList() {
    updateListTitle();
    const token = ++LE.token, el = document.getElementById('event_list');
    if (el) el.classList.add('loading');
    const p = listParams();
    const data = (p.search || p.series_id) ? await getJson('list-events.cgi', p) : null;
    if (token !== LE.token) return;            // neuere Anfrage läuft schon
    if (el) el.classList.remove('loading');
    LE.items = data?.items ?? [];
    const now = formatDate(new Date()) + ' ' + new Date().toTimeString().slice(0, 8);
    LE.rows = LE.items.map((e, i) => Object.assign(rowData(e, now), { idx: i }));
    renderTable();
}

function update_url(url) {
    url ??= window.location.href;
    history.pushState(null, null, url);
    appendHistory(url, 'replace');
}

function initSearch() {
    const search = document.querySelector('#search');
    if (!search) return;
    // tippen: sofort in den geladenen Zeilen filtern
    search.onInput = q => { LE.query = q.trim().toLowerCase(); applyFilters(); };
    // Enter: serverseitige Suche über alle Sendungen, ohne Seitenwechsel
    search.onSearch = q => {
        q = q.trim();
        if (!q) return;
        const u = new URL(window.location.href);
        u.search = new URLSearchParams({ action: 'search', project_id: getUrlParameter('project_id'), studio_id: getUrlParameter('studio_id'), search: q }).toString();
        update_url(u.toString());
        LE.query = '';
        loadList();
    };
    // Suche löschen: zurück zur Serie (falls die Seite ursprünglich eine Serie zeigte)
    search.onClear = () => {
        LE.query = '';
        if (getUrlParameter('search') && LE.base) { update_url(LE.base); loadList(); } else applyFilters();
    };
}

// Playout-Zeile anklicken: Details wie im Kalender (Löschen mit Recht, danach neu laden)
function initPlayout() {
    document.getElementById('event_list')?.addEventListener('click', e => {
        const tr = e.target.closest('tr.play[data-row]');
        const r = tr && LE.rows[tr.dataset.row];
        if (r?.play) calcms.playout.dialog(r.play, loadList);
    });
}

window.calcms.reload_list = loadList;       // z.B. nach dem Zuordnen einer Sendung zu einer Serie (reloadCalendarView)

window.calcms.init_list_events = async function(el) {
    await loadLocalization('calendar,series');
    await Context.permissions();
    try { LE.prefs = JSON.parse(document.getElementById('content')?.dataset.prefs || '{}') || {}; } catch { LE.prefs = {}; }
    LE.base = getUrlParameter('search') ? null : window.location.href;
    update_url();
    initSearch();
    initFilters();
    setup_actions();
    initPlayout();
    await loadList();
};
})();
