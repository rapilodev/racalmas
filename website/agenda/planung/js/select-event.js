if (window.namespace_select_event_js) throw "stop"; window.namespace_select_event_js = true;
"use strict";

// updateProjectStudioId(root): default.js
function updateSeriesId(){
    var elem=$('#selectEvent #selectSeries');
    if (elem.length==0)return;
    var seriesId = elem.val();
    $('#selectEvent #seriesId').attr('value', seriesId);
}

// angezeigte Auswahl; wird erst beim Übernehmen gelesen, so gilt auch eine vom Server vorausgewählte Sendung
function selectedEvent() {
    updateProjectStudioId('#selectEvent');
    updateSeriesId();
    return {
        project_id: $('#selectEvent #projectId').val(),
        studio_id:  $('#selectEvent #studioId').val(),
        series_id:  $('#selectEvent #seriesId').val(),
        event_id:   $('#selectEvent #eventId').val(),
    };
}

// Zeitraum (fromDate/tillDate) kommt fest vom Aufrufer; keine Jahresauswahl mehr (die Auswahl hat eine Suche)
function updateEventSelection(){
    updateProjectStudioId('#selectEvent');
    updateSeriesId();
    // die bisherige Sendung gehört nicht mehr zur neuen Sendereihe
    const event = document.querySelector('#selectEvent #eventId');
    if (event) event.value = '-1';
    var projectId = $('#selectEvent #projectId').val();
    var studioId  = $('#selectEvent #studioId').val();
    var seriesId  = $('#selectEvent #seriesId').val();
    var from_date = $('#selectEvent #fromDate').val();
    var till_date = $('#selectEvent #tillDate').val();
    var exclude_event_id = $('#selectEvent #excludeEventId').val();
    if (projectId == null) return;
    if (studioId  == null) return;
    if (seriesId  == null) return;
    //if (year      == null) return;
    const params = new URLSearchParams({
      project_id: getProjectId(),
      studio_id: getStudioId(),
      pid: projectId,
      sid: studioId,
      series_id: seriesId,
      ignore_preset: 1       // die gemerkte Auswahl darf die eben getroffene nicht ersetzen
    });
    if (from_date) params.set("from_date", from_date);
    if (till_date) params.set("till_date", till_date);
    if (exclude_event_id) params.set("exclude_event_id", exclude_event_id);
    if ($('#selectEvent #selectProjectStudio').length) params.set("select_project_studio", 1);
    if ($('#selectEvent #selectSeries').length) params.set("select_series", 1);
    let url = `select-event.cgi?${params.toString()}`;
    let elem=$("#selectEvent").parent();
    url = parseUrl(url);
    console.log(url);
    $(elem).load(url);
}

// gewählte Sendung für das nächste Mal merken
async function selectEventAction(){
    const { project_id, studio_id, series_id, event_id } = selectedEvent();
    if (!(event_id > 0)) return;
    await postJson('user-selected-event.cgi', {
        project_id: getProjectId(),
        studio_id: getStudioId(),
        series_id: getUrlParameter("series_id"),
        filter_project_studio: $('#selectEvent #selectProjectStudio').length ? 1 : 0,
        filter_series: $('#selectEvent #selectSeries').length ? 1 : 0,
        selected_project: project_id,
        selected_studio: studio_id,
        selected_series: series_id,
        selected_event: event_id
    });
}

// init function
window.calcms ??= {};
window.calcms.init_select_event = function(el) {
    console.log("init select_event")
    updateProjectStudioId('#selectEvent');
    updateSeriesId();
};
