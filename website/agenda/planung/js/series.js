if (window.namespace_series_js) throw "stop"; window.namespace_series_js = true;
"use strict";

// Adresse einer Sendereihe (series.cgi?action=show_series); tab z. B. '#tabs-schedule'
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
