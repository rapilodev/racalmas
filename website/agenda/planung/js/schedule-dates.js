if (window.namespace_schedule_dates_js) throw "stop"; window.namespace_schedule_dates_js = true;
"use strict";

/* Termintabellen der Planseiten (Dienstplan work-time.cgi, Sendereihe series-schedule.cgi, Studiozeiten
   studio-timeslots.cgi): Termine per GET action=get_dates als JSON laden ({ dates: [...] }) und den <tbody>
   der Tabelle aus dem Template füllen. Kopfzeile und Text "keine Termine" stehen im Template:
     <p class="empty dates-empty" hidden>…</p>
     <table id="schedule_table" class="list" hidden><thead>…</thead><tbody></tbody></table>
   data:    schon geladene Antwort ({ dates: [...] }) statt endpoint
   columns: je Spalte { field, fmt } (fmt: datetime | date | time, sonst Text) oder { html: d => '…', cls }
   row:     d => { Attribut: Wert } für <tr> (z. B. data-end für den Filter in js/schedule-tools.js);
            null/undefined/false lassen das Attribut weg
   count:   Elemente (oder Selektor), die die Anzahl der Termine zeigen
   Gibt die Termine zurück, bei Fehlern null (Meldung zeigt getJson). */

function _scheduleDateCell(d, col) {
    if (col.html) return `<td${col.cls ? ` class="${col.cls}"` : ''}>${col.html(d)}</td>`;
    const cls = col.fmt ? ` class="fmt-${col.fmt}"` : '';
    return `<td${cls}>${escapeHtml(d[col.field])}</td>`;
}

function _scheduleDateRow(d, columns, row) {
    const attrs = Object.entries(row ? row(d) : {})
        .filter(([, v]) => v !== null && v !== undefined && v !== false)
        .map(([k, v]) => ` ${k}="${escapeHtml(v)}"`).join('');
    return `<tr${attrs}>${columns.map(col => _scheduleDateCell(d, col)).join('')}</tr>`;
}

async function loadScheduleDates(table, { endpoint, params = {}, data, columns, row, count, sorter = { widgets: ['filter'] } }) {
    if (!table) return null;
    const json = data ?? await getJson(endpoint, { action: 'get_dates', ...contextIds(), ...params });
    if (!json) return null;
    const dates = json.dates ?? [];

    table.tBodies[0].innerHTML = dates.map(d => _scheduleDateRow(d, columns, row)).join('');
    formatDates(table.tBodies[0]);
    table.hidden = !dates.length;
    const empty = table.parentElement?.querySelector(':scope > .dates-empty');
    if (empty) empty.hidden = !!dates.length;

    const counters = typeof count === 'string' ? document.querySelectorAll(count) : (count ? [count].flat() : []);
    counters.forEach(el => { if (el) el.textContent = dates.length; });

    // tablesorter: einmal einrichten, danach nur neu einlesen (z. B. anderes Jahr)
    if (window.jQuery && sorter) {
        if (table.classList.contains('tablesorter')) jQuery(table).trigger('update');
        else if (dates.length) jQuery(table).tablesorter(sorter);
    }
    return dates;
}
