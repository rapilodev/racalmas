if (window.namespace_edit_series_js) throw "stop"; window.namespace_edit_series_js = true;
"use strict";

// Sendereihe anzeigen/bearbeiten (series.cgi?action=show_series)
// Reiter: Vorlage, Sendepläne, Sendungen, Mitglieder

function loadSeries(projectId, studioId, seriesId) {
    showSeries(projectId, studioId, seriesId);
}

/* ------------------------------------------------------------ Vorlage */

// ungespeicherte Änderungen (Vorlage, Sendepläne): page-leave-handler.js warnt beim Verlassen
function setDirty(key, dirty) {
    setUnsaved(key, dirty);
    if (key === 'template') document.getElementById('save_series')?.classList.toggle('dirty', dirty);
}

async function saveSeries(selector, action) {
    const form = document.querySelector(selector);
    if (!form) return;
    if (!form.reportValidity()) return;
    let params = formToParams(form);
    params.append("action", action);
    let json = await postJson("series.cgi", params);
    if (!json) return;
    if (json.status != 'series saved') return showError(tr('label_error'));
    setDirty('template', false);
    showInfo(tr('label_saved'));
    // Titel und Seitenleiste zeigen den alten Namen: nur neu laden, wenn er sich geändert hat
    const name = form.elements.series_name?.value, title = form.elements.title?.value;
    if (form.dataset.name !== name || form.dataset.title !== title) {
        form.dataset.name = name; form.dataset.title = title;
        const head = [name === '_single_' ? tr('single_events') : name, title].filter(Boolean).join(' - ');
        if (head) { document.title = head; if (typeof set_breadcrumb === 'function') set_breadcrumb(head); }
    }
}

function initTemplateForm() {
    const form = document.getElementById('edit_series');
    if (!form) return;
    form.dataset.name = form.elements.series_name?.value ?? '';
    form.dataset.title = form.elements.title?.value ?? '';

    const excerpt = form.elements.excerpt;
    const counter = document.getElementById('excerpt_length');
    const count = () => { if (excerpt && counter) counter.textContent = excerpt.value.length; };
    excerpt?.addEventListener('input', count);
    count();

    const mark = () => setDirty('template', true);
    form.addEventListener('input', mark);
    form.addEventListener('change', mark);
    // Bildauswahl setzt das versteckte Feld ohne Event
    form.querySelector('button.select-image')?.addEventListener('click', () => {
        const input = form.elements.image, before = input?.value;
        const check = setInterval(() => {
            if (!document.getElementById('image-manager') || input?.value !== before) {
                if (input?.value !== before) mark();
                clearInterval(check);
            }
        }, 500);
    });
    form.addEventListener('submit', e => { e.preventDefault(); saveSeries('form#edit_series', 'save_series'); });
}

/* ------------------------------------------------------------ Sendepläne */
// Formularlogik: js/schedule-form.js (gemeinsam mit den Arbeitszeiten)
const SCHEDULE_OPTIONS = {
    endpoint: 'series.cgi',
    onDirty: setDirty,
    // Termine werden neu berechnet: Seite mit Reiter Sendepläne neu laden
    reload: form => showSeries(form.elements.project_id.value, form.elements.studio_id.value,
                               form.elements.series_id.value, '#tabs-schedule'),
};

/* ------------------------------------------------------------ Sendungen */

// Zeilen sind Links (data-href, default.js: Klick, Mittelklick, Strg+Klick, Enter)
function initEventRows() {
    const table = document.querySelector('#tabs-events table.events');
    // Sortieren per tablesorter (wie die anderen Tabellen); Datum nach data-text (ISO) statt Anzeige
    if (table) $(table).tablesorter({
        sortLocaleCompare: true,
        textExtraction: node => node.dataset.text ?? node.textContent,
    });
    // nächste Sendung in den sichtbaren Bereich holen
    table?.querySelector('tr.next')?.scrollIntoView({ block: 'center' });
}

// Mitglieder der Sendereihe: Dialog mit Zuordnungsliste (forms.js), gleiches Verfahren wie Rollen und Studios.
// Zugewiesene sind vorausgewählt; ohne Recht zum Hinzufügen/Entfernen sind die betroffenen Einträge gesperrt.
async function editSeriesMembers(btn) {
    const ids = { project_id: btn.dataset.project_id, studio_id: btn.dataset.studio_id, series_id: btn.dataset.series_id };
    const data = await getJson('series.cgi', { action: 'list_members', ...ids });
    if (!data) return;
    const members = data.users.filter(u => u.member).map(u => u.id);
    const items = data.users.map(u => ({
        id: u.id,
        label: u.full_name || u.name,
        note: [u.full_name ? u.name : '', u.in_studio ? '' : tr('label_member_no_rights')].filter(Boolean).join(' · '),
        locked: u.member ? !data.can.remove : !data.can.add,
        title: tr(u.member ? 'hint_member_remove_locked' : 'hint_member_add_locked'),
    }));
    const ui = showFormDialog({
        title: escapeHtml(tr('button_edit_member')), width: 'min(38rem, 94vw)',
        content: checkListHtml(items, members, { name: 'user', hint: tr('hint_members'), empty: tr('label_no_members') }),
        buttons: { [tr('button_save')]: () => ui.submit(), [tr('button_cancel')]: closeDialog },
    }, async form => {
        const wanted = checkListValue(form, 'user');
        closeDialog();
        if (sameIds(wanted, members)) return;
        if (!await postJson('series.cgi', { action: 'set_members', ...ids, user_ids: wanted.join(',') })) return;
        showInfo(tr('label_saved'));
        showSeries(ids.project_id, ids.studio_id, ids.series_id, '#tabs-members');
    });
}

