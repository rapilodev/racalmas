if (window.namespace_series_schedule_js) throw "stop"; window.namespace_series_schedule_js = true;
"use strict";

// Planung einer Sendereihe (series-schedule.cgi): Sendepläne und Plantermine.
// Formularlogik: js/schedule-form.js; Sortierung, Filter, "Sendepläne verlängern": js/schedule-tools.js;
// Termintabelle: js/schedule-dates.js

var SERIES_SCHEDULE_OPTIONS = {
    endpoint: 'series-schedule.cgi',
    onDirty: setUnsaved,      // Warnung beim Verlassen: page-leave-handler.js
    selectToEdit: true,       // Speichern/Löschen erst am ausgewählten Plan
    confirm: confirmOutside,  // Termine außerhalb der Studiozeiten: Rückfrage
    // Plantermine werden neu berechnet: Seite ohne Vorbelegung neu laden
    reload: form => showSeriesSchedule(form.elements.project_id.value, form.elements.studio_id.value,
                                       form.elements.series_id.value),
};

function initSeriesScheduleForm(form) {
    showDateTimePicker(form.querySelector('input.datetimepicker.start'));
    showDatePicker(form.querySelector('input.datetimepicker.end'));
    initScheduleForm(form, SERIES_SCHEDULE_OPTIONS);
    form.querySelector('button.edit-takeover')?.addEventListener('click', () => editTakeover(form));
    // Termine des Plans mit den Angaben im Formular, auch vor dem Speichern
    form.addEventListener('input', () => queueSchedulePreview(form));
    form.addEventListener('change', () => queueSchedulePreview(form));
}

/* Termine der Sendepläne (series_dates::overview): je Termin Plan, Status und Sendung. Einmal geladen für die
   Liste an jedem Plan und den Reiter "Termine"; ein geänderter Plan holt seine Termine als Vorschau. */
var SERIES_DATES = null;      // { timeslot_end, dates, schedules }
var SCHEDULE_DATES_MAX = 100; // so viele Termine zeigt ein Plan höchstens

async function loadSeriesDates() {
    SERIES_DATES = await getJson('series-schedule.cgi', { action: 'get_dates', ...contextIds(), series_id: getUrlParameter('series_id') });
    if (!SERIES_DATES) return;
    await Context.permissions();        // Links in dateStatusHtml: Context.can
    document.querySelectorAll('#schedules form.schedule-form').forEach(form => {
        if (form.classList.contains('dirty')) return;       // zeigt schon die Vorschau
        renderScheduleDates(form, SERIES_DATES.dates.filter(d => String(d.schedule_id) === form.dataset.scheduleId), SERIES_DATES.timeslot_end);
    });
}

function seriesUrl(cgi, params) {
    return cgi + '?' + new URLSearchParams({ ...contextIds(), series_id: getUrlParameter('series_id'), ...params });
}

// Status eines Termins mit dem passenden Link: Sendung öffnen, Sendung anlegen, Studiozeiten.
// preview: Termin eines ungespeicherten Plans, noch keine Sendung anlegen
function dateStatusHtml(d, { preview = false } = {}) {
    const badge = (key, cls = '') => `<span class="badge${cls ? ' badge-' + cls : ''}">${escapeHtml(tr(key))}</span>`;
    const outside = d.outside ? badge(d.outside === 'end' ? 'date_status_after_timeslots' : 'date_status_outside', 'warn') : '';
    const canOpen = ['read_event', 'update_event_of_series', 'update_event_of_others'].some(p => Context.can(p));
    const title = escapeHtml(d.event_title || tr('date_open_event'));
    const event = !d.event_id ? ''
        : canOpen ? `<a href="${escapeHtml(seriesUrl('broadcast.cgi', { action: 'edit', series_id: d.event_series_id, event_id: d.event_id }))}">${title}</a>`
        : title;
    switch (d.status) {
        case 'event':    return `${event} ${d.outside ? outside : ''}`;
        case 'busy':     return `${badge('date_status_busy', 'warn')} ${event}`;
        case 'excluded': return `${badge('date_status_excluded')} ${event}`;
        case 'outside':  return outside + (Context.can('read_studio_timeslot_schedule')
            ? ` <a href="${escapeHtml('studio-timeslots.cgi?' + new URLSearchParams(contextIds()))}">${escapeHtml(tr('button_studio_timeslots'))}</a>` : '');
        case 'open':     return badge('date_status_open') + (!preview && Context.can('create_event_from_schedule')
            ? ` <a href="${escapeHtml(seriesUrl('broadcast.cgi', { action: 'show_new_event_from_schedule', start: d.start }))}">${escapeHtml(tr('date_create_event'))}</a>` : '');
        case 'exclude_unused': return badge('date_status_exclude_unused', 'warn');
        default:         return badge('date_status_' + d.status, 'muted');     // none, duplicate, exclude
    }
}

