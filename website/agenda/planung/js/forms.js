if (window.namespace_forms_js) throw "stop"; window.namespace_forms_js = true;
"use strict";

/* Gemeinsame Bausteine für Listen-Seiten mit Formular-Dialogen (Nutzer, Studios, Projekte).
   Wird über templates/header-head.html auf allen Seiten geladen; Aussehen kommt aus default.css. */

// Text aus den po-Dateien (window.loc); {0}, {1} werden ersetzt; fehlende Schlüssel einmal melden
const _missingLoc = new Set();
function tr(key, ...args) {
    const v = window.loc?.[key];
    if (v === undefined) {
        if (!_missingLoc.has(key)) { _missingLoc.add(key); console.warn('missing po key:', key); }
        return key;
    }
    return args.length ? String(v).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : v;
}

function closeDialog() { $('#dialog').remove(); }

// Escape schließt den Dialog (einmal pro Seite), nicht während die Bildverwaltung offen ist
if (!window._formsEsc) {
    window._formsEsc = true;
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !document.getElementById('image-manager')) closeDialog();
    });
}

/* ------------------------------------------------------------ Felder (schwebende Labels: div.editor) */
function formField(name, label, value = '', attrs = '') {
    return `<div><label for="f_${name}">${escapeHtml(label)}</label>`
        + `<input id="f_${name}" name="${name}" value="${escapeHtml(value)}" placeholder=" " ${attrs}></div>`;
}

function formArea(name, label, value = '', attrs = '') {
    return `<div><label for="f_${name}">${escapeHtml(label)}</label>`
        + `<textarea id="f_${name}" name="${name}" rows="3" placeholder=" " ${attrs}>${escapeHtml(value)}</textarea></div>`;
}

function formCheck(name, label, checked, attrs = '') {
    return `<div><label for="f_${name}">${escapeHtml(label)}</label>`
        + `<input id="f_${name}" type="checkbox" name="${name}" value="1"${checked ? ' checked' : ''}${attrs}></div>`;
}

/* ------------------------------------------------------------ Formular-Dialog
   options: wie showDialog (title, width, buttons, danger) plus content (Felder) und tabs:
   tabs = [{ key, label, content }] -> Reiterleiste, content wird je Reiter gezeigt.
   onSubmit(form) wird nur bei gültigem Formular aufgerufen (Enter oder submit()). */
function showFormDialog(options, onSubmit) {
    let content = options.content ?? '';
    if (options.tabs?.length) {
        content = `<div class="tabs">${options.tabs.map(t => `<button type="button" class="tab" data-tab="${t.key}">${escapeHtml(t.label)}</button>`).join('')}</div>`
            + options.tabs.map(t => `<div class="tab-body" data-tab="${t.key}">${t.content}</div>`).join('')
            + content;
    }
    const dlg = showDialog({
        ...options,
        content: `<form autocomplete="off" novalidate><div class="editor">${content}</div><button type="submit" hidden></button></form>`,
    });
    const form = dlg.find('form').get(0);

    const showTab = key => {
        form.querySelectorAll('.tab-body').forEach(el => { el.hidden = el.dataset.tab !== key; });
        form.querySelectorAll('.tab').forEach(el => el.classList.toggle('active', el.dataset.tab === key));
    };
    form.querySelectorAll('.tab').forEach(el => el.addEventListener('click', () => showTab(el.dataset.tab)));
    if (options.tabs?.length) showTab(options.tabs[0].key);

    const submit = () => {
        if (form.checkValidity()) return onSubmit(form);
        // ungültiges Feld kann auf einem verdeckten Reiter liegen
        const bad = form.querySelector(':invalid');
        const tab = bad?.closest('.tab-body')?.dataset.tab;
        if (tab) showTab(tab);
        form.reportValidity();
    };
    form.addEventListener('submit', e => { e.preventDefault(); submit(); });
    form.querySelector('input:not([disabled]):not([type=hidden]):not([type=checkbox]), textarea:not([disabled])')?.focus();
    return { dlg, form, submit, showTab };
}

// alle Felder eines Formulars als Objekt (ohne die angegebenen Namen)
function formValues(form, without = []) {
    return Object.fromEntries([...new FormData(form)].filter(([k]) => !without.includes(k)));
}

function disableForm(form) {
    form.querySelectorAll('input, textarea, select').forEach(el => { el.disabled = true; });
}

/* ------------------------------------------------------------ Zuordnungen (Rollen, Studios, Mitglieder)
   Ein Verfahren für alle Zuordnungen:
   - zugewiesene Einträge sind vorausgewählt
   - abwählen entfernt, auswählen fügt hinzu; übernommen wird erst beim Speichern (Server bekommt die ganze Liste)
   - gesperrte Einträge (locked) bleiben, wie sie sind, und werden mitgeschickt
   IDs werden immer als Text verglichen: der Server liefert sie je nach Herkunft als Zahl oder als Text. */
function idKey(v) { return String(v); }
function idList(ids) { return [...new Set([...ids].map(idKey))].sort((a, b) => a - b || a.localeCompare(b)); }
function sameIds(a, b) { return idList(a).join(',') === idList(b).join(','); }

