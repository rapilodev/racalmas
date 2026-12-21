if (window.namespace_studio_timeslots_js) throw "stop"; window.namespace_studio_timeslots_js = true;
"use strict";

// Studiozeiten (studio-timeslots.cgi): Pläne wie die Sendepläne der Sendereihen;
// Formularlogik in js/schedule-form.js, Sortierung, Filter und "Studiozeiten verlängern" in js/schedule-tools.js,
// Termintabelle in js/schedule-dates.js

function showStudioTimeslots() {
    loadUrl('studio-timeslots.cgi?' + new URLSearchParams({ project_id: getProjectId(), studio_id: getStudioId() }));
}

var TIMESLOT_OPTIONS = {
    endpoint: 'studio-timeslots.cgi',
    onDirty: setUnsaved,                  // Warnung beim Verlassen: page-leave-handler.js
    selectToEdit: true,                   // Speichern/Löschen erst an der ausgewählten Studiozeit
    reload: () => showStudioTimeslots(),  // Termine werden neu berechnet
    onSaved: json => {                    // Sendetermine der Sendereihen wurden mit berechnet: Änderungen nach dem Neuladen melden
        const { added = 0, removed = 0, series_count = 0 } = json.series_dates ?? {};
        if (!added && !removed) return false;
        const text = tr(json.status === 'schedule deleted' ? 'label_schedule_deleted' : 'label_schedule_saved')
            + '. ' + tr('extend_label_series_dates_changed', series_count, removed, added);
        keepScheduleMessage(removed ? { warn: text } : { info: text });
        return true;
    },
};

function initTimeslotForm(form) {
    showDateTimePicker(form.querySelector('input.datetimepicker.start'));
    showDatePicker(form.querySelector('input.datetimepicker.end'));
    showTimePicker(form.querySelector('input.timepicker'));
    initScheduleForm(form, TIMESLOT_OPTIONS);
    // Studio gehört nicht (mehr) zum Projekt: nur anzeigen und löschen
    if (form.dataset.orphan) {
        form.querySelectorAll('fieldset input, fieldset select').forEach(el => { el.disabled = true; });
    }
}

// Dialog "Studiozeit hinzufügen" mit dem Formular aus <template id="new-schedule-template">
function addTimeslot() {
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
    initTimeslotForm(form);
    form.elements.start.focus();
}

// Termine des gewählten Jahres laden (JSON) und Tabelle füllen, erst beim Öffnen des Reiters
async function showTimeslotDates() {
    await loadScheduleDates(document.getElementById('schedule_table'), {
        endpoint: 'studio-timeslots.cgi',
        params: { year: document.getElementById('show_date')?.value },
        columns: [
            { field: 'start', fmt: 'datetime' },
            { field: 'end', fmt: 'datetime' },
            { field: 'studio_name' },
        ],
        row: d => ({ 'data-end': d.end }),
        count: '#count-timeslot-dates',
    });
    applyScheduleFilter();   // Filter Zukünftige/Vergangene und Zahlen (js/schedule-tools.js)
}

// init function
window.calcms ??= {};
window.calcms.init_studio_timeslots = async function(el) {
    await loadLocalization('extend-schedules');

    document.querySelectorAll('#schedules form.schedule-form').forEach(initTimeslotForm);
    initScheduleTools(document.getElementById('schedules'));
    document.getElementById('add-schedule')?.addEventListener('click', addTimeslot);

    document.getElementById('show_date')?.addEventListener('change', showTimeslotDates);
    whenTabActive('tabs-dates', showTimeslotDates);
};
