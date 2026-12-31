// Verhalten des Designs "BTX": Kopfzeile, Tagesangabe und Befehlszeilen, Menue neben dem Kalender, Anreisser,
// Bilder in Klotzgrafik und die Tasten *, # und Ziffern. activate/deactivate bekommen die Seite von js/programm.js.
(function () {
    'use strict';

    let page = null, observer = null, timer = null, station = '', command = '';
    let added = [], menu = null, menuPlace = null;
    const PROMPT = 'Bitte Ziffer eingeben oder *Seiten-Nr#';

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    const list = () => page.schedule.content?.querySelector('.events-base');

    // ---------- Kopf ----------
    function clock() {
        const now = new Date();
        // Uhr des Senders: erst, wenn seine Zeitzone bekannt ist
        const zone = list()?.dataset.timeZone;
        if (!zone) return;
        const format = options => new Intl.DateTimeFormat('de-DE', { ...options, timeZone: zone }).format(now);
        const date = [format({ weekday: 'short' }), format({ day: 'numeric' }) + '.', format({ month: 'short' }),
            format({ year: 'numeric' })].join(' ').replace(/(\p{L})\./gu, '$1');
        const text = date + '  ' + format({ hour: '2-digit', minute: '2-digit' });
        const node = document.querySelector('.btx-clock');
        if (node) node.textContent = text;
    }

    // welcher Tag (oder Suche, Archiv) zu sehen ist
    function when() {
        const node = document.querySelector('.btx-when');
        if (!node) return;
        const content = page.schedule.content;
        const first = list()?.dataset.firstDate;
        let text = '';
        if (location.hash === '#archiv') text = 'Archiv';
        else if (content?.querySelector('.event-base')) text = 'Sendung';
        else if (!content?.querySelector('.day-bar')) text = list() ? 'Auswahl' : '';
        else if (first) {
            const day = new Date(first + 'T12:00:00');
            const short = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short' }).format(day);
            const current = content.querySelector('.day-bar a[aria-current]')?.textContent || '';
            const today = current.startsWith('Heute');
            text = (today ? 'Heute' : new Intl.DateTimeFormat('de-DE', { weekday: 'short' }).format(day)) + ', ' + short;
        }
        text = text ? '(' + text.toUpperCase() + ')' : '';
        if (node.textContent !== text) node.textContent = text;
    }

    // ---------- Liste ----------
    // Bilder als Klotzgrafik: 40 x 40 Punkte, je Farbkanal vier Stufen
    function blocks(image) {
        if (image.dataset.original) return;
        if (!image.complete) return image.addEventListener('load', () => observer && blocks(image), { once: true });
        if (!image.naturalWidth) return;
        const size = 40;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(image, 0, 0, size, size);
        let pixels;
        try {
            pixels = context.getImageData(0, 0, size, size);
        } catch (error) {
            return; // Bild von einem anderen Server: bleibt wie es ist
        }
        pixels.data.forEach((value, i) => {
            if (i % 4 !== 3) pixels.data[i] = Math.round(value / 85) * 85;
        });
        context.putImageData(pixels, 0, 0);
        image.dataset.original = image.getAttribute('src');
        image.src = canvas.toDataURL();
    }

    function decorate() {
        clock();    // erst mit der Liste ist die Zone des Senders bekannt
        when();
        const events = list();
        if (!events) return;
        page.loadDetails(events).then(fresh => fresh && observer && decorate());
        events.querySelectorAll(':scope > .event').forEach(event => {
            const show = page.details.get(event.id);
            const excerpt = event.querySelector('.excerpt');
            if (show && excerpt && !excerpt.textContent.trim()) {
                const text = page.plain(show.excerpt || show.user_excerpt);
                if (text) {
                    excerpt.textContent = text;
                    excerpt.dataset.added = '';
                }
            }
            const image = event.querySelector('.icon img');
            if (image) blocks(image);
        });
        // die eigenen Aenderungen nicht erneut melden
        observer?.takeRecords();
    }

    // ---------- Befehle ----------
    const links = () => [...(menu?.querySelectorAll('a') || [])];

    function openSearch() {
        document.body.classList.add('btx-search');
        const field = document.querySelector('#search-top')?.shadowRoot?.querySelector('#calcms_search_field');
        field?.focus();
        field?.scrollIntoView({ block: 'nearest' });
    }

    // "Weiter": der naechste Tag, ohne Tagesleiste eine Bildschirmseite tiefer
    function next() {
        const current = page.schedule.content?.querySelector('.day-bar a[aria-current]');
        if (current?.nextElementSibling) current.nextElementSibling.click();
        else window.scrollBy({ top: window.innerHeight * 0.8, behavior: 'smooth' });
    }

    function run(number) {
        if (number === '300') return openSearch();
        if (number === '0') return links()[0]?.click();
        if (number === '24300') return links()[1]?.click();
        links()[Number(number) - 1]?.click();
    }

    function echo() {
        const node = document.querySelector('.btx-input');
        if (node) node.textContent = command ? command + '_' : PROMPT;
    }

    function onKey(event) {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        // beim Tippen in Feldern nichts abfangen
        const target = event.composedPath()[0];
        if (target.isContentEditable || target.matches?.('input, textarea, select')) return;
        const key = event.key;
        if (key === '*') command = '*';
        else if (key === 'Escape') command = '';
        else if (key === '#') {
            const number = command.slice(1);
            const typed = command;
            command = '';
            if (!typed) next();
            else if (number) run(number);
        } else if (/^\d$/.test(key)) {
            if (command) command += key;
            else run(key);
        } else return;
        event.preventDefault();
        echo();
    }

    // ---------- an und ab ----------
    function build() {
        const header = document.querySelector('.page-header .page-width');
        const status = element('div', 'btx-status');
        status.append(element('span', 'btx-name', station), element('span', 'btx-page', '*24300#'),
            element('span', 'btx-clock'), element('span', 'btx-price', '0.01'));
        const subpage = element('div', 'btx-subpage', '*24300a#');
        subpage.setAttribute('aria-hidden', 'true');
        header.prepend(status, subpage);

        const day = element('p', 'btx-when');
        header.querySelector('.brand').append(day);

        const commands = element('div', 'btx-commands page-width');
        const keys = element('div', 'btx-keys');
        const button = (text, action) => {
            const node = element('button', '', text);
            node.type = 'button';
            node.addEventListener('click', action);
            return node;
        };
        const home = element('a', '', '*0# Hauptmenü');
        home.href = '/';
        keys.append(button('Weiter mit #', next), button('Suche mit *300#', openSearch), home);
        const prompt = element('div', 'btx-prompt');
        const input = element('span', 'btx-input', PROMPT);
        input.setAttribute('aria-live', 'polite');
        prompt.append(input, element('span', 'btx-sender', 'DBP / ' + station.toUpperCase()));
        commands.append(keys, prompt);
        document.querySelector('.page-footer').before(commands);
        added = [status, subpage, day, commands];

        // das Menue neben den Kalender, an seinen alten Platz merken wir uns
        menu = document.querySelector('.page-header nav');
        menuPlace = document.createComment('nav');
        menu.before(menuPlace);
        document.querySelector('.page-side').append(menu);
    }

    async function loadStation() {
        if (station) return;
        try {
            const data = await page.json('events/json/?date=today');
            station = data.project_title || data.default_project?.title || 'Radio';
        } catch (error) {
            console.error('Error:', error);
            return;
        }
        const name = document.querySelector('.btx-name'), sender = document.querySelector('.btx-sender');
        if (name) name.textContent = station;
        if (sender) sender.textContent = 'DBP / ' + station.toUpperCase();
    }

    window.calcmsDesigns.register('btx', {
        activate(context) {
            page = context;
            build();
            loadStation();
            document.addEventListener('keydown', onKey);
            window.addEventListener('hashchange', when);
            if (page.schedule.content) {
                observer = new MutationObserver(decorate);
                observer.observe(page.schedule.content, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'aria-current'] });
                decorate();
            }
            clock();
            timer = setInterval(clock, 10000);
        },

        // beim Wechsel in ein anderes Design alles wieder zuruecksetzen
        deactivate() {
            observer?.disconnect();
            observer = null;
            clearInterval(timer);
            command = '';
            document.removeEventListener('keydown', onKey);
            window.removeEventListener('hashchange', when);
            document.body.classList.remove('btx-search');
            menuPlace.replaceWith(menu);
            added.forEach(node => node.remove());
            added = [];
            const content = page.schedule.content;
            if (!content) return;
            content.querySelectorAll('img[data-original]').forEach(image => {
                image.src = image.dataset.original;
                delete image.dataset.original;
            });
            content.querySelectorAll('.excerpt[data-added]').forEach(excerpt => {
                excerpt.textContent = '';
                delete excerpt.dataset.added;
            });
        },
    });
}());
