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


/* Was ein Klick auf einen Eintrag (Kalender und Sendungsliste) auslösen darf. Dieselben Prüfungen steuern die
   Handler unten und den Mauszeiger: markCalendarActions setzt je erlaubter Aktion eine Klasse can-* an
   main#content (Regeln in css/default.css, Abschnitt Kalenderfarben); ohne Recht bleibt der normale Mauszeiger. */
var CALENDAR_ACTIONS = {
    // Sendung öffnen: broadcast.cgi?action=edit zeigt mit Schreibrecht den Editor, mit read_event die Ansicht
    'open-event':           () => Context.can('read_event') || Context.can('update_event_of_series') || Context.can('update_event_of_others'),
    'assign-event':         () => Context.can('assign_series_events'),
    'create-from-schedule': () => Context.can('create_event_from_schedule'),
    'edit-schedule':        () => Context.can('update_schedule'),
    'free-slot':            () => Context.can('create_event') || Context.can('update_schedule'),
    'worktime':             () => Context.can('read_schedule'),
};
function canCalendarAction(name) { return !!CALENDAR_ACTIONS[name]?.(); }
function markCalendarActions() {
    const content = document.getElementById('content');
    if (!content) return;
    for (const name in CALENDAR_ACTIONS) content.classList.toggle('can-' + name, canCalendarAction(name));
}

function setup_actions() {
    calcms.loadCalendarLoc();      // Texte der gemeinsamen Dialoge (calendar.po), auch auf der Kalenderliste
    markCalendarActions();
    var base = $('#event_list, #calendar').first();

    base.off().on("mousedown", ".event", function(e) {
        handleEvent($(this).attr("id"), e);
    });
    base.on("click", ".event.no_series", function() {
        handleUnassignedEvent($(this).attr("id"));
    });
    base.on("mousedown", ".schedule", function(e) {
        // bereits als Sendung angelegter Plantermin (sichtbar ohne Sendungsfilter): die Sendung öffnen
        if (this.dataset.event) return handleEvent(this.dataset.event, e);
        handleSchedule($(this).attr("id"), $(this).attr("start"), e);
    });
    base.on("click", ".grid", function() {
        handleGrid($(this).attr("id"), this.dataset.iid);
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
    if (!canCalendarAction('open-event')) return;
    var params = new URLSearchParams({ project_id, studio_id, series_id, event_id, action: 'edit' });
    var url = 'broadcast.cgi?' + params.toString();
    // linke Taste (mit Strg/⌘: neuer Tab) und mittlere Taste
    if (event.which == 1 || event.which == 2) loadUrl(url, event);
}

function handleUnassignedEvent(id) {
    const [, project_id, studio_id, series_id, event_id] = id.split('_');
    if (checkStudio() == 0 || project_id < 0 || event_id < 0) return;
    if (!canCalendarAction('assign-event')) return;
    show_not_assigned_to_series_dialog(project_id, studio_id, event_id);
}

function handleSchedule(id, start_date, event) {
    const [, project_id, studio_id, series_id, event_id] = id.split('_');
    if (checkStudio() == 0 || project_id < 0 || studio_id < 0 || series_id < 0) {
        return;
    }
    if (event.which == 1) {
        if (!canCalendarAction('create-from-schedule')) return;
        var params = new URLSearchParams({ action: "show_new_event_from_schedule", project_id, studio_id, series_id, start_date });
        var url = "broadcast.cgi?" + params.toString();
        loadUrl(url, event);
    }
    if (event.which == 3) {
        if (!canCalendarAction('edit-schedule')) return;
        // Planung der Sendereihe: Dialog "Sendeplan hinzufügen" mit Ausnahme für diesen Termin
        var params = new URLSearchParams({ project_id, studio_id, series_id, start: start_date, exclude: 1, show_hint_to_add_schedule: 1 });
        var url = "series-schedule.cgi?" + params.toString();
        loadUrl(url);
    }
}

// Klick auf einen freien Sendeplatz (Studiozeit): direkt eine Sendung anlegen (Standard: Einzelsendung)
// oder - fuer ein im Voraus geplantes Schema - einen Sendeplan.
function handleGrid(id, iid) {
    const [, project_id, studio_id] = id.split('_');
    if (project_id < 0 || studio_id < 0) return;
    if (!canCalendarAction('free-slot')) return;
    const canEvent = Context.can('create_event'), canSchedule = Context.can('update_schedule');
    const slot = window.getGridSlot?.(iid);
    show_free_slot_dialog(project_id, studio_id, getNearestDatetime(), slot?.end, canEvent, canSchedule);
}

function handleWorktime(id, event, startDate) {
    const [, project_id, studio_id, work_id] = id.split('_');
    if (checkStudio() == 0 || project_id < 0 || work_id < 0) return;
    if (!canCalendarAction('worktime')) return;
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
        content: `<search-select id="assign_series">${data.series.filter(s => s.series_id).map(s => `<option value="${s.series_id}">${_esc(_seriesLabel(s))}</option>`).join('')}</search-select>`,
        buttons: {
            [calText('button_assign')]: async () => {
                const series_id = $('#assign_series').val(); _closeDialog();
                if (await postJson('series.cgi', { action: 'assign_event', project_id, studio_id, series_id, event_id })) reloadCalendarView();
            },
            [calText('button_cancel')]: _closeDialog,
        },
    });
}

