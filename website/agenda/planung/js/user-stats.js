if (window.namespace_user_stats_js) throw "stop"; window.namespace_user_stats_js = true;
"use strict";

/*
 * Nutzerstatistik und aktive Nutzer
 * - Daten kommen als JSON von user-stats.cgi?action=show_user_stats bzw. show_active_users
 * - Die Tabelle wird hier gebaut; Sortieren und Spaltenfilter: sortableTable (js/default.js)
 * - Texte ausschließlich aus user-stats.json / all.json
 */

window.calcms ??= {};
(() => {
    const S = { rows: null, view: 'stats', query: '', showDisabled: false, token: 0 };
    // Sortierung und Spaltenfilter je Ansicht
    const TABLE = { stats: { sort: { key: 'score', dir: 'desc' } }, active: { sort: { key: 'last_login', dir: 'desc' } } };

    const T = tr;
    const esc = escapeHtml;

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

    const store = prefStore('user-stats');
    const loadPref = () => store.bool('showDisabled');
    const savePref = v => store.bool('showDisabled', v);

    async function load() {
        const token = ++S.token;
        const action = S.view === 'active' ? 'show_active_users' : 'show_user_stats';
        const data = await getJson('user-stats.cgi', { action, project_id: getProjectId(), studio_id: getStudioId() });
        if (token !== S.token || !data) return;
        S.rows = data.rows || [];
        render();
    }

    // Anzeige wie bei "Sendung bearbeiten": DTF (Wochentag, Datum, Uhrzeit)
    const fmtDate = (v, dateOnly) => (v ? DTF[dateOnly ? 'date' : 'datetime'](String(v)) : '');
    const num = v => Number(v) || 0;

    // Suche und Schalter der Seitenleiste
    function isVisible(r) {
        const q = S.query;
        return (S.showDisabled || !r.disabled)
            && (!q || [rowName(r), r.full_name, r.created_by].some(x => String(x ?? '').toLowerCase().includes(q)));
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
            return `<td class="name"><strong>${esc(v)}</strong>${S.view === 'stats' && r.full_name ? `<small>${esc(r.full_name)}</small>` : ''}`
                + (r.disabled ? `<span class="badge badge-danger">${esc(T('label_disabled'))}</span>` : '') + `</td>`;
        }
        if (c.key === 'score') {
            const w = max ? Math.round(num(v) / max * 100) : 0;
            return `<td class="num score"><span class="bar" style="width:${w}%"></span><b>${num(v)}</b></td>`;
        }
        if (c.type === 'num') return `<td class="num ${num(v) ? '' : 'zero'}">${num(v)}</td>`;
        if (c.type === 'date') return `<td class="date" data-sort="${esc(v ?? '')}">${esc(fmtDate(v, c.dateOnly)) || `<span class="muted">${esc(T('label_never'))}</span>`}</td>`;
        return `<td>${esc(v)}</td>`;
    }

    // Tabelle nur bei neuen Daten aufbauen; Suche und Schalter blenden Zeilen aus (applyFilters)
    function render() {
        const el = document.getElementById('stats_list');
        if (!el || !S.rows) return;
        const max = Math.max(0, ...S.rows.map(r => num(r.score)));
        el.innerHTML = `<table class="list stats ${S.view}"><thead>${head()}</thead><tbody>`
            + S.rows.map((r, i) => `<tr data-row="${i}">${cols().map(c => cell(c, r, max)).join('')}</tr>`).join('')
            + `</tbody></table><p class="empty" hidden>${esc(T('label_no_data'))}</p><div class="summary"></div>`;
        applyFilters();
        const SORTER = { num: 'digit', date: 'data-sort', text: 'text' };
        if (S.rows.length) sortableTable(el.querySelector('table'),
            cols().map(c => ({ key: c.key, sorter: SORTER[c.type], order: c.type === 'text' ? 'asc' : 'desc' })),
            { state: TABLE[S.view], onFilter: showCount });
    }

    function applyFilters() {
        if (!S.rows) return;
        document.querySelectorAll('#stats_list tbody tr').forEach(row => { row.hidden = !isVisible(S.rows[row.dataset.row]); });
        showCount();
    }

    // Anzahl der gezeigten Nutzer (Suche, Schalter und Spaltenfilter)
    function showCount() {
        const el = document.getElementById('stats_list');
        if (!el || !S.rows) return;
        const count = el.querySelectorAll('tbody tr:not([hidden], .filtered)').length;
        const hidden = S.showDisabled ? 0 : S.rows.filter(r => r.disabled).length;
        el.querySelector('.empty').hidden = count > 0;
        el.querySelector('.summary').textContent = T('label_users_count', count) + (hidden ? ' · ' + T('label_users_hidden', hidden) : '');
    }

    async function init() {
        await loadLocalization();
        S.view = document.getElementById('content')?.dataset.view === 'active' ? 'active' : 'stats';
        S.query = '';
        S.rows = null;
        S.showDisabled = loadPref();
        const cb = document.getElementById('show_disabled');
        if (cb) {
            cb.checked = S.showDisabled;
            cb.addEventListener('change', () => { S.showDisabled = cb.checked; savePref(S.showDisabled); applyFilters(); });
        }
        const search = document.getElementById('search');
        if (search) {
            search.onInput = q => { S.query = q.trim().toLowerCase(); applyFilters(); };
            search.onClear = () => { S.query = ''; applyFilters(); };
        }
        await load();
    }

    window.calcms.init_user_stats = init;
    window.calcms.init_user_active = init;
})();
