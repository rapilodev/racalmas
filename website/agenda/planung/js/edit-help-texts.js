if (window.namespace_edit_help_texts_js) throw "stop"; window.namespace_edit_help_texts_js = true;
"use strict";

/*
 * Hilfetexte zu den Feldern einer Sendung, global für alle Projekte und Studios (nur globale Admins).
 * - Eine Zeile je Feld: Bezeichnung wie im Sendungseditor, Feldname, Text.
 * - Texte gelten für alle Studios in der eigenen Sprache; fehlt ein eigener Text,
 *   steht der Text einer anderen Sprache als Vorlage im leeren Feld.
 * - Änderungen werden markiert und gemeinsam gespeichert; ein leerer Text entfernt den Hilfetext.
 * - Im Sendungseditor erscheint der Text als Tooltip am Feld.
 */

window.calcms ??= {};
(() => {
    const S = { data: null, query: '', onlyEmpty: false, pending: new Map() };   // pending: Feld -> Text
    const esc = escapeHtml;
    const ids = () => ({ project_id: getProjectId(), studio_id: getStudioId() });
    const T = (key, ...args) => {
        let s = loc[key] ?? key;
        args.forEach((a, i) => { s = s.replaceAll(`{${i}}`, a); });
        return s;
    };
    const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(`help_texts.${k}`); localStorage.setItem(`help_texts.${k}`, v); } catch { return null; } };

    const field = column => S.data.fields.find(f => f.column === column);
    const current = f => S.pending.get(f.column) ?? f.text;
    const isDirty = f => S.pending.has(f.column);

    async function load() {
        const data = await getJson('help-texts.cgi', { json: 1, action: 'list', ...ids() });   // ids nur für den Seitenkontext
        if (!data) return;
        S.data = data;
        S.pending.clear();
        render();
    }

    function visible() {
        const q = S.query;
        return S.data.fields.filter(f => {
            if (S.onlyEmpty && current(f).trim() !== '') return false;
            if (q && !`${f.label} ${f.column} ${current(f)}`.toLowerCase().includes(q)) return false;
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
        const placeholder = f.fallback ? T('label_fallback', f.fallback) : T('label_empty');
        return `<div class="help-row${isDirty(f) ? ' dirty' : ''}${text.trim() ? '' : ' empty'}" data-column="${esc(f.column)}">`
            + `<label for="help_${esc(f.column)}">${esc(f.label)}<small>${esc(f.column)}</small></label>`
            + `<textarea id="help_${esc(f.column)}" data-column="${esc(f.column)}" rows="2" maxlength="${S.data.max_length}"`
            + ` placeholder="${esc(placeholder)}">${esc(text)}</textarea>`
            + `<small class="count">${text.length}/${S.data.max_length}</small>`
            + `</div>`;
    }

    function render() {
        const el = document.getElementById('help_list');
        if (!el || !S.data) return;
        const rows = visible();
        el.innerHTML = `<div class="hint">${esc(T('hint_page', S.data.lang))}</div>`
            + barHtml()
            + (rows.length ? rows.map(rowHtml).join('') : `<div class="empty">${esc(T('label_no_match'))}</div>`);
    }

    // nur Leiste und Zeilenzustand aktualisieren, damit der Cursor im Textfeld bleibt
    function refreshState(f, row) {
        const text = current(f);
        row.classList.toggle('dirty', isDirty(f));
        row.classList.toggle('empty', !text.trim());
        row.querySelector('.count').textContent = `${text.length}/${S.data.max_length}`;
        document.querySelector('#help_list .help-bar').outerHTML = barHtml();
    }

    async function saveAll() {
        let ok = 0;
        for (const [column, text] of S.pending) {
            if (!await postJson('help-texts.cgi', { json: 1, action: 'save', ...ids(), column, text })) break;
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
            const area = e.target.closest('textarea[data-column]');
            if (!area) return;
            const f = field(area.dataset.column);
            if (area.value === f.text) S.pending.delete(f.column); else S.pending.set(f.column, area.value);
            refreshState(f, area.closest('.help-row'));
        });
        list.addEventListener('click', e => {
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