async function show_free_slot_dialog(project_id, studio_id, start, slotEnd, canEvent, canSchedule) {
    await calcms.loadCalendarLoc();
    const data = await getJson('series.cgi', { action: 'list_series', json: 1, project_id, studio_id }); if (!data) return;
    const series = data.series.filter(s => s.series_id);
    const single = series.find(s => s.has_single_events == 1);

    // Ende: eine Stunde nach Start, hoechstens bis zum Ende der Studiozeit
    const startDate = parseDateTime(start);
    let endDate = addMinutes(startDate, 60);
    const limit = parseDateTime(slotEnd);
    if (limit && limit > startDate && limit < endDate) endDate = limit;

    const options = series.map(s => `<option value="${s.series_id}"${s === single ? ' selected' : ''}>${_esc(_seriesLabel(s))}</option>`).join('');
    const field = (label, input) => `<label class="field"><span class="field-label">${_esc(label)}</span>${input}</label>`;
    const content = `<div class="free-slot">`
        + field(calText('label_series'), `<search-select id="slot_series">${options}</search-select>`)
        + `<div class="row">`
        + field(calText('label_start'), `<input id="slot_start">`)
        + field(calText('label_end'), `<input id="slot_end" class="timepicker" value="${formatTime(endDate)}">`)
        + `</div>`
        + (canEvent ? `<p class="hint" id="slot_hint">${_esc(calText('hint_free_slot'))}</p>` : '')
        + `</div>`;

    // Start (Datum + Uhrzeit) und Ende (Uhrzeit) -> Minuten; Ende vor Start = naechster Tag
    const values = () => {
        const s = parseDateTime($('#slot_start').val());
        let e = s && parseDateTime(`${formatDate(s)} ${$('#slot_end').val()}`);
        if (!e) return null;
        if (e <= s) e = addDays(e, 1);
        return { series_id: $('#slot_series').val(), start: `${formatDate(s)} ${formatTime(s)}`, duration: diffMinutes(s, e) };
    };
    const go = (cgi, params) => { const v = values(); if (!v) return; _closeDialog(); loadUrl(cgi + '?' + new URLSearchParams({ project_id, studio_id, ...params(v) }).toString()); };

    const buttons = {};
    if (canEvent) buttons[calText('button_create_event')] = () => go('broadcast.cgi', v => ({ action: 'show_new_event', series_id: v.series_id, start_date: v.start, duration: v.duration }));
    if (canSchedule) buttons[calText('button_create_schedule')] = () => go('series-schedule.cgi', v => ({ series_id: v.series_id, start: v.start, duration: v.duration, show_hint_to_add_schedule: 1 }));
    buttons[calText('button_cancel')] = _closeDialog;

    showDialog({
        title: _esc(calText('label_free_slot')), width: '32rem', content, buttons,
        onOpen: () => {
            showDateTimePicker('#slot_start', { date: startDate });
            showTimePicker('#slot_end');
        },
    });
}

/* Playout (Kalender und Sendungsliste): Prüf-Badges, Details, Dialog mit Löschen.
   Ein Playout-Eintrag (calendar-content.cgi?part=playout bzw. list-events.cgi, Feld play) hat
   start, file, duration, event_duration, bitrate, rms_left/right, rms_image, ... (playout::get_scheduled) */
