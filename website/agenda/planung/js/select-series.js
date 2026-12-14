if (window.namespace_select_series_js) throw "stop"; window.namespace_select_series_js = true;
"use strict";

function parseUrl(url) {
    return url.toString();
}

// updateProjectStudioId(root): default.js

function updateSeriesSelection(resultElemId) {
    updateProjectStudioId('#selectSeries');

    var projectId = $('#selectSeries #projectId').val();
    var studioId = $('#selectSeries #studioId').val();
    var seriesId = $('#selectSeries #selectSeriesId').val();

    if (projectId == null) return;
    if (studioId == null) return;
    if (seriesId == null) return;

    const params = new URLSearchParams({
        project_id: getProjectId(),
        studio_id: getStudioId(),
        pid: projectId,
        sid: studioId,
        series_id: seriesId,
        result_elem_id: resultElemId,
        select_series: 1
    });
    const $elem = $('#selectSeries #selectProjectStudio');
    if ($elem.length) {
        params.append('select_project_studio', '1');
    }
    let url = `select-series.cgi?${params.toString()}`;
    console.log(url);

    var elem = $("#selectSeries").parent();
    $(elem).load(url);
}

function selectSeriesAction(resultElemId) {
    var seriesId = $('#selectSeries #selectSeriesId').val();
    $('#' + resultElemId).val(seriesId);
    $('#' + resultElemId).trigger('change');
}

// init function
window.calcms ??= {};
window.calcms.init_select_series = function(el) {
    updateProjectStudioId('#selectSeries');
    console.log("yes")
};
