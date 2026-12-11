if (window.namespace_user_stats_js) throw "stop"; window.namespace_user_stats_js = true;
"use strict";

/*
 * Nutzerstatistik und aktive Nutzer
 * - Daten kommen als JSON von user-stats.cgi?json=1&action=show-user-stats bzw. show-active-users
 * - Die Tabelle wird hier gebaut; Klick auf eine Spaltenüberschrift sortiert.
 * - Texte ausschließlich aus user-stats.po / all.po
 */

window.calcms ??= {};
(() => {
    const S = { rows: null, view: 'stats', query: '', showDisabled: false, token: 0 };
    const SORT = { stats: { key: 'score', dir: -1 }, active: { key: 'last_login', dir: -1 } };

    const missing = new Set();
    const T = (k, ...a) => {
        const v = window.loc?.[k];
        if (v === undefined) { if (!missing.has(k)) { missing.add(k); console.warn('missing po key:', k); } return k; }
        return a.length ? String(v).replace(/\{(\d+)\}/g, (m, i) => a[i] ?? m) : v;
    };
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

    // Spalten: key, Label, Typ (text|num|date), Gruppe (optional)
    const COLUMNS = {
        stats: [
            { key: 'user',          label: 'label_user',     type: 'text' },
            { key: 'score',         label: 'label_score',    type: 'num' },
            { key: 'modified_at',   label: 'label_modified_at', type: 'date' },
            { key: 'create_events', label: 'label_created',  type: 'num', group: 'label_events' },
            { key: 'update_events', label: 'label_updated',  type: 'num', group: 'label_events' },
            { key: 'delete_events', label: 'label_deleted',  type: 'num', group: 'label_events' },
            { key: 'create_series', label: 'label_created',  type: 'num', group: 'label_series' },
            { key: 'update_series', label: 'label_updated',  type: 'num', group: 'label_series' },
            { key: 'delete_series', label: 'label_deleted',  type: 'num', group: 'label_series' },
        ],
        active: [
            { key: 'login',       label: 'label_login',       type: 'text' },
            { key: 'full_name',   label: 'label_full_name',   type: 'text' },
            { key: 'last_login',  label: 'label_last_login',  type: 'date' },
            { key: 'login_count', label: 'label_login_count', type: 'num' },
            { key: 'created_at',  label: 'label_created_at',  type: 'date', dateOnly: true },
            { key: 'created_by',  label: 'label_created_by',  type: 'text' },
        ],
    };
    const cols = () => COLUMNS[S.view];
    const rowName = r => (S.view === 'stats' ? r.user : r.login) ?? '';

    const storeKey = () => `user-stats.showDisabled`;
    const loadPref = () => { try { return localStorage.getItem(storeKey()) === '1'; } catch { return false; } };
    const savePref = v => { try { localStorage.setItem(storeKey(), v ? '1' : '0'); } catch { /* ohne Speicher weiter */ } };

    async function load() {
        const token = ++S.token;
        const action = S.view === 'active' ? 'show-active-users' : 'show-user-stats';
        const data = await getJson('user-stats.cgi', { json: 1, action, project_id: getProjectId(), studio_id: getStudioId() });
        if (token !== S.token || !data) return;
        S.rows = data.rows || [];
        render();
    }

    // Anzeige wie bei "Sendung bearbeiten": DTF (Wochentag, Datum, Uhrzeit)
    const fmtDate = (v, dateOnly) => (v ? DTF[dateOnly ? 'date' : 'datetime'](String(v)) : '');
    const num = v => Number(v) || 0;

    function visibleRows() {
        const q = S.query;
        return S.rows.filter(r => (S.showDisabled || !r.disabled)
            && (!q || [rowName(r), r.full_name, r.created_by].some(x => String(x ?? '').toLowerCase().includes(q))));
    }

    // Kopf: ein- oder zweizeilig (Gruppen Sendungen/Sendereihen); sortiert wird per jQuery tablesorter
    function head() {
        const cs = cols();
        const th = (c, extra = '', attrs = '') => `<th class="${c.type} ${extra}" ${attrs}>${esc(T(c.label))}</th>`;
        if (!cs.some(c => c.group)) return `<tr>${cs.map(c => th(c)).join('')}</tr>`;
        let top = '', sub = '';
        cs.forEach((c, i) => {
            if (!c.group) { top += th(c, '', 'rowspan="2"'); return; }
            if (i === 0 || cs[i - 1].group !== c.group)
                top += `<th colspan="${cs.filter(x => x.group === c.group).length}" class="group sorter-false">${esc(T(c.group))}</th>`;
            sub += th(c, cs[i + 1]?.group !== c.group ? 'last' : '');
        });
        return `<tr>${top}</tr><tr>${sub}</tr>`;
    }

    function cell(c, r, max) {
        const v = r[c.key];
        if (c.key === 'user' || c.key === 'login') {
            return `<td class="name" data-text="${esc(v)}"><strong>${esc(v)}</strong>${S.view === 'stats' && r.full_name ? `<small>${esc(r.full_name)}</small>` : ''}`
                + (r.disabled ? `<span class="badge badge-danger">${esc(T('label_disabled'))}</span>` : '') + `</td>`;
        }
        if (c.key === 'score') {
            const w = max ? Math.round(num(v) / max * 100) : 0;
            return `<td class="num score" data-text="${num(v)}"><span class="bar" style="width:${w}%"></span><b>${num(v)}</b></td>`;
        }
        if (c.type === 'num') return `<td class="num ${num(v) ? '' : 'zero'}" data-text="${num(v)}">${num(v)}</td>`;
        if (c.type === 'date') return `<td class="date" data-text="${esc(v ?? '')}">${esc(fmtDate(v, c.dateOnly)) || `<span class="muted">${esc(T('label_never'))}</span>`}</td>`;
        return `<td>${esc(v)}</td>`;
    }

    function render() {
        const el = document.getElementById('stats_list');
        if (!el || !S.rows) return;
        const rows = visibleRows();
        const max = Math.max(0, ...S.rows.map(r => num(r.score)));
        const hidden = S.rows.length - S.rows.filter(r => S.showDisabled || !r.disabled).length;
        el.innerHTML = `<table class="list stats ${S.view}"><thead>${head()}</thead><tbody>`
            + (rows.length ? rows.map(r => `<tr>${cols().map(c => cell(c, r, max)).join('')}</tr>`).join('')
                : `<tr class="empty"><td colspan="${cols().length}">${esc(T('label_no_data'))}</td></tr>`)
            + `</tbody></table><div class="summary">${esc(T('label_users_count', rows.length))}${hidden ? ' · ' + esc(T('label_users_hidden', hidden)) : ''}</div>`;
        if (rows.length) sortable(el.querySelector('table'));
    }

    // jQuery tablesorter; Sortierung bleibt beim Neuaufbau (Suche/Filter) erhalten
    function sortable(table) {
        const s = SORT[S.view];
        const idx = Math.max(0, cols().findIndex(c => c.key === s.key));
        const headers = {};
        cols().forEach((c, i) => { headers[i] = { sorter: c.type === 'num' ? 'digit' : 'text', sortInitialOrder: c.type === 'num' ? 'desc' : 'asc' }; });
        $(table)
            .tablesorter({
                headers,
                sortList: [[idx, s.dir > 0 ? 0 : 1]],
                usNumberFormat: true,
                emptyTo: 'bottom',
                sortLocaleCompare: true,
                textExtraction: node => node.dataset.text ?? node.textContent,
            })
            .on('sortEnd', function () {
                const l = this.config.sortList[0];
                if (l) { s.key = cols()[l[0]].key; s.dir = l[1] ? -1 : 1; }
            });
    }

    async function init(el) {
        await loadLocalization();
        S.view = el?.dataset?.view === 'active' ? 'active' : 'stats';
        S.query = '';
        S.rows = null;
        S.showDisabled = loadPref();
        const cb = document.getElementById('show_disabled');
        if (cb) {
            cb.checked = S.showDisabled;
            cb.addEventListener('change', () => { S.showDisabled = cb.checked; savePref(S.showDisabled); render(); });
        }
        const search = document.getElementById('search');
        if (search) {
            search.onInput = q => { S.query = q.trim().toLowerCase(); render(); };
            search.onClear = () => { S.query = ''; render(); };
        }
        await load();
    }

    window.calcms.init_user_stats = init;
    window.calcms.init_user_active = init;
})();




