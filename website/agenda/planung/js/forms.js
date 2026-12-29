if (window.namespace_forms_js) throw "stop"; window.namespace_forms_js = true;
"use strict";

/* Gemeinsame Bausteine für Listen-Seiten mit Formular-Dialogen (Nutzer, Studios, Projekte).
   Wird über templates/header-head.html auf allen Seiten geladen; Aussehen kommt aus default.css. */

// Text aus den po-Dateien (window.loc); {0}, {1} werden ersetzt; fehlende Schlüssel einmal melden
var _missingLoc = new Set();
function tr(key, ...args) {
    const v = window.loc?.[key];
    if (v === undefined) {
        if (!_missingLoc.has(key)) { _missingLoc.add(key); console.warn('missing po key:', key); }
        return key;
    }
    return args.length ? String(v).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : v;
}

// HTML-Sonderzeichen maskieren (für per JS gebautes HTML)
function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---- gemeinsame kleine Helfer (nicht in Seiten-Skripten nachbauen) ----
   forms.js wird vor nav.js, context.js und default.js geladen, daher stehen sie hier. */

// aktuelles Projekt/Studio als Parameter-Objekt
function contextIds() {
    return { project_id: getProjectId(), studio_id: getStudioId() };
}

// JSON-Aktion an ein CGI mit Projekt/Studio: postAction('roles.cgi', 'save', { … })
function postAction(endpoint, action, params = {}) {
    return postJson(endpoint, { action, ...contextIds(), ...params });
}

// Spalten der Sendungslisten (js/list-events.js); gewaehlt in den Einstellungen (js/user-settings.js)
var EVENT_COLUMNS = [
    { key: 'day_of_year', label: 'label_day_of_year', on: false },
    { key: 'date',        label: 'label_date',        on: true },
    { key: 'time',        label: 'label_time',        on: true },
    { key: 'series',      label: 'label_series',      on: true },
    { key: 'title',       label: 'label_title',       on: true },
    { key: 'episode',     label: 'label_episode',     on: true },
    { key: 'recurrence',  label: 'label_recurrence',  on: true },
    { key: 'status',      label: 'label_status',      on: true },
    { key: 'playout',     label: 'label_playout',     on: true },
];

// <sprite-icon> als HTML-Text (für per JS gebaute Zeilen)
function spriteIconHtml(name, title) {
    return `<sprite-icon name="${escapeHtml(name)}"${title ? ` title="${escapeHtml(title)}" label="${escapeHtml(title)}"` : ''}></sprite-icon>`;
}

/* Einstellungen je Nutzer (Kopie im localStorage, gespeichert von js/user-prefs.js; Fehler werden ignoriert):
   const store = prefStore('roles');  store('k') liest, store('k', 'v') schreibt,
   store.bool('k') / store.bool('k', true), store.json('k') / store.json('k', obj) */
function prefStore(prefix) {
    const key = k => prefix ? `${prefix}.${k}` : k;
    const store = (k, v) => {
        try {
            if (v === undefined) return localStorage.getItem(key(k));
            localStorage.setItem(key(k), v);
            window.calcmsPrefs?.changed(key(k));
        } catch { return null; }
    };
    store.bool = (k, v) => v === undefined ? store(k) === '1' : store(k, v ? '1' : '0');
    store.json = (k, v) => {
        if (v !== undefined) return store(k, JSON.stringify(v));
        try { return JSON.parse(store(k)) ?? {}; } catch { return {}; }
    };
    return store;
}

// Auswahl "Projekt_Studio" in einem Auswahl-Fragment (#selectSeries, #selectEvent) in die versteckten Felder übernehmen
function updateProjectStudioId(root) {
    const select = document.querySelector(`${root} #selectProjectStudio`);
    if (!select) return;
    const [projectId, studioId, ...rest] = String(select.value ?? '').split('_');
    if (!projectId || !studioId || rest.length) return;
    document.querySelector(`${root} #projectId`)?.setAttribute('value', projectId);
    document.querySelector(`${root} #studioId`)?.setAttribute('value', studioId);
    const p = document.querySelector(`${root} #projectId`); if (p) p.value = projectId;
    const st = document.querySelector(`${root} #studioId`); if (st) st.value = studioId;
}

