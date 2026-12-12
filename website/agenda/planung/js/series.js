if (window.namespace_series_js) throw "stop"; window.namespace_series_js = true;
"use strict";

// Adresse einer Sendereihe (series.cgi?action=show_series); tab z. B. '#tabs-members'
function seriesUrl(project_id, studio_id, series_id, tab = '') {
    return "series.cgi?" + new URLSearchParams({
        action: "show_series",
        project_id: project_id,
        studio_id: studio_id,
        series_id: series_id,
    }).toString() + (tab || '');
}

function showSeries(project_id, studio_id, series_id, tab = '') {
    loadUrl(seriesUrl(project_id, studio_id, series_id, tab));
}

// Planung einer Sendereihe (series-schedule.cgi): Sendepläne und Plantermine.
// extra: z. B. { start, duration, exclude, show_hint_to_add_schedule: 1 } öffnet "Sendeplan hinzufügen" vorausgefüllt
function seriesScheduleUrl(project_id, studio_id, series_id, extra = {}) {
    const params = Object.fromEntries(Object.entries({ project_id, studio_id, series_id, ...extra })
        .filter(([, v]) => v !== undefined && v !== null && v !== ''));
    return 'series-schedule.cgi?' + new URLSearchParams(params).toString();
}

function showSeriesSchedule(project_id, studio_id, series_id, extra = {}) {
    loadUrl(seriesScheduleUrl(project_id, studio_id, series_id, extra));
}
