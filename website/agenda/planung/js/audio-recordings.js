if (window.namespace_audio_recordings_js) throw "stop"; window.namespace_audio_recordings_js = true;
"use strict";

var UPLOAD_MIN_MB = 1, UPLOAD_MAX_MB = 700;    // Obergrenze wie uac::init in audio-recordings.cgi
var audioUpload = { file: null, request: null };

function formatMegabytes(bytes) {
    return new Intl.NumberFormat(document.documentElement.lang || undefined, { maximumFractionDigits: 1 }).format(bytes / 1e6);
}

// Datei aus Auswahl oder Ablage pruefen und sofort hochladen
function selectAudioFile(file) {
    const input = document.getElementById('file');
    const allowed = input.accept.split(',');
    input.value = '';    // dieselbe Datei laesst sich nach einem Fehler erneut waehlen
    if (!file || audioUpload.request) return;
    let problem = '';
    if (!allowed.some(extension => file.name.toLowerCase().endsWith(extension))) problem = tr('error_file_type', allowed.join(', '));
    else if (file.size < UPLOAD_MIN_MB * 1e6) problem = tr('error_file_too_small', UPLOAD_MIN_MB);
    else if (file.size > UPLOAD_MAX_MB * 1e6) problem = tr('error_file_too_large', UPLOAD_MAX_MB);
    if (problem) return showError(problem);
    audioUpload.file = file;
    uploadFile();
}

// waehrend der Uebertragung: nur Fortschritt; danach wieder Ablage
function showUploading(uploading) {
    document.getElementById('drop_zone').hidden = uploading;
    document.getElementById('progress').hidden = !uploading;
    document.getElementById('cancelUpload').hidden = false;
    const pool = document.getElementById('pool');
    if (pool) pool.hidden = uploading;
    if (uploading) showUploadResult(null);
}

// Zustand im Browser-Tab, damit man ihn auch bei mehreren Tabs sieht; '' nimmt ihn wieder weg
function markTab(text) {
    updateTabTitle();
    if (text) document.title = `${text} \u00b7 ${document.title}`;
}

// Ergebnis bleibt auf der Seite und im Tab stehen, bis man es schliesst oder neu hochlaedt; ok null: ausblenden
function showUploadResult(ok, text = '', done = 'label_upload_finished') {
    const box = document.getElementById('upload_result');
    box.hidden = ok === null;
    box.className = ok ? 'ok' : 'failed';
    box.querySelector('sprite-icon').setAttribute('name', ok ? 'check' : 'error');
    box.querySelector('strong').textContent = ok === null ? '' : tr(ok ? done : 'label_upload_failed');
    box.querySelector('span').textContent = text;
    if (ok !== null) announce([box.querySelector('strong').textContent, text].filter(Boolean).join(': '), !ok);
    markTab(ok === null ? '' : ok ? `\u2713 ${tr(done === 'label_upload_finished' ? 'tab_upload_finished' : 'tab_pool_finished')}` : `\u2717 ${tr('label_upload_failed')}`);
}

// Anzeige ruhig halten: Balken laeuft mit, Zahlen ganz und hoechstens zweimal je Sekunde, Restzeit geglaettet
function showUploadProgress(event, state) {
    if (!event.lengthComputable) return;
    if (event.loaded >= event.total) return showProcessing();
    document.getElementById('progress_bar').value = 100 * event.loaded / event.total;
    const now = Date.now();
    if (now - state.time < 500) return;
    const rate = (event.loaded - state.loaded) / (now - state.time);    // Bytes je Millisekunde
    state.rate = state.rate ? 0.85 * state.rate + 0.15 * rate : event.loaded / (now - state.start);
    Object.assign(state, { time: now, loaded: event.loaded });
    const percent = Math.floor(100 * event.loaded / event.total);
    const wholeMB = bytes => formatMegabytes(Math.floor(bytes / 1e6) * 1e6);
    const parts = [`${percent} %`, tr('label_progress', wholeMB(event.loaded), wholeMB(event.total))];
    if (now - state.start >= 3000) parts.push(tr('label_time_left', formatDuration(timeLeft(state, event.total, now))));
    document.getElementById('progress_label').textContent = parts.join(' \u00b7 ');
    markTab(`${percent}%`);
    // vorgelesen wird nur jedes Viertel, sonst redet der Screenreader ununterbrochen
    const quarter = Math.floor(percent / 25);
    if (quarter > (state.quarter ?? 0)) { state.quarter = quarter; announce(parts.join(', ')); }
}

