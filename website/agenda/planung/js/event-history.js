if (window.namespace_event_history_js) throw "stop"; window.namespace_event_history_js = true;
"use strict";

// Änderungen einer Sendung (event-history.cgi): Tabelle mit tablesorter und Spaltenfiltern, zwei Fassungen vergleichen

function initHistoryTable(table) {
    // Zeile anklicken kreuzt sie an (nicht beim Markieren von Text)
    table.tBodies[0].addEventListener('click', e => {
        if (e.target.closest('input, a, button') || String(getSelection())) return;
        const box = e.target.closest('tr')?.querySelector('input[type=checkbox]');
        if (box) box.checked = !box.checked;
    });
    if (!window.jQuery?.fn?.tablesorter) return;
    addSortValueParser();   // js/default.js: Datum nach data-sort (ISO), gefiltert wird der angezeigte Text
    jQuery(table).tablesorter({
        headers: {
            0: { sorter: false, filter: false },
            1: { sorter: 'data-sort', sortInitialOrder: 'desc' },
            4: { sorter: 'data-sort' },
        },
        sortList: [[1, 1]],
        usNumberFormat: false,
        sortLocaleCompare: true,
        widgets: jQuery.tablesorter?.filter ? ['filter'] : [],
        widgetOptions: { filter_ignoreCase: true, filter_searchDelay: 200, filter_hideFilters: false },
    });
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

// init function
window.calcms ??= {};
window.calcms.init_event_history = async function(el) {
    await loadLocalization();
    formatDates(document.getElementById('content'));       // vor tablesorter: gefiltert wird der angezeigte Text
    const table = document.getElementById('event_history');
    if (table) initHistoryTable(table);
    document.getElementById('show_diff')?.addEventListener('click', showHistoryDiff);
};
