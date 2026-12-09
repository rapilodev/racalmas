if (window.namespace_users_js) throw "stop"; window.namespace_users_js = true;
"use strict";

/*
 * Benutzerverwaltung
 * - Nutzer, Rollen und Rechte kommen als JSON von users.cgi?json=1&action=list
 * - Die Liste und alle Formulare (Anlegen, Bearbeiten, Rechte) werden hier erzeugt; Formulare erscheinen als Dialog in der Mitte.
 * - Was ein Button darf, steht pro Nutzer im JSON (can_update, can_delete, can_disable, can_roles).
 *   Der Server prüft jede Aktion erneut, für das gewählte Projekt/Studio.
 */

window.calcms ??= {};
(() => {
    const S = { data: null, query: '', showDisabled: false, showOthers: false, token: 0 };

    // Texte kommen ausschließlich aus den po-Dateien (users.po, all.po); {0}, {1} werden ersetzt
    const missing = new Set();
    const T = (k, ...a) => {
        const v = window.loc?.[k];
        if (v === undefined) { if (!missing.has(k)) { missing.add(k); console.warn('missing po key:', k); } return k; }
        return a.length ? String(v).replace(/\{(\d+)\}/g, (m, i) => a[i] ?? m) : v;
    };
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const ids = () => ({ project_id: getProjectId(), studio_id: getStudioId() });
    const closeDialog = () => $('#dialog').remove();

    // Filter pro Projekt/Studio merken
    const storeKey = () => `users.showDisabled.${getProjectId()}.${getStudioId()}`;
    const loadPref = (k = 'showDisabled') => { try { return localStorage.getItem(storeKey().replace('showDisabled', k)) === '1'; } catch { return false; } };
    const savePref = (v, k = 'showDisabled') => { try { localStorage.setItem(storeKey().replace('showDisabled', k), v ? '1' : '0'); } catch { /* ohne Speicher weiter */ } };

    // ------------------------------------------------------------ Daten
    async function load() {
        const token = ++S.token;
        const data = await getJson('users.cgi', { json: 1, action: 'list', others: S.showOthers ? 1 : 0, ...ids() });
        if (token !== S.token || !data) return;
        S.data = data;
        render();
    }

    async function send(action, params) {
        const res = await postJson('users.cgi', { json: 1, action, ...ids(), ...params });
        if (res) await load();
        return res;
    }

    // ------------------------------------------------------------ Liste
    const seriesUrl = id => 'series.cgi?' + new URLSearchParams({ action: 'show_series', ...ids(), series_id: id }).toString();
    const roleName = id => S.data.roles.find(r => r.id == id);

    const seriesLabel = s => (s.single && !s.name ? T('label_single_events') : s.name);

    // Sortierung per Klick auf die Spaltenköpfe (Standard: Nutzer mit Rechten bzw. Admins zuerst, dann nach Login)
    const SORT = { key: '', dir: 1 };
    const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
    const sortValue = {
        name:      u => u.name,
        full_name: u => u.full_name,
        email:     u => u.email ?? '',
        roles:     u => (u.admin ? 1000 : 0) + Math.max(0, ...u.role_ids.map(i => roleName(i)?.level ?? 0)),
        series:    u => u.series.map(seriesLabel).sort(collator.compare)[0] ?? '',
    };
    const byDefault = (a, b) => ((b.role_ids.length > 0) || !!b.admin) - ((a.role_ids.length > 0) || !!a.admin) || collator.compare(a.name, b.name);
    const bySort = (a, b) => {
        const f = sortValue[SORT.key], x = f(a), y = f(b);
        return SORT.dir * (typeof x === 'number' ? x - y : collator.compare(x, y)) || collator.compare(a.name, b.name);
    };

    function visibleUsers() {
        const q = S.query;
        return S.data.users
            .filter(u => S.showDisabled || !u.disabled)
            .filter(u => !q || `${u.name} ${u.full_name} ${u.email ?? ''} ${u.role_ids.map(i => roleName(i)?.role ?? '').join(' ')} ${u.series.map(s => s.name).join(' ')}`.toLowerCase().includes(q))
            .sort(SORT.key ? bySort : byDefault);
    }

    function rowHtml(u) {
        const adminChip = u.admin ? `<span class="chip chip-warn">${esc(T(u.admin === 'global' ? 'label_admin_global' : 'label_admin_project'))}</span>` : '';
        const chips = adminChip + (u.role_ids.length
            ? u.role_ids.map(i => roleName(i)).filter(Boolean).sort((a, b) => b.level - a.level)
                .map(r => `<span class="chip${r.admin ? ' chip-warn' : ''}">${esc(r.role)}</span>`).join('')
            : (u.admin ? '' : `<span class="chip chip-muted">${esc(T('label_no_roles'))}</span>`));
        // Sendereihen sehen aus wie Labels, sind aber Links
        const series = u.series.map(s => `<a class="chip series-link" href="${esc(seriesUrl(s.id))}" title="${esc(seriesLabel(s))}">${esc(seriesLabel(s))}</a>`).join('');
        return `<tr data-id="${u.id}" tabindex="0" class="${u.can_update || u.can_roles ? 'editable ' : ''}${u.disabled ? 'disabled' : ''}${u.role_ids.length || u.admin ? '' : ' unassigned'}">`
            + `<td class="name">${esc(u.name)}${u.disabled ? `<span class="chip chip-error">${esc(T('label_disabled'))}</span>` : ''}</td>`
            + `<td class="full_name">${esc(u.full_name)}</td>`
            + `<td class="email">${esc(u.email ?? '')}</td>`
            + `<td class="col-roles"><div class="chips roles">${chips}</div></td>`
            + `<td class="col-series"><div class="chips series">${series}</div></td></tr>`;
    }

    // Kopf nur bei neuen Daten; beim Sortieren/Suchen werden nur die Zeilen ersetzt
    const COLS = [['name', 'label_name'], ['full_name', 'label_full_name'], ['email', 'label_email'], ['roles', 'label_roles'], ['series', 'label_series']];
    function renderShell() {
        const el = document.getElementById('user_list');
        if (!el || !S.data) return;
        el.innerHTML = `<table class="list"><thead><tr>`
            + COLS.map(([k, label]) => `<th class="sortable ${k === 'roles' ? 'col-roles' : k === 'series' ? 'col-series' : k}" data-sort="${k}" tabindex="0">${esc(T(label))}<span class="arrow"></span></th>`).join('')
            + `</tr></thead><tbody></tbody></table><div class="summary"></div>`;
        renderBody();
    }

    function renderBody() {
        const el = document.getElementById('user_list');
        if (!el || !S.data) return;
        const users = visibleUsers();
        const hidden = S.data.users.length - S.data.users.filter(u => S.showDisabled || !u.disabled).length;
        el.querySelector('tbody').innerHTML = users.length
            ? users.map(rowHtml).join('')
            : `<tr class="empty"><td colspan="5">${esc(T('label_no_users'))}</td></tr>`;
        el.querySelector('.summary').textContent = T('label_users_count', users.length) + (hidden ? ' · ' + T('label_users_hidden', hidden) : '');
        el.querySelectorAll('th.sortable').forEach(th => {
            const on = th.dataset.sort === SORT.key;
            th.classList.toggle('sorted', on);
            th.setAttribute('aria-sort', on ? (SORT.dir > 0 ? 'ascending' : 'descending') : 'none');
            th.querySelector('.arrow').textContent = on ? (SORT.dir > 0 ? ' ▲' : ' ▼') : '';
        });
    }

    function sortBy(key) {
        if (SORT.key === key) SORT.dir = -SORT.dir; else { SORT.key = key; SORT.dir = 1; }
        renderBody();
    }

    const render = renderShell;

    // ------------------------------------------------------------ Dialoge (alle Formulare erscheinen zentral)
    const field = (name, label, value = '', attrs = '') =>
        `<div><label for="f_${name}">${esc(label)}</label><input id="f_${name}" name="${name}" value="${esc(value)}" placeholder=" " ${attrs}></div>`;
    const check = (name, label, checked, attrs = '') =>
        `<div><label for="f_${name}">${esc(label)}</label><input id="f_${name}" type="checkbox" name="${name}" value="1"${checked ? ' checked' : ''}${attrs}></div>`;

    function roleListHtml(selected = [], inputName = 'role', readonly = false) {
        return `<div class="role-list"><div class="hint">${esc(T('hint_roles_scope'))}</div>`
            + S.data.roles.map(r => {
                const on = selected.includes(r.id);
                // Rollen, die der Anwender nicht vergeben/entziehen darf, sind gesperrt (der Server prüft zusätzlich)
                const locked = readonly || !r.assignable;
                return `<div class="role${locked ? ' locked' : ''}"${locked && !readonly ? ` title="${esc(T('hint_role_locked'))}"` : ''}>`
                    + `<label for="role_${r.id}">${esc(r.role)} <small>${esc(T('label_level'))} ${r.level}</small></label>`
                    + `<input id="role_${r.id}" type="checkbox" name="${inputName}" value="${r.id}"${on ? ' checked' : ''}${locked ? ' disabled' : ''}></div>`;
            }).join('') + `</div>`;
    }

    // gesperrte, aber gesetzte Rollen müssen mitgeschickt werden, sonst würden sie entzogen
    const pickedRoles = (form, user) => {
        const picked = new Set([...form.querySelectorAll('input[name=role]:checked')].map(i => +i.value));
        for (const r of S.data.roles) if (!r.assignable && user?.role_ids.includes(r.id)) picked.add(r.id);
        return [...picked].join(',');
    };

    const formParams = form => Object.fromEntries([...new FormData(form)].filter(([k]) => k !== 'role'));

    function showForm(options, onSubmit) {
        const dlg = showDialog({
            ...options,
            content: `<form autocomplete="off" novalidate><div class="editor">${options.content}</div><button type="submit" hidden></button></form>`,
            buttons: { ...options.buttons },
        });
        const form = dlg.find('form').get(0);
        form.addEventListener('submit', e => { e.preventDefault(); submit(); });
        const submit = () => { if (form.checkValidity()) onSubmit(form); else form.reportValidity(); };
        form.querySelector('input:not([disabled]):not([type=checkbox])')?.focus();
        return { form, submit };
    }

    // Ein Dialog je Nutzer: Reiter "Konto" und "Rechte". Was der Server nicht erlaubt, ist nur lesbar (z. B. bei Admins).
    function openUser(id) {
        const u = S.data.users.find(x => x.id == id);
        if (!u) return;
        const tabs = [{ key: 'account', label: T('label_tab_account') }, { key: 'roles', label: T('label_roles') }];
        const editable = u.can_update || u.can_roles;

        const buttons = {};
        if (editable) buttons[T('button_save_user')] = () => ui.submit();
        if (u.can_delete) buttons[T('button_delete_user')] = () => commitAction(T('button_delete_user') + ': ' + u.name, async () => {
            closeDialog();
            if (await send('delete', { user_id: u.id })) showInfo(T('label_user_deleted'));
        });
        buttons[T(editable ? 'button_cancel' : 'button_close')] = closeDialog;

        const ro = u.can_update ? '' : ' disabled';
        const account = `<div class="tab-body" data-tab="account">`
            + field('login', T('label_name'), u.name, 'disabled')
            + field('user_full_name', T('label_full_name'), u.full_name, `maxlength="30"${ro}`)
            + (u.can_update || u.email != null ? field('user_email', T('label_email'), u.email ?? '', `type="email" required maxlength="300"${ro}`) : '')
            + (u.can_disable || !u.can_update ? check('disabled', T('label_disabled'), u.disabled, u.can_disable ? '' : ' disabled') : '')
            + `</div>`;
        const adminNote = u.admin ? `<div class="hint hint-warn">${esc(T(u.admin === 'global' ? 'hint_admin_global' : 'hint_admin_project'))}</div>` : '';
        const roles = `<div class="tab-body" data-tab="roles">${adminNote}${roleListHtml(u.role_ids, 'role', !u.can_roles)}</div>`;
        const series = u.series.length
            ? `<div class="tab-series"><span class="field-label">${esc(T('label_series'))}</span><div class="chips series">${u.series.map(s => `<a class="chip series-link" href="${esc(seriesUrl(s.id))}">${esc(seriesLabel(s))}</a>`).join('')}</div></div>` : '';
        const tabBar = `<div class="tabs">${tabs.map(t => `<button type="button" class="tab" data-tab="${t.key}">${esc(t.label)}</button>`).join('')}</div>`;

        const ui = showForm({
            title: esc(T(u.can_update ? 'title_edit_user' : 'title_view_user', u.name)), width: 'min(34rem, 94vw)', buttons,
            danger: [T('button_delete_user')],
            content: tabBar + account + roles + series,
        }, async form => {
            closeDialog();
            let ok = true;
            if (u.can_update) {
                const p = formParams(form);
                if (u.can_disable) p.disabled = form.elements.disabled.checked ? 1 : 0;
                delete p.login;
                ok = !!(await postJson('users.cgi', { json: 1, action: 'save', ...ids(), ...p, user_id: u.id }));
            }
            if (ok && u.can_roles) {
                const wanted = pickedRoles(form, u);
                const before = [...u.role_ids].sort((a, b) => a - b).join(',');
                const after = wanted.split(',').filter(Boolean).map(Number).sort((a, b) => a - b).join(',');
                if (before !== after) ok = !!(await postJson('users.cgi', { json: 1, action: 'assign', ...ids(), user_id: u.id, role_ids: wanted }));
            }
            await load();
            if (ok) showInfo(T('label_saved'));
        });

        const show = key => {
            ui.form.querySelectorAll('.tab-body').forEach(el => { el.hidden = el.dataset.tab !== key; });
            ui.form.querySelectorAll('.tab').forEach(el => el.classList.toggle('active', el.dataset.tab === key));
        };
        ui.form.querySelectorAll('.tab').forEach(el => el.addEventListener('click', () => show(el.dataset.tab)));
        show(tabs[0].key);
    }

    function addUser() {
        if (!S.data?.can.create_user) return;
        const canRoles = S.data.can.update_user_role && S.data.roles.some(r => r.assignable);
        const ui = showForm({
            title: esc(T('title_new_user')), width: 'min(34rem, 94vw)',
            content: field('user_name', T('label_name'), '', 'required minlength="2" maxlength="30" pattern="[A-Za-z0-9._@\\-]+" autocapitalize="off"')
                + field('user_full_name', T('label_full_name'), '', 'maxlength="30"')
                + field('user_email', T('label_email'), '', 'type="email" required maxlength="300"')
                + field('user_password', T('label_password'), '', 'type="password" required autocomplete="new-password"')
                + field('user_password2', T('label_password2'), '', 'type="password" required autocomplete="new-password"')
                + (canRoles ? roleListHtml([]) : ''),
            buttons: { [T('button_create_user')]: () => ui.submit(), [T('button_cancel')]: closeDialog },
        }, async form => {
            const p = formParams(form);
            if (p.user_password !== p.user_password2) { showError(T('error_password_mismatch')); return; }
            if (canRoles) p.role_ids = pickedRoles(form, null);
            closeDialog();
            if (await send('save', p)) showInfo(T('label_user_created'));
        });
    }

    // ------------------------------------------------------------ Init
    window.calcms.init_users = async function() {
        await loadLocalization();     // users.po + all.po (die Seite bekommt ihre Texte nicht inline)
        await Context.permissions();
        if (typeof set_breadcrumb === 'function') set_breadcrumb(T('title'));

        S.showDisabled = loadPref();
        S.showOthers = loadPref('showOthers');
        const cb = document.getElementById('show_disabled');
        if (cb) {
            cb.checked = S.showDisabled;
            cb.addEventListener('change', () => { S.showDisabled = cb.checked; savePref(S.showDisabled); renderBody(); });
        }
        const others = document.getElementById('show_others');
        if (others) {
            others.checked = S.showOthers;
            others.addEventListener('change', () => { S.showOthers = others.checked; savePref(S.showOthers, 'showOthers'); load(); });
        } else S.showOthers = false;
        const search = document.getElementById('search');
        if (search) {
            search.onInput = q => { S.query = q.trim().toLowerCase(); renderBody(); };
            search.onClear = () => { S.query = ''; renderBody(); };
        }
        document.getElementById('add_user')?.addEventListener('click', addUser);

        // Spaltenköpfe sortieren
        const sorter = e => { const th = e.target.closest('th.sortable'); if (th && (e.type === 'click' || e.key === 'Enter')) sortBy(th.dataset.sort); };
        document.getElementById('user_list').addEventListener('click', sorter);
        document.getElementById('user_list').addEventListener('keydown', sorter);

        // Zeile anklicken (oder Enter) öffnet den Dialog; Links zu Sendereihen laden die Seite per loadUrl
        const list = document.getElementById('user_list');
        list.addEventListener('click', e => {
            const link = e.target.closest('a.series-link');
            if (link) {
                if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;     // neuer Tab etc. normal
                e.preventDefault(); loadUrl(link.getAttribute('href')); return;
            }
            const tr = e.target.closest('tbody tr[data-id]');
            if (tr) openUser(tr.dataset.id);
        });
        list.addEventListener('keydown', e => {
            if (e.key === 'Enter' && e.target.matches('tbody tr[data-id]')) openUser(e.target.dataset.id);
        });
        if (!window.calcms._usersEsc) {
            window.calcms._usersEsc = true;
            document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDialog(); });
        }
        await load();
    };
})();