// Escape schließt den Dialog auch, wenn der Fokus außerhalb liegt (nicht während die Bildverwaltung offen ist);
// closeDialog steht in default.js
if (!window._formsEsc) {
    window._formsEsc = true;
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !document.getElementById('image-manager') && document.getElementById('dialog')) closeDialog();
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
   options: wie showDialog (title, width, buttons, danger) plus content (Felder), limits (Tabelle für die
   Feldlängen, z. B. 'calcms_projects') und tabs:
   tabs = [{ key, label, content }] -> Reiterleiste, content wird je Reiter gezeigt.
   onSubmit(form) wird nur bei gültigem Formular aufgerufen (Enter oder submit()). */
/* ------------------------------------------------------------ Prüfung im Browser
   Meldungen in der Sprache der Oberfläche (nicht der des Browsers). Dieselben Regeln prüft der Server.
   checkForm(form, validate): validate(form) liefert { feldname: meldung } für eigene Regeln (leer = gut);
   dazu required, type=email, minlength, maxlength, pattern (Text in data-pattern-text), min/max.
   Ergebnis: true, wenn alles gültig ist. Ungültige Felder bekommen aria-invalid und darunter die Meldung
   (.field-error), sobald sie bearbeitet wurden oder abgesendet wird ({ all: true }). */
function passwordProblem(password) {
    password ??= '';
    if (password === '') return 'error_password_empty';
    if (password.length < 8) return 'error_password_short';
    if (!/[a-z]/.test(password)) return 'error_password_lower';
    if (!/[A-Z]/.test(password)) return 'error_password_upper';
    if (!/[0-9]/.test(password)) return 'error_password_digit';
    return '';
}

function _fieldLabel(el) {
    const label = el.labels?.[0] ?? el.closest('label');
    return (label?.textContent ?? '').replace(/\s+/g, ' ').replace(/[:*]\s*$/, '').trim();
}

function _validityText(el) {
    const v = el.validity, label = _fieldLabel(el);
    if (v.valueMissing) return label ? uiText('field_required', label) : uiText('field_required_plain');
    if (v.typeMismatch && el.type === 'email') return uiText('field_email');
    if (v.tooShort) return uiText('field_too_short', el.minLength);
    if (v.tooLong) return uiText('field_too_long', el.maxLength);
    if (v.patternMismatch) return el.dataset.patternText || uiText('field_invalid');
    if (v.rangeUnderflow || v.rangeOverflow) return uiText('field_range', el.min, el.max);
    return uiText('field_invalid');
}

function checkForm(form, validate, { all = false } = {}) {
    const fields = [...form.elements].filter(el => el.willValidate);
    fields.forEach(el => el.setCustomValidity(''));
    const own = validate?.(form) ?? {};
    for (const [name, message] of Object.entries(own))
        if (message) form.elements[name]?.setCustomValidity?.(message);
    for (const el of fields)
        if (!el.validity.valid && !el.validity.customError) el.setCustomValidity(_validityText(el));
    if (all) fields.forEach(el => { el.dataset.touched = '1'; });
    _showFieldErrors(fields);
    return form.checkValidity();
}

// Meldung als Beschreibung des Felds ein- und austragen; andere Beschreibungen bleiben
function describeBy(el, id, on) {
    const ids = new Set((el.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean));
    if (on) ids.add(id); else ids.delete(id);
    if (ids.size) el.setAttribute('aria-describedby', [...ids].join(' ')); else el.removeAttribute('aria-describedby');
}

// Meldung unter jedem Feld, das schon bearbeitet wurde (oder nach dem Absenden), sonst nichts
function _showFieldErrors(fields) {
    for (const el of fields) {
        const message = el.dataset.touched && !el.validity.valid ? el.validationMessage : '';
        // hinter die Zeile des Felds (Editor-Zeile bzw. umgebendes label), nicht zwischen label und Feld
        const row = el.closest('div.editor > div, label') ?? el;
        const id = `${el.form?.id || 'form'}-${el.name}-error`;
        let box = document.getElementById(id);
        if (!message) {
            box?.remove();
            el.removeAttribute('aria-invalid');
            describeBy(el, id, false);
            continue;
        }
        if (!box) {
            box = Object.assign(document.createElement('div'), { id, className: 'field-error' });
            box.setAttribute('aria-live', 'polite');
            row.after(box);
        }
        box.textContent = message;
        el.setAttribute('aria-invalid', 'true');
        describeBy(el, id, true);
    }
}

