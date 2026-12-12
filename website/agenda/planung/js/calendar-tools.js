if (window.namespace_calendar_tools_js) throw "stop"; window.namespace_calendar_tools_js = true;
"use strict";

window.calcms ??= {};

function setColors() {
    var elem = $('.schedule').get(0);
    if (!elem)  return;
    var col1 = window.getComputedStyle(elem).backgroundColor;
    var col2 = col1.replace('rgb', 'rgba').replace(')', ', 0.4)');
    var gradient = `repeating-linear-gradient(to bottom, ${col1}, ${col1} 1px, ${col2} 1px, ${col2} 2px)`;
    $('.schedule').css('background', gradient);
}


function setup_actions() {
    calcms.loadCalendarLoc();      // Texte der gemeinsamen Dialoge (calendar.po), auch auf der Kalenderliste
    var base = $('#event_list, #calendar').first();

    base.off().on("mousedown", ".event", function(e) {
        handleEvent($(this).attr("id"), e);
    });
    base.on("click", ".event.no_series", function() {
        handleUnassignedEvent($(this).attr("id"));
    });
    base.on("mousedown", ".schedule", function(e) {
        handleSchedule($(this).attr("id"), $(this).attr("start"), e);
    });
    base.on("click", ".grid", function() {
        handleGrid($(this).attr("id"));
    });
    base.on("mousedown", ".work", function(e) {
        handleWorktime($(this).attr("id"), e, $(this).attr("start"));
    });    
}

function handleEvent(id, event) {
    const [, project_id, studio_id, series_id, event_id] = id.split('_');
    if (project_id < 0 || studio_id < 0 || series_id < 0 || event_id < 0) {
        return;
    }
    if (!(Context.can('update_event_of_series') || Context.can('update_event_of_others'))) return;
    var params = new URLSearchParams({ project_id, studio_id, series_id, event_id, action: 'edit' });
    var url = 'broadcast.cgi?' + params.toString();
    // linke Taste (mit Strg/⌘: neuer Tab) und mittlere Taste
    if (event.which == 1 || event.which == 2) loadUrl(url, event);
}

function handleUnassignedEvent(id) {
    const [, project_id, studio_id, series_id, event_id] = id.split('_');
    if (checkStudio() == 0 || project_id < 0 || event_id < 0) return;
    if (!Context.can('assign_series_events')) return;
    show_not_assigned_to_series_dialog(project_id, studio_id, event_id);
}

function handleSchedule(id, start_date, event) {
    const [, project_id, studio_id, series_id, event_id] = id.split('_');
    if (checkStudio() == 0 || project_id < 0 || studio_id < 0 || series_id < 0) {
        return;
    }
    if (event.which == 1) {
        if (!Context.can('create_event_from_schedule')) return;
        var params = new URLSearchParams({ action: "show_new_event_from_schedule", project_id, studio_id, series_id, start_date });
        var url = "broadcast.cgi?" + params.toString();
        loadUrl(url, event);
    }
    if (event.which == 3) {
        if (!Context.can('update_schedule')) return;
        // Planung der Sendereihe: Dialog "Sendeplan hinzufügen" mit Ausnahme für diesen Termin
        var params = new URLSearchParams({ project_id, studio_id, series_id, start: start_date, exclude: 1, show_hint_to_add_schedule: 1 });
        var url = "series-schedule.cgi?" + params.toString();
        loadUrl(url);
    }
}

function handleGrid(id) {
    const [, project_id, studio_id, series_id, event_id] = id.split('_');
    if (project_id < 0 || studio_id < 0) {
        return;
    }
    if (!Context.can('update_schedule')) return;
    const startTime = getNearestDatetime();
    show_schedule_series_dialog(project_id, studio_id, series_id, startTime);
}

function handleWorktime(id, event, startDate) {
    const [, project_id, studio_id, work_id] = id.split('_');
    if (checkStudio() == 0 || project_id < 0 || work_id < 0) return;
    if (!Context.can('read_schedule')) return;
    var url = "work-time.cgi?" + new URLSearchParams({ project_id, studio_id, schedule_id: work_id, start_date: startDate }).toString();
    if (event.which == 1 || event.which == 2) loadUrl(url, event);
}


