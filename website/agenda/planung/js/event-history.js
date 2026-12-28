if (window.namespace_event_history_js) throw "stop"; window.namespace_event_history_js = true;
"use strict";

// Änderungen einer Sendung (event-history.cgi): Tabelle mit tablesorter und Spaltenfiltern, zwei Fassungen vergleichen

function initHistoryTable(table) {
    // Zeile anklicken zeigt die Aenderung (data-href); die Spalte mit den Haken kreuzt nur an. Die erste Fassung hat keine
    // Vorgaengerin, dort kreuzt auch die Zeile an
    table.tBodies[0].addEventListener('click', e => {
        const row = e.target.closest('tr'), box = row?.querySelector('input[type=checkbox]');
        if (!box || (row.dataset.href && !e.target.closest('td.check'))) return;
        e.stopPropagation();
        if (!e.target.closest('input') && !String(getSelection())) box.checked = !box.checked;
    });
    sortableTable(table, [
        { key: 'check', sorter: false, filter: false },
        { key: 'modified_at', sorter: 'data-sort', order: 'desc' },
        { key: 'modified_by' },
        { key: 'event' },
        { key: 'start', sorter: 'data-sort' },
        { key: 'status' },
        { key: 'changed' },
    ], { state: { sort: { key: 'modified_at', dir: 'desc' } } });
}

// genau zwei angekreuzte Fassungen einer Sendung vergleichen; vom Spaltenfilter ausgeblendete zählen nicht
function showHistoryDiff() {
    const rows = [...document.querySelectorAll('#event_history tbody tr:not(.filtered)')]
        .filter(row => row.querySelector('input:checked'));
    if (rows.length !== 2) return showError(tr('error_select_two'));
    if (rows[0].dataset.eventId !== rows[1].dataset.eventId) return showError(tr('error_same_event'));
    const [v1, v2] = rows.map(row => row.querySelector('input').value);
    const params = { action: 'diff', project_id: getProjectId(), studio_id: getStudioId(),
        event_id: rows[0].dataset.eventId, v1, v2 };
    const series_id = getUrlParameter('series_id');
    if (series_id) params.series_id = series_id;
    loadUrl('event-history.cgi?' + new URLSearchParams(params));
}

/* ---- Vergleich: durch die Aenderungen blaettern (Knoepfe, Pfeiltasten, Liste der Fassungen), ohne die Seite neu zu laden */
let historyToken = 0;

function revealChange() {
    document.querySelector('#history-diff :is(del, ins):not(.diff-legend *)')?.scrollIntoView({ block: 'center' });
    document.querySelector('#history-versions [aria-current]')?.scrollIntoView({ block: 'nearest' });
}

async function showVersion(url) {
    const token = ++historyToken;
    const response = await fetch(url).catch(() => null);
    const doc = response?.ok ? new DOMParser().parseFromString(await response.text(), 'text/html') : null;
    if (token !== historyToken) return;                          // schon weitergeblaettert
    if (!doc?.getElementById('history-diff')) return location.assign(url);     // Fehlerseite oder Anmeldung
    const inList = !!document.activeElement?.closest?.('#history-versions');
    for (const id of ['history-diff', 'history-versions']) document.getElementById(id).replaceWith(doc.getElementById(id));
    for (const id of ['version-older', 'version-newer']) {
        const button = document.getElementById(id), next = doc.getElementById(id);
        for (const name of ['href', 'aria-disabled']) {
            if (next.hasAttribute(name)) button.setAttribute(name, next.getAttribute(name)); else button.removeAttribute(name);
        }
    }
    history.replaceState(history.state, '', url);
    formatDates(document.getElementById('history-diff'));
    formatDates(document.getElementById('history-versions'));
    revealChange();
    if (inList) document.querySelector('#history-versions [aria-current]')?.focus({ preventScroll: true });
}

function initVersionNavigation() {
    document.addEventListener('click', e => {
        const link = e.target.closest?.('a[data-version]');
        if (!link || e.button !== 0 || opensNewTab(e)) return;
        e.preventDefault();
        if (link.getAttribute('href')) showVersion(link.href);
    });
    revealChange();
}

// init function
window.calcms ??= {};
window.calcms.init_event_history = async function(el) {
    await loadLocalization();
    formatDates(document.getElementById('content'));       // vor tablesorter: gefiltert wird der angezeigte Text
    const table = document.getElementById('event_history');
    if (table) initHistoryTable(table);
    if (document.getElementById('history-diff')) {
        formatDates(document.getElementById('history-versions'));     // liegt in der rechten Leiste
        initVersionNavigation();
    }
    document.getElementById('show_diff')?.addEventListener('click', showHistoryDiff);
};