// Prüfung beim Tippen: ein Feld zeigt seine Meldung, sobald es einmal verlassen wurde
function liveCheck(form, validate) {
    form.addEventListener('input', () => checkForm(form, validate));
    form.addEventListener('change', e => { if (e.target.name) e.target.dataset.touched = '1'; checkForm(form, validate); });
}

// Speichern aus einem Dialog: Knöpfe sperren, solange der Server arbeitet; der Dialog bleibt offen,
// bis work() true liefert (dann schließt er), bei Fehlern kann man korrigieren.
async function saveFromDialog(work) {
    const list = [...document.querySelectorAll('#dialog #buttons button')];
    list.forEach(b => { b.disabled = true; });
    try {
        if (await work()) { closeDialog(); return true; }
        return false;
    } finally { list.forEach(b => { b.disabled = false; }); }
}

// options.width ist die Mindestbreite: der Dialog wird so breit, dass alle Knöpfe nebeneinander passen (.fit-buttons)
function showFormDialog(options, onSubmit) {
    let content = options.content ?? '';
    if (options.tabs?.length) {
        content = `<div class="tabs" role="tablist">${options.tabs.map(t => `<button type="button" class="tab" role="tab" id="dlg-tab-${t.key}" aria-controls="dlg-panel-${t.key}" data-tab="${t.key}">${escapeHtml(t.label)}</button>`).join('')}</div>`
            + options.tabs.map(t => `<div class="tab-body" role="tabpanel" id="dlg-panel-${t.key}" aria-labelledby="dlg-tab-${t.key}" data-tab="${t.key}">${t.content}</div>`).join('')
            + content;
    }
    const dlg = showDialog({
        ...options, width: undefined,
        // options.limits: Tabelle(n) für die Feldlängen (applyFieldLimits)
        content: `<form autocomplete="off" novalidate${options.limits ? ` data-limits="${escapeHtml(options.limits)}"` : ''}>`
            + `<div class="editor">${content}</div><button type="submit" hidden></button></form>`,
    });
    dlg.addClass('fit-buttons').css('min-width', options.width ? `max(${options.width}, min(32rem, 94vw))` : '');   // 32rem: #dialog in default.css
    const form = dlg.find('form').get(0);

    const showTab = key => {
        form.querySelectorAll('.tab-body').forEach(el => { el.hidden = el.dataset.tab !== key; });
        form.querySelectorAll('.tab').forEach(el => {
            const on = el.dataset.tab === key;
            el.classList.toggle('active', on);
            el.setAttribute('aria-selected', String(on));
            el.tabIndex = on ? 0 : -1;
        });
    };
    const tabs = [...form.querySelectorAll('.tab')];
    tabs.forEach(el => el.addEventListener('click', () => showTab(el.dataset.tab)));
    form.querySelector('.tabs')?.addEventListener('keydown', e => {
        const i = tabs.indexOf(document.activeElement);
        const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
        if (i < 0 || next === undefined) return;
        e.preventDefault();
        const tab = tabs[(next + tabs.length) % tabs.length];
        showTab(tab.dataset.tab); tab.focus();
    });
    if (options.tabs?.length) showTab(options.tabs[0].key);

    // options.validate(form) -> { feldname: meldung }: eigene Regeln, im Browser geprüft (siehe checkForm)
    liveCheck(form, options.validate);
    const submit = () => {
        if (checkForm(form, options.validate, { all: true })) return onSubmit(form);
        // ungültiges Feld kann auf einem verdeckten Reiter liegen
        const bad = form.querySelector('[aria-invalid]') ?? form.querySelector(':invalid');
        const tab = bad?.closest('.tab-body')?.dataset.tab;
        if (tab) showTab(tab);
        bad?.focus();
    };
    form.addEventListener('submit', e => { e.preventDefault(); submit(); });
    initCheckLists(form);
    form.querySelector('input:not([disabled]):not([type=hidden]):not([type=checkbox]):not(.check-filter), textarea:not([disabled])')?.focus();
    return { dlg, form, submit, showTab };
}

/* ------------------------------------------------------------ Feldlängen aus der Datenbank
   Ein Container mit data-limits="calcms_events" (mehrere Tabellen durch Komma) begrenzt seine Textfelder auf die
   Länge der Spalte ihres Namens (oder von data-column): maxlength aus field-limits.cgi, die Werte liest der Server
   aus der Datenbank (db::text_limits) und prüft beim Speichern dieselben Grenzen (db::check_lengths).
   Eine kleinere maxlength im Markup bleibt (fachliche Grenze, z. B. Auszug). Neue Inhalte (Dialoge, nachgeladene
   Formulare) werden automatisch erfasst. Ist ein Feld voll, steht darunter ein Hinweis (.field-full). */
