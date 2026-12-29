if (window.namespace_create_events_js) throw "stop"; window.namespace_create_events_js = true;
"use strict";

// Geplante Sendungen anlegen: offene Termine aus den Sendeplänen laden, auswählen, anlegen;
// Tabelle mit tablesorter und Spaltenfiltern (ausgeblendete Zeilen werden nicht angelegt)
const CE = { events: [], from: '', last: '', unchecked: new Set(), seen: new Set() };

const ceStore = prefStore('calcms');
function ceState() { return ceStore.json('create-events'); }
function ceSave(patch) { ceStore.json('create-events', { ...ceState(), ...patch }); }

const ceName = e => e.has_single_events ? tr('label_single_event') : e.series_name;

// Zeitraum für den Server: Wochen (duration, Tage) oder "bis Datum" (till, letzter Tag)
function rangeParams() {
    const duration = document.getElementById('duration').value;
    const till = document.getElementById('till').value;
    return duration === 'date' && till ? { till } : { duration: duration === 'date' ? 28 : duration };
}

async function loadDates() {
    const doc = await getJson('create-events.cgi', {
        action: 'get_events',
        project_id: getProjectId(),
        studio_id: getStudioId(),
        ...rangeParams(),
    });
    if (!doc) return;
    CE.events = doc.events || [];
    // Termine mit Überschneidung sind anfangs nicht ausgewählt; danach gilt die Wahl des Nutzers
    CE.events.forEach(e => {
        if (e.conflicts && !CE.seen.has(e.key)) CE.unchecked.add(e.key);
        CE.seen.add(e.key);
    });
    CE.from = doc.from; CE.last = doc.last;
    renderSeriesFilter();
    render();
}

function renderSeriesFilter() {
    const select = document.getElementById('series_filter');
    const current = select.value || select.dataset.initial || '';
    const counts = new Map();
    CE.events.forEach(e => {
        const c = counts.get(e.series_id) || { name: ceName(e), title: e.title, n: 0 };
        c.n++; counts.set(e.series_id, c);
    });
    const options = [...counts.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name, undefined, { sensitivity: 'base' }));
    select.innerHTML = `<option value="">${escapeHtml(tr('label_all_series'))} (${CE.events.length})</option>`
        + options.map(([id, c]) => `<option value="${escapeHtml(id)}">${escapeHtml(c.name)}${c.title ? ' - ' + escapeHtml(c.title) : ''} (${c.n})</option>`).join('');
    select.value = counts.has(String(current)) || counts.has(Number(current)) ? String(current) : '';
    delete select.dataset.initial;
}

function visibleEvents() {
    const series = document.getElementById('series_filter').value;
    return CE.events.filter(e => !series || String(e.series_id) === series);
}

// "überschneidet sich mit Klangräume, 20:00–21:00" unter dem Namen der Sendereihe
function conflictHtml(e) {
    if (!e.conflicts) return '';
    const names = e.conflicts.map(c => `${ceName(c)}, ${DTF.time(c.start)}–${DTF.time(c.end)}`).join('; ');
    return `<div><span class="badge badge-danger">${escapeHtml(tr('label_conflict_with', names))}</span></div>`;
}

function render() {
    const tbody = document.querySelector('#events tbody');
    const events = visibleEvents();
    tbody.innerHTML = events.map(e => `<tr data-key="${escapeHtml(e.key)}"${e.conflicts ? ' class="conflict"' : ''}>
            <td class="check"><input type="checkbox" aria-label="${escapeHtml(`${ceName(e)}, ${DTF.date(e.start)} ${DTF.time(e.start)}`)}"${CE.unchecked.has(e.key) ? '' : ' checked'}></td>
            <td class="date" data-sort="${escapeHtml(e.start)}">${escapeHtml(DTF.date(e.start))}</td>
            <td class="time">${escapeHtml(DTF.time(e.start))}–${escapeHtml(DTF.time(e.end))}</td>
            <td class="series">${escapeHtml(ceName(e))}${e.title ? ` <span class="title">${escapeHtml(e.title)}</span>` : ''}${conflictHtml(e)}</td>
        </tr>`).join('');
    document.getElementById('events').hidden = !events.length;
    document.getElementById('empty').hidden = !!events.length;
    sortable();
    afterTableChange();
}

// tablesorter mit Spaltenfiltern: einmal einrichten, danach nur neu einlesen (Sortierung und Filter bleiben)
function sortable() {
    const table = document.getElementById('events');
    if (!window.jQuery?.fn?.tablesorter) return;
    if (table.classList.contains('tablesorter')) { jQuery(table).trigger('update', [true]); return; }
    if (!table.tBodies[0].rows.length) return;
    addSortValueParser();   // js/default.js: Datum nach data-sort (ISO), gefiltert wird der angezeigte Text
    jQuery(table)
        .tablesorter({
            headers: { 0: { sorter: false, filter: false }, 1: { sorter: 'data-sort' } },
            sortList: [[1, 0]],
            usNumberFormat: false,
            sortLocaleCompare: true,
            widgets: jQuery.tablesorter?.filter ? ['filter'] : [],
            widgetOptions: { filter_ignoreCase: true, filter_searchDelay: 200, filter_hideFilters: false },
        })
        .on('sortEnd filterEnd', afterTableChange);
}

// Zeilen, die der Spaltenfilter nicht ausblendet; nur diese werden ausgewählt und angelegt
function shownRows() {
    return [...document.querySelectorAll('#events tbody tr')].filter(row => !row.classList.contains('filtered'));
}

