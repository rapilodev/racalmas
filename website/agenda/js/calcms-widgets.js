// Bausteine des Plans, jeder in seiner eigenen Kapsel (Shadow DOM), ohne calcms.js und ohne CSS des Wirts:
//   <calcms-calendar></calcms-calendar>
//   <calcms-upcoming studio-id="1" project-id="1"></calcms-upcoming>
//   <calcms-newest-comments></calcms-newest-comments>
//   <calcms-now studio-id="1" project-id="1" label="Jetzt:"></calcms-now>
//   <calcms-menu></calcms-menu>       die Sendungen von heute
//   <calcms-search></calcms-search>   Suche; Treffer in <calcms-schedule> dieser Seite, sonst auf der Programmseite
//                                     (live: sucht beim Tippen, mit Auswahl vergangene/zukuenftige)
// Die Attribute sind wahlweise; compact laedt css/compact.css dazu. Elemente im Tag (aggregate.cgi setzt sie ein)
// werden als vorgerenderter Inhalt uebernommen, reiner Text steht da, bis geladen ist.
(function () {
    'use strict';
    if (customElements.get('calcms-calendar')) return;

    // wie in calcms.js: alle Adressen folgen aus der Adresse dieses Skripts
    const config = window.calcmsConfig || {};
    const scriptUrl = document.currentScript?.src || new URL('/agenda/js/calcms-widgets.js', document.baseURI).href;
    const agendaUrl = config.agendaUrl
        ? new URL(config.agendaUrl.replace(/\/?$/, '/'), document.baseURI).href
        : new URL('..', scriptUrl).href;
    const programUrl = config.programUrl
        ? new URL(config.programUrl.replace(/\/?$/, '/'), document.baseURI).href
        : new URL('../programm/', agendaUrl).href;

    function stylesheet(href) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = href;
        return link;
    }

    // Inhalt erst zeigen, wenn die Stylesheets seiner Kapsel geladen sind, sonst blitzt eine andere Gestaltung auf;
    // nach 3 Sekunden in jedem Fall. Auch <calcms-schedule> nutzt das.
    function reveal(content) {
        const links = [...content.getRootNode().querySelectorAll('link[rel="stylesheet"]')];
        content.style.visibility = 'hidden';
        const loaded = Promise.all(links.map(link => new Promise(done => {
            link.addEventListener('load', done, { once: true });
            link.addEventListener('error', done, { once: true });
        })));
        Promise.race([loaded, new Promise(done => setTimeout(done, 3000))]).then(() => content.style.visibility = '');
    }
    window.calcmsReveal = reveal;

    function query(element) {
        const params = new URLSearchParams();
        for (const name of ['studio-id', 'project-id']) {
            const value = element.getAttribute(name);
            if (value) params.set(name.replace('-', '_'), value);
        }
        return params.size ? '?' + params : '';
    }

    async function fetchText(url) {
        const response = await fetch(url);
        if (!response.ok) throw new Error(response.status + ' ' + url);
        return response.text();
    }

    // auf fremden Domains zeigen die Pfade der Fragmente weiter auf den calcms-Server
    function absolute(root) {
        if (new URL(agendaUrl).origin === location.origin) return;
        for (const [selector, name] of [['a[href]', 'href'], ['img[src]', 'src']]) {
            root.querySelectorAll(selector).forEach(element => {
                const value = element.getAttribute(name);
                if (value.startsWith('/')) element.setAttribute(name, new URL(value, agendaUrl).href);
            });
        }
    }

    // Die Kapsel hat denselben Aufbau wie calcms.capsule: Wirt und inneres div tragen die ID, die calcms kennt.
    // Damit finden calcms.js, aggregate.cgi und CSS-Regeln den Inhalt wie bisher.
    class Fragment extends HTMLElement {
        connectedCallback() {
            if (this.shadowRoot) return;
            // vor dem Ende des Parsens fehlt der Inhalt noch
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', () => this.init(), { once: true });
            } else {
                this.init();
            }
        }

        init() {
            if (this.shadowRoot) return;
            const id = this.constructor.contentId;
            let content = this.querySelector(':scope > #' + id);
            if (!content) {
                content = document.createElement('div');
                content.id = id;
                content.append(...this.childNodes);
            }
            const root = this.attachShadow({ mode: 'open' });
            const style = document.createElement('style');
            style.textContent = ':host { display: block; }';
            root.append(style, stylesheet(this.stylesheetUrl()), content);
            if (this.hasAttribute('compact')) content.before(stylesheet(agendaUrl + 'css/compact.css'));
            reveal(content);
            // calcms.js sucht seine Elemente auch in diesen Kapseln
            (window.calcmsRoots = window.calcmsRoots || []).push(root);
            this.id = this.id || id;
            // Klicks auf Wochentage laden nur dann in der Seite, wenn dort eine Programmliste steht
            content.addEventListener('click', event => {
                const link = event.target.closest('a[onclick]');
                if (link && !window.calcms?.content('calcms_list')) link.removeAttribute('onclick');
            }, true);
            this.fill(content);
        }

        fill(content) {
            // nur Text: noch nicht vorgerendert
            if (content.children.length === 0) this.load(content);
            else absolute(content);
        }

        stylesheetUrl() {
            return document.querySelector('link[href*="css/calcms.css"]')?.href || agendaUrl + 'css/calcms.css';
        }

        async load(content) {
            try {
                const path = this.path();
                const suffix = query(this);
                // der Pfad kann selbst schon Parameter tragen
                content.innerHTML = await fetchText(agendaUrl + path + (path.includes('?') ? suffix.replace('?', '&') : suffix));
                absolute(content);
            } catch (error) {
                content.textContent = '';
                console.error('Error:', error);
            }
        }
    }

    class Calendar extends Fragment {
        static contentId = 'calcms_calendar';
        stylesheetUrl() { return agendaUrl + 'css/calendar.css'; }
        // welcher Tag heute ist, entscheidet der Server (Sendetag in der Zeitzone des Senders)
        path() { return 'calendar/?date=today'; }

        // Links, die den Plan in dieser Seite laden, ruecken den Kalender wie ein Seitenaufruf an den oberen Rand
        fill(content) {
            content.addEventListener('click', event => {
                if (!event.target.closest('a[href]')) return;
                // erst nach allen Empfaengern steht fest, ob der Browser dem Link folgt
                setTimeout(() => { if (event.defaultPrevented) window.calcms?.alignCalendar?.(); });
            });
            super.fill(content);
        }
    }

    class Upcoming extends Fragment {
        static contentId = 'calcms_playlist';
        path() { return 'playlist/'; }
    }

    class NewestComments extends Fragment {
        static contentId = 'calcms_newest_comments';
        path() { return 'neueste_kommentare/'; }
    }

    class Menu extends Fragment {
        static contentId = 'calcms_menu';
        path() { return 'menu/today/'; }
    }

    class Search extends Fragment {
        static contentId = 'calcms_search';

        // eigenes Formular, wenn der Platzhalter keines mitbringt
        fill(content) {
            if (content.querySelector('input')) return;
            if (this.hasAttribute('live')) return this.fillLive(content);
            content.innerHTML = `<form role="search">
    <input id="calcms_search_field" name="search" type="search" aria-label="Suchbegriff">
    <label><input id="calcms_archive" type="checkbox"> im Archiv suchen</label>
    <button type="submit">Suchen</button>
</form>`;
            content.querySelector('form').addEventListener('submit', event => {
                event.preventDefault();
                const search = content.querySelector('#calcms_search_field').value.trim();
                if (search === '') return;
                const archive = content.querySelector('#calcms_archive').checked ? 1 : 0;
                const schedule = document.querySelector('calcms-schedule');
                if (schedule?.search) schedule.search(search, archive);
                else if (window.calcms?.content('calcms_list')) window.calcms.searchEvents({ search, archive });
                else this.open(search, archive);
            });
        }

        // Treffer beim Tippen in der Programmliste; ohne Liste oeffnet die Eingabetaste die Programmseite
        fillLive(content) {
            content.innerHTML = `<input id="calcms_search_field" name="search" placeholder="${this.hasAttribute('compact') ? '' : '\u{1F50D} '}Suche" aria-label="Suche">
<select id="calcms_archive" name="calcms_archive" aria-label="Zeitraum">
    <option value="1">vergangene</option>
    <option value="0" selected>zukünftige</option>
</select>`;
            const field = content.querySelector('input'), box = content.querySelector('select');
            const find = () => {
                if (!window.calcms?.content('calcms_list')) return;
                window.calcms.searchEvents({ search: field.value, archive: Number(box.value) });
            };
            field.addEventListener('input', find);
            box.addEventListener('change', find);
            field.addEventListener('keydown', event => {
                if (event.key !== 'Enter' || window.calcms?.content('calcms_list') || !field.value.trim()) return;
                this.open(field.value.trim(), Number(box.value));
            });
        }

        open(search, archive) {
            window.location = programUrl + '?' + new URLSearchParams({ suche: search, archiv: archive });
        }
    }

    // die laufende Sendung als Zeile; ohne Sendung unsichtbar (bis dahin bleibt ein Link darin als Rueckfall)
    class Now extends HTMLElement {
        connectedCallback() {
            if (!this.shadowRoot) {
                this.attachShadow({ mode: 'open' }).innerHTML = `<style>
:host { display: block; }
:host([hidden]) { display: none; }
.now {
    all: initial;
    color-scheme: inherit;
    display: block;
    font-family: var(--calcms-font, system-ui, sans-serif);
    font-size: 0.9rem;
    line-height: 1.5;
    color: var(--calcms-text, light-dark(#222, #e4e4e7));
}
.label { color: var(--calcms-muted, light-dark(#666, #8e8e99)); }
a { color: var(--calcms-link, light-dark(#0068ad, #c4b5fd)); text-decoration: none; }
a:hover, a:focus-visible { text-decoration: underline; }
</style>
<slot><span class="now"><span class="label" part="label"></span> <a part="link"></a></span></slot>`;
            }
            this.onVisibility = () => this.update();
            document.addEventListener('visibilitychange', this.onVisibility);
            this.timer = setInterval(() => this.update(), 60000);
            this.update();
        }

        disconnectedCallback() {
            clearInterval(this.timer);
            document.removeEventListener('visibilitychange', this.onVisibility);
        }

        async update() {
            if (document.hidden) return;
            try {
                const text = await fetchText(agendaUrl + 'event/running/' + query(this));
                const running = new DOMParser().parseFromString(text, 'text/html').querySelector('h1.title a');
                this.hidden = !running;
                if (!running) return;
                const label = this.getAttribute('label') ?? 'Jetzt:';
                this.shadowRoot.querySelector('.label').textContent = label;
                const link = this.shadowRoot.querySelector('a');
                link.href = new URL(running.getAttribute('href'), agendaUrl).href;
                link.textContent = running.textContent.trim();
                // erst jetzt den Rueckfall durch die Sendung ersetzen
                this.textContent = '';
            } catch (error) {
                console.error('Error:', error);
            }
        }
    }

    customElements.define('calcms-calendar', Calendar);
    customElements.define('calcms-upcoming', Upcoming);
    customElements.define('calcms-newest-comments', NewestComments);
    customElements.define('calcms-now', Now);
    customElements.define('calcms-search', Search);
    customElements.define('calcms-menu', Menu);
}());
