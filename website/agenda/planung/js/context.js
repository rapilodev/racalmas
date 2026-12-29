if (window.Context) throw "stop";
"use strict";

(function () {
    const KEY = 'calcms.context';
    const ENDED_KEY = 'calcms.context-ended';     // { show: true } = beendete Projekte in der Auswahl anzeigen
    const _fetch = window.fetch.bind(window);
    const str = v => String(v ?? '');
    const TEXTS = {
        de: { title: 'Projekt und Studio wählen', project: 'Projekt', studio: 'Studio', ok: 'Weiter', all: '-alle-', none: 'Dem Konto ist kein Projekt zugewiesen.', filter: 'Studio suchen …', nohit: 'Keine Treffer', ended: 'Beendete Projekte anzeigen', as: 'Ansicht als', back: 'Zurück zu meinem Konto' },
        en: { title: 'Select project and studio', project: 'Project', studio: 'Studio', ok: 'Continue', all: '-all-', none: 'No project assigned to this account.', filter: 'Find studio …', nohit: 'No matches', ended: 'Show finished projects', as: 'Viewing as', back: 'Back to my account' },
        es: { title: 'Elegir proyecto y estudio', project: 'Proyecto', studio: 'Estudio', ok: 'Continuar', all: '-todos-', none: 'No hay ningún proyecto asignado a esta cuenta.', filter: 'Buscar estudio …', nohit: 'Sin resultados', ended: 'Mostrar proyectos finalizados', as: 'Vista como', back: 'Volver a mi cuenta' },
        fr: { title: 'Choisir le projet et le studio', project: 'Projet', studio: 'Studio', ok: 'Continuer', all: '-tous-', none: 'Aucun projet n’est attribué à ce compte.', filter: 'Chercher un studio …', nohit: 'Aucun résultat', ended: 'Afficher les projets terminés', as: 'Vue en tant que', back: 'Revenir à mon compte' },
    };
    const T = TEXTS[(document.documentElement.lang || navigator.language || '').slice(0, 2)] ?? TEXTS.en;

    let ctxPromise = null;
    let dialog = null;

    // gemerkte Auswahl im Browser. Eigene Funktion statt prefStore (forms.js): context.js läuft auch allein,
    // auf der Ersatzseite bei fehlendem/ungültigem Kontext (context::error_response lädt nur theme.js und context.js).
    // Gleiches Format wie prefStore('').json(key, obj): JSON unter dem Schlüssel.
    const memory = {
        get(key) { try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; } },
        set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); window.calcmsPrefs?.changed(key); } catch { /* privater Modus */ } },
    };

    const Context = {
        // --- current (server validated) selection -------------------------
        get projectId() { return document.body?.dataset.projectId || new URLSearchParams(location.search).get('project_id') || ''; },
        get studioId()  { return document.body?.dataset.studioId  || new URLSearchParams(location.search).get('studio_id')  || ''; },
        get mode()      { return document.body?.dataset.contextMode || 'strict'; },

        load() {
            return ctxPromise ??= _fetch('context.cgi', { cache: 'no-store' }).then(async r => {
                const j = await r.json();
                if (j.error) throw new Error(j.error);
                this._user = j.user;
                return j;
            });
        },
        key() { return KEY + (this._user ? '.' + this._user : ''); },
        stored() { const v = memory.get(this.key()); return v && v.project_id !== undefined ? v : null; },
        remember() {
            if (this.projectId && this.studioId && this.studioId !== '0' && this.studioId !== '-1' && this.projectId !== '-1')
                memory.set(this.key(), { project_id: this.projectId, studio_id: this.studioId });
        },

        // --- validation / resolution (client side only) -------------------
        isValid(ctx, c) {
            const p = ctx.projects.find(p => str(p.project_id) === str(c?.project_id));
            return !!p && p.studios.some(s => str(s.id) === str(c.studio_id));
        },

        // first candidate whose project exists; studio completed with first studio if needed
        resolve(ctx, candidates) {
            for (const c of candidates) {
                const p = ctx.projects.find(p => str(p.project_id) === str(c?.project_id));
                if (!p) continue;
                const s = p.studios.find(s => str(s.id) === str(c.studio_id)) || p.studios[0];
                if (s) return { project_id: str(p.project_id), studio_id: str(s.id) };
            }
            return null;
        },

        // concrete project/studio, even if the page shows "all studios"
        concrete(ctx) {
            const cur = { project_id: this.projectId, studio_id: this.studioId };
            if (this.isValid(ctx, cur)) return cur;
            const same = c => (c && str(c.project_id) === str(cur.project_id)) ? c : null;
            return this.resolve(ctx, [
                same(this.stored()), same(ctx.default), { project_id: cur.project_id },
                this.stored(), ctx.default
            ]);
        },

        // --- navigation ---------------------------------------------------
        // URL of the current page with a changed context (used for links and redirects)
        url(changes, drop = []) {
            const u = new URL(location.href);
            if (drop.some(k => u.searchParams.has(k))) {
                u.pathname = u.pathname.replace(/[^/]*$/, 'my-overview.cgi');   // Einstiegsseite (wie index.html)
                u.search = '';
                u.hash = '';
            }
            for (const [k, v] of Object.entries(changes)) u.searchParams.set(k, v);
            drop.forEach(k => u.searchParams.delete(k));
            return u.toString();
        },
        go(changes, drop = []) {
            location.assign(this.url(changes, drop));
        },
        async setProject(id) {
            const ctx = await this.load();
            const proj = ctx.projects.find(p => str(p.project_id) === str(id));
            if (proj && !proj.studios.length)       // project without studios (admins only)
                return location.assign('projects.cgi?project_id=' + encodeURIComponent(id) + '&studio_id=0');

            const c = this.resolve(ctx, [
                (s => s && str(s.project_id) === str(id) ? s : null)(this.stored()),
                (d => d && str(d.project_id) === str(id) ? d : null)(ctx.default),
                { project_id: id },
            ]);
            if (c) this.go(c, ['series_id', 'event_id', 'schedule_id']);
        },
        setStudio(id) { this.go({ studio_id: id }, ['series_id', 'event_id', 'schedule_id']); },

        // --- UI -------------------------------------------------------------
        // Logo (25x25, show-image.cgi type=icons) zum schnelleren Finden. show-image.cgi braucht einen gültigen
        // Kontext; die Bilddateien sind global, daher geht der aktuelle oder irgendein erreichbarer Kontext.
        logo(ctx, filename) {
            const el = document.createElement('span');
            el.className = 'ctx-logo';
            el.setAttribute('aria-hidden', 'true');
            const c = this.isValid(ctx, { project_id: this.projectId, studio_id: this.studioId })
                ? { project_id: this.projectId, studio_id: this.studioId }
                : (p => p && { project_id: p.project_id, studio_id: p.studios[0].id })(ctx.projects.find(p => p.studios.length));
            if (!filename || !c) return el;
            const img = Object.assign(document.createElement('img'), {
                alt: '', loading: 'lazy', decoding: 'async',
                src: 'show-image.cgi?' + new URLSearchParams({ ...c, type: 'icons', filename }),
            });
            img.addEventListener('error', () => img.remove());
            el.append(img);
            return el;
        },

        // Projekte (aufklappbar) mit ihren Studios als Links, für Hauptmenü und Auswahldialog
        // open: Projekt, das offen ist; current: aktuelles Studio (markiert); drop: Parameter, die beim Wechsel wegfallen
        projectList(ctx, list, { open = '', current = null, drop = [] } = {}) {
            const el = (tag, props = {}, kids = []) => {
                const e = Object.assign(document.createElement(tag), props);
                e.append(...kids);
                return e;
            };
            const text = t => el('span', { className: 'ctx-name', textContent: t });
            list.replaceChildren(...ctx.projects.map(p => {
                const studios = p.studios.length
                    ? p.studios.map(s => {
                        const a = el('a', {
                            className: 'ctx-studio',
                            href: this.url({ project_id: p.project_id, studio_id: s.id }, drop),
                        }, [this.logo(ctx, s.image || p.image), text(s.name)]);
                        a.dataset.search = `${p.name || ''} ${p.title || ''} ${s.name || ''}`.toLowerCase();
                        if (current && str(p.project_id) === str(current.project_id) && str(s.id) === str(current.studio_id)) {
                            a.classList.add('active');
                            a.setAttribute('aria-current', 'true');
                        }
                        return a;
                    })
                    : [el('a', {
                        className: 'ctx-studio',
                        href: 'projects.cgi?project_id=' + encodeURIComponent(p.project_id) + '&studio_id=0',
                    }, [this.logo(ctx, ''), text('+')])];
                const d = el('details', { className: 'ctx-project', open: str(p.project_id) === str(open) },
                    [el('summary', {}, [this.logo(ctx, p.image), text(p.title || p.name)]), ...studios]);
                d.dataset.id = str(p.project_id);
                // beendet (Enddatum vor heute); das gerade gewählte Projekt bleibt immer sichtbar
                if (p.end_date && str(p.end_date).slice(0, 10) < new Date().toLocaleDateString('sv') && str(p.project_id) !== str(open))
                    d.dataset.ended = '1';
                d.dataset.search = `${p.name || ''} ${p.title || ''} ${p.studios.map(s => s.name).join(' ')}`.toLowerCase();
                d.setAttribute('name', 'ctx-project');          // native Akkordeon-Logik (neuere Browser)
                d.addEventListener('toggle', () => {            // Fallback für alle anderen
                    if (!d.open || d.parentNode !== list || list.classList.contains('filtered')) return;   // nicht für ersetzte Listen
                    list.querySelectorAll('details.ctx-project[open]').forEach(o => { if (o !== d) o.open = false; });
                });
                return d;
            }));
            if (!list.querySelector('details.ctx-project[open]'))
                list.querySelector('details.ctx-project')?.setAttribute('open', '');
        },

        /* Feld "Studio suchen" über der Projektliste (Menü und Auswahldialog): jedes Wort muss in Projekt- oder
           Studioname vorkommen. Enter öffnet den ersten Treffer, Pfeil runter springt zu ihm.
           Gibt es beendete Projekte, folgt ein Schalter, der sie einblendet (sonst sind sie ausgeblendet). */
        filterBox(list, open = '') {
            const input = Object.assign(document.createElement('input'), { type: 'search', placeholder: T.filter, className: 'context-filter', autocomplete: 'off' });
            input.setAttribute('aria-label', T.filter);
            const none = Object.assign(document.createElement('p'), { className: 'context-nohit', textContent: T.nohit, hidden: true });
            none.setAttribute('role', 'status');
            const ended = !!list.querySelector('details.ctx-project[data-ended]');
            const toggle = Object.assign(document.createElement('input'), { type: 'checkbox', checked: !!memory.get(ENDED_KEY).show });
            const label = Object.assign(document.createElement('label'), { className: 'context-ended', hidden: !ended });
            label.append(toggle, ' ' + T.ended);
            const hits = () => [...list.querySelectorAll('a.ctx-studio')].filter(a => !a.hidden && !a.closest('details').hidden);
            const apply = () => {
                const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
                const match = text => words.every(w => (text ?? '').includes(w));
                list.classList.toggle('filtered', !!words.length);
                list.querySelectorAll('details.ctx-project').forEach(d => {
                    const links = [...d.querySelectorAll('a.ctx-studio')];
                    links.forEach(a => { a.hidden = !!words.length && !match(a.dataset.search ?? d.dataset.search); });
                    d.hidden = (!!d.dataset.ended && !toggle.checked) || links.every(a => a.hidden);
                    // beim Filtern dürfen mehrere Projekte offen sein (name = exklusives Akkordeon)
                    if (words.length) { d.removeAttribute('name'); d.open = !d.hidden; }
                    else { d.open = d.dataset.id === str(open); d.setAttribute('name', 'ctx-project'); }
                });
                if (!words.length && !list.querySelector('details.ctx-project[open]')) list.querySelector('details.ctx-project')?.setAttribute('open', '');
                none.hidden = !words.length || hits().length > 0;
            };
            input.addEventListener('input', apply);
            toggle.addEventListener('change', () => { memory.set(ENDED_KEY, { show: toggle.checked }); apply(); });
            if (ended) apply();
            input.addEventListener('keydown', e => {
                const first = hits()[0];
                // Esc leert zuerst nur die Suche; erst bei leerem Feld gilt die übliche Bedeutung
                if (e.key === 'Escape' && input.value) { e.preventDefault(); e.stopPropagation(); input.value = ''; input.dispatchEvent(new Event('input')); }
                else if (e.key === 'Enter') { e.preventDefault(); if (input.value.trim()) first?.click(); }
                else if (e.key === 'ArrowDown' && first) { e.preventDefault(); e.stopPropagation(); first.closest('details').open = true; first.focus(); }
            });
            return [input, label, none];
        },

        renderSelectors(ctx) {
            const list = document.getElementById('nav-context-list');
            if (!list) return;
            const cur = ctx.projects.find(p => str(p.project_id) === this.projectId);
            const curStudio = cur?.studios.find(s => str(s.id) === this.studioId);
            const label = (id, text) => { const e = document.getElementById(id); if (e && text) e.textContent = text; };
            label('ctx-project', cur && (cur.title || cur.name));
            label('ctx-studio', curStudio ? curStudio.name : '-');
            // Logo des aktuellen Studios (sonst des Projekts) statt des allgemeinen Symbols
            const image = curStudio?.image || cur?.image;
            const icon = document.querySelector('#nav-context > summary > sprite-icon');
            if (image && icon) {
                const logo = this.logo(ctx, image);
                logo.querySelector('img')?.addEventListener('error', () => logo.replaceWith(icon), { once: true });
                icon.replaceWith(logo);
            }
            this.projectList(ctx, list, {
                open: this.projectId,
                current: { project_id: this.projectId, studio_id: this.studioId },
                drop: ['series_id', 'event_id', 'schedule_id'],
            });
            const menu = document.getElementById('nav-context');
            if (!menu || menu.querySelector('.context-filter') || list.querySelectorAll('a.ctx-studio').length < 2) return;
            const box = this.filterBox(list, this.projectId);
            const input = box[0];
            list.before(...box);
            // beim Aufklappen gleich tippen können (nicht bei Fingerbedienung: die Tastatur verdeckte die Liste)
            menu.addEventListener('toggle', () => {
                if (menu.open) { if (matchMedia('(pointer: fine)').matches) input.focus(); }
                else if (input.value) { input.value = ''; input.dispatchEvent(new Event('input')); }
            });
        },

        fixLinks(ctx) {
            const c = this.concrete(ctx);
            if (!c) return;
            document.querySelectorAll('#nav-main a[href], #nav-account a[href]').forEach(a => {
                const raw = a.getAttribute('href');
                if (a.id === 'logout' || a.id === 'nav-impersonation' || !raw || raw.startsWith('#') || !/\.cgi(\?|#|$)/.test(raw)) return;
                const u = new URL(raw, location.href);
                u.searchParams.set('project_id', c.project_id);
                u.searchParams.set('studio_id', c.studio_id);
                a.setAttribute('href', u.pathname.split('/').pop() + u.search + u.hash);
            });
        },

        // permissions of the validated context (for hiding actions)
        async permissions() {
            return this._perm ??= await _fetch('permissions.cgi?' + new URLSearchParams({
                project_id: this.projectId, studio_id: this.studioId }), { cache: 'no-store' })
                .then(r => r.json()).catch(() => ({}));
        },
        can(name) { return String(this._perm?.[name]) === '1'; },

        // Rollenwechsel (users.cgi action=impersonate): Hinweis und Weg zurück zum eigenen Konto (auth.pm),
        // auch wenn das Konto des Nutzers hier keinen Zugang hat und die Auswahl sonst nicht zu verlassen ist
        impersonationNote(ctx) {
            if (!ctx.impersonated_by) return null;
            const note = Object.assign(document.createElement('p'), { className: 'context-impersonation' });
            const who = Object.assign(document.createElement('strong'), { textContent: ctx.user });
            const back = Object.assign(document.createElement('a'), {
                className: 'button', href: 'users.cgi?authAction=end_impersonation', textContent: T.back });
            note.append(T.as, who, back);          // Abstände über gap (default.css)
            return note;
        },

        // chooser dialog: the user must pick a valid combination
        select(info = {}) {
            if (dialog) return;
            this.load().then(ctx => {
                if (dialog) return;
                dialog = document.createElement('dialog');
                dialog.className = 'context-dialog';
                dialog.setAttribute('aria-labelledby', 'context-dialog-title');
                const note = this.impersonationNote(ctx);
                if (!ctx.projects.length) {
                    dialog.textContent = T.none;
                    if (note) dialog.append(note);
                    document.body.appendChild(dialog);
                    return dialog.showModal();
                }
                const pre = this.resolve(ctx, [this.stored(), ctx.default, { project_id: this.projectId }]) || {};
                const h = document.createElement('h2');
                h.id = 'context-dialog-title';
                h.textContent = T.title;
                document.title = T.title;
                dialog.append(h);
                if (note) dialog.append(note);
                // Projekte mit Logo; ein Klick auf ein Studio wechselt dorthin (wie im Hauptmenü)
                const list = document.createElement('div');
                list.className = 'context-list';
                this.projectList(ctx, list, { open: pre.project_id, current: pre });
                if (list.querySelectorAll('a.ctx-studio').length > 1) dialog.append(...this.filterBox(list, pre.project_id));
                dialog.append(list);
                dialog.addEventListener('cancel', e => e.preventDefault());   // no way around the choice
                document.body.appendChild(dialog);
                dialog.showModal();
            });
        },

        // server answered 409 on a page navigation
        async recover(reason) {
            const ctx = await this.load();
            const u = new URL(location.href);
            if (reason.startsWith('missing') && !u.searchParams.has('_ctx')) {
                // only take a stored/default selection that is exactly valid;
                // with exactly one project and studio no choice is needed
                const p0 = ctx.projects.length === 1 && ctx.projects[0].studios.length === 1 ? ctx.projects[0] : null;
                const only = p0 ? { project_id: str(p0.project_id), studio_id: str(p0.studios[0].id) } : null;
                const c = [this.stored(), ctx.default, only].find(c => c && this.isValid(ctx, c));
                if (c) {
                    u.searchParams.set('project_id', c.project_id);
                    u.searchParams.set('studio_id', c.studio_id);
                    u.searchParams.set('_ctx', '1');           // loop guard
                    return location.replace(u);
                }
            }
            this.select({ reason });
        },

        async init() {
            const b = document.body;
            if (b.dataset.contextError) return this.recover(b.dataset.contextError);
            const ctx = await this.load().catch(() => null);
            if (!ctx) return;
            this.remember();
            this.renderSelectors(ctx);
            if (this.studioId !== '0') this.fixLinks(ctx);        },
    };

    // our server answers 409 only for an invalid project/studio context,
    // 401 for an expired session (Session in js/default.js: one redirect to the login form)
    const sameOrigin = arg => { try { return new URL(arg?.url ?? arg, location.href).origin === location.origin; } catch { return false; } };
    window.fetch = async (...args) => {
        const res = await _fetch(...args);
        if (res.status === 409) Context.select();
        if (sameOrigin(args[0])) {
            if (res.status === 401) window.Session?.expired();
            else if (res.ok) window.Session?.touch();
        }
        return res;
    };

    document.addEventListener('DOMContentLoaded', () => {
        if (window.jQuery) {
            jQuery(document).ajaxError((e, xhr) => {
                if (xhr.status === 409) Context.select();
                if (xhr.status === 401) window.Session?.expired();
            });
            jQuery(document).ajaxSuccess(() => window.Session?.touch());
        }
        Context.init();
    });

    window.Context = Context;
})();
