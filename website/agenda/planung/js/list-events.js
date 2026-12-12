if (window.namespace_list_events_js) throw "stop"; window.namespace_list_events_js = true;
"use strict";

window.calcms ??= {};
(() => {

/*
 * Sendungen einer Sendereihe (oder Suchergebnis): list-events.cgi?json=1 liefert Sendungen und geplante Termine
 * (aus den Sendeplänen, noch ohne Sendung); die Tabelle baut dieses Skript.
 *
 * - Abschnitte: kommende Sendungen (aufsteigend, die nächste hervorgehoben), danach vergangene (neueste zuerst)
 * - Spalten wählbar; Spalten und Filter gelten für den Nutzer in jedem Browser; die Spalte "Tag im Jahr"
 *   zeigt auch der Kalender (Tabelle) im Spaltenkopf
 *   (data-prefs der Seite, gespeichert über user-settings.cgi action=set_pref name=event_list)
 * - Filter: vergangene zeigen, nur geplante (noch anzulegen), nur ohne Playout (vorproduziert, kommend)
 * - Zeilen tragen dieselben ids/Klassen wie im Kalender, damit setup_actions() (calendar-tools.js) unverändert greift:
 *   Sendung anklicken = bearbeiten, geplanten Termin anklicken = Sendung anlegen, Rechtsklick = Ausnahme im Sendeplan
 */

const LE = { items: [], rows: [], query: '', token: 0, base: null, prefs: {} };
const T = (k, ...a) => calText(k, ...a);
const esc = escapeHtml;

// Spalten: key, Überschrift (po-Schlüssel), Standard sichtbar, Zelle
const COLUMNS = [
    { key: 'day_of_year', label: 'label_day_of_year', on: false, cell: r => r.a.doy },
    { key: 'date',        label: 'label_date',        on: true,  cell: r => esc(r.a.date ? DTF.date(r.a.date) : '') },
    { key: 'time',        label: 'label_time',        on: true,  cell: r => `${r.a.time}–${r.b.time}` },
    { key: 'series',      label: 'label_series',      on: true,  cell: r => esc(r.e.series_name) },
    { key: 'title',       label: 'label_title',       on: true,  cell: r => esc(r.title) },
    { key: 'episode',     label: 'label_episode',     on: true,  cell: r => esc(r.e.episode) },
    { key: 'status',      label: 'label_status',      on: true,  cell: r => statusBadges(r) },
    { key: 'playout',     label: 'label_playout',     on: true,  cell: r => playoutBadge(r) },
];

// 0 -> a, 1 -> b ... 26 -> aa (wie markup::base26 im Backend, ab 1)
function base26(n) {
    let s = '';
    while (n > 0) { s = String.fromCharCode(97 + (--n % 26)) + s; n = Math.floor(n / 26); }
    return s;
}

const badge = (text, cls = '', title = '') =>
    `<span class="badge${cls ? ' ' + cls : ''}"${title ? ` title="${esc(title)}"` : ''}>${esc(text)}</span>`;

function statusBadges(r) {
    const e = r.e, flag = r.flag, out = [];
    if (r.next) out.push(badge(T('label_next_event'), 'badge-accent'));
    if (e.schedule) out.push(badge(T('label_planned'), 'badge-warn', T('hint_planned')));
    if (!e.schedule && (e.series_id ?? '-1') === '-1') out.push(badge(T('label_no_series'), 'badge-warn'));
    if (flag('draft')) out.push(badge(T('label_draft'), 'badge-warn'));
    if (flag('live')) out.push(badge(T('label_live')));
    if (flag('rerun')) out.push(badge(T('label_rerun') + (e.recurrence_count > 0 ? ` [${base26(+e.recurrence_count + 1)}]` : '')));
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
    return r.past ? '' : badge(T('label_playout_missing'), 'badge-danger');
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
    for (const k of ['rerun', 'archived', 'playout', 'published', 'live', 'disable_event_sync', 'draft']) if (flag(k)) cls.push(k);
    if (!flag('live')) cls.push('preproduced');
    if (!flag('playout')) cls.push('no_playout');
    if (!flag('rerun')) cls.push('no_rerun');
    if ((e.project_id != null && String(e.project_id) !== p) || (e.studio_id != null && String(e.studio_id) !== st)) cls.push('predecessor');
    if (past) cls.push('past');

    const id = ['event', e.project_id ?? -1, e.studio_id ?? -1, e.series_id ?? -1, e.event_id ?? -1].join('_');
    const title = [e.title, e.user_title].filter(Boolean).join(': ');
    const row = { e, a, b, flag, past, cls, id, title, start: e.start || '' };
    // für die Filter
    row.planned = !!e.schedule;
    // noch nichts für das Playout: weder geladen noch hochgeladen (vorproduziert, kommend)
    row.noPlayout = !e.schedule && !past && !flag('live') && !flag('playout') && !e.upload_status;
    // Suchtext: sichtbare Texte der Zeile
    row.text = [a.date, a.time, b.time, e.series_name, title, e.episode].join(' ').toLowerCase();
    return row;
}

function rowHtml(r, columns) {
    if (r.next) r.cls.push('next');
    return `<tr id="${esc(r.id)}" class="${r.cls.join(' ')}" start="${esc(r.start)}">`
        + columns.map(c => `<td class="${c.key}">${c.cell(r)}</td>`).join('') + `</tr>`;
}

/* ------------------------------------------------------------ Einstellungen (Spalten, Filter) */

function visibleColumns() {
    const chosen = Array.isArray(LE.prefs.columns) ? LE.prefs.columns : null;
    const cols = COLUMNS.filter(c => chosen ? chosen.includes(c.key) : c.on);
    return cols.length ? cols : COLUMNS.filter(c => c.on);
}

let _saveTimer = null;
function savePrefs() {
    clearTimeout(_saveTimer);
    // kurz sammeln, dann speichern (Fehler zeigt postJson)
    // postAction schickt json=1 sowie Projekt und Studio mit (ohne sie lehnt user-settings.cgi ab)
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
    const bind = (id, key, dflt) => {
        const box = document.getElementById(id);
        if (!box) return;
        box.checked = LE.prefs[key] ?? dflt;
        box.addEventListener('change', () => { LE.prefs[key] = box.checked; savePrefs(); renderTable(); });
    };
    bind('filter-past', 'show_past', true);
    bind('filter-planned', 'only_planned', false);
    bind('filter-no-playout', 'only_no_playout', false);
    document.getElementById('choose-columns')?.addEventListener('click', chooseColumns);
}

/* ------------------------------------------------------------ Tabelle */

function setCount(id, n) {
    const el = document.getElementById(id);
    if (el) { el.textContent = n; el.hidden = !n; }
}

function renderTable() {
    const el = document.getElementById('event_list');
    if (!el) return;
    const columns = visibleColumns();
    const q = LE.query;
    let rows = q ? LE.rows.filter(r => r.text.includes(q)) : LE.rows;

    // nächste Sendung: erste kommende angelegte Sendung (unabhängig von den Filtern)
    const coming = rows.filter(r => !r.past).sort((x, y) => x.start.localeCompare(y.start));
    LE.rows.forEach(r => { r.next = false; r.cls = r.cls.filter(c => c !== 'next'); });
    const next = coming.find(r => !r.planned);
    if (next) next.next = true;
    setCount('count-planned', coming.filter(r => r.planned).length);
    setCount('count-no-playout', coming.filter(r => r.noPlayout).length);
    if (LE.prefs.only_planned) rows = rows.filter(r => r.planned);
    if (LE.prefs.only_no_playout) rows = rows.filter(r => r.noPlayout);

    const upcoming = rows.filter(r => !r.past).sort((x, y) => x.start.localeCompare(y.start));
    const past = (LE.prefs.show_past ?? true) ? rows.filter(r => r.past).sort((x, y) => y.start.localeCompare(x.start)) : [];

    const span = columns.length;
    const group = (label, n) => `<tbody class="group"><tr class="group-row"><th colspan="${span}">${esc(label)} <span class="count">${n}</span></th></tr></tbody>`;
    const body = list => `<tbody>${list.map(r => rowHtml(r, columns)).join('')}</tbody>`;

    let html = `<table class="list events"><thead><tr>`
        + columns.map(c => `<th class="${c.key}">${esc(T(c.label))}</th>`).join('') + `</tr></thead>`;
    if (!upcoming.length && !past.length) {
        html += `<tbody><tr class="empty"><td colspan="${span}">${esc(T('label_no_events'))}</td></tr></tbody>`;
    } else {
        html += group(T('label_upcoming_events'), upcoming.length) + body(upcoming);
        if (past.length) html += group(T('label_past_events'), past.length) + body(past);
    }
    el.innerHTML = html + `</table>`;
    setColors();
    // nächste Sendung in den sichtbaren Bereich holen (nur beim ersten Aufbau)
    if (!LE.scrolled) { el.querySelector('tr.next')?.scrollIntoView({ block: 'center' }); LE.scrolled = true; }
}

// Parameter der Seite: Serie oder Suche (im Browser-URL)
function listParams() {
    const g = n => getUrlParameter(n);
    const o = { json: 1, project_id: g('project_id'), studio_id: g('studio_id') };
    if (g('search')) o.search = g('search'); else if (g('series_id')) o.series_id = g('series_id');
    for (const k in o) if (o[k] == null) delete o[k];
    return o;
}

async function loadList() {
    const token = ++LE.token, el = document.getElementById('event_list');
    if (el) el.classList.add('loading');
    const p = listParams();
    const data = (p.search || p.series_id) ? await getJson('list-events.cgi', p) : null;
    if (token !== LE.token) return;            // neuere Anfrage läuft schon
    if (el) el.classList.remove('loading');
    LE.items = data?.items ?? [];
    const now = formatDate(new Date()) + ' ' + new Date().toTimeString().slice(0, 8);
    LE.rows = LE.items.map(e => rowData(e, now));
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
    search.onInput = q => { LE.query = q.trim().toLowerCase(); renderTable(); };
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
        if (getUrlParameter('search') && LE.base) { update_url(LE.base); loadList(); } else renderTable();
    };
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
    await loadList();
};
})();
