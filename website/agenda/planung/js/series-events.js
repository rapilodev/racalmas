if (window.namespace_series_events_js) throw "stop"; window.namespace_series_events_js = true;
"use strict";

// aktuelle Sendungen einer Sendereihe (list-events.cgi?template=series-events)

// Zeilen sind Links (data-href, default.js: Klick, Mittelklick, Strg+Klick, Enter)
function initEventRows() {
    const table = document.querySelector('#series-events table.events');
    // Sortieren per tablesorter (wie die anderen Tabellen); Datum nach data-text (ISO) statt Anzeige
    if (table) $(table).tablesorter({
        sortLocaleCompare: true,
        textExtraction: node => node.dataset.text ?? node.textContent,
    });
    // nächste Sendung in den sichtbaren Bereich holen
    table?.querySelector('tr.next')?.scrollIntoView({ block: 'center' });
}

// init function
window.calcms ??= {};
window.calcms.init_series_events = async function(el) {
    await loadLocalization('series');
    initEventRows();
    formatDates(document.getElementById('content'));
};