window.calcms.playout = (() => {
    const esc = s => escapeHtml(s);
    const L = (k, ...a) => calText(k, ...a);
    // Badge aus default.css; c = ok|warn|error (error -> badge-danger)
    const badge = (c, txt, title) => `<span class="badge badge-${c === 'error' ? 'danger' : c}"${title ? ` title="${esc(title)}"` : ''}>${txt}</span>`;
    const nb = (l, v) => v ? badge('ok', `<b>${l}</b>&nbsp;|&nbsp;${esc(v)}`) : '';
    const min = s => Math.floor((s + 30) / 60);
    const A = {
        dur(a, e, txt, tip) {
            if (!(a && e)) return '';
            const d = 100 * a / e;
            if (d > 101) return badge('warn', txt, L('audio_too_long', min(e), min(a)));
            if (d < 99.97) return badge('error', txt, L('audio_too_short', min(e), min(a)));
            return badge('ok', txt, tip);
        },
        loud(v, pre, round) {
            v = +(+v).toFixed(1); if (!v) return '';
            let c = 'ok'; if (v > -18.5) c = 'warn'; if (v > -16) c = 'error'; if (v < -24) c = 'warn'; if (v < -27) c = 'error';
            return badge(c, `${pre}${round ? Math.trunc(v - .5) : v} dB`);
        },
        file(file, id) {
            const m = /id(\d+)/.exec(file || '');
            if (!m) return badge('error', esc(L('label_playout')), L('audio_no_file'));
            return +m[1] === +id ? '' : badge('error', esc(L('label_playout')), L('audio_wrong_file', file));
        },
    };
    function details(r, skipPath) {
        const f = [r.format, r.format_version, r.format_profile].filter(Boolean).join(' ').replace('MPEG Audio Version 1 Layer 3', 'MP3') + (r.format_settings ? ' ' + r.format_settings : '');
        return [
            r.errors ? `<b>${esc(L('audio_errors'))}</b>: ${esc(r.errors)}` : '',
            A.dur(+r.duration, +r.event_duration, `${+(r.duration / 3600).toPrecision(1)} h`, `${Math.round(r.duration)} s`),
            r.bitrate ? badge(r.bitrate < 192 ? 'error' : r.bitrate >= 200 ? 'warn' : 'ok', `${r.bitrate} kBit/s`) : '',
            r.bitrate_mode ? badge(r.bitrate_mode === 'CBR' ? 'ok' : 'error', esc(r.bitrate_mode)) : '',
            r.replay_gain ? `<b>${esc(L('audio_replay_gain'))}</b> ${(+r.replay_gain).toFixed(1)}` : '',
            r.sampling_rate ? badge(+r.sampling_rate === 44100 ? 'ok' : 'error', `${r.sampling_rate} Hz`) : '',
            r.channels ? badge(+r.channels === 2 ? 'ok' : 'error', `${r.channels} ch.`) : '',
            r.stream_size ? nb(esc(L('audio_size')), Math.round(r.stream_size / 1048576) + 'MB') : '',
            nb(esc(L('audio_format')), f.trim()), nb(esc(L('audio_library')), r.writing_library),
            r.rms_left ? A.loud(r.rms_left, 'L: ') : '', r.rms_right ? A.loud(r.rms_right, 'R: ') : '',
            skipPath ? '' : nb(esc(L('audio_path')), r.file), nb(esc(L('audio_updated_at')), r.updated_at), nb(esc(L('audio_modified_at')), r.modified_at),
        ].join('');
    }
    const rmsImg = (r, c = '', lazy = false) => r.rms_image ? `<img class="${c}"${lazy ? ' loading="lazy"' : ''} src="/media/playout/${esc(r.rms_image)}">` : '';
    // Klick auf einen Playout-Eintrag: Details; Löschen mit Recht update_event_status_playout, danach onDeleted()
    function dialog(r, onDeleted) {
        const buttons = {};
        if (Context.can('update_event_status_playout'))
            buttons[L('button_delete')] = () => confirmDelete(`${L('label_playout')}: ${r.file ?? DTF.datetime(r.start)}`, async () => {
                closeDialog();
                await postJson('playout.cgi', { action: 'delete', project_id: r.project_id, studio_id: r.studio_id, start: r.start });
                onDeleted?.();
            });
        buttons[L('button_close')] = closeDialog;
        showDialog({ width: 'min(940px, 94vw)', title: esc(DTF.datetime(r.start)), buttons,
            content: `<div class="play-dialog">${rmsImg(r)}<div>${details(r)}</div></div>` }).addClass('play-dialog-box');
    }
    return { badge, nb, min, A, details, rmsImg, dialog };
})();