var _fieldLimits = {};          // Tabelle -> Promise { spalte: zeichen }
var _FIELD_LIMIT_TYPES = ['text', 'email', 'url', 'search', 'tel'];

function _loadFieldLimits(tables) {
    const missing = tables.filter(t => !(t in _fieldLimits));
    if (missing.length) {
        const all = getJson('field-limits.cgi', { tables: missing.join(',') }, { showErrors: false })
            .then(json => json?.limits ?? {}).catch(() => ({}));
        missing.forEach(t => { _fieldLimits[t] = all.then(limits => limits[t] ?? {}); });
    }
    return Promise.all(tables.map(t => _fieldLimits[t])).then(list => Object.assign({}, ...list));
}

async function applyFieldLimits(root = document) {
    const boxes = [...(root.matches?.('[data-limits]') ? [root] : []), ...(root.querySelectorAll?.('[data-limits]') ?? [])];
    for (const box of boxes) {
        const limits = await _loadFieldLimits(box.dataset.limits.split(',').map(t => t.trim()).filter(Boolean));
        box.querySelectorAll('input[name], textarea[name]').forEach(el => {
            if (el.tagName === 'INPUT' && !_FIELD_LIMIT_TYPES.includes(el.type)) return;
            const max = +limits[el.dataset.column || el.name];
            if (max > 0 && !(el.maxLength > 0 && el.maxLength <= max)) el.maxLength = max;
        });
    }
}

// Hinweis unter dem Feld, solange es voll ist (auch wenn weitere Eingaben abgewiesen werden)
function _showFieldFull(el, full) {
    const id = `${el.id || `${el.form?.id || 'form'}-${el.name}`}-full`;
    let box = document.getElementById(id);
    if (!full) { box?.remove(); return; }
    if (!box) {
        box = Object.assign(document.createElement('div'), { id, className: 'field-full' });
        box.setAttribute('aria-live', 'polite');
        (el.closest('div.editor > div, label') ?? el).after(box);
    }
    box.textContent = uiText('field_full', el.maxLength);
}

if (!window._fieldLimitsInit) {
    window._fieldLimitsInit = true;
    const isLimited = el => el?.matches?.('input[maxlength], textarea[maxlength]') && el.maxLength > 0;
    document.addEventListener('input', e => {
        if (isLimited(e.target)) _showFieldFull(e.target, e.target.value.length >= e.target.maxLength);
    });
    // weitere Zeichen in ein volles Feld: maxlength weist sie ab, ohne input-Ereignis
    document.addEventListener('beforeinput', e => {
        const el = e.target;
        if (isLimited(el) && e.inputType.startsWith('insert') && el.value.length >= el.maxLength
            && el.selectionStart === el.selectionEnd) _showFieldFull(el, true);
    });
    const apply = node => {
        const box = node.closest?.('[data-limits]');
        if (box) applyFieldLimits(box); else if (node.querySelector?.('[data-limits]')) applyFieldLimits(node);
    };
    const start = () => {
        applyFieldLimits(document);
        new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) apply(n); })))
            .observe(document.body, { childList: true, subtree: true });
    };
    // erst nach allen Skripten (getJson steht in default.js, das nach forms.js geladen wird)
    if (document.readyState === 'complete') start(); else document.addEventListener('DOMContentLoaded', start, { once: true });
}

// alle Felder eines Formulars als Objekt (ohne die angegebenen Namen)
/* Bearbeitungsseite eines Datensatzes (Projekt, Studio): Formular in #record-edit, Aktionen rechts in #record_actions.
   actions: [{ label, icon, run, shortcut, danger }]; nur Aktionen, Navigation gehört in die linke Leiste. Speichern (Knopf, Strg+S, Enter) ruft onSubmit auf;
   ungespeicherte Änderungen meldet die Seite über page-leave-handler.js. */
