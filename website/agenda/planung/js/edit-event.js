if (window.namespace_edit_event_js) throw "stop"; window.namespace_edit_event_js = true;
"use strict";

function updateCalendarLink() {
    var link=$('a#menu_calendar');
    var url=link.attr('href');
    var date=$('#start_date').attr('value');
    date=parseDateTime(date);
    date=formatDate(date);
    url=setUrlParameter(url, "date", date);
    link.attr('href',url);
}

function onDateModified() {
    var end = addMinutes($('#start_date').val(), $('#duration').val());
    $('#end_date').html(DTF.datetime(end));
    var startDate = parseDateTime($('#start_date').val());
    var weekday = getWeekday(startDate);
    $('#start_date_weekday').html(weekday);
    updateCalendarLink();
}

/* ------------------------------------------------------------ Dialog "Wiederholung übernehmen"
   Inhalt einer früheren Sendung (dieser Sendereihe oder beliebig) in die Sendung übernehmen, auch beim Anlegen.
   Auswahl: Fragment select-event.cgi, gelesen mit selectedEvent() (js/select-event.js). */
function selectRerun() {
    const content = `
        <fieldset class="rerun-source">
            <label class="check"><input type="radio" name="rerun_source" value="series" checked> ${escapeHtml(loc.label_rerun_select_old ?? '')}</label>
            <label class="check"><input type="radio" name="rerun_source" value="other"> ${escapeHtml(loc.label_rerun_select_other ?? '')}</label>
        </fieldset>
        <div id="import_rerun" class="editor"></div>`;
    const dlg = showDialog({
        title: escapeHtml(`${loc.label_overwrite_event ?? ''} ${loc.label_rerun ?? ''}`.trim()),
        width: 'min(48rem, 94vw)',
        content,
        buttons: {
            [loc.button_apply ?? 'OK']: () => copyFromEvent(),
            [loc.button_cancel ?? 'Cancel']: () => closeDialog(),
        },
    });
    const load = source => source === 'other'
        ? selectOtherEvent()
        : selectOldEventFromSeries();
    dlg.find('input[name=rerun_source]').on('change', e => load(e.target.value));
    dlg.find('#buttons button').first().addClass('primary');
    load('series');
}

function loadRerunSelection(params) {
    const eventId = getUrlParameter('event_id');      // fehlt beim Anlegen
    return loadHtmlFragment({
        url: 'select-event.cgi?' + new URLSearchParams({
            ...contextIds(),
            series_id: getUrlParameter('series_id'),
            ...(eventId ? { exclude_event_id: eventId } : {}),
            ...params,
        }),
        target: '#dialog #import_rerun',
    });
}

// Sendungen dieser Sendereihe bis zum Tag im Formular
function selectOldEventFromSeries() {
    const start = parseDateTime($('#start_date').val());
    return loadRerunSelection(start ? { till_date: formatDate(start) } : {});
}

function selectOtherEvent() {
    return loadRerunSelection({ select_project_studio: 1, select_series: 1 });
}

/* ------------------------------------------------------------ Dialog "Sendung einfügen"
   Sendung aus der Zwischenablage (js/event-heading.js copyEvent) als Vorlage oder als Wiederholung übernehmen.
   Das Audio wird erst nach dem Speichern bzw. Anlegen zugeordnet (copyPendingAudio). */
var pendingAudio = null;      // Quellsendung, deren Audio noch zuzuordnen ist

function pasteEvent() {
    const button = document.querySelector('.sidebar.action button.paste-event');
    let source = null;
    const insert = mode => {
        if (!source) return showError(tr('error_no_event_in_clipboard'));
        const audio = button.dataset.audio ? source : null;
        loadEvent(source.project_id, source.studio_id, source.series_id, source.event_id, () => {
            closeDialog();
            pendingAudio = audio;
            if (mode === 'rerun') updateCheckBox("#edit_event input[name='published']", 1);
            setUnsaved('event');
        }, mode);
    };
    const buttons = { [loc.button_paste_template]: () => insert('template') };
    if (button.dataset.rerun) buttons[loc.button_paste_rerun] = () => insert('rerun');
    buttons[loc.button_cancel] = () => closeDialog();
    const dlg = showDialog({
        title: escapeHtml(loc.button_paste_event),
        width: 'min(36rem, 94vw)',
        content: `<div class="editor">
            <input type="text" id="paste_target" autocomplete="off" placeholder="${escapeHtml(loc.hint_paste_event)}">
            <p id="paste_preview"></p>
            ${button.dataset.audio ? `<p>${escapeHtml(loc.hint_paste_audio)}</p>` : ''}
        </div>`,
        buttons,
    });
    dlg.find('#paste_target').on('paste', e => {
        e.preventDefault();
        const html = e.originalEvent.clipboardData.getData('text/html');
        const ref = new DOMParser().parseFromString(html, 'text/html')
            .querySelector('[data-calcms-event]')?.dataset.calcmsEvent ?? '';
        const found = ref.match(/^(\d+),(\d+),(\d+),(\d+)$/);
        const [, project_id, studio_id, series_id, event_id] = found ?? [];
        source = found ? { project_id, studio_id, series_id, event_id } : null;
        dlg.find('#paste_preview').text(found
            ? e.originalEvent.clipboardData.getData('text/plain')
            : tr('error_no_event_in_clipboard'));
    }).trigger('focus');
}

