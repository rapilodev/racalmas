if (window.namespace_roles_js) throw "stop"; window.namespace_roles_js = true;
"use strict";

/*
 * Rollen eines Studios (nur für Admins) – Vergleich als Hauptansicht:
 *   Rollen als Spalten, von links (oben in der Rangfolge) nach rechts; Bereiche als Zeilen.
 * - Bereiche sind standardmäßig aufgeklappt und zeigen die Einzelrechte als Häkchen;
 *   das Häkchen in der Bereichszeile setzt oder entfernt alle Rechte des Bereichs.
 * - Reihenfolge per Drag & Drop der Spaltenköpfe (oder Pfeile); daraus ergibt sich der Rang:
 *   eine Rolle mit "Mitglieder verwalten" vergibt nur Rollen, die rechts von ihr stehen.
 * - Änderungen an Rechten werden markiert und gemeinsam gespeichert (oder verworfen).
 * - Klick auf den Rollennamen: Dialog für Name, "Rechte übernehmen von", Löschen.
 * - Daten von roles.cgi?json=1&action=list; der Server prüft jede Änderung erneut.
 */

window.calcms ??= {};
(() => {
    const S = {
        data: null, query: '', onlyDiff: false, token: 0,
        pending: new Map(),          // Rollen-ID -> Set der Rechte (nur geänderte Rollen)
        collapsed: new Set(),        // zugeklappte Bereiche (Standard: alle offen)
        last: null,                  // zuletzt geklickte Zelle { role, perm } für Umschalt-Klick
        drag: null,                  // Rollen-ID, die gerade gezogen wird
    };
    const esc = escapeHtml;
    const ids = () => ({ project_id: getProjectId(), studio_id: getStudioId() });

    const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(`roles.${k}`); localStorage.setItem(`roles.${k}`, v); } catch { return null; } };

    // Texte der Rechte lauten "Text (Hinweis)": Hinweis klein darunter
    const splitLabel = s => { const m = /^(.*?)\s*\((.*)\)\s*$/.exec(s || ''); return m ? [m[1], m[2]] : [s, '']; };
    const roleById = id => S.data.roles.find(r => idKey(r.id) === idKey(id));
    const groupByKey = key => S.data.groups.find(g => g.key === key);
    const allPerms = () => S.data.groups.flatMap(g => g.permissions);
    const permByKey = key => allPerms().find(p => p.key === key);

    // ------------------------------------------------------------ Zustand je Rolle
    const saved = r => new Set(r.permissions);
    const current = r => S.pending.get(idKey(r.id)) ?? saved(r);
    const has = (r, key) => current(r).has(key);
    const dirty = r => S.pending.has(idKey(r.id));

    function setPerm(r, key, on) {
        const set = new Set(current(r));
        if (on) set.add(key); else set.delete(key);
        // zurück auf den gespeicherten Stand = keine Änderung
        if (sameIds(set, saved(r))) S.pending.delete(idKey(r.id)); else S.pending.set(idKey(r.id), set);
    }

    // ------------------------------------------------------------ Daten
    async function load(keepPending = false) {
        const token = ++S.token;
        const keep = keepPending ? new Map(S.pending) : new Map();
        const data = await getJson('roles.cgi', { json: 1, action: 'list', ...ids() });
        if (token !== S.token || !data) return;
        S.data = data;
        S.pending.clear();
        keep.forEach((set, k) => { if (roleById(k)) S.pending.set(k, set); });
        render();
    }

    const post = (action, params) => postJson('roles.cgi', { json: 1, action, ...ids(), ...params });

    // ------------------------------------------------------------ Matrix
    function visibleRows(g, roles) {
        const q = S.query;
        return g.permissions.filter(p => {
            if (q && !`${p.label} ${p.key} ${g.label}`.toLowerCase().includes(q)) return false;
            if (S.onlyDiff && roles.length > 1) {
                const first = has(roles[0], p.key);
                if (roles.every(r => has(r, p.key) === first)) return false;
            }
            return true;
        });
    }

    function headHtml(roles) {
        return `<tr><th class="corner">${barHtml()}</th>`
            + roles.map((r, i) => `<th class="role-col${dirty(r) ? ' dirty' : ''}" data-role="${r.id}" draggable="true" title="${esc(tr('hint_drag_role'))}">`
                + `<button type="button" class="role-name" data-role="${r.id}" title="${esc(r.role)}">${esc(r.role)}</button>`
                + `<small>${esc(tr('label_users_count', r.users))}</small>`
                + `<span class="move">`
                + `<button type="button" class="move-left" data-role="${r.id}" title="${esc(tr('button_move_up'))}"${i === 0 ? ' disabled' : ''}>◀</button>`
                + `<button type="button" class="move-right" data-role="${r.id}" title="${esc(tr('button_move_down'))}"${i === roles.length - 1 ? ' disabled' : ''}>▶</button>`
                + `</span></th>`).join('') + `</tr>`;
    }

    function groupHtml(g, roles, rows) {
        const open = !S.collapsed.has(g.key) || !!S.query;
        const head = `<tr class="group${open ? '' : ' collapsed'}" data-group="${g.key}">`
            + `<th><button type="button" class="group-toggle" aria-expanded="${open}" title="${esc(tr('hint_expand'))}">${open ? '▾' : '▸'} ${esc(g.label)}</button>`
            + (g.hint ? `<small>${esc(g.hint)}</small>` : '') + `</th>`
            + roles.map(r => `<td class="group-cell" data-role="${r.id}">`
                + `<input type="checkbox" class="group-check" data-role="${r.id}" data-group="${g.key}"><small class="count"></small>`
                + `</td>`).join('')
            + `</tr>`;
        if (!open) return head;
        return head + rows.map(p => {
            const [label, note] = splitLabel(p.label);
            return `<tr class="perm" data-perm="${p.key}">`
                + `<td class="perm-label" title="${esc(p.key)}">${esc(label)}${note ? `<small>${esc(note)}</small>` : ''}</td>`
                + roles.map(r => {
                    const changed = saved(r).has(p.key) !== current(r).has(p.key);
                    return `<td class="cell${changed ? ' changed' : ''}">`
                        + `<input type="checkbox" class="perm-check" data-role="${r.id}" data-perm="${p.key}"${has(r, p.key) ? ' checked' : ''}></td>`;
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

    function render() {
        const el = document.getElementById('role_list');
        if (!el || !S.data) return;
        const roles = S.data.roles;
        if (!roles.length) {
            el.innerHTML = `<div class="empty">${esc(tr('label_no_roles'))}</div>`
                + (S.data.can.defaults ? `<p><button type="button" class="create-defaults">${esc(tr('button_create_defaults'))}</button></p>`
                    + `<div class="hint">${esc(tr('hint_create_defaults'))}</div>` : '');
            return;
        }
        const body = S.data.groups.map(g => {
            const rows = visibleRows(g, roles);
            return rows.length ? groupHtml(g, roles, rows) : '';
        }).join('');
        el.innerHTML = `<div class="hint matrix-hint">${esc(tr('hint_matrix'))}</div>`
            + (body ? `<table class="matrix"><thead>${headHtml(roles)}</thead><tbody>${body}</tbody></table>`
                    : `<div class="empty">${esc(tr(S.onlyDiff && !S.query ? 'label_no_diff' : 'label_no_match'))}</div>`)
            + `<div class="summary">${esc(tr('label_roles_count', roles.length))}</div>`;
        refreshGroups();
    }

    // Gruppen-Zeile: Häkchen (alle/teilweise/keine) und Zähler
    function refreshGroups() {
        document.querySelectorAll('#role_list .group-check').forEach(box => {
            const r = roleById(box.dataset.role), g = groupByKey(box.dataset.group);
            const n = g.permissions.filter(p => has(r, p.key)).length;
            box.checked = n === g.permissions.length;
            box.indeterminate = n > 0 && n < g.permissions.length;
            box.nextElementSibling.textContent = `${n}/${g.permissions.length}`;
        });
    }

    // nach einer Änderung neu zeichnen, Scroll-Position behalten
    function refresh() {
        const box = document.querySelector('#content .container.scrollable');
        const top = box?.scrollTop ?? 0, left = box?.scrollLeft ?? 0;
        render();
        if (box) { box.scrollTop = top; box.scrollLeft = left; }
    }

    // ------------------------------------------------------------ Speichern
    async function saveAll() {
        const changed = [...S.pending.keys()].map(roleById).filter(Boolean);
        let ok = 0;
        for (const r of changed) {
            const res = await post('save', { id: r.id, role: r.role, permissions: idList(current(r)).join(',') });
            if (!res) break;          // Fehler wird angezeigt; bereits gespeicherte Rollen bleiben gespeichert
            ok++;
        }
        await load();
        if (ok) showInfo(ok === 1 ? tr('label_saved_role') : tr('label_saved_roles', ok));
    }

    function discardAll() {
        commitAction(tr('ask_discard'), () => { closeDialog(); S.pending.clear(); render(); });
    }

    // ------------------------------------------------------------ Reihenfolge (= Rang)
    async function saveOrder(order) {
        if (await post('order', { ids: order.map(r => r.id).join(',') })) await load(true);
    }

    function move(id, delta) {
        const order = [...S.data.roles];
        const i = order.findIndex(r => idKey(r.id) === idKey(id)), j = i + delta;
        if (i < 0 || j < 0 || j >= order.length) return;
        [order[i], order[j]] = [order[j], order[i]];
        saveOrder(order);
    }

    function dropOn(targetId) {
        if (!S.drag || idKey(S.drag) === idKey(targetId)) return;
        const order = S.data.roles.filter(r => idKey(r.id) !== idKey(S.drag));
        const at = order.findIndex(r => idKey(r.id) === idKey(targetId));
        const from = S.data.roles.findIndex(r => idKey(r.id) === idKey(S.drag));
        const to = S.data.roles.findIndex(r => idKey(r.id) === idKey(targetId));
        order.splice(from < to ? at + 1 : at, 0, roleById(S.drag));
        saveOrder(order);
    }

    // ------------------------------------------------------------ Dialog: Name, übernehmen, löschen
    function roleFields(r) {
        const others = S.data.roles.filter(x => idKey(x.id) !== idKey(r.id));
        const copy = others.length
            ? `<div><label for="f_copy">${esc(tr('label_copy_from'))}</label><select id="f_copy" name="copy">`
              + `<option value=""></option>${others.map(x => `<option value="${x.id}">${esc(x.role)}</option>`).join('')}</select></div>` : '';
        return formField('role', tr('label_role'), r.role, `required maxlength="40"`)
            + (r.id ? '' : `<div class="hint">${esc(tr('hint_new_role_position'))}</div>`)
            + copy;
    }

    // Rechte einer Vorlage übernehmen (nur vormerken)
    function copyPermissions(r, src) {
        const want = new Set(src.permissions);
        for (const p of allPerms()) setPerm(r, p.key, want.has(p.key));
    }

    function openRole(id) {
        const r = roleById(id);
        if (!r) return;
        const ui = showFormDialog({
            title: esc(tr('title_edit_role', r.role)),
            width: 'min(32rem, 94vw)', danger: [tr('button_delete')],
            buttons: {
                [tr('button_save')]: () => ui.submit(),
                [tr('button_delete')]: () => confirmDelete(r),
                [tr('button_cancel')]: closeDialog,
            },
            content: roleFields(r),
        }, async form => {
            const v = formValues(form);
            const src = v.copy ? roleById(v.copy) : null;
            closeDialog();
            // Name sofort speichern (mit den gespeicherten Rechten, nicht den vorgemerkten)
            if (v.role !== r.role) {
                if (!await post('save', { id: r.id, role: v.role, permissions: idList(saved(r)).join(',') })) return;
                await load(true);
                if (!src) showInfo(tr('label_saved'));
            }
            // übernommene Rechte nur vormerken: in der Tabelle markiert, gespeichert wird mit "Änderungen speichern"
            if (src) { copyPermissions(roleById(r.id), src); showInfo(tr('label_copied', src.role)); }
            render();
        });
    }

    function confirmDelete(r) {
        if (r.users) { showError(tr('error_role_in_use', r.role, r.users)); return; }
        commitAction(tr('ask_delete_role', r.role), async () => {
            closeDialog();
            if (await post('delete', { id: r.id })) { await load(true); showInfo(tr('label_role_deleted')); }
        });
    }

    function addRole() {
        if (!S.data?.can.create) return;
        const r = { id: null, role: '', permissions: [] };
        const ui = showFormDialog({
            title: esc(tr('title_new_role')), width: 'min(32rem, 94vw)',
            content: roleFields(r),
            buttons: { [tr('button_create')]: () => ui.submit(), [tr('button_cancel')]: closeDialog },
        }, async form => {
            const v = formValues(form);
            const src = v.copy ? roleById(v.copy) : null;
            closeDialog();
            const res = await post('save', { role: v.role, permissions: src ? src.permissions.join(',') : '' });
            if (!res) return;
            await load(true);
            showInfo(tr('label_role_created'));
        });
    }

    async function createDefaults() {
        if (await post('defaults', {})) { await load(); showInfo(tr('label_defaults_created')); }
    }

    // ------------------------------------------------------------ Bedienung der Matrix
    function onCellClick(e) {
        const box = e.target.closest('input.perm-check');
        if (!box) return false;
        const r = roleById(box.dataset.role);
        const on = box.checked;
        const cur = { role: idKey(r.id), perm: box.dataset.perm };
        // Umschalt-Klick: alle sichtbaren Zellen dieser Spalte zwischen letzter und aktueller Zelle
        if (e.shiftKey && S.last && S.last.role === cur.role && S.last.perm !== cur.perm) {
            const col = [...document.querySelectorAll(`#role_list input.perm-check[data-role="${r.id}"]`)];
            const a = col.findIndex(b => b.dataset.perm === S.last.perm), b = col.indexOf(box);
            if (a >= 0) col.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x => setPerm(r, x.dataset.perm, on));
        } else {
            setPerm(r, box.dataset.perm, on);
        }
        S.last = cur;
        refresh();
        return true;
    }

    function onChange(e) {
        const t = e.target;
        const r = t.dataset.role ? roleById(t.dataset.role) : null;
        const g = t.dataset.group ? groupByKey(t.dataset.group) : null;
        if (!r || !g) return;
        if (t.matches('input.group-check')) for (const p of g.permissions) setPerm(r, p.key, t.checked);
        else return;
        refresh();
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
            if (e.target.closest('button.create-defaults')) { createDefaults(); return; }
            const left = e.target.closest('button.move-left'), right = e.target.closest('button.move-right');
            if (left || right) { move((left || right).dataset.role, left ? -1 : 1); return; }
            const name = e.target.closest('button.role-name');
            if (name) { openRole(name.dataset.role); return; }
            const gt = e.target.closest('button.group-toggle');
            if (gt) {
                const key = gt.closest('tr').dataset.group;
                if (S.collapsed.has(key)) S.collapsed.delete(key); else S.collapsed.add(key);
                store('collapsed', JSON.stringify([...S.collapsed]));
                refresh();
                return;
            }
            if (e.target.closest('button.save-all')) { saveAll(); return; }
            if (e.target.closest('button.discard-all')) discardAll();
        });
        list.addEventListener('change', onChange);

        // Spaltenköpfe ziehen = Reihenfolge ändern
        list.addEventListener('dragstart', e => {
            const th = e.target.closest('th.role-col');
            if (!th) return;
            S.drag = th.dataset.role;
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', th.dataset.role);
        });
        list.addEventListener('dragover', e => { if (S.drag && e.target.closest('th.role-col')) e.preventDefault(); });
        list.addEventListener('drop', e => {
            const th = e.target.closest('th.role-col');
            if (!th || !S.drag) return;
            e.preventDefault();
            dropOn(th.dataset.role);
            S.drag = null;
        });
        list.addEventListener('dragend', () => { S.drag = null; });

        // ungespeicherte Änderungen nicht stillschweigend verlieren
        if (!window.calcms._rolesLeave) {
            window.calcms._rolesLeave = true;
            window.addEventListener('beforeunload', e => { if (S.pending.size) { e.preventDefault(); e.returnValue = ''; } });
        }
        await load();
    };
})();
