if (window.namespace_studios_js) throw "stop"; window.namespace_studios_js = true;
"use strict";

/*
 * Studios
 * - Studios und Rechte kommen als JSON von studios.cgi?json=1&action=list
 * - Karten und alle Formulare (Anlegen, Bearbeiten) werden hier erzeugt; Formulare erscheinen als Dialog in der Mitte
 *   (wie bei der Benutzerverwaltung).
 * - Was ein Button darf, steht pro Studio im JSON (can_update, can_delete). Der Server prüft jede Aktion erneut.
 */

window.calcms ??= {};
(() => {
    const S = { data: null, query: '', token: 0 };

    // Texte aus studios.po / all.po; {0}, {1} werden ersetzt
    const missing = new Set();
    const T = (k, ...a) => {
        const v = window.loc?.[k];
        if (v === undefined) { if (!missing.has(k)) { missing.add(k); console.warn('missing po key:', k); } return k; }
        return a.length ? String(v).replace(/\{(\d+)\}/g, (m, i) => a[i] ?? m) : v;
    };
    const esc = escapeHtml;
    const ids = () => ({ project_id: getProjectId(), studio_id: getStudioId() });
    const closeDialog = () => $('#dialog').remove();

    const imageUrl = (s, filename = s.image, type = 'thumbs') => 'show-image.cgi?' + new URLSearchParams({
        project_id: getProjectId(), studio_id: s.image_studio_id ?? getStudioId(), filename, type,
    }).toString();
    // Ersatz, wenn kein Logo gesetzt ist oder es nicht geladen werden kann
    const initials = name => esc(String(name || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase());

    // ------------------------------------------------------------ Daten
    async function load() {
        const token = ++S.token;
        const data = await getJson('studios.cgi', { json: 1, action: 'list', ...ids() });
        if (token !== S.token || !data) return;
        S.data = data;
        render();
    }

    async function send(action, params) {
        const res = await postJson('studios.cgi', { json: 1, action, ...ids(), ...params });
        if (res) await load();
        return res;
    }

    // ------------------------------------------------------------ Karten
    function visibleStudios() {
        const q = S.query;
        return S.data.studios.filter(s => !q
            || `${s.name} ${s.description} ${s.location} ${s.stream}`.toLowerCase().includes(q));
    }

    function logoHtml(s) {
        const fallback = `<span class="logo-fallback">${initials(s.name)}</span>`;
        if (!s.image || !S.data.can.read_image) return `<div class="logo">${fallback}</div>`;
        return `<div class="logo"><img src="${esc(imageUrl(s))}" alt="" loading="lazy" `
            + `onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'logo-fallback',textContent:this.dataset.i}))" `
            + `data-i="${initials(s.name)}"></div>`;
    }

    function cardHtml(s) {
        const meta = [
            s.location ? `<span class="chip" title="${esc(T('label_location'))}">${esc(s.location)}</span>` : '',
            s.current ? `<span class="chip current">${esc(T('label_current_studio'))}</span>` : '',
            s.other_projects ? `<span class="chip shared">${esc(T('label_other_projects', s.other_projects))}</span>` : '',
        ].join('');
        const stream = s.stream
            ? `<a class="stream" href="${esc(s.stream)}" target="_blank" rel="noopener" title="${esc(T('label_stream'))}">`
              + `<sprite-icon name="antenna"></sprite-icon><span>${esc(s.stream.replace(/^https?:\/\//, ''))}</span></a>` : '';
        return `<article class="studio-card${s.can_update ? ' editable' : ''}${s.current ? ' current' : ''}" data-id="${s.id}" tabindex="0">`
            + logoHtml(s)
            + `<div class="body"><h3>${esc(s.name)}</h3>`
            + (s.description ? `<p class="description">${esc(s.description)}</p>` : `<p class="description empty">${esc(T('label_no_description'))}</p>`)
            + `<div class="meta">${meta}</div>${stream}</div>`
            + `</article>`;
    }

    function render() {
        const el = document.getElementById('studio_list');
        if (!el || !S.data) return;
        const list = visibleStudios();
        el.innerHTML = list.length
            ? `<div class="grid">${list.map(cardHtml).join('')}</div>`
            : `<div class="empty">${esc(T(S.data.studios.length ? 'label_no_match' : 'label_no_studios'))}</div>`;
        const summary = document.createElement('div');
        summary.className = 'summary';
        summary.textContent = T('label_studios_count', list.length);
        el.append(summary);
    }

    // ------------------------------------------------------------ Dialoge
    const field = (name, label, value = '', attrs = '') =>
        `<div><label for="f_${name}">${esc(label)}</label><input id="f_${name}" name="${name}" value="${esc(value)}" placeholder=" " ${attrs}></div>`;
    const area = (name, label, value = '', attrs = '') =>
        `<div><label for="f_${name}">${esc(label)}</label><textarea id="f_${name}" name="${name}" rows="3" placeholder=" " ${attrs}>${esc(value)}</textarea></div>`;

    function logoPicker(s, readonly) {
        if (!S.data.can.read_image) return '';
        const preview = s.image
            ? `<img src="${esc(imageUrl(s, s.image, 'icons'))}" alt="" onerror="this.hidden=true">`
            : '';
        return `<div class="logo-field"><span class="field-label">${esc(T('label_image'))}</span>`
            + `<div class="logo-row"><div class="logo-preview">${preview}<span class="logo-fallback"${s.image ? ' hidden' : ''}>${initials(s.name)}</span></div>`
            + (readonly ? '' :
                `<button type="button" class="text select-logo"><sprite-icon name="image"></sprite-icon>${esc(T('button_select_image'))}</button>`
                + `<button type="button" class="text remove-logo"${s.image ? '' : ' hidden'}><sprite-icon name="delete"></sprite-icon>${esc(T('button_remove_image'))}</button>`)
            + `</div><input type="hidden" name="image" value="${esc(s.image ?? '')}"></div>`;
    }

    function bindLogoPicker(dlg, form, s) {
        const input = form.elements.image;
        const preview = form.querySelector('.logo-preview');
        const removeBtn = form.querySelector('.remove-logo');
        const setImage = filename => {
            input.value = filename || '';
            preview.querySelector('img')?.remove();
            preview.querySelector('.logo-fallback').hidden = !!filename;
            if (filename) preview.insertAdjacentHTML('afterbegin', `<img src="${esc(imageUrl(s, filename, 'icons'))}" alt="">`);
            if (removeBtn) removeBtn.hidden = !filename;
        };
        form.querySelector('.select-logo')?.addEventListener('click', () => {
            dlg.hide();                               // Bildverwaltung nutzt die ganze Seite
            window.ImageManager.open({
                target: 'studio', search: form.elements.name.value, filename: input.value,
                project_id: getProjectId(), studio_id: s.image_studio_id ?? getStudioId(),
                onClose: () => dlg.show(),
            }, image => setImage(image?.filename));
        });
        removeBtn?.addEventListener('click', () => setImage(''));
    }

    function showForm(options, onSubmit) {
        const dlg = showDialog({
            ...options,
            content: `<form autocomplete="off" novalidate><div class="editor">${options.content}</div><button type="submit" hidden></button></form>`,
        });
        dlg.addClass('studio-dialog');
        const form = dlg.find('form').get(0);
        const submit = () => { if (form.checkValidity()) onSubmit(form); else form.reportValidity(); };
        form.addEventListener('submit', e => { e.preventDefault(); submit(); });
        form.querySelector('input:not([disabled]):not([type=hidden]), textarea:not([disabled])')?.focus();
        return { dlg, form, submit };
    }

    const formFields = s => field('name', T('label_name'), s.name, `required maxlength="32"`)
        + area('description', T('label_description'), s.description)
        + field('location', T('label_location'), s.location, `maxlength="100"`)
        + field('stream', T('label_stream'), s.stream, `type="url" maxlength="100" pattern="https?://.+"`);

    const formParams = form => Object.fromEntries(new FormData(form));

    function openStudio(id) {
        const s = S.data.studios.find(x => x.id == id);
        if (!s) return;
        const ro = !s.can_update;

        const buttons = {};
        if (!ro) buttons[T('button_save')] = () => ui.submit();
        if (s.can_delete) buttons[T('button_delete')] = () => confirmDelete(s);
        buttons[T(ro ? 'button_close' : 'button_cancel')] = closeDialog;

        const ui = showForm({
            title: esc(T(ro ? 'title_view_studio' : 'title_edit_studio', s.name)),
            width: 'min(34rem, 94vw)', buttons,
            content: logoPicker(s, ro) + formFields(s),
        }, async form => {
            closeDialog();
            if (await send('save', { ...formParams(form), id: s.id })) showInfo(T('label_saved'));
        });
        // Löschen steht links und abgesetzt von Speichern/Abbrechen
        ui.dlg.find('#buttons button').filter((i, b) => b.textContent === T('button_delete')).addClass('danger');
        if (ro) ui.form.querySelectorAll('input, textarea').forEach(el => { el.disabled = true; });
        else bindLogoPicker(ui.dlg, ui.form, s);
    }

    function confirmDelete(s) {
        const what = s.other_projects
            ? T('ask_unassign_studio', s.name, s.other_projects)
            : T('ask_delete_studio', s.name);
        commitAction(what, async () => {
            closeDialog();
            const res = await send('delete', { id: s.id });
            if (res) showInfo(T(res.status === 'deleted' ? 'label_studio_deleted' : 'label_studio_unassigned'));
        });
    }

    function addStudio() {
        if (!S.data?.can.create_studio) return;
        const s = { name: '', description: '', location: '', stream: '', image: '' };
        const ui = showForm({
            title: esc(T('title_new_studio')), width: 'min(34rem, 94vw)',
            content: logoPicker(s, false) + formFields(s),
            buttons: { [T('button_create')]: () => ui.submit(), [T('button_cancel')]: closeDialog },
        }, async form => {
            closeDialog();
            if (await send('save', formParams(form))) showInfo(T('label_studio_created'));
        });
        bindLogoPicker(ui.dlg, ui.form, s);
    }

    // ------------------------------------------------------------ Init
    window.calcms.init_studios = async function() {
        await loadLocalization();     // studios.po + all.po
        if (typeof set_breadcrumb === 'function') set_breadcrumb(T('title'));

        const search = document.getElementById('search');
        if (search) {
            search.onInput = q => { S.query = q.trim().toLowerCase(); render(); };
            search.onClear = () => { S.query = ''; render(); };
        }
        document.getElementById('add_studio')?.addEventListener('click', addStudio);

        // Karte anklicken (oder Enter) öffnet den Dialog; der Stream-Link öffnet nur den Stream
        const list = document.getElementById('studio_list');
        list.addEventListener('click', e => {
            if (e.target.closest('a.stream')) return;
            const card = e.target.closest('.studio-card[data-id]');
            if (card) openStudio(card.dataset.id);
        });
        list.addEventListener('keydown', e => {
            if (e.key === 'Enter' && e.target.matches('.studio-card[data-id]')) openStudio(e.target.dataset.id);
        });
        if (!window.calcms._studiosEsc) {
            window.calcms._studiosEsc = true;
            document.addEventListener('keydown', e => {
                if (e.key === 'Escape' && !document.getElementById('image-manager')) closeDialog();
            });
        }
        await load();
    };
})();
