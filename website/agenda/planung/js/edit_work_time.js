if (window.namespace_edit_work_time_js) throw "stop"; window.namespace_edit_work_time_js = true;
"use strict";

// Arbeitszeiten (work-time.cgi): Pläne wie die Sendepläne der Sendereihen; Formularlogik in js/schedule-form.js

function showWorkTime(project_id, studio_id, schedule_id) {
    loadUrl('work-time.cgi?' + new URLSearchParams({ project_id, studio_id, ...(schedule_id ? { schedule_id } : {}) }));
}

var WORKTIME_OPTIONS = {
    endpoint: 'work-time.cgi',
    onDirty: setUnsaved,       // Warnung beim Verlassen: page-leave-handler.js
    // Termine werden neu berechnet: Seite neu laden, gespeicherten Plan hervorheben
    reload: form => showWorkTime(form.elements.project_id.value, form.elements.studio_id.value,
                                 form.elements.schedule_id?.value),
};

// init function
window.calcms ??= {};
window.calcms.init_edit_work_time = async function($el) {
    await loadLocalization();

    showDateTimePicker('input.datetimepicker.start');
    showDatePicker('input.datetimepicker.end');

    document.querySelectorAll('form.schedule-form').forEach(f => initScheduleForm(f, WORKTIME_OPTIONS));
    formatDates(document.getElementById('content'));

    // aus dem Kalender aufgerufener Plan: sichtbar machen
    document.querySelector('form.schedule-form.selected')?.scrollIntoView?.({ block: 'center' });
};
