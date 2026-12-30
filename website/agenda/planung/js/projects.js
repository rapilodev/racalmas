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
        if (document.getElementById('project_list')) render();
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
            + `<div class="card-actions">`
            + (p.extend_to ? `<button type="button" class="extend-project">${esc(tr('button_extend', DTF.date(p.extend_to)))}</button>` : '')
            + (p.studios_url ? `<a class="button show-studios" href="${esc(p.studios_url)}">${esc(tr('button_show_studios'))}</a>` : '')
            + `</div></article>`;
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

    // ------------------------------------------------------------ Bearbeitungsseite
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

    // jede Seite speichert nur, was sie zeigt
    async function saveProject(p, form) {
        const res = await post('save', { ...formValues(form), ...(p.pid ? { pid: p.pid } : {}) });
        return res && (res.pid || p.pid);
    }
    async function saveStudios(p, form) {
        const wanted = checkListValue(form, 'studio');
        return sameIds(wanted, p.studios.map(s => s.id)) || !!(await post('studios', { pid: p.pid, studio_ids: wanted.join(',') }));
    }

    const listUrl = () => 'projects.cgi?' + new URLSearchParams(ids());
    const editUrl = (pid, section) => 'projects.cgi?' + new URLSearchParams({ action: 'edit', ...ids(), ...(pid ? { pid } : {}), ...(section ? { section } : {}) });

    // Unterseiten eines Projekts in der linken Leiste, wie bei den Seiten einer Sendereihe
    function showPages(pid, studios, studiosUrl) {
        const pages = [['', 'label_tab_project', 'edit', !studios], ['studios', 'tab_assignment', 'home', studios]];
        document.getElementById('record_pages').innerHTML = pid ? pages.map(([section, label, icon, current], i) =>
            `<a class="button" data-shortcut="${i + 1}" href="${esc(editUrl(pid, section))}"${current ? ' aria-current="page"' : ''}>`
            + `${spriteIconHtml(icon)} <span>${esc(tr(label))}</span></a>`).join('')
            + (studiosUrl ? `<a class="button" data-shortcut="3" href="${esc(studiosUrl)}">${spriteIconHtml('list')} <span>${esc(tr('button_show_studios'))}</span></a>` : '') : '';
    }

    function askExtend(p, done) {
        const extend = tr('button_extend', DTF.date(p.extend_to));
        showDialog({
            title: esc(tr('ask_extend_project', p.title || p.name, DTF.date(p.extend_to))),
            buttons: {
                [extend]: async () => {
                    closeDialog();
                    if (!await post('extend', { pid: p.pid })) return;
                    await done();
                    showInfo(tr('label_project_extended', DTF.date(p.extend_to)));
                },
                [tr('button_cancel')]: closeDialog,
            },
        });
    }

    // Seite projects.cgi?action=edit: ein Projekt bearbeiten (ohne pid neu anlegen), mit section=studios seine Studiozuordnung
    function showProject() {
        const pid = getUrlParameter('pid');
        const p = pid
            ? S.data.projects.find(x => idKey(x.pid) === idKey(pid))
            : S.data.can.create_project && { pid: null, name: '', title: '', subtitle: '', start_date: today(), end_date: '', email: '',
                image: '', studios: [], can_update: 1, can_assign: !!(S.data.studios.length && S.data.can.assign_project_studio) };
        if (!p) return showError(tr('error_project_not_found'));
        const studios = !!pid && getUrlParameter('section') === 'studios';
        const editable = studios ? p.can_assign : p.can_update;
        const name = pid ? p.title || p.name : tr('title_new_project');
        setCrumb({ page: studios ? `${name}: ${tr('tab_assignment')}` : name });
        setTabTitle(studios ? `${tr('tab_assignment')}: ${name}` : name);
        showPages(p.pid, studios, p.studios_url);
        document.getElementById('content').dataset.navTitle = pid ? name : '';
        markNavTitle();

        const page = showRecordPage({
            table: 'calcms_projects', readonly: !editable,
            content: studios ? `<h2>${esc(tr('tab_assignment'))}</h2>${studiosHtml(p)}` : projectFields(p, !p.can_update),
            onSubmit: async form => {
                if (!studios) {
                    if (!datesValid(form)) return;
                    const id = await saveProject(p, form);
                    if (!id) return;
                    // neues Projekt: als Nächstes die Studios zuordnen
                    if (!pid) return flashInfo(tr('label_project_created'), editUrl(id, p.can_assign ? 'studios' : ''));
                } else if (!await saveStudios(p, form)) return;
                await load();
                showProject();
                showInfo(tr('label_saved'));
            },
            actions: [
                editable && { label: tr(pid ? 'button_save' : 'button_create'), icon: 'save', run: 'submit', shortcut: 'mod+s' },
                !studios && p.extend_to && { label: tr('button_extend', DTF.date(p.extend_to)), icon: 'calendar', run: () => {
                    if (page.dirty()) return showError(tr('error_save_first'));
                    askExtend(p, async () => { await load(); showProject(); });
                } },
                !studios && p.can_delete && pid && { label: tr('button_delete_project'), icon: 'delete', danger: true, run: () => askDeleteProject(p) },
            ],
        });
        if (!studios) {
            if (!p.can_update) page.form.querySelectorAll('input, textarea, .image-field button').forEach(el => { el.disabled = true; });
            else { bindDates(page.form); bindImageField(page, imgCtx(), { target: 'project', titleField: 'title' }); }
        }
        page.markSaved();
    }

    function askDeleteProject(p) {
        if (p.current) { showError(tr('error_delete_current')); return; }
        if (p.studios.length) { showError(tr('error_project_has_studios')); return; }
        confirmDelete(tr('ask_delete_project', p.title || p.name), async () => {
            if (await post('delete', { pid: p.pid })) flashInfo(tr('label_project_deleted'), listUrl());
        });
    }

    // ------------------------------------------------------------ Init
    window.calcms.init_projects = async function() {
        await loadLocalization();     // projects.json + all.json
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
        document.getElementById('add_project')?.addEventListener('click', () => { location.href = editUrl(); });

        // Karte anklicken (oder Enter) öffnet die Bearbeitungsseite; die E-Mail-Adresse öffnet nur das Mailprogramm
        const list = document.getElementById('project_list');
        list.addEventListener('click', e => {
            if (e.target.closest('a.email, a.show-studios')) return;
            const card = e.target.closest('.panel.project[data-id]');
            if (!card) return;
            if (e.target.closest('.extend-project'))
                return askExtend(S.data.projects.find(x => idKey(x.pid) === idKey(card.dataset.id)), load);
            location.href = editUrl(card.dataset.id);
        });
        list.addEventListener('keydown', e => {
            if (e.key !== 'Enter' || !e.target.matches('.panel.project[data-id]')) return;
            e.preventDefault();
            location.href = editUrl(e.target.dataset.id);
        });
        showFlashInfo();
        await load();
    };

    window.calcms.init_project_edit = async function() {
        await loadLocalization();
        showFlashInfo();
        await load();
        if (S.data) showProject();
    };
})();
