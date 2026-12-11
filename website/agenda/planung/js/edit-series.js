if (window.namespace_edit_series_js) throw "stop"; window.namespace_edit_series_js = true;
"use strict";

// Sendereihe anzeigen/bearbeiten (series.cgi?action=show_series)
// Reiter: Vorlage, Sendepläne, Sendungen, Mitglieder

function loadSeries(projectId, studioId, seriesId) {
    showSeries(projectId, studioId, seriesId);
}

function showSeries(project_id, studio_id, series_id, tab = '') {
    loadUrl("series.cgi?" + new URLSearchParams({
        action: "show_series",
        project_id: project_id,
        studio_id: studio_id,
        series_id: series_id,
    }).toString() + (tab || ''));
}

/* ------------------------------------------------------------ Vorlage */

// ungespeicherte Änderungen: Vorlage und Sendepläne
const SeriesDirty = new Set();

function setDirty(key, dirty) {
    if (dirty) SeriesDirty.add(key); else SeriesDirty.delete(key);
    document.getElementById('save_series')?.classList.toggle('dirty', SeriesDirty.has('template'));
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

// welche Felder je Art des Sendeplans
const SCHEDULE_FIELDS = {
    single:        [],
    days:          ['frequency', 'end'],
    week_of_month: ['end', 'schedule_weekday', 'week_of_month', 'schedule_month', 'nextDay'],
};
const SCHEDULE_OPTIONAL = ['frequency', 'end', 'schedule_weekday', 'week_of_month', 'schedule_month', 'nextDay'];

function updateScheduleFields(form) {
    const forms = form ? [form] : document.querySelectorAll('form.schedule-form');
    forms.forEach(f => {
        const type = f.elements.period_type.value;
        const visible = SCHEDULE_FIELDS[type] || [];
        SCHEDULE_OPTIONAL.forEach(cls => {
            const cell = f.querySelector(`.cell.${cls}`);
            if (cell) cell.hidden = !visible.includes(cls);
        });
        f.classList.toggle('is-exclude', f.elements.exclude.checked);
        updateScheduleSummary(f);
    });
}

const selectedText = select => select?.selectedOptions?.[0]?.textContent.trim() ?? '';

// Auswahl mit "frei wählen": das Zahlenfeld trägt den Wert, die Auswahl ist nur Hilfe
function initFreeSelect(select) {
    const input = select.parentElement.querySelector('input.free-value');
    if (!input) return;
    const has = v => [...select.options].some(o => o.value === v && v !== '');
    const sync = () => {
        if (select.value === '') {
            input.hidden = false;
        } else {
            input.value = select.value;
            input.hidden = true;
        }
    };
    if (has(input.value)) select.value = input.value;
    else if (input.value !== '') select.value = '';
    else input.value = select.value;
    sync();
    select.addEventListener('change', () => {
        sync();
        if (select.value === '') input.focus();
        input.dispatchEvent(new Event('change', { bubbles: true }));
    });
}

// Klartext des Sendeplans, z. B. "2. Dienstag · jeden Monat · ab Di, 05.01.2027 20:00 · bis … · 1 Stunde"
function freeText(f, name, unitKey) {
    const select = f.elements[name]?.parentElement.querySelector('select.free-select');
    const value = f.elements[name]?.value;
    if (select && select.value !== '') return selectedText(select);
    return value ? `${value} ${tr(unitKey)}` : '';
}

function updateScheduleSummary(f) {
    const box = f.querySelector('.schedule-summary');
    if (!box) return;
    const v = name => f.elements[name]?.value ?? '';
    const type = v('period_type');
    const start = v('start'), end = v('end');
    const parts = [];
    if (type === 'single') {
        if (start) parts.push(DTF.datetime(start));
    } else if (type === 'days') {
        const freq = freeText(f, 'frequency', 'days');
        if (freq) parts.push(freq);
        if (start) parts.push(tr('label_starting', DTF.datetime(start)));
    } else if (type === 'week_of_month') {
        parts.push(`${selectedText(f.elements.week_of_month)} ${selectedText(f.elements.weekday)}`);
        parts.push(selectedText(f.elements.month));
        if (start) parts.push(tr('label_starting', DTF.datetime(start)));
        if (f.elements.nextDay?.checked) parts.push(tr('nextDay'));
    }
    if (type !== 'single') parts.push(end ? tr('label_until', DTF.date(end)) : tr('label_no_end'));
    const duration = freeText(f, 'duration', 'minutes');
    if (duration) parts.push(duration);

    box.innerHTML = (f.elements.exclude.checked ? `<span class="chip chip-warn">${escapeHtml(tr('exception'))}</span> ` : '')
        + escapeHtml(parts.filter(Boolean).join(' · ') || tr('label_new_schedule'));
}

function scheduleIds(form) {
    return {
        project_id: form.elements.project_id.value,
        studio_id: form.elements.studio_id.value,
        series_id: form.elements.series_id.value,
    };
}

async function saveSchedule(form) {
    form = form.jquery ? form.get(0) : form;
    if (!form.elements.start.value) return showError(tr('label_missing_start'));
    const formData = new FormData(form);
    formData.append("action", "save_schedule");
    let json = await postJson("series.cgi", formData);
    if (!json) return;
    setDirty('schedule_' + (form.dataset.scheduleId || 'new'), false);
    showInfo(tr('label_schedule_saved'));
    // Termine werden neu berechnet: Seite mit Reiter Sendepläne neu laden
    const ids = scheduleIds(form);
    showSeries(ids.project_id, ids.studio_id, ids.series_id, '#tabs-schedule');
}

async function deleteSchedule(form) {
    form = form.jquery ? form.get(0) : form;
    commitAction(tr('button_delete_schedule'),
        async function() {
            closeDialog();
            const formData = new FormData(form);
            formData.append("action", "delete_schedule");
            let json = await postJson("series.cgi", formData);
            if (!json) return;
            showInfo(tr('label_schedule_deleted'));
            const ids = scheduleIds(form);
            showSeries(ids.project_id, ids.studio_id, ids.series_id, '#tabs-schedule');
        });
}

function initScheduleForm(f) {
    f.querySelectorAll('select[data-value]').forEach(select => {
        const value = select.dataset.value;
        if (value !== '' && [...select.options].some(o => o.value === value)) select.value = value;
    });
    f.querySelectorAll('select.free-select').forEach(initFreeSelect);

    const key = 'schedule_' + (f.dataset.scheduleId || 'new');
    const saveButton = f.querySelector('button.save-schedule');
    const addLabel = f.querySelector('button.add-schedule .label');
    const changed = () => {
        updateScheduleFields(f);
        if (saveButton) { saveButton.disabled = false; setDirty(key, true); }
        if (addLabel) addLabel.textContent = tr(f.elements.exclude.checked ? 'label_remove_schedule' : 'button_add_schedule');
    };
    f.addEventListener('input', changed);
    f.addEventListener('change', changed);
    f.addEventListener('submit', e => { e.preventDefault(); saveSchedule(f); });
    f.querySelector('button.delete-schedule')?.addEventListener('click', () => deleteSchedule(f));
    updateScheduleFields(f);
}

/* ------------------------------------------------------------ Sendungen */

function initEventRows() {
    const table = document.querySelector('#tabs-events table.events');
    if (!table) return;
    const open = row => {
        const p = new URLSearchParams(location.search);
        edit_event(row.dataset.eventId, p.get('series_id'), p.get('studio_id') || getStudioId(),
                   p.get('project_id') || getProjectId(), 'hide_series');
    };
    table.addEventListener('click', e => {
        const row = e.target.closest('tr.clickable');
        if (row) open(row);
    });
    table.addEventListener('keydown', e => {
        const row = e.target.closest('tr.clickable');
        if (row && e.key === 'Enter') open(row);
    });
    // nächste Sendung in den sichtbaren Bereich holen
    table.querySelector('tr.next')?.scrollIntoView({ block: 'center' });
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
        title: escapeHtml(tr('button_edit_member')), width: 'min(30rem, 94vw)',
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

function listEvents(project_id, studio_id, series_id) {
    loadUrl('list-events.cgi?' + new URLSearchParams({
        project_id: project_id,
        studio_id: studio_id,
        series_id: series_id,
    }).toString());
}

function showNewEvent(project_id, studio_id, series_id) {
    loadUrl('broadcast.cgi?' + new URLSearchParams({
        project_id: project_id,
        studio_id: studio_id,
        series_id: series_id,
        action: 'show_new_event',
    }).toString());
}


function showHistory(project_id, studio_id, series_id) {
    loadUrl('event-history.cgi?' + new URLSearchParams({
        project_id: project_id,
        studio_id: studio_id,
        series_id: series_id,
        action: 'show_new_event',
    }).toString());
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
    document.querySelectorAll('form.schedule-form').forEach(initScheduleForm);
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
    // Warnung beim Verlassen mit ungespeicherten Änderungen
    window.addEventListener('beforeunload', e => {
        if (!SeriesDirty.size) return;
        e.preventDefault();
        e.returnValue = '';
    });
};