/* ============ Texte: ausschließlich aus po-Dateien ============ */
// calText('key') oder calText('key', a, b) mit {0}, {1} im Text. Fehlt ein Schlüssel, erscheint der Schlüssel selbst und eine Warnung in der Konsole.
function calText(key, ...args) {
    const value = window.loc?.[key];
    if (value === undefined) {
        if (!calText.missing.has(key)) { calText.missing.add(key); console.warn('missing po key:', key); }
        return key;
    }
    return args.length ? String(value).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : value;
}
calText.missing = new Set();

// calendar.po einmalig nachladen (Kalenderliste lädt sonst nur ihre eigenen Dateien)
calcms.loadCalendarLoc = () => calcms._calendarLoc ??= loadLocalization('calendar');

/* ============ gemeinsame Dialoge (Kalender und Kalenderliste) ============ */
const _esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const _seriesLabel = s => (s.has_single_events == 1 ? calText('single_events') : s.series_name || '') + (s.title ? ' - ' + s.title : '');
const _closeDialog = () => closeDialog();

// Kalender und Kalenderliste (list-events.cgi) laden nur ihre Daten neu
function reloadCalendarView() {
    if (window.calcms?.reload_calendar && document.getElementById('calendar')) window.calcms.reload_calendar();
    else if (window.calcms?.reload_list && document.getElementById('event_list')) window.calcms.reload_list();
    else loadUrl(window.location.href);
}

// 1 = Projekt und Studio sind gewählt, sonst Hinweis anzeigen
function checkStudio() {
    if (getProjectId() !== '-1' && getStudioId() !== '-1') return 1;
    showDialog({ title: _esc(calText('label_select_studio')), buttons: { [calText('button_cancel')]: _closeDialog } });
    return 0;
}

// Sendung ohne Serie: Serie auswählen und zuordnen (series.cgi action=assign_event)
async function show_not_assigned_to_series_dialog(project_id, studio_id, event_id) {
    await calcms.loadCalendarLoc();
    const data = await getJson('series.cgi', { action: 'list_series', json: 1, project_id, studio_id }); if (!data) return;
    showDialog({
        title: _esc(calText('label_event_not_assigned_to_series')),
        content: `<select id="assign_series">${data.series.filter(s => s.series_id).map(s => `<option value="${s.series_id}">${_esc(_seriesLabel(s))}</option>`).join('')}</select>`,
        buttons: {
            [calText('button_assign')]: async () => {
                const series_id = $('#assign_series').val(); _closeDialog();
                if (await postJson('series.cgi', { action: 'assign_event', project_id, studio_id, series_id, event_id })) reloadCalendarView();
            },
            [calText('button_cancel')]: _closeDialog,
        },
    });
}

async function show_schedule_series_dialog(project_id, studio_id, series_id, start_date) {
    await calcms.loadCalendarLoc();
    const data = await getJson('series.cgi', { action: 'list_series', json: 1, project_id, studio_id }); if (!data) return;
    showDialog({
        title: _esc(calText('label_schedule_series')), width: '50rem',
        content: `<table><tr><td>${_esc(calText('label_series'))}</td><td><select id="series_select">${data.series.map(s => `<option value="${s.series_id || -1}">${_esc(_seriesLabel(s))}</option>`).join('')}</select></td></tr>`
            + `<tr><td>${_esc(calText('label_date'))}</td><td><input id="series_date"></td></tr><tr><td>${_esc(calText('label_duration'))}</td><td><input id="series_duration" value="60"></td></tr></table>`,
        buttons: {
            [calText('button_schedule')]: () => loadUrl('series-schedule.cgi?' + new URLSearchParams({ project_id, studio_id, series_id: $('#series_select').val(),
                start: $('#series_date').val(), duration: $('#series_duration').val(), show_hint_to_add_schedule: 1 }).toString()),
            [calText('button_cancel')]: _closeDialog,
        },
        onOpen: () => { $('#series_date').val(start_date); showDateTimePicker('#series_date', { date: parseDateTime(start_date) }); },
    });
}