// Zahl der kommenden Termine und was daran nicht stimmt; Zählung wie series_dates::count_outside
function scheduleDatesSummary(dates, timeslotEnd) {
    const upcoming = dates.filter(d => !d.past);
    const isException = dates.some(d => ['exclude', 'exclude_unused'].includes(d.status));
    const real = upcoming.filter(d => isException || !['duplicate', 'excluded'].includes(d.status));   // finden statt
    const parts = [escapeHtml(upcoming.length || !dates.length ? tr('dates_upcoming', real.length) : tr('dates_past', dates.length))];
    const outside = isException ? [] : real.filter(d => d.outside);
    const warn = [];
    if (outside.length) {
        const all = outside.length === real.length;
        warn.push(tr(all ? 'dates_all_outside' : 'dates_some_outside', outside.length));
        if (outside.every(d => d.outside === 'end'))
            warn.push(timeslotEnd ? tr('dates_timeslots_end', DTF.datetime(stripSeconds(timeslotEnd))) : tr('dates_no_timeslots'));
        if (all) warn.push(tr('dates_not_saveable'));
    }
    const unused = upcoming.filter(d => d.status === 'exclude_unused').length;
    if (unused) warn.push(tr('dates_exclude_unused', unused));
    if (!dates.length) warn.push(tr('dates_none'));
    if (warn.length) parts.push(`<span class="hint-warn">${escapeHtml(warn.join(' '))}</span>`);
    return parts.join(' ');
}

// Termine unter dem Plan, aufklappbar; ohne kommende Termine die vergangenen
function renderScheduleDates(form, dates, timeslotEnd, { preview = false } = {}) {
    const box = form.querySelector('.schedule-dates');
    if (!box) return;
    const open = box.querySelector('details')?.open ?? false;
    const upcoming = dates.filter(d => !d.past);
    const list = upcoming.length ? upcoming : dates.slice(-SCHEDULE_DATES_MAX);
    const summary = scheduleDatesSummary(dates, timeslotEnd);
    if (!list.length) { box.innerHTML = `<p>${summary}</p>`; return; }
    const rows = list.slice(0, SCHEDULE_DATES_MAX).map(d => `<li class="date-${escapeHtml(d.status)}">`
        + `<span class="when">${escapeHtml(DTF.datetime(d.start))}–${escapeHtml(DTF.time(d.end))}</span> ${dateStatusHtml(d, { preview })}</li>`).join('');
    const more = list.length > SCHEDULE_DATES_MAX ? `<li>${escapeHtml(tr('dates_more', list.length - SCHEDULE_DATES_MAX))}</li>` : '';
    box.innerHTML = `<details${open ? ' open' : ''}><summary>${summary}</summary><ul>${rows}${more}</ul></details>`;
}