function showRecordPage({ content, table, validate, readonly = false, onSubmit, actions }) {
    const box = document.getElementById('record-edit');
    box.innerHTML = `<form id="record_form" autocomplete="off" novalidate data-limits="${escapeHtml(table)}">`
        + `<div class="editor">${content}</div><button type="submit" hidden></button></form>`;
    const form = box.querySelector('form');
    const snapshot = () => JSON.stringify([...new FormData(form)]);
    let saved = '';
    const dirty = () => !readonly && snapshot() !== saved;
    const changed = () => setUnsaved('record', dirty());
    let busy = false;
    const submit = async () => {
        if (busy) return;
        if (!checkForm(form, validate, { all: true })) return form.querySelector('[aria-invalid], :invalid')?.focus();
        busy = true;
        try { await onSubmit(form); } finally { busy = false; }
    };
    form.addEventListener('submit', e => { e.preventDefault(); if (!readonly) submit(); });
    liveCheck(form, validate);
    form.addEventListener('input', changed);
    form.addEventListener('change', changed);
    initCheckLists(form);

    document.getElementById('record_actions').replaceChildren(...actions.filter(Boolean).map(a => {
        const el = Object.assign(document.createElement('button'), { type: 'button' });
        el.addEventListener('click', () => a.run === 'submit' ? submit() : a.run(form));
        if (a.run === 'submit') el.classList.add('primary');   // Speichern bzw. Anlegen ist die Hauptaktion
        if (a.danger) el.classList.add('delete');       // wie überall: roter Text, abgesetzt, zuletzt
        if (a.shortcut) el.dataset.shortcut = a.shortcut;
        el.innerHTML = `${spriteIconHtml(a.icon)} <span>${escapeHtml(a.label)}</span>`;
        return el;
    }));
    return {
        form, dirty,
        // nach dem Aufbau (Datumsfelder, Bild) bzw. nach dem Speichern: jetziger Stand gilt als gespeichert
        markSaved() { saved = snapshot(); changed(); },
    };
}

/* Meldung nach einem Seitenwechsel (angelegt, gelöscht): vorher merken, auf der neuen Seite zeigen */
function flashInfo(message, url) {
    try { sessionStorage.setItem('calcms.flash', message); } catch { /* ohne Meldung */ }
    clearUnsaved();
    location.href = url;
}
function showFlashInfo() {
    let message = '';
    try { message = sessionStorage.getItem('calcms.flash'); sessionStorage.removeItem('calcms.flash'); } catch { /* */ }
    if (message) showInfo(message);
}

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

// Ein Eintrag: Label (mit optionalem Hinweis) und Checkbox
// Logo eines Eintrags (URL, 25x25 icons); leer = Platzhalter, damit die Namen untereinander stehen
function _checkLogoHtml(url) {
    return `<span class="check-logo" aria-hidden="true">${url ? `<img src="${escapeHtml(url)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>`;
}

function _checkItemHtml(it, on, name, readonly) {
    const id = idKey(it.id);
    const locked = readonly || !!it.locked;
    const fid = `${name}_${id}`.replace(/[^\w-]/g, '_');
    return `<div class="check-item${locked ? ' locked' : ''}" data-search="${escapeHtml(`${it.label} ${it.note ?? ''}`.toLowerCase())}"`
        + `${it.title && locked && !readonly ? ` title="${escapeHtml(it.title)}"` : ''}>`
        + `<label for="${fid}">${it.image !== undefined ? _checkLogoHtml(it.image) : ''}${escapeHtml(it.label)}${it.note ? ` <small>${escapeHtml(it.note)}</small>` : ''}</label>`
        + `<input id="${fid}" type="checkbox" name="${name}" value="${escapeHtml(id)}"${on.has(id) ? ' checked' : ''}${locked ? ' disabled' : ''}></div>`;
}

/* Zuordnungsliste
   items:    [{ id, label, note?, locked?, title?, image? }]   oder mit options.groups: [{ key, label, items }]
             image: URL eines Logos (z. B. imageUrl(ctx, datei, 'icons')); '' = Platzhalter, fehlt = kein Logo
   selected: zugewiesene IDs (vorausgewählt)
   options:  name (Feldname), hint, readonly, empty (Text bei leerer Liste),
             filter: Suchfeld ab so vielen Einträgen (Standard 12),
             bulk:   "Alle / Keine" ab so vielen Einträgen (Standard 6)
   Bedienung (für alle Listen gleich, siehe unten): Umschalt-Klick setzt einen Bereich,
   Gruppen-Checkbox setzt die ganze Gruppe, Suche blendet nur aus (Auswahl bleibt). */
