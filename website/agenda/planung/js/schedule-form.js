if (window.namespace_schedule_form_js) throw "stop"; window.namespace_schedule_form_js = true;
"use strict";

/* Formular für einen Plan mit Wiederholung (Sendepläne der Sendereihen, Arbeitszeiten, Studiozeiten).
   Markup: <form class="schedule-form" data-schedule-id="…"> mit .cell.<feld>, .schedule-summary,
   select.free-select + input.free-value (Auswahl mit "frei wählen"), select[data-value] (Vorauswahl),
   button.save-schedule / button.add-schedule / button.delete-schedule.
   Optional: input[name=exclude] (Ausnahme), select[data-summary] (Auswahl steht vorn in der Zusammenfassung),
   input[name=end_time] (Endzeit statt Dauer; nicht nach dem Beginn = nächster Tag).

   initScheduleForm(form, {
       endpoint: 'series.cgi',          // POST action=save_schedule|delete_schedule (JSON)
       reload:   form => …,             // nach Speichern/Löschen (Termine werden neu berechnet)
       onDirty:  (key, dirty) => …,     // optional: ungespeicherte Änderungen melden
       selectToEdit: true,              // optional: Speichern/Löschen erst am ausgewählten Plan zeigen
       confirm:  (json, form, save) => …, // optional: true, wenn die Antwort eine Rückfrage ist; save(params) speichert erneut
       onSaved:  json => …,             // optional: true, wenn die Meldung nach Speichern/Löschen schon ausgegeben ist
   })

   selectToEdit: Klick oder Fokus (Tastatur) wählt einen Plan aus (.selected), Klick neben die Pläne hebt die
   Auswahl auf. Geänderte Pläne (.dirty) behalten ihre Knöpfe, damit nichts ungespeichert verloren geht.
   Die Knöpfe bleiben unsichtbar an ihrem Platz (visibility), die Zeile springt also nicht. */

// welche Felder je Art des Plans
var SCHEDULE_FIELDS = {
    single:        [],
    days:          ['frequency', 'end'],
    week_of_month: ['end', 'schedule_weekday', 'week_of_month', 'schedule_month', 'nextDay'],
};
var SCHEDULE_OPTIONAL = ['frequency', 'end', 'schedule_weekday', 'week_of_month', 'schedule_month', 'nextDay'];

function updateScheduleFields(form) {
    const forms = form ? [form] : document.querySelectorAll('form.schedule-form');
    forms.forEach(f => {
        const type = f.elements.period_type.value;
        const visible = SCHEDULE_FIELDS[type] || [];
        SCHEDULE_OPTIONAL.forEach(cls => {
            const cell = f.querySelector(`.cell.${cls}`);
            if (cell) cell.hidden = !visible.includes(cls);
        });
        f.classList.toggle('is-exclude', !!f.elements.exclude?.checked);
        updateScheduleSummary(f);
    });
}

function selectedText(select) { return select?.selectedOptions?.[0]?.textContent.trim() ?? ''; }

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

function freeText(f, name, unitKey) {
    const select = f.elements[name]?.parentElement.querySelector('select.free-select');
    const value = f.elements[name]?.value;
    if (select && select.value !== '') return selectedText(select);
    return value ? `${value} ${tr(unitKey)}` : '';
}

// Klartext, z. B. "Technik · 2. Dienstag · jedes Mal · ab Di, 05.01.2027 20:00 · bis … · 1 Stunde"
function updateScheduleSummary(f) {
    const box = f.querySelector('.schedule-summary');
    if (!box) return;
    const v = name => f.elements[name]?.value ?? '';
    const type = v('period_type');
    const start = v('start'), end = v('end');
    const parts = [];
    f.querySelectorAll('select[data-summary]').forEach(s => parts.push(selectedText(s)));
    if (f.elements.title?.value) parts.push(f.elements.title.value);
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
    const endTime = v('end_time');
    if (endTime && start) {
        const from = start.slice(11, 16);
        parts.push(`${from}–${endTime}` + (endTime <= from ? ` (${tr('label_next_day')})` : ''));
    }

    // Übernahme (nur Sendepläne der Sendereihen): Quelle steht vorn
    const source = f.elements.source_series_id?.value ? f.querySelector('.takeover-source')?.textContent.replace(/^:\s*/, '').trim() : '';
    box.innerHTML = (f.elements.exclude?.checked ? `<span class="badge badge-warn">${escapeHtml(tr('exception'))}</span> ` : '')
        + (source && !f.elements.exclude?.checked ? `<span class="badge" title="${escapeHtml(source)}">${escapeHtml(tr('label_takeover'))}</span> ` : '')
        + escapeHtml(parts.filter(Boolean).join(' · ') || tr('label_new_schedule'));
}

var _fieldErrorSeq = 0;

/* Prüfung vor dem Speichern: Pflichtfelder und Grenzen der sichtbaren Felder, Meldung unter dem Feld in der Sprache der
   Oberfläche. Nicht checkForm: Das Datumsfeld selbst ist versteckt und sein Anzeigefeld schreibgeschützt, beides
   nimmt der Browser von der Prüfung aus. */