async function copyPendingAudio(target) {
    if (!pendingAudio) return;
    const source = pendingAudio;
    pendingAudio = null;
    const json = await postJson('audio-recordings.cgi', {
        action: 'copy',
        ...target,
        source_project_id: source.project_id,
        source_studio_id: source.studio_id,
        source_series_id: source.series_id,
        source_event_id: source.event_id,
    });
    if (json?.status === 'copied') showInfo(tr('label_audio_copied'));
}

// gewählte Sendung in das Formular übernehmen (Felder werden ersetzt, gespeichert wird erst mit "Speichern")
function copyFromEvent() {
    const { project_id, studio_id, series_id, event_id } = selectedEvent();
    if (!(event_id > 0)) return showError(loc.label_no_event_selected ?? 'no valid event selected');
    loadEvent(project_id, studio_id, series_id, event_id, function() {
        closeDialog();
        pendingAudio = null;
        updateCheckBox( "#edit_event input[name='published']", 1);
        setUnsaved('event');
    });
    return 1;
}

/* ------------------------------------------------------------ Dialog "Sendereihe ändern"
   Sendung einer anderen Sendereihe zuordnen. Auswahl: Fragment select-series.cgi (schreibt in #changeSeriesId). */
async function selectChangeSeries(resultSelector) {
    const dlg = showDialog({
        title: escapeHtml(loc.button_assign_series ?? ''),
        width: 'min(48rem, 94vw)',
        content: `<div id="changeSeriesContainer"></div><input type="hidden" id="changeSeriesId" value="-1">`,
        buttons: {
            [loc.button_assign ?? 'OK']: () => changeSeries(),
            [loc.button_cancel ?? 'Cancel']: () => closeDialog(),
        },
    });
    dlg.find('#buttons button').first().addClass('primary');
    var url='select-series.cgi?' + new URLSearchParams({
        project_id : getProjectId(),
        studio_id : getStudioId(),
        series_id : getUrlParameter('series_id'),
        result_elem_id: resultSelector,
        select_series: 1,
    }).toString();
    await loadHtmlFragment({ url: url, target: '#dialog #changeSeriesContainer' });
    $('#dialog #selectSeries').removeClass('panel');
}

async function changeSeries() {
    var projectId= $('#selectSeries #projectId').val() ?? getProjectId();
    var studioId= $('#selectSeries #studioId').val() ?? getStudioId();
    var seriesId= getUrlParameter('series_id');
    var eventId= getUrlParameter('event_id');
    var newSeriesId= $('#changeSeriesId').val();
    if (!(newSeriesId > 0)) return showError(loc.label_no_series_selected ?? 'no series selected');
    let json = await postJson("series.cgi", {
        action: "reassign_event",
        project_id : projectId,
        studio_id : studioId,
        series_id : seriesId,
        event_id : eventId,
        new_series_id: newSeriesId,
    });
    if (!json) return false;
    closeDialog();
    loadUrl("broadcast.cgi?" + new URLSearchParams({
        action: "edit",
        project_id : projectId,
        studio_id : studioId,
        series_id : newSeriesId,
        event_id : eventId,
    }).toString());
    return false;
}

var durationUpdated=0;
function updateDuration(selector, value) {
    $(selector+" option").each(function() {
        if ($(this).attr('value')==value) {
            $(this).attr('selected','selected');
            durationUpdated=1;
        }else{
            $(this).removeAttr('selected');
        }
    })
    if(durationUpdated==0) {
        $(selector).append('<option value="'+value+'">'+value+'</option>');
    }
}