// Restzeit in Sekunden: zaehlt herunter und springt erst, wenn die Schaetzung deutlich abweicht
function timeLeft(state, total, now) {
    const estimate = (total - state.loaded) / state.rate / 1000;
    const shown = state.end ? (state.end - now) / 1000 : 0;
    if (shown <= 0 || Math.abs(estimate - shown) > Math.max(5, 0.2 * shown)) state.end = now + estimate * 1000;
    const seconds = Math.max(1, (state.end - now) / 1000);
    return seconds > 60 ? seconds : 10 * Math.ceil(seconds / 10);    // Sekunden in Zehnerschritten
}

// Datei ist uebertragen, der Server analysiert sie noch: abbrechen geht nicht mehr
function showProcessing() {
    const label = document.getElementById('progress_label');
    if (label.textContent !== tr('label_processing')) announce(tr('label_processing'));    // kommt von zwei Stellen
    document.getElementById('progress_bar').removeAttribute('value');
    document.getElementById('progress_label').textContent = tr('label_processing');
    document.getElementById('cancelUpload').hidden = true;
    markTab(tr('tab_processing'));
}

function uploadFile() {
    if (!audioUpload.file || audioUpload.request) return;
    const data = new FormData(document.getElementById('audio_recordings_upload'));
    data.set('upload', audioUpload.file);    // auch eine abgelegte Datei
    sendRecording(data, audioUpload.file.name);
}

// Datei aus dem Pool zuordnen: nichts zu uebertragen, der Server verarbeitet sie gleich
function addPoolFile(file) {
    if (audioUpload.request) return;
    const data = new FormData(document.getElementById('audio_recordings_upload'));
    data.delete('upload');
    data.set('action', 'pool_add');
    data.set('pool_file', file.key);
    togglePool(false);
    sendRecording(data, file.name, 'label_pool_finished');
    showProcessing();
}

// Hochladen oder Pool: senden, Ergebnis anzeigen, Liste nachladen
function sendRecording(data, name, done) {
    const request = audioUpload.request = new XMLHttpRequest();
    const start = Date.now();
    const state = { start, time: 0, loaded: 0, rate: 0, end: 0 };
    const finish = () => {
        audioUpload.request = null;
        markTab('');    // Fortschritt aus dem Browser-Tab nehmen
        showUploading(false);
    };
    request.upload.addEventListener('progress', e => showUploadProgress(e, state));
    request.upload.addEventListener('load', showProcessing);
    request.addEventListener('load', () => {
        let json = null;
        try { json = JSON.parse(request.responseText); } catch { /* Fehlerseite des Servers */ }
        if (request.status !== 200 || !json || json.error) {
            finish();
            return showUploadResult(false, json?.error || tr('label_error'));
        }
        finish();
        showUploadResult(true, name, done);
        refreshRecordings().catch(() => showUploadResult(true, `${name} \u2013 ${tr('label_list_not_updated')}`, done));
    });
    request.addEventListener('error', () => { finish(); showUploadResult(false, tr('label_error')); });
    request.addEventListener('abort', () => { finish(); showInfo(tr('label_upload_cancelled')); });
    document.getElementById('progress_bar').value = 0;
    document.getElementById('progress_label').textContent = tr('upload_start');
    showUploading(true);
    announce(tr('upload_start'));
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
    document.getElementById('cancelUpload').addEventListener('click', () => audioUpload.request?.abort());
    addUnsavedCheck(() => audioUpload.request !== null);    // Warnung beim Verlassen der Seite
}

