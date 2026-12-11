if (window.namespace_edit_help_texts_js) throw "stop"; window.namespace_edit_help_texts_js = true;
"use strict";

/*
 * Hilfetexte zu den Feldern von Sendungen, Sendereihen und Sendeplänen,
 * global für alle Projekte und Studios (nur globale Admins).
 * - Je Bereich (Tabelle) ein Tab mit Anzahl der Felder mit Text; "•" markiert ungespeicherte Änderungen.
 *   Angezeigt wird nur der gewählte Bereich, eine Zeile je Feld: Bezeichnung wie im Editor, Feldname, Text.
 * - Texte gelten für alle Studios in der eigenen Sprache; fehlt ein eigener Text,
 *   steht der Text einer anderen Sprache als Vorlage im leeren Feld.
 * - Änderungen werden markiert und gemeinsam gespeichert; ein leerer Text entfernt den Hilfetext.
 * - Im Sendungseditor erscheint der Text als Tooltip am Feld.
 */

window.calcms ??= {};
(() => {
    const S = { data: null, table: null, query: '', onlyEmpty: false, pending: new Map() };   // pending: "tabelle.feld" -> Text
    const esc = escapeHtml;
    const ids = () => ({ project_id: getProjectId(), studio_id: getStudioId() });
    const T = (key, ...args) => {
        let s = loc[key] ?? key;
        args.forEach((a, i) => { s = s.replaceAll(`{${i}}`, a); });
        return s;
    };
    const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(`help_texts.${k}`); localStorage.setItem(`help_texts.${k}`, v); } catch { return null; } };

    // Felder aller Bereiche, jeweils mit ihrer Tabelle
    const allFields = () => S.data.sections.flatMap(sec => sec.fields);
    const keyOf = f => `${f.table}.${f.column}`;
    const field = key => allFields().find(f => keyOf(f) === key);
    const current = f => S.pending.get(keyOf(f)) ?? f.text;
    const isDirty = f => S.pending.has(keyOf(f));

    async function load() {
        const data = await getJson('help-texts.cgi', { json: 1, action: 'list', ...ids() });   // ids nur für den Seitenkontext
        if (!data) return;
        data.sections.forEach(sec => sec.fields.forEach(f => { f.table = sec.table; }));   // jedes Feld kennt seine Tabelle
        S.data = data;
        S.pending.clear();
        if (!data.sections.some(sec => sec.table === S.table)) S.table = data.sections[0]?.table ?? null;
        render();
    }

    function visible(sec) {
        const q = S.query;
        return sec.fields.filter(f => {
            if (S.onlyEmpty && current(f).trim() !== '') return false;
            if (q && !`${f.label} ${f.column} ${current(f)} ${sec.label}`.toLowerCase().includes(q)) return false;
            return true;
        });
    }

    function barHtml() {
        const n = S.pending.size;
        return `<div class="help-bar${n ? ' dirty' : ''}">`
            + `<span class="state">${esc(n ? T('label_changed', n) : T('label_no_changes'))}</span>`
            + (n ? `<button type="button" class="save-all">${esc(T('button_save_changes'))}</button>`
                 + `<button type="button" class="discard-all">${esc(T('button_discard'))}</button>` : '')
            + `</div>`;
    }

    function rowHtml(f) {
        const text = current(f);
        const key = keyOf(f), id = `help_${key.replace(/\W/g, '_')}`;
        const placeholder = f.fallback ? T('label_fallback', f.fallback) : T('label_empty');
        return `<div class="help-row${isDirty(f) ? ' dirty' : ''}${text.trim() ? '' : ' empty'}" data-key="${esc(key)}">`
            + `<label for="${id}">${esc(f.label)}<small>${esc(f.column)}</small></label>`
            + `<textarea id="${id}" data-key="${esc(key)}" rows="2" maxlength="${S.data.max_length}"`
            + ` placeholder="${esc(placeholder)}">${esc(text)}</textarea>`
            + `<small class="count">${text.length}/${S.data.max_length}</small>`
            + `</div>`;
    }

    function render() {
        const el = document.getElementById('help_list');
        if (!el || !S.data) return;
        const sec = S.data.sections.find(x => x.table === S.table) ?? S.data.sections[0];
        const rows = sec ? visible(sec) : [];
        el.innerHTML = `<div class="hint">${esc(T('hint_page', S.data.lang))}</div>`
            + tabsHtml()
            + barHtml()
            + (rows.length ? rows.map(rowHtml).join('') : `<div class="empty">${esc(T('label_no_match'))}</div>`);
    }

    // Tab je Bereich: Bezeichnung, Felder mit Text / alle, "•" bei ungespeicherten Änderungen
    function tabsHtml() {
        return `<div class="tabs" role="tablist">` + S.data.sections.map(sec => {
            const filled = sec.fields.filter(f => current(f).trim()).length;
            const dirty = sec.fields.some(isDirty);
            const active = sec.table === S.table;
            return `<button type="button" class="tab${active ? ' active' : ''}" role="tab" aria-selected="${active}" data-table="${esc(sec.table)}">`
                + `${esc(sec.label)} <small>${filled}/${sec.fields.length}</small>${dirty ? ' <span class="dot" title="' + esc(T('label_unsaved')) + '">•</span>' : ''}</button>`;
        }).join('') + `</div>`;
    }

    // nur Leiste und Zeilenzustand aktualisieren, damit der Cursor im Textfeld bleibt
    function refreshState(f, row) {
        const text = current(f);
        row.classList.toggle('dirty', isDirty(f));
        row.classList.toggle('empty', !text.trim());
        row.querySelector('.count').textContent = `${text.length}/${S.data.max_length}`;
        document.querySelector('#help_list .help-bar').outerHTML = barHtml();
        document.querySelector('#help_list .tabs').outerHTML = tabsHtml();
    }

    async function saveAll() {
        let ok = 0;
        for (const [key, text] of S.pending) {
            const f = field(key);
            if (!await postJson('help-texts.cgi', { json: 1, action: 'save', ...ids(), table: f.table, column: f.column, text })) break;
            ok++;
        }
        await load();
        if (ok) showInfo(T('label_saved', ok));
    }

    function discardAll() {
        commitAction(T('ask_discard'), () => { closeDialog(); S.pending.clear(); render(); });
    }

    window.calcms.init_edit_help_texts = async function() {
        await loadLocalization();
        if (typeof set_breadcrumb === 'function') set_breadcrumb(T('title'));

        S.onlyEmpty = store('onlyEmpty') === '1';
        S.table = store('table');
        const empty = document.getElementById('only_empty');
        if (empty) {
            empty.checked = S.onlyEmpty;
            empty.addEventListener('change', () => { S.onlyEmpty = empty.checked; store('onlyEmpty', S.onlyEmpty ? '1' : '0'); render(); });
        }
        const search = document.getElementById('search');
        if (search) {
            search.onInput = q => { S.query = q.trim().toLowerCase(); render(); };
            search.onClear = () => { S.query = ''; render(); };
        }

        const list = document.getElementById('help_list');
        list.addEventListener('input', e => {
            const area = e.target.closest('textarea[data-key]');
            if (!area) return;
            const f = field(area.dataset.key);
            if (area.value === f.text) S.pending.delete(keyOf(f)); else S.pending.set(keyOf(f), area.value);
            refreshState(f, area.closest('.help-row'));
        });
        list.addEventListener('click', e => {
            const tab = e.target.closest('button.tab[data-table]');
            if (tab) { S.table = tab.dataset.table; store('table', S.table); render(); return; }
            if (e.target.closest('button.save-all')) saveAll();
            else if (e.target.closest('button.discard-all')) discardAll();
        });
        // Strg+S speichert alle Änderungen
        list.addEventListener('keydown', e => {
            if ((e.ctrlKey || e.metaKey) && e.key === 's' && S.pending.size) { e.preventDefault(); saveAll(); }
        });
        if (!window.calcms._helpTextsLeave) {
            window.calcms._helpTextsLeave = true;
            window.addEventListener('beforeunload', e => { if (S.pending.size) { e.preventDefault(); e.returnValue = ''; } });
        }
        await load();
    };
})();