function updateImage(filename) {
    if (filename == null) {
        throw new Error("cannot update image");
    }
    filename = filename.replace(/^https?:\/\//, "//");
    let input = document.querySelector("form > div#edit_event input.image");
    let button = document.querySelector("form > div#edit_event button.select-image");
    input.value = filename;
    button.querySelector('img').replaceWith(
        icon(getProjectId(), getStudioId(), filename)
    );
}

function updateCheckBox(selector, value) {
    $(selector).attr('value', value)
    if (value==1) {
        $(selector).prop( "checked", true );
    } else {
        $(selector).prop( "checked", false );
    }
    syncEventStatus();
    syncProduction();
}

/* ------------------------------------------------------------ Status
   Eine Auswahl (#event_status) für die Felder "draft", "published" und "archived". Die Felder gibt es nur mit dem jeweiligen Recht;
   eine Auswahl, die ein Feld ohne Recht ändern müsste, ist gesperrt. */
var EVENT_STATUS = {
    draft:       { draft: 1, published: 0, archived: 0 },
    unpublished: { draft: 0, published: 0, archived: 0 },
    published:   { draft: 0, published: 1, archived: 0 },
    archived:    { draft: 0, published: 1, archived: 1 },       // archiviert heißt immer auch veröffentlicht
};
var isNewEvent = () => (getUrlParameter('action') ?? '').startsWith('show_new_event');
var statusFlag = name => document.querySelector(`#event_flags input[name="${name}"]`);

// Wert eines Felds, ohne Recht der gespeicherte
const flagValue = name => statusFlag(name)?.checked ?? document.getElementById('event_flags')?.dataset[name] === '1';

function eventStatus() {
    if (flagValue('draft')) return 'draft';
    if (!flagValue('published')) return 'unpublished';
    return flagValue('archived') ? 'archived' : 'published';
}

// Felder -> Auswahl, Erklärung, Kopfzeile
function syncEventStatus() {
    const select = document.getElementById('event_status');
    if (!select) return;
    const now = eventStatus();
    document.getElementById('event_status_field').hidden = !['draft', 'published', 'archived'].some(statusFlag);
    for (const option of select.options)
        option.disabled = option.value !== now && Object.entries(EVENT_STATUS[option.value]).some(([name, on]) => !!on !== flagValue(name) && !statusFlag(name));
    select.value = now;
    document.getElementById('event_status_hint').textContent = document.getElementById('event_status_hint').dataset[now] ?? '';
    setEventStatus(isNewEvent() ? '' : now);           // Kopfzeile (js/page-head.js); eine neue Sendung hat noch keinen Status
}

// Zählung einer Wiederholung neben der Folge, wie in der Sendungsliste (list-events.js recurrence): a = erste Ausstrahlung in der Reihe, b = zweite.
// Der Server zählt beim Speichern (series::update_recurring_events); bis dahin steht dort "?"
function syncRecurrence(isRerun) {
    const field = document.getElementById('event_recurrence_field'), out = document.getElementById('event_recurrence');
    if (!field || !out) return;
    const open = !out.dataset.count && (isNewEvent() || out.dataset.pending === '1');
    field.hidden = !isRerun && !out.dataset.count;
    out.dataset.title ??= out.title;
    out.textContent = out.dataset.count || (open ? '?' : 'a');
    out.title = open ? out.dataset.open : out.dataset.title;
}
function setRecurrence(count, pending) {
    const out = document.getElementById('event_recurrence');
    if (out) { out.dataset.count = count ?? ''; out.dataset.pending = pending ? '1' : ''; }
}
// Folge für Titel: "#3b"
const episodeLabel = episode => episode ? ` #${episode}${document.getElementById('event_recurrence')?.dataset.count ?? ''}` : '';

// Auswahl "live / Vorproduktion", Badge "Wiederholung" und Bereich "Vorproduktion" zu den versteckten Feldern
function syncProduction() {
    const value = flagValue;
    const select = document.getElementById('event_live'), rerun = document.getElementById('event_rerun');
    if (select) select.value = value('live') ? '1' : '0';
    if (rerun) {
        rerun.hidden = !value('rerun');
        if (rerun.dataset.first) rerun.title = `${rerun.dataset.first}, ${DTF.datetime(rerun.dataset.start)}`;
    }
    syncRecurrence(value('rerun'));
    calcms.playout.renderEventAudio(value('live') ? 1 : 0);
}

function onEventStatus(e) {
    const flags = EVENT_STATUS[e.target.value];
    for (const name in flags) if (statusFlag(name)) updateCheckBox(`#event_flags input[name='${name}']`, flags[name]);
}

function checkExcerptField() {
    var elem=$('textarea[name="excerpt"]');
    if (elem.length==0) return 0;
    var length = elem.val().length;
    if (length > 250) {
        $('#excerpt_too_long').show();
    }else{
        $('#excerpt_too_long').hide();
    }
    return 1;
}

function checkExcerptExtensionField() {
    var elem=$('textarea[name="user_excerpt"]');
    if (elem.length==0) return 0;
    var length = elem.val().length;
    if (length > 250) {
        $('#excerpt_extension_too_long').show();
    }else{
        $('#excerpt_extension_too_long').hide();
    }
    return 1;
}

function checkFields() {
    if (checkExcerptField()) {
        $('textarea[name="excerpt"]').on("keyup", function() {
            checkExcerptField();
        });
    }
    if (checkExcerptExtensionField()) {
        $('textarea[name="user_excerpt"]').on("keyup", function() {
            checkExcerptExtensionField();
        });
    }
}

function getEventTitle(){
    const title = document.getElementById('title');
    const series  = title.querySelector('#series_name')?.textContent.trim() || '';
    const name    = title.querySelector('input[name="title"]')?.value.trim() || '';
    const episode = title.querySelector('input[name="episode"]')?.value.trim() || '';
    const result = `${series}${name ? ' - ' + name : ''}${episodeLabel(episode)}`;
    return result;
}

// Browser-Tab: "Titel #5 · Sendereihe · Datum", neue Sendungen mit "Neu:" davor
function updateEventTabTitle() {
    const main = document.getElementById('content');
    const value = name => document.querySelector(`#edit_event [name="${name}"]`)?.value.trim() || '';
    const episode = value('episode');
    const name = [value('title'), value('user_title')].filter(Boolean).join(': ') + episodeLabel(episode);
    const series = document.getElementById('series_name')?.textContent.trim();
    if (value('start')) main.dataset.tabDate = value('start');
    const prefix = isNewEvent() ? tr('tab_new_event') + ': ' : '';
    setTabTitle(prefix + [name.trim(), series].filter(Boolean).join(' · '));
    setCrumb({ event: prefix + name.trim() });
}

function currentEventHeading() {
    const field = name => document.querySelector(`#edit_event [name="${name}"]`)?.value || '';
    return eventHeading({
        start: field('start'),
        series: document.getElementById('series_name')?.dataset.name,
        title: field('title'),
        userTitle: field('user_title'),
        episode: field('episode'),
        recurrence: document.getElementById('event_recurrence')?.dataset.count,
    });
}

function copyEventHeading() {
    return copyEventText(currentEventHeading());
}

function copyEventContent() {
    const val = name => document.querySelector(`#edit_event textarea[name="${name}"]`)?.value || '';
    const body = [val('excerpt'), val('user_excerpt'), val('topic'), '', val('content')]
        .filter((v, i) => v || i === 3).join("\n").trim();
    return copyEventText(body && body + "\n");
}

function deleteFromSchedule(project_id, studio_id, series_id, start) {
    // Planung der Sendereihe: Dialog "Sendeplan hinzufügen" mit Ausnahme für diesen Termin
    loadUrl( 'series-schedule.cgi?' + new URLSearchParams({
        project_id: project_id,
        studio_id: studio_id,
        series_id: series_id,
        start: start,
        exclude: 1,
        show_hint_to_add_schedule: 1
    }).toString());
}

// Sendung in den Editor laden. mode 'template' (einfügen als Vorlage): nur Inhalte, Bild und live, die übrigen
// Angaben der Sendung bleiben. asRerun (Standard true bzw. mode 'rerun', "von Sendung übernehmen"): als
// Wiederholung - der Server setzt dann alle Status auf 0 und rerun auf 1. Beginn und Dauer bleiben (Sendeplatz), die Folge kommt immer von der
// Quelle. Nach dem Speichern die eigene Sendung mit asRerun=false neu laden,
// sonst zeigt der Editor die Status falsch an und das nächste Speichern schriebe sie so in die Datenbank.
async function loadEvent(projectId,studioId,seriesId,eventId, callback, mode = true) {
    const template = mode === 'template';
    const asRerun = !template && mode !== false;
    var url="broadcast.cgi?" + new URLSearchParams({
        action: "get_json",
        project_id : getProjectId(),
        studio_id : getStudioId(),
        series_id : getUrlParameter('series_id'),
        source_project_id : projectId,
        source_studio_id : studioId,
        source_series_id : seriesId,
        event_id : eventId,
        json: 1,
        get_rerun: asRerun ? 1 : 0,
    }).toString();
    let response = await fetch(url, {
        method: 'GET',
        cache: "no-store",
    });
    let json = await response.json();
    if (json.error) return showError(json.error);
    var event = json;
    // Quelle der Wiederholung: der Server merkt sich beim Speichern Erstsendung und Folge
    $("#edit_event input[name='source_event_id']").val(asRerun ? eventId : '');
    // .val() statt .attr('value'): sonst bleibt ein bereits bearbeitetes Feld unverändert
    $("#edit_event input[name='title']").val(event.title ?? '');
    $("#edit_event input[name='user_title']").val(event.user_title ?? '');
    updateCheckBox( "#edit_event input[name='live']", event.live);
    if (!template) {
        $("#edit_event input[name='episode']").val(event.episode ?? '');
        setRecurrence(asRerun ? '' : event.recurrence_count_alpha, asRerun);
        updateCheckBox( "#edit_event input[name='published']", event.published);
        updateCheckBox( "#edit_event input[name='archived']", event.archived);
        updateCheckBox( "#edit_event input[name='rerun']", event.rerun);
        updateCheckBox( "#edit_event input[name='draft']", event.draft);
    }
    // "of" statt "in": "in" lieferte die Indizes 0..3, die Texte wurden nie übernommen
    for (let field of ['excerpt', 'user_excerpt', 'topic', 'content']) {
        $(`#edit_event textarea[name='${field}']`).val(event[field] ?? '').trigger('change');
    }
    $("#edit_event input[name='content_format']").val(event.content_format || 'markdown');     // Format von topic und content
    if (event.image && document.querySelector("form > div#edit_event input.image")) updateImage(event.image);
    $("#edit_event input[name='podcast_url']").val(event.podcast_url ?? '');
    // Archiv und Playout setzen externe Prozesse: beim Kopieren nie übernehmen, nur beim Neuladen der eigenen Sendung
    if (mode === false) $("#edit_event input[name='archive_url']").val(event.archive_url ?? '');
    if (!template && !asRerun) updateDuration("#edit_event #duration", event.duration);
    if (eventId != getUrlParameter('event_id')) $('#copy_event_line').hide();
    if (callback != null) callback();
    //showInfo("event loaded");
}

async function modifyEvent(params, callback) {
    let json = await postJson('broadcast.cgi', params);
    if (!json) return;
    callback(json);
}

// Nach dem Anlegen: zurueck in den Kalender bzw. die Sendungsliste, von dem aus angelegt wurde
// (history.js returnTarget), sonst die neue Sendung im Editor oeffnen.
function createEvent(selector, action) {
    let params = formToParams(document.querySelector(selector));
    params.append('action', action);
    modifyEvent(params, async function(doc) {
        if (doc.status != 'created') {
            showError(doc.error ?? tr('label_error'));
            return 1;
        }
        showInfo(loc.label_event_created);
        if (doc.audio_copied) showInfo(tr('label_audio_copied'));
        const { project_id, studio_id, series_id, event_id } = doc.entry;
        await copyPendingAudio({ project_id, studio_id, series_id, event_id });
        leavePage();
        const target = returnTarget();
        if (target) return goTo(target);
        const event = doc.entry;
        loadUrl("broadcast.cgi?" + new URLSearchParams({
            action: "edit",
            project_id : event.project_id,
            studio_id : event.studio_id,
            series_id : event.series_id,
            event_id : event.event_id,
        }).toString());
    });
}

function createEventForSeries(selector) {
    createEvent(selector, 'create_event');
}

function createEventFromSchedule(selector) {
    createEvent(selector, 'create_event_from_schedule');
}

async function saveEvent(selector, action) {
    const form = document.querySelector(selector);
    let params = formToParams(form);
    // Status-Checkboxen immer nach ihrem Haken senden (1/0), unabhängig vom value-Attribut, das der Klick-Handler
    // in init_edit_event umschaltet - bricht die Initialisierung ab, würde sonst der alte Wert gespeichert
    form.querySelectorAll('input[type="checkbox"][name]').forEach(cb => params.set(cb.name, cb.checked ? '1' : '0'));
    params.append("action", action);
    modifyEvent(params, async function(json) {
        if (json.status != "saved") return showError(json.error);
        clearUnsaved();
        showInfo(loc.label_saved);
        if (json.audio_copied) showInfo(tr('label_audio_copied'));
        await copyPendingAudio({ ...contextIds(), series_id: getUrlParameter('series_id'), event_id: getUrlParameter('event_id') });
        loadEvent(
            getProjectId(),
            getStudioId(),
            getUrlParameter('series_id'),
            getUrlParameter('event_id'),
            null,
            false     // gespeicherte Werte zeigen, nicht als Wiederholung
        );
    });
}

async function deleteEvent(selector) {
    const title = [$('#edit_event input[name=series_name]').val(), $('#edit_event input[name=title]').val()].filter(Boolean).join(' - ');
    confirmDelete(tr('ask_delete_event', title), function() {
        let params = formToParams(document.querySelector(selector));
        params.append('action','delete');
        modifyEvent(params, function(json) {
            if (json.status == "deleted") {
                showInfo(loc.label_event_deleted);
                leavePage();
                $('#content').remove();
                getBack();
            } else showError(json.error);
        })
    });
}

function uploadRecording(project_id, studio_id, series_id, event_id) {
    loadUrl("audio-recordings.cgi?" + new URLSearchParams({
        action: "show",
        project_id : project_id,
        studio_id : studio_id,
        series_id : series_id,
        event_id : event_id,
    }).toString());
}

function downloadRecording(project_id, studio_id, series_id, event_id) {
    loadUrl("broadcast.cgi?" + new URLSearchParams({
        action: "download",
        project_id : project_id,
        studio_id : studio_id,
        series_id : series_id,
        event_id : event_id
    }).toString());
}

// Hilfetexte als Tooltip an die Felder des Sendungseditors haengen (applyHelpTexts in default.js)
async function loadHelpTexts () {
    await applyHelpTexts('calcms_events');
    // Hilfetexte der versteckten Felder an die Auswahl bzw. das Badge, die sie ersetzen
    const show = (target, names) => {
        const el = document.getElementById(target), text = names.map(n => statusFlag(n)?.title).filter(Boolean).join('\n');
        const label = el?.closest('div')?.querySelector('label');
        if (el && text) { el.title = text; if (label && el.tagName === 'SELECT') label.title = text; }
    };
    show('event_status', ['draft', 'published', 'archived']);
    show('event_live', ['live']);
}

// Folgenfeld: ist es leer, beim Anklicken, Hineinspringen oder Leeren den Vorschlag (datalist, nächste freie Folge)
// aufklappen - von selbst tun das nicht alle Browser. showPicker() braucht eine Nutzeraktion, sonst still ignorieren.
// root: Element oder jQuery-Objekt (Init-Funktionen bekommen $el, siehe initComponents in default.js)
function showEpisodeSuggestion(root = document) {
    root = root?.jquery ? root[0] : root;
    (root ?? document).querySelectorAll('input[name="episode"][list]').forEach(input => {
        const open = () => {
            if (input.value.trim() !== '' || !input.list?.options.length) return;
            try { input.showPicker?.(); } catch { /* ohne Nutzeraktion oder nicht unterstützt */ }
        };
        ['click', 'focus', 'input'].forEach(type => input.addEventListener(type, open));
    });
}

// init function
window.calcms??={};
window.calcms.init_edit_event = async function(el) {
    await loadLocalization('playout');
    document.querySelectorAll('.msg .fmt-datetime').forEach(e => formatDates(e.parentElement));   // Hinweis Übernahme
    showDateTimePicker('#start_date');
    onDateModified();
    showEpisodeSuggestion(el);
    $('input[type="checkbox"]').click( function() {
        if ($(this).attr('value')=='1') {
            $(this).attr('value','0');
        }else{
            $(this).attr('value','1');
        }
    });
    if($('#calendar').length == 0) $('#back_to_calendar').hide();
    checkFields();
    loadHelpTexts();
    registerImageHandler();
    document.getElementById('event_status')?.addEventListener('change', onEventStatus);
    document.getElementById('event_live')?.addEventListener('change', e => updateCheckBox("#event_flags input[name='live']", e.target.value));
    syncEventStatus();
    syncProduction();
    const showTitle = () => { set_breadcrumb(getEventTitle()); updateEventTabTitle(); };
    // ungespeicherte Änderungen: Hinweis in der Kopfzeile und Rückfrage beim Verlassen (page-leave-handler.js)
    $('#edit_event').closest('form').on('input change', e => {
        showTitle();
        if (e.originalEvent) setUnsaved('event');
    });
    showTitle();
}
