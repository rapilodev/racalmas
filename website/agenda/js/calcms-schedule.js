// <calcms-schedule>: Programmliste, Sendungsseite mit Kommentaren und Suchtreffer in einer Kapsel.
// Braucht calcms-widgets.js, calcms.js und calcms.cust.js davor (Reihenfolge der script-Elemente).
//   days:    Tagesleiste und davor/danach (die Programmseite)
//   compact: schmale Zeilen (css/compact.css)     noheader: ohne die Kopfzeile "Jetzt"
//   dynamic: alles bleibt auf dieser Seite, die Auswahl steht in der Adresse (?sendung=, ?tag=, ?von=&bis=,
//            &wochentag=, ?suche=). Ohne Angabe fuehren die Links zur calcms-Programmseite; auf fremden Domains
//            gilt immer dynamic.
// Elemente im Tag (aggregate.cgi setzt sie ein) werden als vorgerenderter Inhalt uebernommen.
// Steht statt des Tags nur ein Element #calcms_list in der Seite (Seiteninhalt eines CMS), macht der Wirt daraus
// den Baustein: window.calcmsConfig.schedule nennt dessen Attribute, z. B. 'compact noheader'. Ohne die Angabe
// bleibt das Element, wie es ist.
(function () {
    'use strict';
    if (customElements.get('calcms-schedule')) return;

    const KEYS = ['sendung', 'tag', 'von', 'bis', 'wochentag', 'suche', 'archiv'];

    class Schedule extends HTMLElement {
        connectedCallback() {
            if (this.content) {
                this.timer ??= setInterval(() => this.markRunning(), 60000);
                return;
            }
            // vor dem Ende des Parsens fehlt der Inhalt noch
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', () => this.init(), { once: true });
            } else {
                this.init();
            }
        }

        init() {
            if (this.content) return;
            const placeholder = this.querySelector(':scope > #calcms_list');
            if (placeholder) placeholder.replaceWith(...placeholder.childNodes);
            this.id = 'calcms_list';
            this.style.display = 'block';
            this.content = calcms.capsule(this);
            if (!this.content) return;
            if (this.hasAttribute('compact')) {
                const style = document.createElement('link');
                style.rel = 'stylesheet';
                style.href = calcms.agendaUrl + 'css/compact.css';
                this.content.before(style);
            }
            window.calcmsReveal?.(this.content);

            this.foreign = new URL(calcms.agendaUrl).origin !== location.origin;
            this.dynamic = this.foreign || this.hasAttribute('dynamic');
            this.sequence = 0;
            this.timer = setInterval(() => this.markRunning(), 60000);
            this.onPlayer = () => this.playButton();
            document.addEventListener('calcms-player', this.onPlayer);
            if (this.foreign) {
                new MutationObserver(() => this.absolute()).observe(this.content, { childList: true, subtree: true });
            }
            if (this.dynamic) {
                // Wochentage im Kalender haben ein eigenes onclick, das die Adresse nicht mitfuehrt
                document.addEventListener('click', event => {
                    const link = event.composedPath().find(node => node.tagName === 'A' && node.href);
                    if (link?.href.startsWith(calcms.programUrl)) link.removeAttribute('onclick');
                }, true);
                document.addEventListener('click', event => this.click(event));
                window.addEventListener('popstate', () => this.load(calcms.viewOf(location.href)));
            }

            const start = () => {
                const view = calcms.viewOf(location.href);
                const chosen = new URLSearchParams(location.search);
                if (KEYS.some(key => chosen.has(key)) || this.content.children.length === 0) this.load(view);
                else this.decorate(view, false);
            };
            // calcms.cust.js setzt die Adressen erst bei DOMContentLoaded; laeuft init selbst in diesem Ereignis
            // (Skripte am Seitenende ohne defer, wie bei WordPress), kaeme ein neuer Empfaenger nicht mehr dran
            if (calcms.get('list_url')) start();
            else document.addEventListener('DOMContentLoaded', start, { once: true });
        }

        // Der Server markiert die laufende Sendung nur beim Erzeugen der Liste; vorgerendert oder lange offen
        // stimmt das nicht mehr, deshalb hier nachfuehren
        async markRunning() {
            try {
                const response = await fetch(calcms.agendaUrl + 'event/running/');
                if (!response.ok) return;
                const link = new DOMParser().parseFromString(await response.text(), 'text/html').querySelector('h1.title a');
                const id = link?.getAttribute('href').match(/\/(\d+)\.html/)?.[1];
                this.content.querySelectorAll('.events-base .event').forEach(event => {
                    event.classList.toggle('running', event.id === 'event_' + id);
                });
                this.playButton();
            } catch (error) {
                console.error('Error:', error);
            }
        }

        // Abspielknopf der laufenden Sendung; er steuert den ersten Player der Seite, ohne Player fehlt er
        playButton() {
            // nur in der kompakten Darstellung, die den Knopf gestaltet
            const player = this.hasAttribute('compact') && document.querySelector('calcms-audio-player[src]:not([src=""])');
            const row = player && this.content.querySelector('.events-base .event.running');
            this.content.querySelectorAll('button.play').forEach(button => {
                if (button.parentElement !== row) button.remove();
            });
            if (!row) return;
            let button = row.querySelector(':scope > button.play');
            if (!button) {
                button = document.createElement('button');
                button.type = 'button';
                button.className = 'play';
                button.setAttribute('aria-label', 'Livestream abspielen');
                button.addEventListener('click', () => player.audio ? player.stop() : player.play());
                row.append(button);
            }
            button.setAttribute('aria-pressed', String(!!player.audio));
        }

        disconnectedCallback() {
            document.removeEventListener('calcms-player', this.onPlayer);
            clearInterval(this.timer);
            this.timer = null;
        }

        absolute() {
            for (const [selector, name] of [['a[href]', 'href'], ['img[src]', 'src']]) {
                this.content.querySelectorAll(selector).forEach(element => {
                    const value = element.getAttribute(name);
                    if (value.startsWith('/')) element.setAttribute(name, new URL(value, calcms.agendaUrl).href);
                });
            }
        }

        // Adresse des Fragments zu einer Auswahl
        fragment(view) {
            if (view.sendung) return 'sendung/' + view.sendung + '/';
            if (view.von) return 'sendungen/' + view.von + '/' + view.bis + '/' + (view.wochentag ? view.wochentag + '/' : '');
            if (view.tag) return 'sendungen/' + view.tag + '/';
            return 'events/today/';
        }

        async load(view) {
            const sequence = ++this.sequence;
            if (view.suche) {
                calcms.searchEvents({ search: view.suche, archive: view.archiv });
                return;
            }
            try {
                const response = await fetch(calcms.agendaUrl + this.fragment(view));
                if (!response.ok) throw new Error(response.status + ' ' + response.url);
                const text = await response.text();
                // inzwischen wurde etwas anderes gewaehlt
                if (sequence !== this.sequence) return;
                this.content.innerHTML = text;
                this.decorate(view, true);
            } catch (error) {
                console.error('Error:', error);
            }
        }

        // was zur Liste gehoert; loaded: hier geladen, nicht vorgerendert
        decorate(view, loaded) {
            if (view.sendung) {
                const details = this.content.querySelector('#calcms_details');
                // die Skripte im Fragment laufen nicht, die Kommentare deshalb von hier
                if (loaded && details?.dataset.eventId) {
                    calcms.showCommentsByEventIdOrEventStart(details.dataset.eventId, details.dataset.start);
                }
            }
            if (!view.sendung) this.markRunning();
            if (!view.sendung && view.suche) return;
            if (this.dynamic || this.hasAttribute('days') || /programm/.test(location.href)) {
                if (!view.sendung) calcms.initDayBar(view);
                calcms.initEventScroll(view);
            }
            const coming = this.content.querySelector('#coming_shows');
            if (coming && coming.children.length === 0) calcms.updateContainer('coming_shows', calcms.agendaUrl + 'playlistLong/');
        }

        // Auswahl in die Adresse schreiben und anzeigen
        show(view, hash) {
            const url = new URL(location.href);
            KEYS.forEach(key => url.searchParams.delete(key));
            for (const [key, value] of Object.entries(view)) {
                if (value !== undefined && value !== '') url.searchParams.set(key, value);
            }
            url.hash = hash || '';
            history.pushState(null, '', url);
            if (this.getBoundingClientRect().top < 0) this.scrollIntoView();
            this.load(view);
        }

        search(text, archive) {
            const view = { suche: text, archiv: archive };
            if (this.dynamic) this.show(view);
            else this.load(view);
        }

        // Links zur Programmseite bleiben auf dieser Seite; mit Zusatztaste folgt der Browser dem Link
        click(event) {
            if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            const link = event.composedPath().find(node => node.tagName === 'A' && node.href);
            if (!link || link.target) return;
            const url = new URL(link.href);
            if (!url.href.startsWith(calcms.programUrl)) return;
            const view = calcms.viewOf(url.href);
            if (!Object.keys(view).length) return;
            event.preventDefault();
            // Monatspfeile des Kalenders: auch den Kalender wechseln
            if (/\/(kalender|calendar)\/\d{4}-\d{2}-\d{2}\.html$/.test(url.pathname)) {
                calcms.updateContainer('calcms_calendar', calcms.agendaUrl + 'calendar/' + view.tag + '/');
            }
            this.show(view, url.hash === '#comments' ? url.hash : '');
        }
    }

    customElements.define('calcms-schedule', Schedule);

    const attributes = window.calcmsConfig?.schedule;
    const legacy = document.getElementById('calcms_list');
    if (attributes && legacy && !legacy.closest('calcms-schedule')) {
        const element = document.createElement('calcms-schedule');
        attributes.split(/\s+/).filter(Boolean).forEach(name => element.setAttribute(name, ''));
        legacy.before(element);
        element.append(legacy);
    }
}());