// Datei löschen, mit Rückfrage wie überall (confirmDelete)
function deleteFile(button) {
    const d = button.dataset;
    const others = document.querySelectorAll('button.delete-recording').length > 1;
    const what = tr('ask_delete_recording', d.path) + (d.active && others ? ` ${tr('hint_delete_active')}` : '');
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

// Werte, Zeiten und Knoepfe der Tabellenzeilen
function initRecordingRows(table) {
    formatDates(table);
    table.querySelectorAll('.file-size').forEach(e => e.textContent = `${formatMegabytes(Number(e.dataset.bytes))} MB`);
    table.querySelectorAll('button.delete-recording').forEach(b => b.addEventListener('click', () => deleteFile(b)));
}

// nur sortieren, für Spaltenfilter sind es zu wenige; ohne Sortierung die Reihenfolge des Servers
function sortRecordings(table) {
    if (table.config) return jQuery(table).trigger('update', [true]);
    if (table.tBodies[0].rows.length) sortableTable(table, [
        { key: 'recording', sorter: false }, { key: 'created_at', sorter: 'data-sort', order: 'desc' },
        { key: 'length', sorter: 'data-sort' }, { key: 'details', sorter: false }, { key: 'delete', sorter: false },
    ].slice(0, table.tHead.rows[0].cells.length), { filter: false });
}

// Zeilen nach dem Hochladen vom Server holen, ohne die Seite neu zu laden
async function refreshRecordings() {
    const response = await fetch(window.location.href, { cache: 'no-store' });
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    const rows = page.querySelector('#audio_recordings tbody'), table = document.getElementById('audio_recordings');
    if (!response.ok || !rows?.rows.length) throw new Error('no recordings');
    table.tBodies[0].replaceWith(document.adoptNode(rows));
    initRecordingRows(table);
    sortRecordings(table);
}

// Liste der Pool-Dateien bei jedem Oeffnen frisch vom Server
function togglePool(open) {
    const toggle = document.getElementById('pool_toggle');
    if (!toggle) return;
    document.getElementById('pool_panel').hidden = !open;
    toggle.setAttribute('aria-expanded', open);
    if (open) loadPool();
}

async function loadPool() {
    const form = document.getElementById('audio_recordings_upload');
    const params = { action: 'pool_list' };
    for (const name of ['project_id', 'studio_id', 'series_id', 'event_id']) params[name] = form.elements[name].value;
    const json = await fetchJson(`audio-recordings.cgi?${new URLSearchParams(params)}`);
    if (!json) return;
    const table = document.getElementById('pool_files');
    table.hidden = !json.files.length;
    document.getElementById('pool_empty').hidden = !!json.files.length;
    table.tBodies[0].replaceChildren(...json.files.map(poolRow));
}

function poolRow(file) {
    const row = document.createElement('tr');
    const cell = (...content) => row.appendChild(document.createElement('td')).append(...content);
    const note = !file.ready ? 'label_pool_busy'
        : { here: 'label_pool_here', newer: 'label_pool_newer', used: 'label_pool_used' }[file.state];
    const hint = note ? Object.assign(document.createElement('span'), { className: 'pool-note', textContent: tr(note) }) : '';
    cell(file.name, hint);
    cell(`${formatMegabytes(file.size)} MB`);
    const date = Object.assign(document.createElement('span'), { className: 'fmt-datetime', textContent: file.modified });
    cell(date);
    formatDates(row);
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: tr('button_pool_select') });
    button.disabled = !file.ready || file.state === 'here';
    button.setAttribute('aria-label', `${tr('button_pool_select')}: ${file.name}`);
    button.addEventListener('click', () => addPoolFile(file));
    cell(button);
    return row;
}

// init function
window.calcms??={};
window.calcms.init_audio_recordings = async function(el){
    await loadLocalization();

    const table = document.getElementById('audio_recordings');
    if (table) {
        initRecordingRows(table);
        sortRecordings(table);
    }
    document.querySelector('#upload_result button')?.addEventListener('click', () => showUploadResult(null));
    initUploadForm();
    const poolDir = document.getElementById('pool_dir');
    if (poolDir) poolDir.closest('p').after(createCopyButton(poolDir,    // liefert jQuery
        { label: tr('button_copy_path'), icon: 'copy', className: 'text' }).attr('id', 'pool_copy').get(0));
    document.getElementById('pool_toggle')?.addEventListener('click', e => togglePool(e.currentTarget.getAttribute('aria-expanded') !== 'true'));
    document.getElementById('pool_reload')?.addEventListener('click', loadPool);
};
