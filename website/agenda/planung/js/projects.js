if (window.namespace_projects_js) throw "stop"; window.namespace_projects_js = true;
"use strict";

/*
 * Projekte
 * - Projekte, Studios und Rechte kommen als JSON von projects.cgi?action=list
 * - Karten und Formulare werden hier erzeugt; Dialoge, Felder und Logo-Auswahl kommen aus js/forms.js,
 *   das Aussehen aus default.css.
 * - Was ein Button darf, steht pro Projekt im JSON (can_update, can_assign, can_delete). Der Server prüft jede Aktion erneut.
 */

window.calcms ??= {};
(() => {
    const S = { data: null, query: '', showPast: false, token: 0 };
    const esc = escapeHtml;
    const ids = contextIds;
    const imgCtx = () => S.data.image;
    const today = () => formatDate(new Date());

    const store = prefStore('projects');
    const loadPref = () => store.bool(`showPast.${getProjectId()}`);
    const savePref = v => store.bool(`showPast.${getProjectId()}`, v);

    // geplant / aktiv / beendet, bezogen auf heute
    const status = p => p.start_date > today() ? 'planned' : p.end_date < today() ? 'ended' : 'active';
    const STATUS_CHIP = { planned: 'badge', active: 'badge badge-accent', ended: 'badge badge-muted' };

    // ------------------------------------------------------------ Daten
    async function load() {
        const token = ++S.token;
        const data = await getJson('projects.cgi', { action: 'list', ...ids() });
        // zu den Studios führt nur ein Projekt, das das Konto betreten darf (dieselbe Liste wie im Menü)
        const context = await Context.load().catch(() => null);
        if (token !== S.token || !data) return;
        for (const p of data.projects) {
            if (!context?.projects.some(c => idKey(c.project_id) === idKey(p.pid))) continue;
            const c = Context.resolve(context, [Context.stored(), context.default, { project_id: p.pid }]
                .filter(x => x && idKey(x.project_id) === idKey(p.pid)));
            p.studios_url = 'studios.cgi?' + new URLSearchParams({ project_id: p.pid, studio_id: c?.studio_id ?? '0' });
        }
        S.data = data;
        render();
    }

    const post = (action, params) => postAction('projects.cgi', action, params);

    // ------------------------------------------------------------ Karten
    function visibleProjects() {
        const q = S.query;
        return S.data.projects
            .filter(p => S.showPast || p.current || status(p) !== 'ended')
            .filter(p => !q || `${p.title} ${p.name} ${p.subtitle} ${p.email} ${p.studios.map(s => s.name).join(' ')}`.toLowerCase().includes(q));
    }

    function cardHtml(p) {
        const st = status(p);
        const badges = [
            `<span class="${STATUS_CHIP[st]}">${esc(tr('label_status_' + st))}</span>`,
            p.current ? `<span class="badge badge-warn">${esc(tr('label_current_project'))}</span>` : '',
            `<span class="badge" title="${esc(tr('label_name'))}">${esc(p.name)}</span>`,
        ].join('');
        const studios = p.studios.length
            ? p.studios.map(s => `<span class="badge">${esc(s.name)}</span>`).join('')
            : `<span class="badge badge-muted">${esc(tr('label_no_studios'))}</span>`;
        return `<article class="panel clickable project${p.current ? ' selected' : ''}" data-id="${p.pid}" tabindex="0">`
            + `<div class="panel-header">${esc(p.title || p.name)}</div>`
            + `<div class="panel-body">${thumbHtml(imgCtx(), S.data.can.read_image ? p.image : '', p.title || p.name)}<div class="info">`
            + (p.subtitle ? `<p class="description">${esc(p.subtitle)}</p>` : '')
            + `<div class="dates"><sprite-icon name="calendar"></sprite-icon><span>${esc(DTF.date(p.start_date))} –</span><span>${esc(DTF.date(p.end_date))}</span></div>`
            + `<div class="badges">${badges}</div>`
            + `<div class="badges studios"><sprite-icon name="home"></sprite-icon>${studios}</div>`
            + (p.email ? `<a class="email" href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : '')
            + `</div></div>`
            + (p.studios_url ? `<a class="button show-studios" href="${esc(p.studios_url)}">${esc(tr('button_show_studios'))}</a>` : '')
            + `</article>`;
    }

    function render() {
        const el = document.getElementById('project_list');
        if (!el || !S.data) return;
        const list = visibleProjects();
        const hidden = S.data.projects.length - S.data.projects.filter(p => S.showPast || p.current || status(p) !== 'ended').length;
        el.innerHTML = (list.length
            ? `<div class="panel-grid">${list.map(cardHtml).join('')}</div>`
            : `<div class="empty">${esc(tr(S.data.projects.length ? 'label_no_match' : 'label_no_projects'))}</div>`)
            + `<div class="summary">${esc(tr('label_projects_count', list.length))}${hidden ? ' · ' + esc(tr('label_projects_hidden', hidden)) : ''}</div>`;
    }

    // ------------------------------------------------------------ Dialoge
    const projectFields = (p, ro) => (S.data.can.read_image ? imageFieldHtml(imgCtx(), 'image', tr('label_image'), p.image, p.title, ro) : '')
        + formField('title', tr('label_title'), p.title, `required maxlength="100"`)
        + formField('name', tr('label_name'), p.name, `required maxlength="32"`)
        + formField('subtitle', tr('label_subtitle'), p.subtitle, `maxlength="100"`)
        + `<div class="row dates">`
        + formField('start_date', tr('label_start_date'), p.start_date, `class="date" required`)
        + formField('end_date', tr('label_end_date'), p.end_date, `class="date" required`)
        + `</div>`
        + formField('email', tr('label_email'), p.email, `type="email" maxlength="100"`);

    // Studios über den zentralen Baustein (forms.js): zugewiesene vorausgewählt; Studios mit eigenen Sendereihen
    // oder Sendungen in diesem Projekt sind gesperrt (Daten hängen daran); ohne Zuordnungsrecht nur lesbar
    function studiosHtml(p) {
        const usage = Object.fromEntries(p.studios.map(s => [idKey(s.id), s]));
        const items = (p.can_assign ? S.data.studios : p.studios).map(s => {
            const u = usage[idKey(s.id)] ?? {};
            const note = [u.series ? tr('label_series_count', u.series) : '', u.events ? tr('label_events_count', u.events) : ''].filter(Boolean).join(', ');
            const image = S.data.can.read_image && s.image ? imageUrl(imgCtx(), s.image, 'icons') : '';
            return { id: s.id, label: s.name, note, image, locked: !!(u.series || u.events), title: tr('hint_studio_locked') };
        });
        return checkListHtml(items, p.studios.map(s => s.id),
            { name: 'studio', hint: p.can_assign ? tr('hint_studios') : '', readonly: !p.can_assign, empty: tr('label_no_studios') });
    }

    function bindDates(form) {
        showDatePicker(form.querySelectorAll('input.date'));
    }

    function datesValid(form) {
        const v = formValues(form);
        if (!v.start_date || !v.end_date) { showError(tr('error_dates_missing')); return false; }
        if (v.end_date < v.start_date) { showError(tr('error_date_order')); return false; }
        return true;
    }

    async function saveAll(p, form) {
        let ok = true;
        let pid = p.pid;
        if (p.can_update) {
            const res = await post('save', { ...formValues(form, ['studio']), ...(pid ? { pid } : {}) });
            ok = !!res;
            if (res?.pid) pid = res.pid;
        }
        if (ok && p.can_assign && pid) {
            const wanted = checkListValue(form, 'studio');
            if (!sameIds(wanted, p.studios.map(s => s.id))) {
                ok = !!(await post('studios', { pid, studio_ids: wanted.join(',') }));
            }
        }
        await load();
        return ok;
    }

    function openProject(id) {
        const p = S.data.projects.find(x => idKey(x.pid) === idKey(id));
        if (!p) return;
        const ro = !p.can_update;
        const editable = p.can_update || p.can_assign;

        const buttons = {};
        if (editable) buttons[tr('button_save')] = () => ui.submit();
        if (p.can_delete) buttons[tr('button_delete')] = () => askDeleteProject(p);
        buttons[tr(editable ? 'button_cancel' : 'button_close')] = closeDialog;

        const ui = showFormDialog({
            title: esc(tr(ro ? 'title_view_project' : 'title_edit_project', p.title || p.name)), limits: 'calcms_projects',
            width: 'min(36rem, 94vw)', buttons, danger: [tr('button_delete')],
            tabs: [
                { key: 'project', label: tr('label_tab_project'), content: projectFields(p, ro) },
                { key: 'studios', label: tr('label_studios'), content: studiosHtml(p) },
            ],
        }, async form => {
            if (p.can_update && !datesValid(form)) return;
            if (await saveFromDialog(() => saveAll(p, form))) showInfo(tr('label_saved'));
        });
        // nur lesbare Felder sperren; die Studio-Liste bleibt bedienbar, wenn Zuordnen erlaubt ist
        if (ro) ui.form.querySelectorAll('.tab-body[data-tab=project] :is(input, textarea)').forEach(el => { el.disabled = true; });
        else { bindDates(ui.form); bindImageField(ui, imgCtx(), { target: 'project', titleField: 'title' }); }
    }

    function askDeleteProject(p) {
        if (p.current) { showError(tr('error_delete_current')); return; }
        if (p.studios.length) { showError(tr('error_project_has_studios')); return; }
        confirmDelete(tr('ask_delete_project', p.title || p.name), async () => {
            if (await post('delete', { pid: p.pid })) { await load(); showInfo(tr('label_project_deleted')); }
        });
    }

    function addProject() {
        if (!S.data?.can.create_project) return;
        const p = { pid: null, name: '', title: '', subtitle: '', start_date: today(), end_date: '', email: '', image: '',
                    studios: [], can_update: 1, can_assign: !!(S.data.studios.length && S.data.can.assign_project_studio) };
        const ui = showFormDialog({
            title: esc(tr('title_new_project')), width: 'min(36rem, 94vw)', limits: 'calcms_projects',
            tabs: [
                { key: 'project', label: tr('label_tab_project'), content: projectFields(p, false) },
                ...(p.can_assign ? [{ key: 'studios', label: tr('label_studios'), content: studiosHtml(p) }] : []),
            ],
            buttons: { [tr('button_create')]: () => ui.submit(), [tr('button_cancel')]: closeDialog },
        }, async form => {
            if (!datesValid(form)) return;
            if (await saveFromDialog(() => saveAll(p, form))) showInfo(tr('label_project_created'));
        });
        bindDates(ui.form);
        bindImageField(ui, imgCtx(), { target: 'project', titleField: 'title' });
    }

    // ------------------------------------------------------------ Init
    window.calcms.init_projects = async function() {
        await loadLocalization();     // projects.po + all.po
        if (typeof set_breadcrumb === 'function') set_breadcrumb(tr('title'));

        S.showPast = loadPref();
        const past = document.getElementById('show_past');
        if (past) {
            past.checked = S.showPast;
            past.addEventListener('change', () => { S.showPast = past.checked; savePref(S.showPast); render(); });
        }
        const search = document.getElementById('search');
        if (search) {
            search.onInput = q => { S.query = q.trim().toLowerCase(); render(); };
            search.onClear = () => { S.query = ''; render(); };
        }
        document.getElementById('add_project')?.addEventListener('click', addProject);

        // Karte anklicken (oder Enter) öffnet den Dialog; die E-Mail-Adresse öffnet nur das Mailprogramm
        const list = document.getElementById('project_list');
        list.addEventListener('click', e => {
            if (e.target.closest('a.email, a.show-studios')) return;
            const card = e.target.closest('.panel.project[data-id]');
            if (card) openProject(card.dataset.id);
        });
        list.addEventListener('keydown', e => {
            if (e.key !== 'Enter' || !e.target.matches('.panel.project[data-id]')) return;
            e.preventDefault();        // sonst löst dieselbe Taste den Knopf aus, den der Dialog fokussiert
            openProject(e.target.dataset.id);
        });
        await load();
    };
})();