// items: [{ id, label, note?, locked?, title? }]; selected: zugewiesene IDs
// options: name (Feldname), hint (Text über der Liste), readonly, filter (Suchfeld ab so vielen Einträgen, Standard 12)
function checkListHtml(items, selected, { name, hint = '', readonly = false, filter = 12, empty = '' } = {}) {
    const on = new Set([...selected].map(idKey));
    const rows = items.map(it => {
        const id = idKey(it.id);
        const locked = readonly || !!it.locked;
        return `<div class="check-item${locked ? ' locked' : ''}${on.has(id) ? ' checked' : ''}" data-search="${escapeHtml(String(it.label).toLowerCase())}"`
            + `${it.title && locked && !readonly ? ` title="${escapeHtml(it.title)}"` : ''}>`
            + `<label for="${name}_${escapeHtml(id)}">${escapeHtml(it.label)}${it.note ? ` <small>${escapeHtml(it.note)}</small>` : ''}</label>`
            + `<input id="${name}_${escapeHtml(id)}" type="checkbox" name="${name}" value="${escapeHtml(id)}"${on.has(id) ? ' checked' : ''}${locked ? ' disabled' : ''}></div>`;
    }).join('');
    const search = !readonly && items.length >= filter
        ? `<input type="search" class="check-filter" placeholder="${escapeHtml(tr('button_search'))}" data-for="${name}">` : '';
    return `<div class="check-list" data-name="${name}">`
        + (hint ? `<div class="hint">${escapeHtml(hint)}</div>` : '')
        + search
        + (rows || `<div class="chip chip-muted">${escapeHtml(empty)}</div>`)
        + `</div>`;
}

// ausgewählte IDs (auch gesperrte, ausgewählte), sortiert, als Text
function checkListValue(form, name) {
    return idList([...form.querySelectorAll(`input[type=checkbox][name="${name}"]:checked`)].map(i => i.value));
}

// Suchfeld in Zuordnungslisten: blendet nur aus, die Auswahl bleibt erhalten
document.addEventListener('input', e => {
    const f = e.target.closest?.('input.check-filter');
    if (!f) return;
    const q = f.value.trim().toLowerCase();
    f.closest('.check-list').querySelectorAll('.check-item').forEach(el => { el.hidden = !!q && !el.dataset.search.includes(q); });
});

/* ------------------------------------------------------------ Bilder (Logos)
   Bilddateien sind global; show-image.cgi braucht nur einen gültigen Kontext (project_id, studio_id). */
function imageUrl(ctx, filename, type = 'thumbs') {
    return 'show-image.cgi?' + new URLSearchParams({
        project_id: ctx.project_id ?? getProjectId(), studio_id: ctx.studio_id ?? getStudioId(), filename, type,
    }).toString();
}

function initials(name) {
    return String(name || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
}

// .thumb: Vorschaubild, bei fehlendem/kaputtem Bild Initialen
function thumbHtml(ctx, filename, name, type = 'thumbs') {
    return `<div class="thumb">`
        + (filename ? `<img src="${escapeHtml(imageUrl(ctx, filename, type))}" alt="" loading="lazy" onerror="this.hidden=true;this.nextElementSibling.hidden=false">` : '')
        + `<span class="thumb-fallback"${filename ? ' hidden' : ''}>${escapeHtml(initials(name))}</span></div>`;
}

// Bildfeld im Formular: Vorschau, "wählen", "entfernen" und verstecktes Feld <name>
function imageFieldHtml(ctx, name, label, filename, title, readonly = false) {
    return `<div class="image-field"><span class="field-label">${escapeHtml(label)}</span>`
        + `<div class="image-row">${thumbHtml(ctx, filename, title, 'icons')}`
        + (readonly ? '' :
            `<button type="button" class="select-image-field"><sprite-icon name="image"></sprite-icon>${escapeHtml(tr('button_select_image'))}</button>`
            + `<button type="button" class="remove-image-field"${filename ? '' : ' hidden'}><sprite-icon name="delete"></sprite-icon>${escapeHtml(tr('button_remove_image'))}</button>`)
        + `</div><input type="hidden" name="${name}" value="${escapeHtml(filename ?? '')}"></div>`;
}

// verbindet das Bildfeld mit der Bildverwaltung; der Dialog wird währenddessen ausgeblendet
function bindImageField(ui, ctx, { name = 'image', target, titleField = 'name' } = {}) {
    const { dlg, form } = ui;
    const input = form.elements[name];
    if (!input) return;
    const removeBtn = form.querySelector('.remove-image-field');
    const title = () => form.elements[titleField]?.value || '';
    const setImage = filename => {
        input.value = filename || '';
        form.querySelector('.image-field .thumb').outerHTML = thumbHtml(ctx, filename, title(), 'icons');
        if (removeBtn) removeBtn.hidden = !filename;
    };
    form.querySelector('.select-image-field')?.addEventListener('click', () => {
        dlg.hide();
        window.ImageManager.open({
            target, search: title(), filename: input.value,
            project_id: ctx.project_id ?? getProjectId(), studio_id: ctx.studio_id ?? getStudioId(),
            onClose: () => dlg.show(),
        }, image => setImage(image?.filename));
    });
    removeBtn?.addEventListener('click', () => setImage(''));
}