function checkListHtml(items, selected, { name, hint = '', readonly = false, filter = 12, bulk = 6, empty = '', groups = null } = {}) {
    const on = new Set([...selected].map(idKey));
    const all = groups ? groups.flatMap(g => g.items) : items;
    let body;
    if (groups) {
        body = `<div class="check-groups">` + groups.filter(g => g.items.length).map(g =>
            `<div class="check-group" data-group="${escapeHtml(g.key)}">`
            + (readonly ? `<div class="check-group-title">${escapeHtml(g.label)}</div>`
                : `<div class="check-group-head"><label for="${name}_group_${escapeHtml(g.key)}">${escapeHtml(g.label)} <small class="check-count"></small></label>`
                  + `<input id="${name}_group_${escapeHtml(g.key)}" type="checkbox" class="check-group-toggle"></div>`)
            + g.items.map(it => _checkItemHtml(it, on, name, readonly)).join('')
            + `</div>`).join('') + `</div>`;
    } else {
        body = all.map(it => _checkItemHtml(it, on, name, readonly)).join('');
    }
    const tools = readonly ? '' : [
        all.length >= filter ? `<input type="search" class="check-filter" placeholder="${escapeHtml(tr('button_search'))}">` : '',
        all.length >= bulk ? `<span class="check-bulk"><button type="button" data-bulk="all">${escapeHtml(tr('button_select_all'))}</button>`
            + `<button type="button" data-bulk="none">${escapeHtml(tr('button_select_none'))}</button>`
            + `<small class="check-count"></small></span>` : '',
    ].join('');
    return `<div class="check-list" data-name="${name}">`
        + (hint ? `<div class="hint">${escapeHtml(hint)}</div>` : '')
        + (tools ? `<div class="check-tools">${tools}</div>` : '')
        + (all.length ? body : `<div class="badge badge-muted">${escapeHtml(empty)}</div>`)
        + `</div>`;
}

// ausgewählte IDs (auch gesperrte, ausgewählte), sortiert, als Text
function checkListValue(form, name) {
    return idList([...form.querySelectorAll(`.check-item input[type=checkbox][name="${name}"]:checked`)].map(i => i.value));
}

// Zähler und Gruppen-Checkboxen (an / aus / teilweise) aktualisieren
function updateCheckList(list) {
    const count = (root, el) => {
        const boxes = [...root.querySelectorAll('.check-item input[type=checkbox]')];
        const n = boxes.filter(b => b.checked).length;
        if (el) el.textContent = `${n}/${boxes.length}`;
        return { boxes, n };
    };
    count(list, list.querySelector('.check-bulk .check-count'));
    list.querySelectorAll('.check-group').forEach(g => {
        const { boxes, n } = count(g, g.querySelector('.check-group-head .check-count'));
        const toggle = g.querySelector('.check-group-toggle');
        if (!toggle) return;
        const free = boxes.filter(b => !b.disabled);
        toggle.checked = n > 0 && n === boxes.length;
        toggle.indeterminate = n > 0 && n < boxes.length;
        toggle.disabled = free.length === 0;
    });
}
function initCheckLists(root = document) { root.querySelectorAll('.check-list').forEach(updateCheckList); }

// sichtbare, nicht gesperrte Checkboxen (gesperrte bleiben immer, wie sie sind)
function _freeBoxes(root) { return [...root.querySelectorAll('.check-item:not([hidden]) input[type=checkbox]:not(:disabled)')]; }