// Vorschau kurz nach der letzten Eingabe; veraltete Antworten werden verworfen
function queueSchedulePreview(form) {
    clearTimeout(form._previewTimer);
    form.querySelector('.schedule-confirm')?.remove();        // Rückfrage gilt nur für die Angaben von eben
    const request = form._previewRequest = (form._previewRequest ?? 0) + 1;
    form._previewTimer = setTimeout(async () => {
        const params = Object.fromEntries(new FormData(form));
        const box = form.querySelector('.schedule-dates');
        const complete = params.start && params.duration && (params.period_type === 'single' || params.end)
            && (params.period_type !== 'days' || params.frequency > 0);
        const json = complete && form.checkValidity()
            ? await getJson('series-schedule.cgi', { ...params, action: 'preview_schedule' }, { showErrors: false }) : null;
        if (request !== form._previewRequest) return;
        if (json?.dates) renderScheduleDates(form, json.dates, json.timeslot_end, { preview: true });
        else if (box) box.innerHTML = '';
    }, 400);
}

/* Antwort { status: 'confirm_outside' } auf "Speichern": einige Termine liegen außerhalb der Studiozeiten.
   Die Rückfrage steht am Plan statt in einem Dialog: Ein neuer Plan ist selbst schon in einem Dialog, und ein
   zweiter würde ihn mit den Eingaben schließen. */
function confirmOutside(json, form, save) {
    if (json.status !== 'confirm_outside') return false;
    clearToasts('danger', 'warn');               // Meldung eines früheren Versuchs
    form.querySelector('.schedule-confirm')?.remove();
    const reason = json.after_end === json.outside && json.timeslot_end
        ? ' ' + tr('dates_timeslots_end', DTF.datetime(stripSeconds(json.timeslot_end))) : '';
    const box = document.createElement('div');
    box.className = 'schedule-confirm hint-warn';
    box.setAttribute('role', 'alert');
    box.innerHTML = `<p>${escapeHtml(tr('ask_save_outside', json.outside, json.upcoming) + reason)}</p>
        <button type="button" class="primary save">${spriteIconHtml('save')}${escapeHtml(tr('button_save_anyway'))}</button>
        <button type="button" class="text cancel">${escapeHtml(tr('button_cancel'))}</button>`;
    box.querySelector('.save').addEventListener('click', () => { box.remove(); save({ confirm_outside: 1 }); });
    box.querySelector('.cancel').addEventListener('click', () => box.remove());
    form.append(box);
    box.scrollIntoView({ block: 'nearest' });
    box.querySelector('.cancel').focus();
    return true;
}

// Reiter "Termine" -> Plan, aus dem der Termin stammt
function showSchedulePlan(scheduleId) {
    const form = document.getElementById(`schedule_${scheduleId}`);
    if (!form) return;
    document.getElementById('tabs').select('tabs-schedule', true);
    if (form.hidden) {                                        // vom Filter Zukünftige/Vergangene ausgeblendet
        const box = document.getElementById(form.classList.contains('is-past') ? 'show-past' : 'show-future');
        if (box && !box.checked) box.click();
    }
    selectScheduleForm(form);
    form.scrollIntoView({ block: 'center' });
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
        // die angezeigte Auswahl lesen, auch wenn sie vom Server vorausgewählt ist
        updateProjectStudioId('#dialog #selectSeries');
        const project_id = document.querySelector('#dialog #selectSeries #projectId')?.value;
        const studio_id  = document.querySelector('#dialog #selectSeries #studioId')?.value;
        const series_id  = document.querySelector('#dialog #selectSeries #selectSeriesId')?.value;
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
        const title = document.getElementById('content')?.dataset.pageTitle ?? '';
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
    queueSchedulePreview(form);     // vorausgefüllt aus Kalender oder Sendung
}

// Reiter "Termine" füllen, erst beim Öffnen: ein Eintrag je Termin. Ausgefallene Termine stehen beim Termin,
// daher ohne die Ausnahme selbst (nur Ausnahmen, die nichts treffen); data-end: Filter Zukünftige/Vergangene (js/schedule-tools.js)
async function showSeriesDates() {
    if (!SERIES_DATES) return;
    const plans = new Map(SERIES_DATES.schedules.map(s => [String(s.schedule_id), s]));
    const planLabel = d => {
        const s = plans.get(String(d.schedule_id));
        if (!s) return '';
        const text = s.period_type === 'single' ? tr('date_plan_single') : describeSchedule(s);
        return `<button type="button" class="text show-plan" data-schedule-id="${escapeHtml(d.schedule_id)}" title="${escapeHtml(tr('date_show_plan'))}">${escapeHtml(text)}</button>`;
    };
    await loadScheduleDates(document.getElementById('schedule_table'), {
        data: { dates: SERIES_DATES.dates.filter(d => !['exclude', 'duplicate'].includes(d.status)) },
        columns: [
            { field: 'start', fmt: 'datetime' },
            { field: 'end', fmt: 'datetime' },
            { html: planLabel, cls: 'date-plan' },
            { html: d => dateStatusHtml(d), cls: 'date-status' },
        ],
        row: d => ({ 'data-end': d.end, class: ['excluded', 'exclude_unused'].includes(d.status) ? 'exclude' : null }),
        count: '#count-series-dates',
    });
    applyScheduleFilter();
}

