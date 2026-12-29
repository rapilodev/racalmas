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