if (!window._checkListEvents) {
    window._checkListEvents = true;
    let last = null;   // zuletzt angeklickte Checkbox (für Umschalt-Klick)

    document.addEventListener('click', e => {
        const box = e.target.closest?.('.check-item input[type=checkbox]');
        if (box) {
            const list = box.closest('.check-list');
            if (e.shiftKey && last && last !== box && last.closest('.check-list') === list) {
                const boxes = _freeBoxes(list);
                const [a, b] = [boxes.indexOf(last), boxes.indexOf(box)].sort((x, y) => x - y);
                if (a >= 0) boxes.slice(a, b + 1).forEach(x => { x.checked = box.checked; });
            }
            last = box;
            updateCheckList(list);
            return;
        }
        const btn = e.target.closest?.('.check-list [data-bulk]');
        if (btn) {
            const list = btn.closest('.check-list');
            _freeBoxes(list).forEach(x => { x.checked = btn.dataset.bulk === 'all'; });
            updateCheckList(list);
        }
    });

    document.addEventListener('change', e => {
        const toggle = e.target.closest?.('.check-group-toggle');
        if (!toggle) return;
        const group = toggle.closest('.check-group');
        _freeBoxes(group).forEach(x => { x.checked = toggle.checked; });
        updateCheckList(group.closest('.check-list'));
    });

    // Suche: blendet nur aus, die Auswahl bleibt erhalten; leere Gruppen verschwinden
    document.addEventListener('input', e => {
        const f = e.target.closest?.('input.check-filter');
        if (!f) return;
        const q = f.value.trim().toLowerCase();
        const list = f.closest('.check-list');
        list.querySelectorAll('.check-item').forEach(el => { el.hidden = !!q && !el.dataset.search.includes(q); });
        list.querySelectorAll('.check-group').forEach(g => {
            const title = (g.querySelector('.check-group-head label, .check-group-title')?.textContent ?? '').toLowerCase();
            if (q && title.includes(q)) g.querySelectorAll('.check-item').forEach(el => { el.hidden = false; });
            g.hidden = !g.querySelector('.check-item:not([hidden])');
        });
    });
}

/* ------------------------------------------------------------ Bilder (Logos)
   Bilddateien sind global; show-image.cgi braucht nur einen gültigen Kontext (project_id, studio_id).
   Reihenfolge der Parameter überall project_id, studio_id, type, filename (auch in den Templates): Der Browser behält
   Bilder je Adresse, eine andere Reihenfolge lädt dasselbe Bild noch einmal. */
function imageUrl(ctx, filename, type = 'thumbs') {
    return 'show-image.cgi?' + new URLSearchParams({
        project_id: ctx.project_id ?? getProjectId(), studio_id: ctx.studio_id ?? getStudioId(), type, filename,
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
        + `<div class="image-row">${thumbHtml(ctx, filename, title, 'images')}`      // groß (600 px), Anzeige per CSS
        + (readonly ? '' :
            `<button type="button" class="select-image-field"><sprite-icon name="image"></sprite-icon>${escapeHtml(tr('button_select_image'))}</button>`
            + `<button type="button" class="remove-image-field"${filename ? '' : ' hidden'}><sprite-icon name="delete"></sprite-icon>${escapeHtml(tr('button_remove_image'))}</button>`)
        + `</div><input type="hidden" name="${name}" value="${escapeHtml(filename ?? '')}"></div>`;
}

// Dialog ausblenden, solange die Bildverwaltung darüber liegt. Ohne seine id schließen ihn deren Rückfragen
// (showDialog, closeDialog) nicht mit. Rückgabe: Funktion, die ihn wieder einblendet
function parkDialog() {
    const parked = ['dialog', 'dialog-backdrop'].map(id => [id, document.getElementById(id)]).filter(([, el]) => el);
    const dlg = document.getElementById('dialog');
    const focused = document.activeElement;
    if (dlg) unlockBackground(dlg);      // Menue neben der Bildverwaltung bleibt bedienbar
    parked.forEach(([, el]) => { el.removeAttribute('id'); el.style.display = 'none'; });
    return () => {
        closeDialog();                 // offene Rückfrage der Bildverwaltung
        parked.forEach(([id, el]) => { el.id = id; el.style.display = ''; });
        if (dlg) lockBackground(dlg);
        if (focused?.isConnected) focused.focus();
    };
}

// verbindet das Bildfeld mit der Bildverwaltung; der Dialog wird währenddessen ausgeblendet
function bindImageField(ui, ctx, { name = 'image', target, titleField = 'name' } = {}) {
    const { form } = ui;
    const input = form.elements[name];
    if (!input) return;
    const removeBtn = form.querySelector('.remove-image-field');
    const title = () => form.elements[titleField]?.value || '';
    const setImage = filename => {
        input.value = filename || '';
        form.querySelector('.image-field .thumb').outerHTML = thumbHtml(ctx, filename, title(), 'images');
        if (removeBtn) removeBtn.hidden = !filename;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    form.querySelector('.select-image-field')?.addEventListener('click', () => {
        window.ImageManager.open({
            target, search: title(), filename: input.value,
            project_id: ctx.project_id ?? getProjectId(), studio_id: ctx.studio_id ?? getStudioId(),
            onClose: parkDialog(),
        }, image => setImage(image?.filename));
    });
    removeBtn?.addEventListener('click', () => setImage(''));
}