// nach Neuaufbau, Sortierung oder Filter: Trennlinie je Tag in der angezeigten Reihenfolge, Zahlen, Knopf
function afterTableChange() {
    let lastDay = '';
    shownRows().forEach(row => {
        const day = row.querySelector('td.date')?.dataset.sort?.slice(0, 10) ?? '';
        row.classList.toggle('day-start', day !== lastDay);
        lastDay = day;
    });
    const rows = shownRows();
    const plain = rows.filter(row => !row.classList.contains('conflict'));
    document.getElementById('check_all').checked = plain.length > 0 && plain.every(row => row.querySelector('input').checked);
    const conflicts = rows.length - plain.length, hint = document.getElementById('conflict_hint');
    hint.hidden = !conflicts;
    hint.textContent = conflicts ? tr('hint_conflicts', conflicts) : '';
    document.getElementById('stats').textContent =
        tr('label_stats', rows.length, DTF.date(CE.from), DTF.date(CE.last));
    updateButton();
}

function selectedKeys() {
    return shownRows()
        .filter(row => row.querySelector('input').checked)
        .map(row => row.dataset.key);
}

function updateButton() {
    const n = selectedKeys().length;
    const button = document.getElementById('create_events');
    button.disabled = !n;
    button.querySelector('.label').textContent = tr('button_create_n', n);
    document.querySelectorAll('#events tbody tr').forEach(row => {
        const checked = row.querySelector('input').checked;
        row.classList.toggle('unchecked', !checked);
        if (checked) CE.unchecked.delete(row.dataset.key); else CE.unchecked.add(row.dataset.key);
    });
}

async function createEvents() {
    const keys = selectedKeys();
    if (!keys.length) return;
    const conflicts = CE.events.filter(e => e.conflicts && keys.includes(e.key)).length;
    commitAction(tr('ask_create', keys.length) + (conflicts ? ' ' + tr('ask_create_conflicts', conflicts) : ''), async () => {
        closeDialog();
        const button = document.getElementById('create_events');
        button.disabled = true;
        const json = await postJson('create-events.cgi', {
            action: 'create_events',
            project_id: getProjectId(),
            studio_id: getStudioId(),
            ...rangeParams(),
            dates: keys.join(','),
        });
        if (!json) { updateButton(); return; }
        showFailed(json.failed || []);
        if (json.failed?.length) showWarn(tr('label_created_failed', json.created, json.failed.length));
        else showInfo(tr('label_created', json.created));
        await loadDates();
    });
}

function showFailed(failed) {
    const box = document.getElementById('failed');
    box.hidden = !failed.length;
    box.querySelector('tbody').innerHTML = failed.map(f => `<tr>
        <td class="date">${escapeHtml(DTF.datetime(f.start))}</td>
        <td>${escapeHtml(f.series_name || tr('label_single_event'))}</td>
        <td class="error">${escapeHtml(f.error)}</td></tr>`).join('');
}

// init function
window.calcms ??= {};
window.calcms.init_create_events = async function($el) {
    const el = $el?.jquery ? $el.get(0) : $el;
    await loadLocalization();

    // Zeitraum: Aufruf (data-till / data-duration) vor gespeicherter Wahl; "bis Datum" zeigt das Datumsfeld
    const duration = document.getElementById('duration');
    const till = document.getElementById('till');
    const tillField = document.getElementById('till_field');
    const state = ceState();
    const wanted = el.dataset.till ? 'date'
        : el.dataset.duration && el.dataset.duration !== '28' ? el.dataset.duration : (state.duration || el.dataset.duration);
    // gespeicherte Wahl, die es nicht mehr gibt: 4 Wochen
    duration.value = [...duration.options].some(o => o.value === String(wanted)) ? String(wanted) : '28';
    const today = new Date();
    till.value = el.dataset.till || state.till || formatDate(addDays(today, 28));
    tillField.hidden = duration.value !== 'date';
    showDatePicker(till, {
        config: { minDate: formatDate(today), maxDate: formatDate(addDays(today, 366)) },
        onChange: () => { ceSave({ till: till.value }); loadDates(); },
    });
    duration.addEventListener('change', () => {
        tillField.hidden = duration.value !== 'date';
        ceSave({ duration: duration.value });
        loadDates();
    });

    const filter = document.getElementById('series_filter');
    if (el.dataset.seriesId) filter.dataset.initial = el.dataset.seriesId;
    filter.addEventListener('change', render);

    // alle angezeigten Zeilen (nicht die vom Spaltenfilter ausgeblendeten); Überschneidungen nur einzeln auswählen
    // Am Dokument: Tablesorter baut die Kopfzeile neu auf, ein Listener an der Checkbox ginge verloren
    document.addEventListener('change', e => {
        if (e.target.id !== 'check_all') return;
        shownRows().forEach(row => {
            if (!e.target.checked || !row.classList.contains('conflict')) row.querySelector('input').checked = e.target.checked;
        });
        updateButton();
    });
    document.querySelector('#events tbody').addEventListener('click', e => {
        const row = e.target.closest('tr');
        if (!row) return;
        if (e.target.tagName !== 'INPUT') { const i = row.querySelector('input'); i.checked = !i.checked; }
        updateButton();
    });
    document.getElementById('create_events').addEventListener('click', createEvents);

    await loadDates();
};
