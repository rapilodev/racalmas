if (window.namespace_list_series_js) throw "stop"; window.namespace_list_series_js = true;
"use strict";

// Sendereihen-Übersicht: Gruppen aktiv / ohne Sendungen / Archiv, Suche über alle Gruppen,
// Sortierung und aufgeklappte Gruppen werden je Browser gemerkt.
const seriesListStore = prefStore('calcms');
function seriesListState() { return seriesListStore.json('series.list'); }
function saveSeriesListState(patch) { seriesListStore.json('series.list', { ...seriesListState(), ...patch }); }

// Neue Sendereihe im Dialog (wie Projekte/Studios); danach direkt zur neuen Reihe.
// Optional als Übernahme einer anderen Sendereihe (series.cgi create_takeover_series): Vorlage wird kopiert,
// die Quelle gemerkt; Name und Titel kommen dann aus der Quelle, wenn sie leer bleiben.
function addSeries() {
    const button = document.getElementById('add-series');
    if (!button) return;
    const ui = showFormDialog({
        title: escapeHtml(tr('title_new_series')),
        width: 'min(48rem, 94vw)',
        content: formField('series_name', tr('label_name'), '', 'required maxlength="100"')
            + formField('title', tr('label_title'), '', 'maxlength="100"')
            + `<div class="takeover-option"><label><input type="checkbox" name="takeover" value="1"> ${escapeHtml(tr('label_create_as_takeover'))}</label></div>`
            + `<div id="series-source" hidden></div><input type="hidden" id="seriesSourceId" value="-1">`,
        buttons: { [tr('button_create')]: () => ui.submit(), [tr('button_cancel')]: closeDialog },
    }, async form => {
        const takeover = form.elements.takeover.checked;
        const source = {
            source_project_id: $('#dialog #selectSeries #projectId').val(),
            source_studio_id:  $('#dialog #selectSeries #studioId').val(),
            source_series_id:  $('#dialog #seriesSourceId').val(),
        };
        if (takeover && !(source.source_series_id > 0)) return showError(tr('label_no_series_selected'));
        const json = await postJson('series.cgi', new URLSearchParams({
            ...formValues(form, ['takeover']),
            ...(takeover ? source : {}),
            action: takeover ? 'create_takeover_series' : 'create_series',
            project_id: getProjectId(),
            studio_id: getStudioId(),
            image: button.dataset.image || '',
        }));
        // Fehler zeigt postJson selbst an; der Dialog bleibt dann offen
        if (!json) return;
        if (json.status != 'series created') return showError(tr('label_error'));
        closeDialog();
        showInfo(tr('label_series_created'));
        showSeries(json.entry.project_id, json.entry.studio_id, json.entry.series_id);
    });
    const form = ui.form, box = form.querySelector('#series-source');
    form.elements.takeover.addEventListener('change', async e => {
        const on = e.target.checked;
        box.hidden = !on;
        form.elements.series_name.required = !on;     // leer: Name der Quelle
        if (!on || box.childElementCount) return;
        await loadHtmlFragment({
            url: 'select-series.cgi?' + new URLSearchParams({
                project_id: getProjectId(), studio_id: getStudioId(),
                pid: getProjectId(), sid: getStudioId(),
                result_elem_id: 'seriesSourceId', select_project_studio: 1, select_series: 1,
            }).toString(),
            target: '#dialog #series-source',
        });
        $('#dialog #selectSeries').removeClass('panel');
    });
}

// Sortierung innerhalb jeder Gruppe; Einzelsendungen bleiben vorn
function sortSeries(by) {
    const cmp = {
        name: (a, b) => a.dataset.name.localeCompare(b.dataset.name, undefined, { sensitivity: 'base' }),
        // nächste Sendung: früheste zuerst, ohne Termin ans Ende
        next: (a, b) => (a.dataset.next || '9999').localeCompare(b.dataset.next || '9999'),
        // letzte Sendung: jüngste zuerst
        last: (a, b) => (b.dataset.last || '').localeCompare(a.dataset.last || ''),
    }[by] || (() => 0);
    document.querySelectorAll('#content .series-grid').forEach(grid => {
        const cards = [...grid.querySelectorAll('.series-card')];
        cards.sort((a, b) =>
            (b.classList.contains('single') - a.classList.contains('single'))
            || cmp(a, b)
            || a.dataset.name.localeCompare(b.dataset.name, undefined, { sensitivity: 'base' }));
        cards.forEach(card => grid.appendChild(card));
    });
}

// Suche über Name, Titel; bei Treffern werden zugeklappte Gruppen geöffnet
function filterSeries(query) {
    query = (query || '').trim().toLowerCase();
    let total = 0;
    document.querySelectorAll('#content .series-group').forEach(group => {
        let hits = 0;
        group.querySelectorAll('.series-card').forEach(card => {
            const match = !query || card.textContent.toLowerCase().includes(query);
            card.hidden = !match;
            if (match) hits++;
        });
        total += hits;
        group.hidden = query && !hits;
        const count = group.querySelector('.count');
        if (count) count.textContent = query ? `${hits} / ${group.querySelectorAll('.series-card').length}` : group.querySelectorAll('.series-card').length;
        if (group.tagName === 'DETAILS') {
            const open = query ? hits > 0 : !!seriesListState().open?.[group.dataset.group];
            // programmatisches Öffnen nicht als Nutzerwahl speichern (toggle kommt asynchron)
            if (group.open !== open) { group.dataset.auto = '1'; group.open = open; }
        }
    });
    document.querySelectorAll('#content .series-group > .empty').forEach(p => p.hidden = !!query);
    document.getElementById('no-results').hidden = !query || total > 0;
}

// init function
window.calcms ??= {};
window.calcms.init_list_series = async function($el) {
    // initComponents übergibt ein jQuery-Objekt
    const el = $el?.jquery ? $el.get(0) : $el;
    await loadLocalization('extend-schedules');
    const state = seriesListState();
    initScheduleTools(null);   // Seitenleiste: "Sendepläne verlängern"
    document.getElementById('add-series')?.addEventListener('click', addSeries);

    // Initialen für Karten ohne (oder mit kaputtem) Bild
    el.querySelectorAll('.series-card').forEach(card => {
        const fallback = card.querySelector('.thumb-fallback');
        fallback.textContent = initials(card.dataset.name);
        card.querySelector('.thumb img')?.addEventListener('error', function () {
            this.hidden = true;
            fallback.hidden = false;
        });
    });
    formatDates(el);

    // Gruppen: Zustand merken (nur ohne Suche)
    el.querySelectorAll('details.series-group').forEach(group => {
        const open = !!state.open?.[group.dataset.group];
        if (group.open !== open) { group.dataset.auto = '1'; group.open = open; }
        group.addEventListener('toggle', () => {
            if (group.dataset.auto) { delete group.dataset.auto; return; }
            saveSeriesListState({ open: { ...seriesListState().open, [group.dataset.group]: group.open } });
        });
    });

    const sort = document.getElementById('sort-series');
    sort.value = ['name', 'next', 'last'].includes(state.sort) ? state.sort : 'name';
    sortSeries(sort.value);
    sort.addEventListener('change', () => {
        sortSeries(sort.value);
        saveSeriesListState({ sort: sort.value });
    });

    const search = document.getElementById('search');
    search.onInput = filterSeries;

    // "/" springt in die Suche
    document.addEventListener('keydown', e => {
        if (e.key !== '/' || e.target.closest?.('input, textarea, select, search-input, [contenteditable]')) return;
        e.preventDefault();
        search.shadowRoot?.querySelector('input')?.focus();
    });
};
