if (window.namespace_series_schedule_js) throw "stop"; window.namespace_series_schedule_js = true;
"use strict";

// Planung einer Sendereihe (series-schedule.cgi): Sendepläne und Plantermine.
// Formularlogik: js/schedule-form.js; Sortierung, Filter, "Sendepläne verlängern": js/schedule-tools.js;
// Termintabelle: js/schedule-dates.js

var SERIES_SCHEDULE_OPTIONS = {
    endpoint: 'series-schedule.cgi',
    onDirty: setUnsaved,      // Warnung beim Verlassen: page-leave-handler.js
    selectToEdit: true,       // Speichern/Löschen erst am ausgewählten Plan
    // Plantermine werden neu berechnet: Seite ohne Vorbelegung neu laden
    reload: form => showSeriesSchedule(form.elements.project_id.value, form.elements.studio_id.value,
                                       form.elements.series_id.value),
};

function initSeriesScheduleForm(form) {
    showDateTimePicker(form.querySelector('input.datetimepicker.start'));
    showDatePicker(form.querySelector('input.datetimepicker.end'));
    initScheduleForm(form, SERIES_SCHEDULE_OPTIONS);
    form.querySelector('button.edit-takeover')?.addEventListener('click', () => editTakeover(form));
}

/* Übernahme (lib/calcms/takeovers.pm): Quelle eines Sendeplans. Jeder Termin übernimmt die letzte
   Erstsendung der Quelle (Text, Audio; kein Playout-Status). Quelle kann auch diese Sendereihe sein
   (zeitversetzte Wiederholung). Im Formular nur ein Knopf; alle Angaben im Dialog. */
function setTakeoverSource(form, source) {
    const el = form.elements;
    el.source_project_id.value = source?.project_id ?? '';
    el.source_studio_id.value  = source?.studio_id ?? '';
    el.source_series_id.value  = source?.series_id ?? '';
    el.source_max_days.value   = source ? (source.max_days || 14) : '';
    form.querySelector('.takeover-source').textContent = source ? `: ${source.label}` : '';
    form.querySelector('button.edit-takeover').classList.toggle('active', !!source);
    form.dispatchEvent(new Event('change', { bubbles: true }));
}

async function editTakeover(form) {
    const el = form.elements;
    const isSet = !!el.source_series_id.value;
    const days = () => Number(document.querySelector('#dialog #takeover-max-days').value) || 14;
    const optionText = (id, value) => [...(document.querySelector(`#dialog #${id}`)?.options ?? [])]
        .find(o => o.value === String(value))?.textContent.trim() ?? '';
    const apply = () => {
        const project_id = document.querySelector('#dialog #selectSeries #projectId')?.value;
        const studio_id  = document.querySelector('#dialog #selectSeries #studioId')?.value;
        const series_id  = document.querySelector('#dialog #takeoverSeriesId').value;
        if (!(series_id > 0)) return showError(tr('label_no_series_selected'));
        const label = [optionText('selectProjectStudio', `${project_id}_${studio_id}`), optionText('selectSeriesId', series_id)]
            .filter(Boolean).join(' / ');
        const max_days = days();
        closeDialog();
        setTakeoverSource(form, { project_id, studio_id, series_id, label, max_days });
    };
    const here = () => {
        const max_days = days();
        closeDialog();
        const title = document.getElementById('content')?.title ?? '';
        setTakeoverSource(form, { project_id: el.project_id.value, studio_id: el.studio_id.value, series_id: el.series_id.value,
            max_days, label: tr('button_this_series') + (title ? ` (${title.replace(/^[^:]*:\s*/, '')})` : '') });
    };
    const buttons = { [tr('button_apply_takeover')]: apply, [tr('button_this_series')]: here };
    if (isSet) buttons[tr('button_clear_source')] = () => { closeDialog(); setTakeoverSource(form, null); };
    buttons[tr('button_cancel')] = closeDialog;
    const dlg = showDialog({
        title: escapeHtml(tr('title_choose_source')),
        width: 'min(48rem, 94vw)',
        content: `<div class="takeover-dialog editor">
            <p class="hint">${escapeHtml(tr('label_takeover_hint'))}</p>
            <div id="takeover-source"></div>
            <input type="hidden" id="takeoverSeriesId" value="${escapeHtml(el.source_series_id.value || '-1')}">
            <div><label for="takeover-max-days">${escapeHtml(tr('label_takeover_max_days'))}</label>
              <input id="takeover-max-days" type="number" min="1" max="365" value="${escapeHtml(el.source_max_days.value || '14')}"
                title="${escapeHtml(tr('hint_takeover_max_days'))}"></div>
        </div>`,
        buttons,
    });
    dlg.find('#buttons button').first().addClass('primary');
    await loadHtmlFragment({
        url: 'select-series.cgi?' + new URLSearchParams({
            project_id: getProjectId(), studio_id: getStudioId(),
            pid: el.source_project_id.value || getProjectId(),
            sid: el.source_studio_id.value || getStudioId(),
            series_id: el.source_series_id.value || '',
            result_elem_id: 'takeoverSeriesId', select_project_studio: 1, select_series: 1,
        }).toString(),
        target: '#dialog #takeover-source',
    });
    $('#dialog #selectSeries').removeClass('panel editor');
}

