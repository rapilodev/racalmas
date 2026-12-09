if (window.namespace_roles_js) throw "stop"; window.namespace_roles_js = true;
"use strict";

/*
 * Rollen eines Studios – Hauptansicht ist der direkte Vergleich:
 *   Rechte als Zeilen (inhaltlich gruppiert), Rollen als Spalten, Häkchen direkt setzbar.
 * - Gruppen-Häkchen je Rolle (an / aus / teilweise), Umschalt-Klick setzt einen Bereich in einer Spalte,
 *   Gruppen lassen sich zuklappen, "Nur Unterschiede zeigen" blendet gleiche Zeilen aus.
 * - Änderungen werden markiert und gemeinsam gespeichert (oder verworfen).
 * - Klick auf den Rollennamen: Dialog für Name, Rang, Admin, "Rechte übernehmen von", Löschen.
 * - Daten von roles.cgi?json=1&action=list; der Server prüft jede Änderung erneut (Rang, eigene Rechte, Admin).
 */

window.calcms ??= {};
(() => {
    const S = {
        data: null, query: '', onlyDiff: false, token: 0,
        pending: new Map(),          // Rollen-ID -> Set der Rechte (nur geänderte Rollen)
        collapsed: new Set(),        // zugeklappte Gruppen
        last: null,                  // zuletzt geklickte Zelle { role, perm } für Umschalt-Klick
    };
    const esc = escapeHtml;
    const ids = () => ({ project_id: getProjectId(), studio_id: getStudioId() });

    const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(`roles.${k}`); localStorage.setItem(`roles.${k}`, v); } catch { return null; } };

    // Texte der Rechte lauten "Text (Hinweis)": Hinweis klein darunter
    const splitLabel = s => { const m = /^(.*?)\s*\((.*)\)\s*$/.exec(s || ''); return m ? [m[1], m[2]] : [s, '']; };
    const roleById = id => S.data.roles.find(r => idKey(r.id) === idKey(id));
    const permByKey = key => S.data.groups.flatMap(g => g.permissions).find(p => p.key === key);

    // ------------------------------------------------------------ Zustand je Rolle
    const saved = r => new Set(r.permissions);
    const current = r => S.pending.get(idKey(r.id)) ?? saved(r);
    // Studio-Admins haben alle Rechte außer denen, die nur globale Admins haben
    const effective = (r, p) => (r.admin && !p.global_only) || current(r).has(p.key);
    const editable = (r, p) => !!(r.can_update && !r.admin && p.grantable);
    const dirty = r => S.pending.has(idKey(r.id));

    function setPerm(r, key, on) {
        const set = new Set(current(r));
        if (on) set.add(key); else set.delete(key);
        // zurück auf den gespeicherten Stand = keine Änderung
        if (sameIds(set, saved(r))) S.pending.delete(idKey(r.id)); else S.pending.set(idKey(r.id), set);
    }

    // ------------------------------------------------------------ Daten
    async function load() {
        const token = ++S.token;
        const data = await getJson('roles.cgi', { json: 1, action: 'list', ...ids() });
        if (token !== S.token || !data) return;
        S.data = data;
        S.pending.clear();
        render();
    }

    const post = (action, params) => postJson('roles.cgi', { json: 1, action, ...ids(), ...params });

    // ------------------------------------------------------------ Matrix
    function visibleRows(g, roles) {
        const q = S.query;
        return g.permissions.filter(p => {
            if (q && !`${p.label} ${p.key} ${g.label}`.toLowerCase().includes(q)) return false;
            if (S.onlyDiff && roles.length > 1) {
                const first = effective(roles[0], p);
                if (roles.every(r => effective(r, p) === first)) return false;
            }
            return true;
        });
    }

    function headHtml(roles) {
        return `<tr><th class="corner">${barHtml()}</th>`
            + roles.map(r => `<th class="role-col${dirty(r) ? ' dirty' : ''}" data-role="${r.id}">`
                + `<button type="button" class="role-name" data-role="${r.id}" title="${esc(r.role)}">${esc(r.role)}</button>`
                + `<small>${esc(tr('label_level'))} ${r.level} · ${esc(tr('label_users_count', r.users))}</small>`
                + `</th>`).join('') + `</tr>`;
    }

    function groupHtml(g, roles, rows) {
        const open = !S.collapsed.has(g.key);
        const head = `<tr class="group${open ? '' : ' collapsed'}" data-group="${g.key}">`
            + `<th><button type="button" class="group-toggle" aria-expanded="${open}">${open ? '▾' : '▸'} ${esc(g.label)}</button>`
            + (g.hint ? `<small>${esc(g.hint)}</small>` : '') + `</th>`
            + roles.map(r => `<td class="group-cell" data-role="${r.id}"><input type="checkbox" class="group-check" data-role="${r.id}" data-group="${g.key}"><small class="count"></small></td>`).join('')
            + `</tr>`;
        if (!open) return head;
        return head + rows.map(p => {
            const [label, note] = splitLabel(p.label);
            const title = p.global_only ? tr('hint_global_only') : '';
            return `<tr class="perm${p.global_only ? ' global-only' : ''}" data-perm="${p.key}">`
                + `<td class="perm-label" title="${esc(title || p.key)}">${esc(label)}${note ? `<small>${esc(note)}</small>` : ''}</td>`
                + roles.map(r => {
                    const on = effective(r, p), ed = editable(r, p);
                    const changed = saved(r).has(p.key) !== current(r).has(p.key);
                    const why = !r.can_update ? '' : !p.grantable ? tr(p.global_only ? 'hint_global_only' : 'hint_not_grantable') : '';
                    return `<td class="cell${changed ? ' changed' : ''}"${why ? ` title="${esc(why)}"` : ''}>`
                        + `<input type="checkbox" class="perm-check" data-role="${r.id}" data-perm="${p.key}"${on ? ' checked' : ''}${ed ? '' : ' disabled'}></td>`;
                }).join('') + `</tr>`;
        }).join('');
    }

    function barHtml() {
        const n = S.pending.size;
        return `<div class="matrix-bar${n ? ' dirty' : ''}">`
            + `<span class="state">${esc(n ? (n === 1 ? tr('label_changed_role') : tr('label_changed_roles', n)) : tr('label_no_changes'))}</span>`
            + (n ? `<button type="button" class="save-all">${esc(tr('button_save_changes'))}</button>`
                 + `<button type="button" class="discard-all">${esc(tr('button_discard'))}</button>` : '')
            + `</div>`;
    }

    // Studio-Admins haben immer alle Rechte: keine Spalte (nichts wählbar), nur ein Hinweis mit Link zum Dialog
    const matrixRoles = () => S.data.roles.filter(r => !r.admin);
    function adminsHtml() {
        const admins = S.data.roles.filter(r => r.admin);
        return admins.length
            ? `<div class="hint admin-roles">${esc(tr('hint_admin_roles'))} `
              + admins.map(r => `<button type="button" class="chip chip-warn role-name" data-role="${r.id}">${esc(r.role)}</button>`).join(' ')
              + `</div>` : '';
    }

    function render() {
        const el = document.getElementById('role_list');
        if (!el || !S.data) return;
        const roles = matrixRoles();
        if (!roles.length) {
            el.innerHTML = adminsHtml() + `<div class="empty">${esc(tr('label_no_roles'))}</div>`;
            return;
        }
        const body = S.data.groups.map(g => {
            const rows = visibleRows(g, roles);
            // Gruppe zeigen, wenn Zeilen passen (zugeklappt: wenn sie ohne Zuklappen Zeilen hätte)
            return rows.length ? groupHtml(g, roles, rows) : '';
        }).join('');
        el.innerHTML = `<div class="hint matrix-hint">${esc(tr('hint_matrix'))}</div>` + adminsHtml()
            + (body ? `<table class="matrix"><thead>${headHtml(roles)}</thead><tbody>${body}</tbody></table>`
                    : `<div class="empty">${esc(tr(S.onlyDiff && !S.query ? 'label_no_diff' : 'label_no_match'))}</div>`)
            + `<div class="summary">${esc(tr('label_roles_count', S.data.roles.length))}</div>`;
        refreshGroups();
    }

    // Gruppen-Häkchen (an / aus / teilweise) und Zähler je Rolle; bezieht alle Rechte der Gruppe ein
    function refreshGroups() {
        document.querySelectorAll('#role_list .group-check').forEach(box => {
            const r = roleById(box.dataset.role);
            const g = S.data.groups.find(x => x.key === box.dataset.group);
            const n = g.permissions.filter(p => effective(r, p)).length;
            box.checked = n === g.permissions.length;
            box.indeterminate = n > 0 && n < g.permissions.length;
            box.disabled = !g.permissions.some(p => editable(r, p));
            box.nextElementSibling.textContent = `${n}/${g.permissions.length}`;
        });
    }

    // nach einer Änderung: Zellen-Markierung, Spaltenkopf, Leiste und Gruppen aktualisieren (ohne neu aufzubauen)
    function refresh(r) {
        document.querySelectorAll(`#role_list input.perm-check[data-role="${r.id}"]`).forEach(box => {
            const p = permByKey(box.dataset.perm);
            box.checked = effective(r, p);
            box.closest('td').classList.toggle('changed', saved(r).has(p.key) !== current(r).has(p.key));
        });
        document.querySelector(`#role_list th.role-col[data-role="${r.id}"]`)?.classList.toggle('dirty', dirty(r));
        document.querySelector('#role_list .matrix-bar').outerHTML = barHtml();
        refreshGroups();
        if (S.onlyDiff) render();
    }

    // ------------------------------------------------------------ Speichern
    async function saveAll() {
        const changed = [...S.pending.keys()].map(roleById).filter(Boolean);
        let ok = 0;
        for (const r of changed) {
            const res = await post('save', {
                id: r.id, role: r.role, level: r.level,
                ...(S.data.can.admin ? { admin: r.admin } : {}),
                permissions: idList(current(r)).join(','),
            });
            if (!res) break;          // Fehler wird angezeigt; bereits gespeicherte Rollen bleiben gespeichert
            ok++;
        }
        await load();
        if (ok) showInfo(ok === 1 ? tr('label_saved_role') : tr('label_saved_roles', ok));
    }

    function discardAll() {
        commitAction(tr('ask_discard'), () => { closeDialog(); S.pending.clear(); render(); });
    }

    // ------------------------------------------------------------ Dialog: Name, Rang, Admin, übernehmen, löschen
    function roleFields(r, ro) {
        const maxLevel = S.data.can.admin ? 99 : Math.max(0, S.data.can.my_level - 1);
        // Vorlagen: nur Rollen ohne Admin-Kennzeichen (Admins haben ohnehin alle Rechte)
        const others = S.data.roles.filter(x => idKey(x.id) !== idKey(r.id) && !x.admin);
        const copy = !ro && others.length
            ? `<div><label for="f_copy">${esc(tr('label_copy_from'))}</label><select id="f_copy" name="copy">`
              + `<option value=""></option>${others.map(x => `<option value="${x.id}">${esc(x.role)}</option>`).join('')}</select></div>` : '';
        return `<div class="row role-head">`
            + formField('role', tr('label_role'), r.role, `required maxlength="40"`)
            + formField('level', tr('label_level'), r.level, `type="number" min="0" max="${maxLevel}" required`)
            + `</div>`
            + (S.data.can.admin || r.admin ? formCheck('admin', tr('label_admin_flag'), r.admin, S.data.can.admin && !ro ? '' : ' disabled') : '')
            + `<div class="hint hint-warn admin-hint"${r.admin ? '' : ' hidden'}>${esc(tr('hint_admin'))}</div>`
            + copy;
    }

    function bindAdminHint(form) {
        const admin = form.elements.admin;
        admin?.addEventListener('change', () => { form.querySelector('.admin-hint').hidden = !admin.checked; });
    }

    // Rechte einer Vorlage übernehmen (nur änderbare; gesperrte behalten ihren Wert)
    function copyPermissions(r, src) {
        const want = new Set(src.permissions);
        for (const p of S.data.groups.flatMap(g => g.permissions)) if (editable(r, p)) setPerm(r, p.key, want.has(p.key));
    }

    function openRole(id) {
        const r = roleById(id);
        if (!r) return;
        const ro = !r.can_update;
        const buttons = {};
        if (!ro) buttons[tr('button_save')] = () => ui.submit();
        if (!ro) buttons[tr('button_delete')] = () => confirmDelete(r);
        buttons[tr(ro ? 'button_close' : 'button_cancel')] = closeDialog;
        const ui = showFormDialog({
            title: esc(tr(ro ? 'title_view_role' : 'title_edit_role', r.role)),
            width: 'min(32rem, 94vw)', buttons, danger: [tr('button_delete')],
            content: roleFields(r, ro),
        }, async form => {
            const v = formValues(form);
            const src = v.copy ? roleById(v.copy) : null;
            const admin = S.data.can.admin ? (form.elements.admin?.checked ? 1 : 0) : r.admin;
            closeDialog();
            // Name, Rang, Admin sofort speichern (mit den gespeicherten Rechten, nicht den vorgemerkten)
            if (v.role !== r.role || +v.level !== +r.level || +admin !== +r.admin) {
                const keep = new Map(S.pending);
                const res = await post('save', {
                    id: r.id, role: v.role, level: v.level,
                    ...(S.data.can.admin ? { admin } : {}),
                    permissions: idList(saved(r)).join(','),
                });
                if (!res) return;
                await load();
                keep.forEach((set, k) => { if (roleById(k)) S.pending.set(k, set); });
                if (!src) showInfo(tr('label_saved'));
            }
            // übernommene Rechte nur vormerken: in der Tabelle markiert, gespeichert wird mit "Änderungen speichern"
            if (src) { copyPermissions(roleById(r.id), src); showInfo(tr('label_copied', src.role)); }
            render();
        });
        if (ro) ui.form.querySelectorAll('input, select').forEach(el => { el.disabled = true; });
        else bindAdminHint(ui.form);
    }

    function confirmDelete(r) {
        if (r.users) { showError(tr('error_role_in_use', r.role, r.users)); return; }
        commitAction(tr('ask_delete_role', r.role), async () => {
            closeDialog();
            if (await post('delete', { id: r.id })) { await load(); showInfo(tr('label_role_deleted')); }
        });
    }

    function addRole() {
        if (!S.data?.can.create) return;
        const r = { id: null, role: '', level: 0, admin: 0, permissions: [] };
        const ui = showFormDialog({
            title: esc(tr('title_new_role')), width: 'min(32rem, 94vw)',
            content: roleFields(r, false),
            buttons: { [tr('button_create')]: () => ui.submit(), [tr('button_cancel')]: closeDialog },
        }, async form => {
            const v = formValues(form);
            const src = v.copy ? roleById(v.copy) : null;
            closeDialog();
            const res = await post('save', {
                role: v.role, level: v.level,
                ...(S.data.can.admin ? { admin: form.elements.admin?.checked ? 1 : 0 } : {}),
                // neue Rolle: Rechte der Vorlage, soweit der Anwender sie vergeben darf
                permissions: src ? src.permissions.filter(k => permByKey(k)?.grantable).join(',') : '',
            });
            if (!res) return;
            const keep = new Map(S.pending);
            await load();
            keep.forEach((v, k) => { if (roleById(k)) S.pending.set(k, v); });
            render();
            showInfo(tr('label_role_created'));
        });
        bindAdminHint(ui.form);
    }

    // ------------------------------------------------------------ Bedienung der Matrix
    function onCellClick(e) {
        const box = e.target.closest('input.perm-check');
        if (!box) return false;
        const r = roleById(box.dataset.role);
        const on = box.checked;
        const cur = { role: idKey(r.id), perm: box.dataset.perm };
        // Umschalt-Klick: alle sichtbaren, änderbaren Zellen dieser Spalte zwischen letzter und aktueller Zelle
        if (e.shiftKey && S.last && S.last.role === cur.role && S.last.perm !== cur.perm) {
            const col = [...document.querySelectorAll(`#role_list input.perm-check[data-role="${r.id}"]:not(:disabled)`)];
            const a = col.findIndex(b => b.dataset.perm === S.last.perm), b = col.indexOf(box);
            if (a >= 0) col.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x => setPerm(r, x.dataset.perm, on));
        } else {
            setPerm(r, box.dataset.perm, on);
        }
        S.last = cur;
        refresh(r);
        return true;
    }

    function onGroupCheck(box) {
        const r = roleById(box.dataset.role);
        const g = S.data.groups.find(x => x.key === box.dataset.group);
        for (const p of g.permissions) if (editable(r, p)) setPerm(r, p.key, box.checked);
        refresh(r);
    }

    // ------------------------------------------------------------ Init
    window.calcms.init_roles = async function() {
        await loadLocalization();     // roles.po + all.po
        if (typeof set_breadcrumb === 'function') set_breadcrumb(tr('title'));

        S.onlyDiff = store('onlyDiff') === '1';
        try { S.collapsed = new Set(JSON.parse(store('collapsed') || '[]')); } catch { S.collapsed = new Set(); }
        const diff = document.getElementById('only_diff');
        if (diff) {
            diff.checked = S.onlyDiff;
            diff.addEventListener('change', () => { S.onlyDiff = diff.checked; store('onlyDiff', S.onlyDiff ? '1' : '0'); render(); });
        }
        const search = document.getElementById('search');
        if (search) {
            search.onInput = q => { S.query = q.trim().toLowerCase(); render(); };
            search.onClear = () => { S.query = ''; render(); };
        }
        document.getElementById('add_role')?.addEventListener('click', addRole);

        const list = document.getElementById('role_list');
        list.addEventListener('click', e => {
            if (onCellClick(e)) return;
            const name = e.target.closest('button.role-name');
            if (name) { openRole(name.dataset.role); return; }
            const gt = e.target.closest('button.group-toggle');
            if (gt) {
                const key = gt.closest('tr').dataset.group;
                if (S.collapsed.has(key)) S.collapsed.delete(key); else S.collapsed.add(key);
                store('collapsed', JSON.stringify([...S.collapsed]));
                render();
                return;
            }
            if (e.target.closest('button.save-all')) { saveAll(); return; }
            if (e.target.closest('button.discard-all')) discardAll();
        });
        list.addEventListener('change', e => { if (e.target.matches('input.group-check')) onGroupCheck(e.target); });

        // ungespeicherte Änderungen nicht stillschweigend verlieren
        if (!window.calcms._rolesLeave) {
            window.calcms._rolesLeave = true;
            window.addEventListener('beforeunload', e => { if (S.pending.size) { e.preventDefault(); e.returnValue = ''; } });
        }
        await load();
    };
})();
