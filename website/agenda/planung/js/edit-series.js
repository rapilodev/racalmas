if (window.namespace_edit_series_js) throw "stop"; window.namespace_edit_series_js = true;
"use strict";

// Vorlage einer Sendereihe anzeigen/bearbeiten (series.cgi?action=show_series).
// Weitere Seiten der Sendereihe: js/series-schedule.js (Planung), js/list-events.js (Sendungen),
// js/series-members.js (Redaktion)

function loadSeries(projectId, studioId, seriesId) {
    showSeries(projectId, studioId, seriesId);
}

/* ------------------------------------------------------------ Vorlage */

// ungespeicherte Änderungen der Vorlage: page-leave-handler.js warnt beim Verlassen
function setDirty(key, dirty) {
    setUnsaved(key, dirty);
    if (key === 'template') document.getElementById('save_series')?.classList.toggle('dirty', dirty);
}

async function saveSeries(selector, action) {
    const form = document.querySelector(selector);
    if (!form) return;
    missingTemplateFields(form).forEach(f => { f.value = ''; });      // nur Leerzeichen gilt nicht als ausgefüllt
    if (!form.reportValidity()) return;
    let params = formToParams(form);
    params.append("action", action);
    let json = await postJson("series.cgi", params);
    if (!json) return;
    if (json.status != 'series saved') return showError(tr('label_error'));
    setDirty('template', false);
    showInfo(tr('label_saved'));
    // Titel und Seitenleiste zeigen den alten Namen: nur neu laden, wenn er sich geändert hat
    const name = form.elements.series_name?.value, title = form.elements.title?.value;
    if (form.dataset.name !== name || form.dataset.title !== title) {
        form.dataset.name = name; form.dataset.title = title;
        const head = [name === '_single_' ? tr('single_events') : name, title].filter(Boolean).join(' - ');
        if (head) { set_breadcrumb(head); setTabTitle(`${tr('tab_template')}: ${head}`); }
    }
}

// Pflichtangaben der Vorlage (required im Template; der Server prüft dieselben, series.cgi check_template)
const missingTemplateFields = form => [...form.querySelectorAll('[required]')].filter(f => !f.value.trim());

function showMissingTemplateFields(form) {
    const hint = document.getElementById('template_missing'), missing = missingTemplateFields(form);
    if (!hint) return;
    hint.hidden = !missing.length;
    const label = f => f.closest('div')?.querySelector('label')?.textContent.trim();
    hint.textContent = missing.length ? tr('hint_template_missing', missing.map(label).join(', ')) : '';
}

function initTemplateForm() {
    const form = document.getElementById('edit_series');
    if (!form) return;
    form.dataset.name = form.elements.series_name?.value ?? '';
    form.dataset.title = form.elements.title?.value ?? '';

    const mark = () => setDirty('template', true);
    form.addEventListener('input', mark);
    form.addEventListener('change', mark);
    form.addEventListener('input', () => showMissingTemplateFields(form));
    showMissingTemplateFields(form);
    // Bildauswahl setzt das versteckte Feld ohne Event
    form.querySelector('button.select-image')?.addEventListener('click', () => {
        const input = form.elements.image, before = input?.value;
        const check = setInterval(() => {
            if (!document.getElementById('image-manager') || input?.value !== before) {
                if (input?.value !== before) mark();
                clearInterval(check);
            }
        }, 500);
    });
    form.addEventListener('submit', e => { e.preventDefault(); saveSeries('form#edit_series', 'save_series'); });
}

function commitDeleteSeries(project_id, studio_id, series_id, name) {
    confirmDelete(
        tr('ask_delete_series', name || series_id) + ' ' + tr('hint_delete_series'),
        async function() {
            let json = await postJson("series.cgi", {
                action: "delete_series",
                project_id: project_id,
                studio_id: studio_id,
                series_id: series_id,
            });
            if (!json) return;
            showInfo(tr(json.result === 'unassigned' ? 'label_series_unassigned' : 'label_series_deleted'));
            // die geloeschte Reihe gibt es hier nicht mehr: zur Liste
            loadUrl("series.cgi?" + new URLSearchParams({ action: "list_series", project_id, studio_id }).toString());
        }
    );
}

async function rebuildEpisodes(project_id, studio_id, series_id) {
    var json = await postJson('series.cgi?' + new URLSearchParams({
        project_id: project_id,
        studio_id: studio_id,
        series_id: series_id,
        action: 'set_rebuild_episodes',
    }).toString());
    if (!json) return;
    showInfo(tr('label_episodes_rebuilt', json.updates ?? 0));
}

async function previewRebuildEpisodes(project_id, studio_id, series_id) {
    let json = await getJson('series.cgi?' + new URLSearchParams({
        project_id: project_id,
        studio_id: studio_id,
        series_id: series_id,
        action: 'preview_rebuild_episodes',
    }).toString());
    if (!json) return;

    const doc = document.createElement("div");
    doc.classList.add("class", "card");
    doc.classList.add("class", "scrollable");
    doc.setAttribute("id", "rebuild");

    var loc = getLocalization();
    const closeButton = document.createElement("button");
    closeButton.setAttribute("class", "right")
    closeButton.textContent = loc["button_close"];
    closeButton.addEventListener("click", () => {
        $("#rebuild").remove();
        $("#series-template").show();
    });
    doc.append(closeButton)

    if(json.result.total==0){
        doc.append(loc["no_action_needed"])
        showInfo(loc["no_action_needed"]);
    }

    //#if (json.result.changes > 0 && json.result.conflicts > 0) {
        const button = document.createElement("button");
        button.textContent = loc["button_commit"];
        button.addEventListener("click", async () => {
            await rebuildEpisodes(project_id, studio_id, series_id);
            $("#rebuild").remove();
            $("#series-template").show();
        });
        doc.append(button);
    //}
    const table = document.createElement("table");
    const thead = document.createElement("thead");
    const tr = document.createElement("tr");
    for (let col of json.cols) {
        const td = document.createElement("td");
        td.textContent = col;
        tr.appendChild(td)
    }
    thead.appendChild(tr)
    table.appendChild(thead)
    doc.appendChild(table)

    const tbody = document.createElement("tbody");
    table.appendChild(tbody)
    for (let row of json.rows) {
        if (row.recurrence=="0") row.recurrence = "-";
        if (!row.recurrence_start) row.recurrence_start = '-';
        const tr = document.createElement("tr");
        tr.classList.add(row.class)
        for (let col of json.cols) {
            const td = document.createElement("td");
            td.textContent = row[col];
            if (col === 'start' || col === 'recurrence_start') formatDateElement(td, 'datetime');
            tr.appendChild(td)
        }
        tbody.appendChild(tr)
    }
    $(table).tablesorter({
        widgets: ["filter"],
        usNumberFormat: false
    });

    $("#rebuild").remove();
    $("#series-template").hide();
    $("#series-template").after($(doc));
}

// init function
window.calcms ??= {};
window.calcms.init_edit_series = async function($el) {
    await loadLocalization();

    initTemplateForm();
    formatDates(document.getElementById('content'));

    // Hilfetexte als Tooltip: Felder der Sendereihe
    const seriesForm = document.getElementById('edit_series');
    if (seriesForm) applyHelpTexts('calcms_series', seriesForm);

    registerImageHandler();
};