// Dialog "Übernahmen abgleichen": Vorschau je Termin, Auswahl, beliebig oft wiederholbar
var TAKEOVER_ACTIONS = ['create', 'update', 'audio'];
async function syncTakeovers() {
    const ids = () => ({ project_id: getProjectId(), studio_id: getStudioId(), series_id: getUrlParameter('series_id') });
    const days = [7, 14, 28, 56];
    const dlg = showDialog({
        title: escapeHtml(tr('button_sync_takeovers')),
        width: 'min(60rem, 96vw)',
        content: `<p class="hint">${escapeHtml(tr('label_takeover_hint'))}</p>
            <div class="takeover-options">
              <label>${escapeHtml(tr('label_takeover_days'))}
                <select id="takeover-days">${days.map(d => `<option value="${d}"${d === 14 ? ' selected' : ''}>${escapeHtml(tr('label_takeover_next_days', d))}</option>`).join('')}</select>
              </label>
              <label><input type="checkbox" id="takeover-force"> ${escapeHtml(tr('label_takeover_force'))}</label>
            </div>
            <div id="takeover-plan"></div>`,
        buttons: {
            [tr('button_apply_takeovers')]: () => apply(),
            [tr('button_close')]: closeDialog,
        },
    });
    const applyButton = dlg.find('#buttons button').get(0);
    applyButton.classList.add('primary');
    const q = sel => document.querySelector('#dialog ' + sel);

    const actionOf = (item, force) => force && item.source && ['locked', 'ok', 'manual', 'audio'].includes(item.action) ? 'update' : item.action;
    let items = [];
    const render = () => {
        const force = q('#takeover-force').checked;
        const rows = items.map(item => {
            const action = actionOf(item, force);
            const can = TAKEOVER_ACTIONS.includes(action);
            const src = item.source ? `${DTF.datetime(item.source.start)} · ${escapeHtml(item.source.title ?? '')}` : '–';
            return `<tr class="takeover-${action}">
                <td><input type="checkbox" value="${escapeHtml(item.key)}"${can ? ' checked' : ' disabled'}></td>
                <td>${DTF.datetime(item.start)}</td>
                <td>${src}</td>
                <td>${escapeHtml(tr('label_takeover_action_' + action))}${item.audio && can ? ` <span class="badge">${escapeHtml(tr('label_takeover_audio'))}</span>` : ''}</td>
            </tr>`;
        }).join('');
        q('#takeover-plan').innerHTML = items.length ? `<table class="list">
            <thead><tr><th></th><th>${escapeHtml(tr('label_takeover_date'))}</th><th>${escapeHtml(tr('label_takeover_source_event'))}</th><th>${escapeHtml(tr('label_takeover_action'))}</th></tr></thead>
            <tbody>${rows}</tbody></table>` : `<p class="empty">${escapeHtml(tr('label_takeover_empty'))}</p>`;
        applyButton.disabled = !items.some(i => TAKEOVER_ACTIONS.includes(actionOf(i, force)));
    };
    const load = async () => {
        const json = await postJson('series-schedule.cgi', { action: 'plan_takeovers', ...ids(), next_days: q('#takeover-days').value });
        if (!json) return;
        items = json.items ?? [];
        render();
        if (json.missing_permissions?.length) {
            q('#takeover-plan').insertAdjacentHTML('afterbegin',
                `<p class="hint-warn">${escapeHtml(tr('label_takeover_missing_permissions', json.missing_permissions.join(', ')))}</p>`);
            applyButton.disabled = true;
        }
    };
    const apply = async () => {
        const keys = [...document.querySelectorAll('#dialog #takeover-plan input:checked')].map(c => c.value);
        if (!keys.length) return;
        const json = await postJson('series-schedule.cgi', { action: 'apply_takeovers', ...ids(),
            next_days: q('#takeover-days').value, keys: keys.join(','), force: q('#takeover-force').checked ? 1 : 0 });
        if (!json) return;
        showInfo(tr('label_takeover_result', json.created, json.updated, json.audio));
        if (json.failed?.length) showWarn(tr('label_takeover_failed', json.failed.map(f => `${DTF.datetime(f.start)}: ${f.error}`).join('; ')));
        await load();
    };
    q('#takeover-days').addEventListener('change', load);
    q('#takeover-force').addEventListener('change', render);
    await load();
}

