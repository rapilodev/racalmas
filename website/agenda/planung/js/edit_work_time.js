if (window.namespace_edit_work_time_js) throw "stop"; window.namespace_edit_work_time_js = true;
"use strict";

// Arbeitszeiten (work-time.cgi): Pläne wie die Sendepläne der Sendereihen; Formularlogik in js/schedule-form.js,
// Termintabelle in js/schedule-dates.js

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

// kommende Termine laden (JSON) und Tabelle füllen; durchgestrichen: Ausnahmen. Erst beim Öffnen des Reiters.
function showWorkDates() {
    return loadScheduleDates(document.getElementById('schedule_table'), {
        endpoint: 'work-time.cgi',
        columns: [
            { field: 'start', fmt: 'date' },
            { html: d => `<span class="fmt-time">${escapeHtml(d.start)}</span>&ndash;<span class="fmt-time">${escapeHtml(d.end)}</span>` },
            { field: 'title' },
            { field: 'type' },
        ],
        row: d => ({ class: d.exclude ? 'exclude' : null, 'data-schedule-id': d.schedule_id }),
        count: '#count-work-dates',
        sorter: null,
    });
}

// init function
window.calcms ??= {};
window.calcms.init_edit_work_time = async function($el) {
    await loadLocalization();

    showDateTimePicker('input.datetimepicker.start');
    showDatePicker('input.datetimepicker.end');

    document.querySelectorAll('form.schedule-form').forEach(f => initScheduleForm(f, WORKTIME_OPTIONS));
    formatDates(document.getElementById('content'));
    whenTabActive('tabs-dates', showWorkDates);

    // aus dem Kalender aufgerufener Plan: sichtbar machen
    document.querySelector('form.schedule-form.selected')?.scrollIntoView?.({ block: 'center' });
};
