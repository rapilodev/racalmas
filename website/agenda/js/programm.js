// Nur fuer die eigenstaendige Programmseite (index.html, programm.html), nicht fuer WordPress oder andere Wirte:
// Was alle Demo-Designs teilen: Livestream, Archiv, Suche, die Karte "Jetzt live" und die Liste "Heute" (welche
// Teile zu sehen sind, bestimmt das Design) sowie das Laden von components.css und design.js des Designs.
// Die Bausteine selbst bleiben unveraendert. Umgeschaltet wird in js/designs.js.
(function () {
    'use strict';

    // Adresse des Livestreams; leer: die Knoepfe zum Einschalten sind abgeschaltet
    const STREAM = '';
    const PLAY = 'M7 5v14l12-7z', PAUSE = 'M7 5h3v14H7zM14 5h3v14h-3z';

    // ein Design mit keepTop laesst auch auf /programm/... den Kopf oben, die Seite rollt nicht zum Kalender
    const alignCalendar = calcms.alignCalendar;
    calcms.alignCalendar = () => !!window.calcmsDesigns.current().keepTop || alignCalendar();

    document.addEventListener('DOMContentLoaded', () => {
        const schedule = document.querySelector('calcms-schedule');
        const search = document.querySelector('#search-top');
        const sideSearch = document.querySelector('#search-side');
        const agenda = calcms.agendaUrl;
        // für Kalendertage (ohne Uhrzeit): in UTC gelesen und ausgegeben, unabhängig von der Zone des Browsers
        const dayFormat = new Intl.DateTimeFormat('de', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

        // Angaben koennen Markup und Entitaeten enthalten; angezeigt wird nur der Text
        const plain = value => new DOMParser().parseFromString(value || '', 'text/html').body.textContent.trim();
        const showUrl = show => calcms.programUrl + 'sendung/' + show.event_id + '.html';

        async function json(path) {
            const response = await fetch(agenda + path);
            if (!response.ok) throw new Error(response.status + ' ' + response.url);
            return response.json();
        }

        // ---------- Angaben je Sendung (Anreisser, Kennzeichen, Mitschnitt) fuer die Designs ----------
        // die Liste selbst liefert nicht alle
        const details = new Map();
        let loadedRange = '';

        // liefert true, wenn neue Angaben in details stehen
        async function loadDetails(list) {
            const { firstDate, lastDate } = list.dataset;
            if (!firstDate || !lastDate) return false;
            const day = (date, add) => {
                const value = new Date(date + 'T12:00:00Z');
                value.setUTCDate(value.getUTCDate() + add);
                return value.toISOString().slice(0, 10);
            };
            let [from, till] = [firstDate, lastDate].sort();
            // weit gestreute Treffer (Suche, Archiv): Mitschnitte gibt es nur aus den letzten Tagen
            if (new Date(till) - new Date(from) > 31 * 86400000) {
                till = calcms.zoneDay(list.dataset.timeZone);
                from = day(till, -8);
            }
            const range = from + '/' + till;
            if (range === loadedRange) return false;
            loadedRange = range;
            try {
                // till_date zaehlt selbst nicht mehr mit
                const data = await json('events/json/?active_recording=1&from_date=' + from + '&till_date=' + day(till, 1));
                (data.events || []).forEach(show => details.set('event_' + show.event_id, show));
                return true;
            } catch (error) {
                loadedRange = '';
                console.error('Error:', error);
                return false;
            }
        }

        // ---------- Livestream ----------
        let player = null;
        if (STREAM) {
            player = document.createElement('calcms-audio-player');
            player.className = 'live-player';
            player.setAttribute('src', STREAM);
            player.setAttribute('label', 'Livestream');
            player.setAttribute('live', 'LIVE');
            player.setAttribute('now-url', agenda + 'event/running/json/');
            document.body.append(player);
            // nur die schwebende Leiste ist zu sehen; ihr Abspielknopf in der Farbe der Seite
            const style = document.createElement('style');
            style.textContent = '.player { visibility: hidden; }'
                + ' .play { background: var(--calcms-accent); color: var(--calcms-accent-text); }';
            player.shadowRoot.append(style);
        }

        const toggleLive = () => player && (player.audio ? player.stop() : player.play());

        const liveTexts = new Map();
        document.querySelectorAll('[data-live]').forEach(button => {
            liveTexts.set(button, button.querySelector('[data-live-text]').textContent);
            button.disabled = !player;
            if (!player) button.title = 'Noch keine Stream-Adresse (STREAM in js/programm.js)';
            button.addEventListener('click', toggleLive);
        });

        document.addEventListener('calcms-player', () => {
            const playing = !!player?.audio;
            // die schwebende Leiste gibt es nur, solange gespielt wird
            if (playing) player.setAttribute('float', 'bottom');
            else player?.removeAttribute('float');
            liveTexts.forEach((text, button) => button.querySelector('[data-live-text]').textContent = playing ? 'Stopp' : text);
            liveCard.querySelector('[data-live] path').setAttribute('d', playing ? PAUSE : PLAY);
        });

        // ---------- Jetzt live ----------
        const liveCard = document.querySelector('.live-card');
        let running = null;

        async function loadRunning() {
            try {
                running = (await json('event/running/json/')).events?.find(show => show.event_id) || null;
            } catch (error) {
                console.error('Error:', error);
                return;
            }
            liveCard.hidden = !running;
            if (!running) return;
            const link = liveCard.querySelector('h2 a');
            link.href = showUrl(running);
            link.textContent = plain(running.full_title);
            showProgress();
        }

        function showProgress() {
            if (!running) return;
            const start = Number(running.start_epoch), end = Number(running.end_epoch);
            const done = Math.max(0, Math.min(100, (Date.now() / 1000 - start) / (end - start) * 100 || 0));
            const bar = liveCard.querySelector('.progress');
            bar.setAttribute('aria-valuenow', Math.round(done));
            bar.firstElementChild.style.width = done + '%';
        }

        // ---------- Heute ----------
        const todayCard = document.querySelector('.today-card');

        async function loadToday() {
            let data;
            try {
                data = await json('events/json/?date=today');
            } catch (error) {
                console.error('Error:', error);
                return;
            }
            const shows = (data.events || []).filter(show => show.event_id);
            todayCard.hidden = !shows.length;
            if (!shows.length) return;
            // Sendetag: vor Tagesbeginn zaehlt noch der Vortag
            const day = new Date(calcms.zoneDay(data.time_zone, data.day_start) + 'T12:00:00Z');
            todayCard.querySelector('h2').textContent = 'Heute \u2014 ' + dayFormat.format(day);
            const list = todayCard.querySelector('.timeline');
            const now = Date.now() / 1000;
            list.replaceChildren(...shows.map(show => {
                const item = document.createElement('li');
                if (Number(show.start_epoch) <= now && now < Number(show.end_epoch)) item.className = 'running';
                const link = document.createElement('a');
                link.href = showUrl(show);
                const time = document.createElement('time');
                time.dateTime = show.start.replace(' ', 'T');
                time.textContent = show.start_time_name;
                const name = document.createElement('span');
                name.textContent = plain(show.series_name || show.title);
                link.append(time, name);
                item.append(link);
                return item;
            }));
            // lange Tage rollen in der Karte, die laufende Sendung bleibt zu sehen
            const current = list.querySelector('.running');
            if (current) list.scrollTop = current.offsetTop - list.clientHeight / 3;
        }

        // ---------- Suche: Treffer schon beim Tippen ----------
        let typing = null, searching = false;
        const find = () => {
            clearTimeout(typing);
            typing = setTimeout(() => {
                const text = search.shadowRoot.querySelector('#calcms_search_field').value.trim();
                const archive = search.shadowRoot.querySelector('#calcms_archive').checked ? 1 : 0;
                if (text) schedule.search(text, archive);
                // Feld geleert: wieder das Programm
                else if (searching) schedule.load(calcms.viewOf(location.href));
                searching = !!text;
            }, 300);
        };
        search.shadowRoot?.addEventListener('input', find);

        // ---------- Archiv: die juengsten vergangenen Sendungen ----------
        const links = [...document.querySelectorAll('.page-header nav a')];
        const current = links.find(link => link.hasAttribute('aria-current'));
        let archive = false;

        function showPart() {
            const wanted = location.hash === '#archiv';
            if (wanted) {
                // eine noch laufende Abfrage des Programms darf das Archiv nicht ueberschreiben
                schedule.sequence++;
                calcms.updateContainer('calcms_list',
                    agenda + 'events/?template=event_list.html&phase=completed&order=desc&limit=50');
            } else if (archive && !location.hash) {
                schedule.load(calcms.viewOf(location.href));
            } else {
                return;
            }
            archive = wanted;
            // im Archiv suchen auch die Suchfelder im Archiv
            const box = search.shadowRoot?.querySelector('#calcms_archive');
            if (box) box.checked = wanted;
            const select = sideSearch.shadowRoot?.querySelector('#calcms_archive');
            if (select) select.value = wanted ? '1' : '0';
            links.forEach(link => link.removeAttribute('aria-current'));
            (wanted ? links.find(link => link.hash === '#archiv') : current)?.setAttribute('aria-current', 'page');
        }
        window.addEventListener('hashchange', showPart);
        window.addEventListener('popstate', showPart);
        showPart();

        // ---------- Design: Gestaltung der Bausteine und eigenes Verhalten ----------
        const page = { schedule, player, toggleLive, json, plain, details, loadDetails };
        const hosts = [...document.querySelectorAll('calcms-schedule, calcms-calendar, calcms-search, calcms-upcoming, calcms-header')]
            .filter(host => host.shadowRoot);
        const componentStyles = new Map();
        let active = null;

        async function useDesign() {
            const design = window.calcmsDesigns.current();
            hosts.forEach(host => {
                let link = componentStyles.get(host);
                if (!design.components) {
                    link?.remove();
                    componentStyles.delete(host);
                    return;
                }
                if (!link) {
                    link = document.createElement('link');
                    link.rel = 'stylesheet';
                    componentStyles.set(host, link);
                    host.shadowRoot.append(link);
                }
                link.href = window.calcmsDesigns.url(design.name, 'components.css');
            });
            const module = await window.calcmsDesigns.load(design.name);
            // inzwischen wurde erneut gewechselt
            if (design !== window.calcmsDesigns.current() || module === active) return;
            active?.deactivate?.(page);
            active = module;
            active?.activate?.(page);
        }
        document.addEventListener('calcms-design', useDesign);
        useDesign();

        // ---------- auffrischen ----------
        const refresh = () => {
            if (document.hidden) return;
            loadRunning();
            loadToday();
        };
        refresh();
        setInterval(refresh, 60000);
        setInterval(showProgress, 10000);
        document.addEventListener('visibilitychange', refresh);
    });
}());