// Dialog "Sendeplan hinzufügen" mit dem Formular aus <template id="new-schedule-template">
function addSeriesSchedule() {
    const template = document.getElementById('new-schedule-template');
    if (!template) return;
    const label = tr('label_add_schedule');
    const dlg = showDialog({
        title: escapeHtml(label),
        width: 'min(1100px, 96vw)',
        content: template.innerHTML,
        buttons: {
            [label]: () => form.requestSubmit(),
            // abgebrochen: der neue Plan gilt nicht mehr als ungespeichert
            [tr('button_cancel')]: () => { setUnsaved('schedule_new', false); closeDialog(); },
        },
    });
    const form = dlg.find('form.schedule-form').get(0);
    dlg.find('#buttons button').get(0)?.classList.add('primary');
    initSeriesScheduleForm(form);
    applyHelpTexts('calcms_series_schedule', form);
    form.elements.start.focus();
}

// Plantermine laden (JSON) und Tabelle füllen, erst beim Öffnen des Reiters; data-end: Filter Zukünftige/Vergangene (js/schedule-tools.js)
async function showSeriesDates() {
    await loadScheduleDates(document.getElementById('schedule_table'), {
        endpoint: 'series-schedule.cgi',
        params: { series_id: getUrlParameter('series_id') },
        columns: [
            { field: 'start', fmt: 'datetime' },
            { field: 'end', fmt: 'datetime' },
        ],
        row: d => ({ 'data-end': d.end, class: d.exclude ? 'exclude' : null }),
        count: '#count-series-dates',
        sorter: { widgets: ['filter'], usNumberFormat: false },
    });
    applyScheduleFilter();
}

// init function
window.calcms ??= {};
window.calcms.init_series_schedule = async function(el) {
    await loadLocalization('series,extend-schedules');   // Texte der Sendereihen (series.po)

    document.querySelectorAll('#schedules form.schedule-form').forEach(initSeriesScheduleForm);
    const schedules = document.getElementById('schedules');
    if (schedules) applyHelpTexts('calcms_series_schedule', schedules);   // Hilfetexte als Tooltip
    initScheduleTools(document.getElementById('schedules'));
    document.getElementById('add-schedule')?.addEventListener('click', addSeriesSchedule);
    document.getElementById('sync-takeovers')?.addEventListener('click', syncTakeovers);

    applyScheduleFilter();   // Filter Zukünftige/Vergangene der Pläne; Plantermine nach dem Laden
    whenTabActive('tabs-dates', showSeriesDates);

    // aus Kalender oder Sendung: Dialog gleich vorausgefüllt öffnen
    if (document.getElementById('content')?.dataset.openAdd) addSeriesSchedule();
};
