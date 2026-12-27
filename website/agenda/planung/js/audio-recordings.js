if (window.namespace_audio_recordings_js) throw "stop"; window.namespace_audio_recordings_js = true;
"use strict";

function showProgress(){
    $('#progress').slideDown(() => $('#progress').addClass('progress-visible'));
    return false;
}

function hideProgress(){
    $('#progress').slideUp(() => $('#progress').removeClass('progress-visible'));
    return false;
}

function playAudio(path){
    var url='recordings/'+path;
    var win = window.open(url, '_blank');
}

function changeFile(fileInput){
    var file = fileInput.files[0];
    var size = file.size / (1000*1000);
    $('#uploadSize').html(size + " MB");
    const allowed = fileInput.accept.split(',');
    if (!allowed.some(extension => file.name.toLowerCase().endsWith(extension))){
        $('#uploadButton').hide();
        showError(tr('error_file_type', allowed.join(', ')));
    } else if (size < 1){
        $('#uploadButton').hide();
        showError(tr('error_file_too_small', 1));
    } else if (size > 700){
        $('#uploadButton').hide();
        showError(tr('error_file_too_large', 700));
    }else{
        $('#uploadButton').show();
        $('#uploadButton').focus();
    }
}

function showInfoAndReload(s) {
    $('#info').show();
    $('#info').html(s);
    window.location.reload();
}

function hideInfo() {
    $('#info').hide();
}
function hideError() {
    $('#error').hide();
}

function roundSize(size) {
    const MB = 1000 * 1000;
    var value = Math.round(size / MB);
    value += '';
    return value;
}

function uploadFile(uploadButton){
    hideInfo();
    hideError();
    showProgress();
    $.ajax({
        url: 'audio-recordings.cgi',
        type: 'POST',
        data: new FormData($('#audio_recordings_upload')[0]),
        cache: false,
        contentType: false,
        processData: false,
        xhr: function() {
            var start = Math.floor(Date.now()/1000);
            var update = start;
            var xhr = new window.XMLHttpRequest();
            $('#uploadButton').hide();
            if (xhr.upload) {
                $('#progress_done').html(0);
                $('#progress_todo').html(100);
                $('#progress_done').css("width", 0 + "%")
                $('#progress_todo').css("width", (100)+ "%")
                $('#progress_container').show();

                xhr.upload.addEventListener(
                    'progress',
                    function(data) {
                        if (!data.lengthComputable) return;
                        let now = Math.floor(Date.now()/1000);
                        if (now == update) return;
                        update = now;

                        let loaded = roundSize(data.loaded);
                        if (loaded == 0) return;
                        let total = roundSize(data.total);
                        let duration = now - start;
                        if (duration == 0) return;
                        let remaining = Math.round( (duration * data.total / data.loaded) - duration );
                        remaining = formatDuration(remaining);
                        duration = formatDuration(duration);

                        var perc = Math.round(100*loaded/total);
                        $('#progress_done').css("width", perc + "%")
                        $('#progress_todo').css("width", (100-perc)+ "%")
                        $('#progress_done').html(loaded + " MB");
                        $('#progress_todo').html(tr('label_time_left', remaining));
                        updateTabTitle();
                        document.title = `${perc}% · ${document.title}`;

                        let content = total + " MB<br>";
                         $('#progressLabel').html(content);
                    } ,
                    false
                );
            }
            return xhr;
        }
    }).fail(
        function(jqXHR, textStatus, errorThrown) {
            showError(jqXHR.responseJSON?.error || tr('label_error'));     // Meldung des Servers (uac::error_handler, Status 512)
            hideProgress();
            updateTabTitle();      // Fortschritt wieder aus dem Browser-Tab nehmen
            hideInfo();
            $('#uploadButton').show();
        }
    ).done(
        function(data) {
            hideProgress();
            updateTabTitle();      // Fortschritt wieder aus dem Browser-Tab nehmen
            hideError();
            $('#uploadButton').show();
            if (data.error) {
                showError(data.error);
            } else {
                showInfoAndReload(tr('label_upload_finished'));
        }
        }
    );
}

// Datei löschen, mit Rückfrage wie überall (confirmDelete)
function deleteFile(button) {
    const d = button.dataset;
    confirmDelete(d.path, async () => {
        const json = await postJson('audio-recordings.cgi', {
            action: 'delete',
            project_id: d.project_id, studio_id: d.studio_id, series_id: d.series_id, event_id: d.event_id, path: d.path,
        });
        if (!json) return;
        button.closest('tr')?.remove();
        jQuery('#audio_recordings').trigger('update', [true]);
        showInfo(loc.label_file_deleted ?? loc.button_delete);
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
        if (table.tBodies[0].rows.length) sortableTable(table, [
            { key: 'play', sorter: false }, { key: 'path' }, { key: 'created_by' },
            { key: 'created_at', sorter: 'data-sort', order: 'desc' },
            { key: 'size', sorter: 'data-sort' }, { key: 'event_duration' }, { key: 'audio_duration', sorter: 'data-sort' },
            { key: 'rms_left', sorter: 'data-sort' }, { key: 'rms_right', sorter: 'data-sort' },
            { key: 'processed' }, { key: 'mastered' }, { key: 'modified_at', sorter: 'data-sort', order: 'desc' },
            { key: 'delete', sorter: false },
        ].slice(0, table.tHead.rows[0].cells.length), { filter: false });
    }

    $('#uploadButton').on('click', function() {
        uploadFile(this);
        return false;
    });
    $('#uploadButton').hide();

    document.querySelectorAll('button.delete-recording').forEach(b => b.addEventListener('click', () => deleteFile(b)));

    $('#file').on('change', function() {
        changeFile(this);
        return false;
    });

    var number = 1 + Math.floor(11 * Math.random());
    $('#progress img').attr("src", "/agenda/planung/image/upload/bird" + number + ".gif");
};
