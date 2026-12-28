if (window.namespace_audio_recordings_js) throw "stop"; window.namespace_audio_recordings_js = true;
"use strict";

var UPLOAD_MIN_MB = 1, UPLOAD_MAX_MB = 700;    // Obergrenze wie uac::init in audio-recordings.cgi
var audioUpload = { file: null, request: null };

function formatMegabytes(bytes) {
    return new Intl.NumberFormat(document.documentElement.lang || undefined, { maximumFractionDigits: 1 }).format(bytes / 1e6);
}

// Datei aus Auswahl oder Ablage pruefen und zum Hochladen anbieten
function selectAudioFile(file) {
    const allowed = document.getElementById('file').accept.split(',');
    let problem = '';
    if (!file) problem = null;
    else if (!allowed.some(extension => file.name.toLowerCase().endsWith(extension))) problem = tr('error_file_type', allowed.join(', '));
    else if (file.size < UPLOAD_MIN_MB * 1e6) problem = tr('error_file_too_small', UPLOAD_MIN_MB);
    else if (file.size > UPLOAD_MAX_MB * 1e6) problem = tr('error_file_too_large', UPLOAD_MAX_MB);
    if (problem) showError(problem);
    audioUpload.file = problem === '' ? file : null;
    document.getElementById('upload_selection').hidden = !audioUpload.file;
    if (!audioUpload.file) return;
    document.getElementById('upload_name').textContent = `${file.name} (${formatMegabytes(file.size)} MB)`;
    document.getElementById('uploadButton').focus();
}

// waehrend der Uebertragung: nur Fortschritt; danach wieder Ablage
function showUploading(uploading) {
    document.getElementById('drop_zone').hidden = uploading;
    document.getElementById('upload_selection').hidden = uploading || !audioUpload.file;
    document.getElementById('progress').hidden = !uploading;
    document.getElementById('cancelUpload').hidden = false;
}

function showUploadProgress(event, start) {
    if (!event.lengthComputable) return;
    const bar = document.getElementById('progress_bar'), label = document.getElementById('progress_label');
    if (event.loaded >= event.total) return showProcessing();
    const percent = Math.floor(100 * event.loaded / event.total);
    const seconds = (Date.now() - start) / 1000;
    const remaining = Math.max(1, Math.round(seconds * (event.total - event.loaded) / event.loaded));
    bar.value = percent;
    label.textContent = [`${percent} %`, tr('label_progress', formatMegabytes(event.loaded), formatMegabytes(event.total)),
        tr('label_time_left', formatDuration(remaining))].join(' \u00b7 ');
    updateTabTitle();
    document.title = `${percent}% \u00b7 ${document.title}`;
}

// Datei ist uebertragen, der Server analysiert sie noch: abbrechen geht nicht mehr
function showProcessing() {
    document.getElementById('progress_bar').removeAttribute('value');
    document.getElementById('progress_label').textContent = tr('label_processing');
    document.getElementById('cancelUpload').hidden = true;
}

function uploadFile() {
    if (!audioUpload.file || audioUpload.request) return;
    const data = new FormData(document.getElementById('audio_recordings_upload'));
    data.set('upload', audioUpload.file);    // auch eine abgelegte Datei
    const request = audioUpload.request = new XMLHttpRequest();
    const start = Date.now();
    const finish = () => {
        audioUpload.request = null;
        updateTabTitle();    // Fortschritt aus dem Browser-Tab nehmen
        showUploading(false);
    };
    request.upload.addEventListener('progress', e => showUploadProgress(e, start));
    request.upload.addEventListener('load', showProcessing);
    request.addEventListener('load', () => {
        let json = null;
        try { json = JSON.parse(request.responseText); } catch { /* Fehlerseite des Servers */ }
        finish();
        if (request.status !== 200 || !json || json.error) return showError(json?.error || tr('label_error'));
        showInfo(tr('label_upload_finished'));
        window.location.reload();
    });
    request.addEventListener('error', () => { finish(); showError(tr('label_error')); });
    request.addEventListener('abort', () => { finish(); showInfo(tr('label_upload_cancelled')); });
    document.getElementById('progress_bar').value = 0;
    document.getElementById('progress_label').textContent = tr('upload_start');
    showUploading(true);
    request.open('POST', 'audio-recordings.cgi');
    request.setRequestHeader('Accept', 'application/json');
    request.send(data);
}

function initUploadForm() {
    const input = document.getElementById('file');
    if (!input) return;
    const zone = document.getElementById('drop_zone');
    input.addEventListener('change', () => selectAudioFile(input.files[0]));
    zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('drag'); });
    zone.addEventListener('dragleave', e => { if (!zone.contains(e.relatedTarget)) zone.classList.remove('drag'); });
    zone.addEventListener('drop', e => { e.preventDefault(); zone.classList.remove('drag'); selectAudioFile(e.dataTransfer?.files?.[0]); });
    // neben der Ablage fallen gelassene Dateien nicht im Browser oeffnen
    for (const type of ['dragover', 'drop']) document.addEventListener(type, e => e.preventDefault());
    document.getElementById('uploadButton').addEventListener('click', uploadFile);
    document.getElementById('cancelUpload').addEventListener('click', () => audioUpload.request?.abort());
    addUnsavedCheck(() => audioUpload.request !== null);    // Warnung beim Verlassen der Seite
}

// Datei löschen, mit Rückfrage wie überall (confirmDelete)
function deleteFile(button) {
    const d = button.dataset;
    const others = document.querySelectorAll('button.delete-recording').length > 1;
    const what = d.active && others ? `${d.path} \u2013 ${tr('hint_delete_active')}` : d.path;
    confirmDelete(what, async () => {
        const json = await postJson('audio-recordings.cgi', {
            action: 'delete',
            project_id: d.project_id, studio_id: d.studio_id, series_id: d.series_id, event_id: d.event_id, path: d.path,
        });
        if (!json) return;
        showInfo(tr('label_file_deleted'));
        window.location.reload();    // eine andere Aufnahme kann jetzt aktiv sein
    });
}

// init function
window.calcms??={};
window.calcms.init_audio_recordings = async function(el){
    await loadLocalization();

    // Aufnahmen: nur sortieren, für Spaltenfilter sind es zu wenige; ohne Sortierung die Reihenfolge des Servers
    const table = document.getElementById('audio_recordings');
    if (table) {
        formatDates(table);
        table.querySelectorAll('.file-size').forEach(e => e.textContent = `${formatMegabytes(Number(e.dataset.bytes))} MB`);
        if (table.tBodies[0].rows.length) sortableTable(table, [
            { key: 'recording', sorter: false }, { key: 'created_at', sorter: 'data-sort', order: 'desc' },
            { key: 'length', sorter: 'data-sort' }, { key: 'details', sorter: false }, { key: 'delete', sorter: false },
        ].slice(0, table.tHead.rows[0].cells.length), { filter: false });
    }

    document.querySelectorAll('button.delete-recording').forEach(b => b.addEventListener('click', () => deleteFile(b)));
    initUploadForm();
};
