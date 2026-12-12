if (window.namespace_series_schedule_js) throw "stop"; window.namespace_series_schedule_js = true;
"use strict";

// Planung einer Sendereihe (series-schedule.cgi): Sendepläne und Plantermine.
// Formularlogik: js/schedule-form.js; Sortierung, Filter, "Sendepläne verlängern": js/schedule-tools.js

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

// init function
window.calcms ??= {};
window.calcms.init_series_schedule = async function(el) {
    await loadLocalization('series,extend-schedules');   // Texte der Sendereihen (series.po)

    document.querySelectorAll('#schedules form.schedule-form').forEach(initSeriesScheduleForm);
    const schedules = document.getElementById('schedules');
    if (schedules) applyHelpTexts('calcms_series_schedule', schedules);   // Hilfetexte als Tooltip
    initScheduleTools(document.getElementById('schedules'));
    document.getElementById('add-schedule')?.addEventListener('click', addSeriesSchedule);

    formatDates(document.getElementById('tabs-dates'));
    if (document.querySelector('table#schedule_table tbody tr')) {
        $('table#schedule_table').tablesorter({ widgets: ['filter'], usNumberFormat: false });
    }

    // aus Kalender oder Sendung: Dialog gleich vorausgefüllt öffnen
    if (document.getElementById('content')?.dataset.openAdd) addSeriesSchedule();
};