// init function
window.calcms ??= {};
/* "Episoden neuzählen": Folgennummern der Sendereihe neu vergeben, erst Vorschau, dann übernehmen
   (series.cgi?action=preview_rebuild_episodes, POST set_rebuild_episodes) */
async function previewRebuildEpisodes() {
    const ids = { ...contextIds(), series_id: getUrlParameter('series_id') };
    const json = await getJson('series.cgi', { action: 'preview_rebuild_episodes', ...ids });
    if (!json) return;
    if (!json.result.total) return showInfo(tr('no_action_needed'));

    const box = document.createElement('div');
    const table = box.appendChild(document.createElement('table'));
    table.className = 'list';
    const head = table.createTHead().insertRow();
    json.cols.forEach(col => head.appendChild(Object.assign(document.createElement('th'), { textContent: col })));
    const body = table.createTBody();
    for (const row of json.rows) {
        if (row.recurrence == '0') row.recurrence = '-';
        if (!row.recurrence_start) row.recurrence_start = '-';
        const line = body.insertRow();
        line.className = row.class;
        for (const col of json.cols) {
            const cell = line.insertCell();
            cell.textContent = row[col] ?? '';
            if (col === 'start' || col === 'recurrence_start') formatDateElement(cell, 'datetime');
        }
    }

    const commit = async () => {
        const done = await postJson('series.cgi', { action: 'set_rebuild_episodes', ...ids });
        if (!done) return;
        closeDialog();
        showInfo(tr('label_episodes_rebuilt', done.updates ?? 0));
    };
    // nur Widersprüche, nichts zu ändern: nur ansehen
    const buttons = json.result.changes ? { [tr('button_commit')]: commit } : {};
    buttons[tr('button_cancel')] = () => closeDialog();
    showDialog({
        title: escapeHtml(tr('button_rebuild_episodes')),
        width: 'min(75rem, 96vw)',
        content: `<div id="rebuild" tabindex="0">${box.innerHTML}</div>`,
        buttons,
    });
}

window.calcms.init_series_schedule = async function(el) {
    await loadLocalization('series,extend-schedules');   // Texte der Sendereihen (series.json)
    document.getElementById('rebuild-episodes')?.addEventListener('click', previewRebuildEpisodes);

    document.querySelectorAll('#schedules form.schedule-form').forEach(initSeriesScheduleForm);
    const schedules = document.getElementById('schedules');
    if (schedules) applyHelpTexts('calcms_series_schedule', schedules);   // Hilfetexte als Tooltip
    initScheduleTools(document.getElementById('schedules'));
    document.getElementById('schedule_table')?.addEventListener('click', e => {
        const link = e.target.closest('button.show-plan');
        if (link) showSchedulePlan(link.dataset.scheduleId);
    });
    document.getElementById('add-schedule')?.addEventListener('click', addSeriesSchedule);
    document.getElementById('sync-takeovers')?.addEventListener('click', syncTakeovers);

    applyScheduleFilter();   // Filter Zukünftige/Vergangene der Pläne; Plantermine nach dem Laden

    // aus Kalender oder Sendung: Dialog gleich vorausgefüllt öffnen
    if (document.getElementById('content')?.dataset.openAdd) addSeriesSchedule();

    await loadSeriesDates();
    whenTabActive('tabs-dates', showSeriesDates);
};
