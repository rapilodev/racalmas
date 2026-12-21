if (window.namespace_users_js) throw "stop"; window.namespace_users_js = true;
"use strict";

/*
 * Benutzerverwaltung
 * - Nutzer, Rollen und Rechte kommen als JSON von users.cgi?action=list
 * - Die Liste und alle Formulare (Anlegen, Bearbeiten, Rechte) werden hier erzeugt; Formulare erscheinen als Dialog in der Mitte.
 * - Was ein Button darf, steht pro Nutzer im JSON (can_update, can_delete, can_disable, can_roles,
 *   can_studio_admin, can_project_admin, can_impersonate). Eigene Rollen ändert niemand selbst; Rollen vergibt man nur
 *   unterhalb der eigenen Verwaltungsrolle (lock_reason: own, rank, global).
 *   Der Server prüft jede Aktion erneut, für das gewählte Projekt/Studio.
 */

window.calcms ??= {};
(() => {
    const S = { data: null, query: '', showDisabled: false, showOthers: false, token: 0 };

    // Texte (users.po, all.po), Dialoge und Felder kommen aus js/forms.js
    const T = tr;
    const esc = escapeHtml;
    const ids = contextIds;

    // Filter pro Projekt/Studio merken
    const store = prefStore('users');
    const loadPref = (k = 'showDisabled') => store.bool(`${k}.${getProjectId()}.${getStudioId()}`);
    const savePref = (v, k = 'showDisabled') => store.bool(`${k}.${getProjectId()}.${getStudioId()}`, v);

    // ------------------------------------------------------------ Daten
    async function load() {
        const token = ++S.token;
        const data = await getJson('users.cgi', { action: 'list', others: S.showOthers ? 1 : 0, ...ids() });
        if (token !== S.token || !data) return;
        S.data = data;
        render();
    }

    async function send(action, params) {
        const res = await postJson('users.cgi', { action, ...ids(), ...params });
        if (res) await load();
        return res;
    }

    // ------------------------------------------------------------ Liste
    const seriesUrl = id => 'series.cgi?' + new URLSearchParams({ action: 'show_series', ...ids(), series_id: id }).toString();
    const roleName = id => S.data.roles.find(r => idKey(r.id) === idKey(id));

    const seriesLabel = s => (s.single && !s.name ? T('label_single_events') : s.name);

    // Sortierung per Klick auf die Spaltenköpfe (Standard: Nutzer mit Rechten bzw. Admins zuerst, dann nach Login)
    const SORT = { key: '', dir: 1 };
    const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
    const sortValue = {
        name:      u => u.name,
        full_name: u => u.full_name,
        email:     u => u.email ?? '',
        roles:     u => ({ global: 1000, project: 200, studio: 100 }[u.admin] ?? 0) + Math.max(0, ...u.role_ids.map(i => roleName(i)?.level ?? 0)),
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
        const adminChip = u.admin ? `<span class="badge badge-warn">${esc(T(`label_admin_${u.admin}`))}</span>` : '';
        const badges = adminChip + (u.role_ids.length
            ? u.role_ids.map(i => roleName(i)).filter(Boolean).sort((a, b) => b.level - a.level)
                .map(r => `<span class="badge">${esc(r.role)}</span>`).join('')
            : (u.admin ? '' : `<span class="badge badge-muted">${esc(T('label_no_roles'))}</span>`));
        // Sendereihen sehen aus wie Labels, sind aber Links
        const series = u.series.map(s => `<a class="badge series-link" href="${esc(seriesUrl(s.id))}" title="${esc(seriesLabel(s))}">${esc(seriesLabel(s))}</a>`).join('');
        return `<tr data-id="${u.id}" tabindex="0" class="${editableUser(u) ? 'editable ' : ''}${u.disabled ? 'disabled' : ''}${u.role_ids.length || u.admin ? '' : ' unassigned'}">`
            + `<td class="name">${esc(u.name)}${u.disabled ? `<span class="badge badge-danger">${esc(T('label_disabled'))}</span>` : ''}</td>`
            + `<td class="full_name">${esc(u.full_name)}</td>`
            + `<td class="email">${esc(u.email ?? '')}</td>`
            + `<td class="col-roles"><div class="badges roles">${badges}</div></td>`
            + `<td class="col-series"><div class="badges series">${series}</div></td></tr>`;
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
    const editableUser = u => !!(u.can_update || u.can_roles || u.can_studio_admin || u.can_project_admin);

    // ------------------------------------------------------------ Dialoge (js/forms.js)
    const field = formField;
    const check = formCheck;

    // Rollen-Zuordnung über den zentralen Baustein (forms.js): zugewiesene vorausgewählt,
    // Rollen, die der Anwender nicht vergeben/entziehen darf, gesperrt (der Server prüft zusätzlich).
    // Nur lesbar (kein Recht, die Rollen zu ändern): nur die zugewiesenen Rollen, keine unausgewählten.
    function roleListHtml(selected = [], readonly = false) {
        const assigned = new Set(selected.map(idKey));
        const roles = readonly ? S.data.roles.filter(r => assigned.has(idKey(r.id))) : S.data.roles;
        return checkListHtml(roles.map(r => ({
            id: r.id, label: r.role,
            locked: !r.assignable, title: T('hint_role_locked'),
        })), selected, { name: 'role', hint: T('hint_roles_scope'), readonly, empty: T('label_no_roles') });
    }

    // Admin für dieses Studio / dieses Projekt (nur wer das vergeben darf, sieht die Schalter)
    function adminHtml(u) {
        let out = '';
        if (u.can_studio_admin) out += check('studio_admin', T('label_studio_admin'), u.studio_admin, '');
        if (u.can_project_admin) out += check('project_admin', T('label_project_admin'), u.project_admin, '');
        return out ? `<div class="admin-switches">${out}<div class="hint">${esc(T('hint_admin_switches'))}</div></div>` : '';
    }

    const lockHint = u => u.lock_reason && !u.can_roles
        ? `<div class="hint">${esc(T(`hint_lock_${u.lock_reason}`))}</div>` : '';

    const formParams = form => formValues(form, ['role']);
    const showForm = showFormDialog;

    // E-Mail wie users.cgi (check_user_fields): mit Domain und Endung
    const EMAIL = /^[a-zA-Z0-9._%+\-]+@([a-zA-Z0-9\-]+\.)+[A-Za-z]{2,}$/;
    const emailProblem = form => {
        const v = form.elements.user_email?.value ?? '';
        return v && !form.elements.user_email.disabled && !EMAIL.test(v) ? T('error_email_invalid') : '';
    };

    // Ein Dialog je Nutzer: Reiter "Konto" und "Rechte". Was der Server nicht erlaubt, ist nur lesbar (z. B. bei Admins).
    function openUser(id) {
        const u = S.data.users.find(x => idKey(x.id) === idKey(id));
        if (!u) return;
        const editable = editableUser(u);

        const buttons = {};
        if (editable) buttons[T('button_save_user')] = () => ui.submit();
        // Rollenwechsel (nur globale Admins): calcms mit Rechten und Sprache des Nutzers sehen; die Seite lädt neu,
        // weil Menü und Rechte vom Konto abhängen. Zurück über den Hinweis oben im Menü.
        if (u.can_impersonate) buttons[T('button_impersonate')] = async () => {
            if (await postJson('users.cgi', { action: 'impersonate', ...ids(), user_id: u.id }))
                location.assign('my-overview.cgi?' + new URLSearchParams(ids()).toString());
        };
        if (u.can_delete) buttons[T('button_delete_user')] = () => confirmDelete(T('button_delete_user') + ': ' + u.name, async () => {
            if (await send('delete', { user_id: u.id })) showInfo(T('label_user_deleted'));
        });
        buttons[T(editable ? 'button_cancel' : 'button_close')] = closeDialog;

        const ro = u.can_update ? '' : ' disabled';
        const account = field('login', T('label_name'), u.name, 'disabled')
            + field('user_full_name', T('label_full_name'), u.full_name, `maxlength="30"${ro}`)
            + (u.can_update || u.email != null ? field('user_email', T('label_email'), u.email ?? '', `type="email" required maxlength="300"${ro}`) : '')
            + (u.can_disable || !u.can_update ? check('disabled', T('label_disabled'), u.disabled, u.can_disable ? '' : ' disabled') : '');
        const adminNote = u.admin ? `<div class="hint hint-warn">${esc(T(`hint_admin_${u.admin}`))}</div>` : '';
        const roles = adminNote + adminHtml(u) + lockHint(u) + (u.admin === 'global' ? '' : roleListHtml(u.role_ids, !u.can_roles));
        const series = u.series.length
            ? `<div class="tab-series"><span class="field-label">${esc(T('label_series'))}</span><div class="badges series">${u.series.map(s => `<a class="badge series-link" href="${esc(seriesUrl(s.id))}">${esc(seriesLabel(s))}</a>`).join('')}</div></div>` : '';

        const ui = showForm({
            title: esc(T(u.can_update ? 'title_edit_user' : 'title_view_user', u.name)), width: 'min(46rem, 94vw)', buttons,      // Platz für vier Knöpfe
            danger: [T('button_delete_user')],
            tabs: [{ key: 'account', label: T('label_tab_account'), content: account }, { key: 'roles', label: T('label_roles'), content: roles }],
            content: series,
            validate: form => ({ user_email: emailProblem(form) }),
        }, async form => {
            // Dialog bleibt bei Fehlern offen
            if (await saveFromDialog(async () => {
                let ok = true;
                if (u.can_update) {
                    const p = formParams(form);
                    if (u.can_disable) p.disabled = form.elements.disabled.checked ? 1 : 0;
                    delete p.login;
                    ok = !!(await postJson('users.cgi', { action: 'save', ...ids(), ...p, user_id: u.id }));
                }
                if (ok && u.can_roles) {
                    const wanted = checkListValue(form, 'role');
                    if (!sameIds(wanted, u.role_ids)) ok = !!(await postJson('users.cgi', { action: 'assign', ...ids(), user_id: u.id, role_ids: wanted.join(',') }));
                }
                for (const scope of ['studio', 'project']) {
                    const box = form.elements[`${scope}_admin`];
                    if (ok && box && u[`can_${scope}_admin`] && box.checked !== !!u[`${scope}_admin`])
                        ok = !!(await postJson('users.cgi', { action: 'admin', ...ids(), user_id: u.id, scope, on: box.checked ? 1 : 0 }));
                }
                await load();
                return ok;
            })) showInfo(T('label_saved'));
        });
    }

    function addUser() {
        if (!S.data?.can.create_user) return;
        const canRoles = S.data.can.manage_members && S.data.roles.some(r => r.assignable);
        const ui = showForm({
            title: esc(T('title_new_user')), width: 'min(34rem, 94vw)',
            content: field('user_name', T('label_name'), '', `required minlength="2" maxlength="30" pattern="[A-Za-z0-9._@\\-]+" autocapitalize="off" data-pattern-text="${esc(T('error_name_invalid'))}"`)
                + field('user_full_name', T('label_full_name'), '', 'maxlength="30"')
                + field('user_email', T('label_email'), '', 'type="email" required maxlength="300"')
                + field('user_password', T('label_password'), '', 'type="password" required autocomplete="new-password"')
                + field('user_password2', T('label_password2'), '', 'type="password" required autocomplete="new-password"')
                + (canRoles ? roleListHtml([]) : ''),
            buttons: { [T('button_create_user')]: () => ui.submit(), [T('button_cancel')]: closeDialog },
            // dieselben Regeln wie users.cgi, Meldungen in der Sprache der Oberfläche
            validate: form => {
                const pw = form.elements.user_password.value;
                return {
                    user_email: emailProblem(form),
                    user_password: pw && T(passwordProblem(pw)) || '',
                    user_password2: form.elements.user_password2.value && pw !== form.elements.user_password2.value ? T('error_password_mismatch') : '',
                };
            },
        }, async form => {
            const p = formParams(form);
            if (canRoles) p.role_ids = checkListValue(form, 'role').join(',');
            // Dialog bleibt offen, bis der Server das Anlegen bestätigt; bei Fehlern kann man korrigieren
            if (await saveFromDialog(() => send('save', p))) showInfo(T('label_user_created'));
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

        // Zeile anklicken (oder Enter) öffnet den Dialog; Links zu Sendereihen sind normale Links
        const list = document.getElementById('user_list');
        list.addEventListener('click', e => {
            if (e.target.closest('a.series-link')) return;     // echter Link: Browser navigiert (auch neuer Tab)
            const tr = e.target.closest('tbody tr[data-id]');
            if (tr) openUser(tr.dataset.id);
        });
        list.addEventListener('keydown', e => {
            if (e.key === 'Enter' && e.target.matches('tbody tr[data-id]')) openUser(e.target.dataset.id);
        });
        await load();
    };
})();