function commitDeleteSeries(project_id, studio_id, series_id, name) {
    commitAction(
        tr('ask_delete_series', name || series_id) + ' ' + tr('hint_delete_series'),
        async function() {
            closeDialog();
            let json = await postJson("series.cgi", {
                action: "delete_series",
                project_id: project_id,
                studio_id: studio_id,
                series_id: series_id,
            });
            if (!json) return;
            showInfo(tr(json.result === 'unassigned' ? 'label_series_unassigned' : 'label_series_deleted'));
            // die geloeschte Reihe gibt es hier nicht mehr: zur Liste
            loadUrl("series.cgi?" + new URLSearchParams({ action: "list_series", project_id, studio_id }).toString());
        }
    );
}

async function rebuildEpisodes(project_id, studio_id, series_id) {
    var json = await postJson('series.cgi?' + new URLSearchParams({
        project_id: project_id,
        studio_id: studio_id,
        series_id: series_id,
        action: 'set_rebuild_episodes',
    }).toString());
    if (!json) return;
    showInfo(tr('label_episodes_rebuilt', json.updates ?? 0));
}

async function previewRebuildEpisodes(project_id, studio_id, series_id) {
    let json = await getJson('series.cgi?' + new URLSearchParams({
        project_id: project_id,
        studio_id: studio_id,
        series_id: series_id,
        action: 'preview_rebuild_episodes',
    }).toString());
    if (!json) return;

    const doc = document.createElement("div");
    doc.classList.add("class", "card");
    doc.classList.add("class", "scrollable");
    doc.setAttribute("id", "rebuild");

    var loc = getLocalization();
    const closeButton = document.createElement("button");
    closeButton.setAttribute("class", "right")
    closeButton.textContent = loc["button_close"];
    closeButton.addEventListener("click", () => {
        $("#rebuild").remove();
        $("#tabs").show();
    });
    doc.append(closeButton)

    if(json.result.total==0){
        doc.append(loc["no_action_needed"])
        showInfo(loc["no_action_needed"]);
    }

    //#if (json.result.changes > 0 && json.result.conflicts > 0) {
        const button = document.createElement("button");
        button.textContent = loc["button_commit"];
        button.addEventListener("click", async () => {
            await rebuildEpisodes(project_id, studio_id, series_id);
            $("#rebuild").remove();
            $("#tabs").show();
        });
        doc.append(button);
    //}
    const table = document.createElement("table");
    const thead = document.createElement("thead");
    const tr = document.createElement("tr");
    for (let col of json.cols) {
        const td = document.createElement("td");
        td.textContent = col;
        tr.appendChild(td)
    }
    thead.appendChild(tr)
    table.appendChild(thead)
    doc.appendChild(table)

    const tbody = document.createElement("tbody");
    table.appendChild(tbody)
    for (let row of json.rows) {
        if (row.recurrence=="0") row.recurrence = "-";
        if (!row.recurrence_start) row.recurrence_start = '-';
        const tr = document.createElement("tr");
        tr.classList.add(row.class)
        for (let col of json.cols) {
            const td = document.createElement("td");
            td.textContent = row[col];
            if (col === 'start' || col === 'recurrence_start') formatDateElement(td, 'datetime');
            tr.appendChild(td)
        }
        tbody.appendChild(tr)
    }
    $(table).tablesorter({
        widgets: ["filter"],
        usNumberFormat: false
    });

    $("#rebuild").remove();
    $("#tabs").hide();
    $("#tabs").after($(doc));
}

// init function
window.calcms ??= {};
window.calcms.init_edit_series = async function($el) {
    await loadLocalization();

    document.getElementById('edit_members')?.addEventListener('click', e => editSeriesMembers(e.currentTarget));

    showDateTimePicker('input.datetimepicker.start');
    showDatePicker('input.datetimepicker.end');

    initTemplateForm();
    document.querySelectorAll('form.schedule-form').forEach(f => initScheduleForm(f, SCHEDULE_OPTIONS));
    initEventRows();
    formatDates(document.getElementById('content'));

    // Hilfetexte als Tooltip: Felder der Sendereihe und ihrer Sendepläne
    const seriesForm = document.getElementById('edit_series');
    if (seriesForm) applyHelpTexts('calcms_series', seriesForm);
    const schedules = document.getElementById('schedules');
    if (schedules) applyHelpTexts('calcms_series_schedule', schedules);

    if (document.querySelector('table#schedule_table tbody tr')) {
        $('table#schedule_table').tablesorter({ widgets: ["filter"], usNumberFormat: false });
    }

    registerImageHandler();

    // Strg+S speichert die Vorlage
    document.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && document.getElementById('save_series')) {
            e.preventDefault();
            saveSeries('form#edit_series', 'save_series');
        }
    });
};


