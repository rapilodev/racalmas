if (window.namespace_list_events_js) throw "stop"; window.namespace_list_events_js = true;
"use strict";

window.calcms ??= {};
(() => {

/*
 * Liste der Sendungen einer Serie (oder Suchergebnis).
 * Die Daten kommen als JSON von list-events.cgi?json=1, die Tabelle wird komplett im Browser aufgebaut.
 * Zeilen tragen dieselben ids/Klassen wie im Kalender, damit setup_actions() (calendar-tools.js) unverändert greift.
 */

const LE = { items: [], rows: [], query: '', token: 0, base: null };
const T = k => calText(k);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (name, title) => `<sprite-icon name="${name}"${title ? ` title="${esc(title)}"` : ''}></sprite-icon>`;

// "2025-03-04 18:00:00" oder "2025-03-04T18:00" -> { date, time, doy, key }
function parseStamp(s) {
    const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/.exec(s || '');
    if (!m) return { date: '', time: '', doy: '', iso: s || '' };
    const [, y, mo, d, h, mi] = m;
    const doy = Math.round((Date.UTC(+y, +mo - 1, +d) - Date.UTC(+y, 0, 0)) / 864e5);
    return { date: `${y}-${mo}-${d}`, time: `${h}:${mi}`, doy, iso: `${y}-${mo}-${d}T${h}:${mi}` };
}

// 0 -> a, 1 -> b ... 26 -> aa (wie markup::base26 im Backend, ab 1)
function base26(n) {
    let s = '';
    while (n > 0) { s = String.fromCharCode(97 + (--n % 26)) + s; n = Math.floor(n / 26); }
    return s;
}

function rowHtml(e) {
    const p = String(getUrlParameter('project_id') ?? ''), st = String(getUrlParameter('studio_id') ?? '');
    const a = parseStamp(e.start), b = parseStamp(e.end);
    const flag = k => String(e[k] ?? '') === '1';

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

    const id = ['event', e.project_id ?? -1, e.studio_id ?? -1, e.series_id ?? -1, e.event_id ?? -1].join('_');
    const title = [e.title, e.user_title].filter(Boolean).join(': ');
    let rerun = flag('rerun') ? icon('replay', T('label_rerun')) : '-';
    if (e.recurrence_count > 0) rerun += ` [${base26(+e.recurrence_count + 1)}]`;
    let playout = '-';
    if (e.upload_status) playout = icon(e.upload_status === 'uploaded' ? 'prepared' : 'processing');
    if (flag('playout')) playout = icon('play');
    const playoutTitle = e.file ? `${T('label_playout')}: ${e.file}` : (e.upload_status || T('label_playout'));

    const html = `<tr id="${esc(id)}" class="${cls.join(' ')}" start="${esc(e.start)}">`
        + `<td class="day_of_year">${a.doy}</td>`
        + `<td class="start_date">${esc(a.iso ? DTF.datetime(a.iso) : '')}</td>`
        + `<td class="start_time">${a.time} - ${b.time}</td>`
        + `<td class="series_name">${esc(e.series_name)}</td>`
        + `<td class="title">${esc(title)}</td>`
        + `<td class="episode">${esc(e.episode)}</td>`
        + `<td class="rerun">${rerun}</td>`
        + `<td class="ddraft">${flag('draft') ? icon('draft', T('label_draft')) : '-'}</td>`
        + `<td class="live">${flag('live') ? icon('mic', T('label_live')) : '-'}</td>`
        + `<td class="playout" title="${esc(playoutTitle)}">${playout}</td>`
        + `<td class="archived">${flag('archived') ? icon('archive', T('label_archived')) : '-'}</td></tr>`;
    // Suchtext: sichtbare Texte der Zeile
    const text = [a.date, a.time, b.time, e.series_name, title, e.episode].join(' ').toLowerCase();
    return { html, text, start: e.start || '' };
}

function renderTable() {
    const el = document.getElementById('event_list');
    if (!el) return;
    const q = LE.query;
    const rows = q ? LE.rows.filter(r => r.text.includes(q)) : LE.rows;
    el.innerHTML = `<table><thead><tr>`
        + `<th class="day_of_year">${esc(T('label_day_of_year'))}</th>`
        + `<th class="start_date">${esc(T('label_start'))}</th>`
        + `<th class="start_time">${esc(T('label_end'))}</th>`
        + `<th class="series_name">${esc(T('label_series'))}</th>`
        + `<th class="title">${esc(T('label_title'))}</th>`
        + `<th class="episode">${esc(T('label_episode'))}</th>`
        + `<th class="rerun">${icon('replay', T('label_rerun'))}</th>`
        + `<th class="ddraft">${icon('draft', T('label_draft'))}</th>`
        + `<th class="live">${icon('mic', T('label_live'))}</th>`
        + `<th class="playout" title="${esc(T('label_playout'))}">${icon('play')}</th>`
        + `<th class="archive">${icon('archive', T('label_archived'))}</th></tr></thead>`
        + `<tbody>${rows.map(r => r.html).join('') || `<tr class="empty"><td colspan="11">${esc(T('label_no_events'))}</td></tr>`}</tbody></table>`;
    setColors();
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
    // neueste zuerst (wie bisher)
    LE.rows = LE.items.map(rowHtml).sort((x, y) => (x.start < y.start) - (x.start > y.start));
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
    await calcms.loadCalendarLoc();
    await Context.permissions();
    LE.base = getUrlParameter('search') ? null : window.location.href;
    update_url();
    initSearch();
    setup_actions();
    $('#editSeries').attr('data-href',
        "series.cgi?" + new URLSearchParams({
            action: "show_series",
            project_id: getUrlParameter('project_id'),
            studio_id: getUrlParameter('studio_id'),
            series_id: getUrlParameter('series_id'),
        }).toString()
    );
    await loadList();
};
})();