function checkScheduleForm(form) {
    form.querySelectorAll('.field-error').forEach(el => {
        form.querySelectorAll(`[aria-describedby~="${el.id}"]`).forEach(field => describeBy(field, el.id, false));
        el.remove();
    });
    form.querySelectorAll('[aria-invalid]').forEach(el => el.removeAttribute('aria-invalid'));
    let first = null;
    for (const el of form.elements) {
        const cell = el.closest('.cell');
        if (!el.name || !cell || cell.hidden) continue;
        const missing = (el.required || el.name === 'start') && !el.value.trim();
        if (!missing && el.validity.valid) continue;
        const label = cell.querySelector('label')?.textContent.trim() ?? '';
        // sichtbares Feld: Anzeigefeld des Pickers statt des versteckten Originals
        const field = el._flatpickr?.altInput ?? el[PICKER_LAZY]?.stub ?? el;
        const box = Object.assign(document.createElement('div'), {
            className: 'field-error', textContent: missing ? uiText('field_required', label) : _validityText(el) });
        box.setAttribute('role', 'alert');
        box.id = `field-error-${++_fieldErrorSeq}`;
        cell.append(box);
        describeBy(field, box.id, true);
        field.setAttribute('aria-invalid', 'true');
        first ??= field;
    }
    first?.focus();
    return !first;
}

async function saveScheduleForm(form, options, params = {}) {
    if (!checkScheduleForm(form)) return;
    const formData = new FormData(form);
    formData.append("action", "save_schedule");
    Object.entries(params).forEach(([name, value]) => formData.append(name, value));
    const json = await postJson(options.endpoint, formData);
    if (!json) return;
    if (options.confirm?.(json, form, more => saveScheduleForm(form, options, more))) return;
    options.onDirty?.('schedule_' + (form.dataset.scheduleId || 'new'), false);
    if (!options.onSaved?.(json)) showInfo(tr('label_schedule_saved'));
    options.reload?.(form);
}

function deleteScheduleForm(form, options) {
    const what = tr('ask_delete_schedule', form.querySelector('.schedule-summary')?.textContent.trim() ?? '');
    confirmDelete(what, async function() {
        const formData = new FormData(form);
        formData.append("action", "delete_schedule");
        const json = await postJson(options.endpoint, formData);
        if (!json) return;
        options.onDirty?.('schedule_' + (form.dataset.scheduleId || 'new'), false);
        if (!options.onSaved?.(json)) showInfo(tr('label_schedule_deleted'));
        options.reload?.(form);
    });
}

// Plan auswählen (selectToEdit); ohne Argument: Auswahl aufheben
function selectScheduleForm(f = null) {
    document.querySelectorAll('form.schedule-form.selected').forEach(o => { if (o !== f) o.classList.remove('selected'); });
    f?.classList.add('selected');
}

// Klick außerhalb der Pläne hebt die Auswahl auf; Kalender der Datumsfelder und Dialoge zählen nicht als "außerhalb"
var _scheduleSelectionInit = false;
function initScheduleSelection() {
    if (_scheduleSelectionInit) return;
    _scheduleSelectionInit = true;
    document.addEventListener('pointerdown', e => {
        if (e.target.closest('form.schedule-form, .flatpickr-calendar, #dialog, dialog')) return;
        selectScheduleForm();
    });
}

function initScheduleForm(f, options = {}) {
    if (f.dataset.scheduleInit) return;
    f.dataset.scheduleInit = '1';
    f.noValidate = true;               // Meldungen in der Sprache der Oberfläche: checkScheduleForm
    f.querySelectorAll('select[data-value]').forEach(select => {
        const value = select.dataset.value;
        if (value !== '' && [...select.options].some(o => o.value === value)) select.value = value;
    });
    f.querySelectorAll('select.free-select').forEach(initFreeSelect);

    const key = 'schedule_' + (f.dataset.scheduleId || 'new');
    const saveButton = f.querySelector('button.save-schedule');
    const addLabel = f.querySelector('button.add-schedule .label');
    if (options.selectToEdit && !f.classList.contains('new')) {
        f.classList.add('select-to-edit');
        f.addEventListener('pointerdown', () => selectScheduleForm(f));
        f.addEventListener('focusin', () => selectScheduleForm(f));
        initScheduleSelection();
    }
    const changed = () => {
        f.querySelectorAll('.field-error').forEach(el => el.remove());
        if (saveButton) f.classList.add('dirty');
        updateScheduleFields(f);
        if (saveButton) { saveButton.disabled = false; saveButton.setAttribute('aria-description', uiText('unsaved')); options.onDirty?.(key, true); }
        if (addLabel) addLabel.textContent = tr(f.elements.exclude?.checked ? 'label_remove_schedule' : 'button_add_schedule');
    };
    f.addEventListener('input', changed);
    f.addEventListener('change', changed);
    f.addEventListener('submit', e => { e.preventDefault(); saveScheduleForm(f, options); });
    f.querySelector('button.delete-schedule')?.addEventListener('click', () => deleteScheduleForm(f, options));
    updateScheduleFields(f);
}
