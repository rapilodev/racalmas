if (window.namespace_studios_js) throw "stop"; window.namespace_studios_js = true;
"use strict";

/*
 * Studios
 * - Studios und Rechte kommen als JSON von studios.cgi?action=list
 * - Karten und Formulare werden hier erzeugt; Dialoge, Felder und Logo-Auswahl kommen aus js/forms.js,
 *   das Aussehen aus default.css.
 * - „In dieses Studio wechseln“ auf der Karte wechselt den Studio-Kontext (js/context.js), die Seite bleibt.
 * - Was ein Button darf, steht pro Studio im JSON (can_update, can_delete, can_fields). Der Server prüft jede Aktion erneut.
 */

window.calcms ??= {};
(() => {
    const S = { data: null, query: '', token: 0 };
    const esc = escapeHtml;
    const ids = contextIds;
    // Kontext für show-image.cgi ("alle Studios" ist dort nicht erlaubt)
    const imgCtx = s => ({ project_id: getProjectId(), studio_id: s.image_studio_id ?? getStudioId() });

    // ------------------------------------------------------------ Daten
    async function load() {
        const token = ++S.token;
        const data = await getJson('studios.cgi', { action: 'list', ...ids() });
        // wechseln kann man nur in Studios, die das Konto betreten darf (dieselbe Liste wie im Menue)
        const context = await Context.load().catch(() => null);
        if (token !== S.token || !data) return;
        for (const s of data.studios)
            s.can_enter = !s.current && !!context && Context.isValid(context, { project_id: data.project_id, studio_id: s.id });
        S.data = data;
        if (document.getElementById('studio_list')) render();
    }

    const send = (action, params) => postJson('studios.cgi', { action, ...ids(), ...params });
    const listUrl = () => 'studios.cgi?' + new URLSearchParams(ids());
    const editUrl = sid => 'studios.cgi?' + new URLSearchParams({ action: 'edit', ...ids(), ...(sid ? { sid } : {}) });

    // ------------------------------------------------------------ Karten
    function visibleStudios() {
        const q = S.query;
        return S.data.studios.filter(s => !q
            || `${s.name} ${s.description} ${s.location} ${s.stream}`.toLowerCase().includes(q));
    }

    // Karte = zentrales .panel mit .panel-header; Chips und .thumb aus default.css
    function cardHtml(s) {
        const badges = [
            s.location ? `<span class="badge" title="${esc(tr('label_location'))}">${esc(s.location)}</span>` : '',
            s.current ? `<span class="badge badge-accent">${esc(tr('label_current_studio'))}</span>` : '',
            s.other_projects ? `<span class="badge badge-warn">${esc(tr('label_other_projects', s.other_projects))}</span>` : '',
        ].join('');
        const stream = s.stream
            ? `<a class="stream" href="${esc(s.stream)}" target="_blank" rel="noopener" title="${esc(tr('label_stream'))}">`
              + `<sprite-icon name="antenna"></sprite-icon><span>${esc(s.stream.replace(/^https?:\/\//, ''))}</span></a>` : '';
        return `<article class="panel clickable studio${s.current ? ' selected' : ''}" data-id="${s.id}" tabindex="0">`
            + `<div class="panel-header">${esc(s.name)}</div>`
            + `<div class="panel-body">${thumbHtml(imgCtx(s), S.data.can.read_image ? s.image : '', s.name)}<div class="info">`
            + (s.description ? `<p class="description">${esc(s.description)}</p>` : `<p class="description muted">${esc(tr('label_no_description'))}</p>`)
            + `<div class="badges">${badges}</div>${stream}`
            + `</div></div>`
            + (s.can_enter ? `<button type="button" class="enter-studio">${esc(tr('button_enter_studio'))}</button>` : '')
            + `</article>`;
    }

    function render() {
        const el = document.getElementById('studio_list');
        if (!el || !S.data) return;
        const list = visibleStudios();
        el.innerHTML = (list.length
            ? `<div class="panel-grid">${list.map(cardHtml).join('')}</div>`
            : `<div class="empty">${esc(tr(S.data.studios.length ? 'label_no_match' : 'label_no_studios'))}</div>`)
            + `<div class="summary">${esc(tr('label_studios_count', list.length))}</div>`;
    }

    // ------------------------------------------------------------ Bearbeitungsseite
    const fields = s => (S.data.can.read_image ? imageFieldHtml(imgCtx(s), 'image', tr('label_image'), s.image, s.name, !s.can_update) : '')
        + formField('name', tr('label_name'), s.name, `required maxlength="32"`)
        + formArea('description', tr('label_description'), s.description)
        + formField('location', tr('label_location'), s.location,
            `required maxlength="100" pattern=".*[^\\s,;'].*" data-pattern-text="${esc(tr('error_location_missing'))}"`)
        + formField('stream', tr('label_stream'), s.stream, `type="url" maxlength="100" pattern="https?://.+"`);

    // ID je Projekt eindeutig (prüft auch der Server, dort auch für andere Projekte des Studios)
    const checkLocation = id => form => {
        const location = form.elements.location.value.trim().toLowerCase();
        const other = S.data.studios.find(x => idKey(x.id) !== idKey(id ?? '') && (x.location ?? '').toLowerCase() === location);
        return { location: location && other ? tr('error_location_exists', form.elements.location.value.trim(), other.name) : '' };
    };

    // Seite studios.cgi?action=edit: ein Studio bearbeiten, ohne sid neu anlegen
    function showStudio() {
        const sid = getUrlParameter('sid');
        const s = sid
            ? S.data.studios.find(x => idKey(x.id) === idKey(sid))
            : S.data.can.create_studio && { name: '', description: '', location: '', stream: '', image: '', can_update: 1 };
        if (!s) return showError(tr('error_studio_not_found'));
        const ro = !s.can_update;
        const heading = sid ? s.name : tr('title_new_studio');
        setCrumb({ page: heading });
        setTabTitle(heading);

        // Studio wechseln ist Navigation: links, nicht bei den Aktionen
        document.getElementById('record_pages').innerHTML = s.can_enter
            ? `<a class="button" href="${esc(Context.url({ studio_id: s.id }))}">${spriteIconHtml('home')} <span>${esc(tr('button_enter_studio'))}</span></a>` : '';
        document.getElementById('content').dataset.navTitle = sid ? s.name : '';
        markNavTitle();

        const page = showRecordPage({
            table: 'calcms_studios', readonly: ro, content: fields(s), validate: checkLocation(sid ? s.id : undefined),
            onSubmit: async form => {
                const res = await send('save', { ...formValues(form), ...(sid ? { sid: s.id } : {}) });
                if (!res) return;
                if (!sid) return flashInfo(tr('label_studio_created'), editUrl(res.id));
                await load();
                showStudio();
                showInfo(res.moved_events ? tr('label_saved_events_moved', res.moved_events) : tr('label_saved'));
            },
            actions: [
                !ro && { label: tr(sid ? 'button_save' : 'button_create'), icon: 'save', run: 'submit', shortcut: 'mod+s' },
                s.can_fields && { label: tr('button_fields'), icon: 'list', run: () => openFields(s) },
                s.can_delete && sid && { label: tr(s.other_projects ? 'button_remove_studio' : 'button_delete_studio'), icon: 'delete', danger: true, run: () => askDeleteStudio(s) },
            ],
        });
        if (ro) disableForm(page.form);
        else bindImageField(page, imgCtx(s), { target: 'studio' });
        page.markSaved();
    }

    // Sichtbarkeit der Sendungsfelder, je Feld mit der Zahl der Sendungen, die es nutzen
    async function openFields(s) {
        const data = await getJson('studios.cgi', { action: 'fields', ...ids(), sid: s.id });
        if (!data) return;
        const count = n => tr('label_field_events', n);
        const rows = data.fields.map(f => `<div class="field-row">`
            + formCheck(f.name, tr(`field_${f.name}`), f.visible, f.fixed ? ' disabled' : '')
            + (f.events
                ? `<details class="field-events" data-field="${f.name}"><summary>${esc(count(f.events))}</summary><div></div></details>`
                : `<span class="field-events">${esc(count(0))}</span>`)
            + `</div>`).join('');
        const ui = showFormDialog({
            title: esc(tr('title_fields', s.name)),
            content: `<p class="fields-hint">${esc(tr('label_fields_hint', data.total))}</p>${rows}`,
            buttons: { [tr('button_save')]: () => ui.submit(), [tr('button_cancel')]: closeDialog },
        }, async form => {
            const hidden = data.fields.filter(f => !f.fixed && !form.elements[f.name].checked).map(f => f.name).join(',');
            if (await saveFromDialog(() => send('save_fields', { sid: s.id, hidden }))) showInfo(tr('label_saved'));
        });
        // Breite nach dem Inhalt (aufgeklappte Sendungslisten) statt nach der Knopfzeile wie bei anderen Formularen
        ui.dlg.removeClass('fit-buttons');
        // Liste bei jedem Aufklappen neu laden: nach dem Korrigieren stimmen Zahl und Liste wieder
        document.querySelectorAll('details.field-events').forEach(d => d.addEventListener('toggle', async () => {
            if (!d.open) return;
            const field = data.fields.find(f => f.name === d.dataset.field);
            const res = await getJson('studios.cgi', { action: 'field_events', ...ids(), sid: s.id, field: field.name });
            if (res) d.querySelector('div').innerHTML = fieldEventsHtml(s, field, res.events);
            if (res && res.events.length < 200) d.querySelector('summary').textContent = count(res.events.length);
        }));
    }

    // Sendungen mit gefülltem Feld; der Link öffnet den Editor in einem neuen Tab, der Dialog bleibt offen
    function fieldEventsHtml(s, field, events) {
        const href = e => 'broadcast.cgi?' + new URLSearchParams({
            action: 'edit', project_id: ids().project_id, studio_id: s.id, series_id: e.series_id, event_id: e.event_id });
        const items = events.map(e => `<li><a href="${esc(href(e))}" target="_blank" rel="noopener">`
            + `${esc(String(e.start).slice(0, 16))} ${esc([e.series_name, e.title].filter(Boolean).join(' - '))}</a>`
            + (field.name === 'title' ? '' : ` <span class="value">${esc(e.value)}</span>`) + `</li>`).join('');
        return (field.visible ? '' : `<p>${esc(tr('hint_field_hidden'))}</p>`) + `<ul>${items}</ul>`
            + (events.length < field.events && events.length >= 200 ? `<p>${esc(tr('hint_field_events_limit', events.length))}</p>` : '');
    }

    function askDeleteStudio(s) {
        const what = s.other_projects
            ? tr('ask_unassign_studio', s.name, s.other_projects)
            : tr('ask_delete_studio', s.name);
        // aus anderen Projekten nur entfernen, sonst löschen
        confirmDelete(what, async () => {
            const res = await send('delete', { sid: s.id });
            if (res) flashInfo(tr(res.status === 'deleted' ? 'label_studio_deleted' : 'label_studio_unassigned'), listUrl());
        }, s.other_projects ? tr('button_unassign') : undefined);
    }

    // ------------------------------------------------------------ Init
    window.calcms.init_studios = async function() {
        await loadLocalization();     // studios.json + all.json
        if (typeof set_breadcrumb === 'function') set_breadcrumb(tr('title'));

        const search = document.getElementById('search');
        if (search) {
            search.onInput = q => { S.query = q.trim().toLowerCase(); render(); };
            search.onClear = () => { S.query = ''; render(); };
        }
        document.getElementById('add_studio')?.addEventListener('click', () => { location.href = editUrl(); });

        // Karte anklicken (oder Enter) öffnet die Bearbeitungsseite; der Stream-Link öffnet nur den Stream
        const list = document.getElementById('studio_list');
        list.addEventListener('click', e => {
            if (e.target.closest('a.stream')) return;
            const card = e.target.closest('.panel.studio[data-id]');
            if (!card) return;
            if (e.target.closest('.enter-studio')) return Context.setStudio(card.dataset.id);
            location.href = editUrl(card.dataset.id);
        });
        list.addEventListener('keydown', e => {
            if (e.key !== 'Enter' || !e.target.matches('.panel.studio[data-id]')) return;
            e.preventDefault();
            location.href = editUrl(e.target.dataset.id);
        });
        showFlashInfo();
        await load();
    };

    window.calcms.init_studio_edit = async function() {
        await loadLocalization();
        showFlashInfo();
        await load();
        if (S.data) showStudio();
    };
})();
