// Nur fuer die eigenstaendige Programmseite (index.html, programm.html), nicht fuer WordPress oder andere Wirte:
// Karte "Jetzt live", Liste "Heute", Livestream, Archiv und die Zusaetze in den Karten der Programmliste.
// Die Bausteine selbst bleiben unveraendert; ihre Kapseln bekommen css/programm-bausteine.css.
(function () {
    'use strict';

    // Adresse des Livestreams; leer: die Knoepfe zum Einschalten sind abgeschaltet
    const STREAM = '';
    const PLAY = 'M7 5v14l12-7z', PAUSE = 'M7 5h3v14H7zM14 5h3v14h-3z';

    const styles = new URL('../css/programm-bausteine.css', document.currentScript.src).href;

    // auch auf /programm/... bleibt der Kopf oben stehen, die Seite rollt nicht zum Kalender
    calcms.alignCalendar = () => true;

    document.addEventListener('DOMContentLoaded', () => {
        const schedule = document.querySelector('calcms-schedule');
        const search = document.querySelector('calcms-search');
        const agenda = calcms.agendaUrl;
        const dayFormat = new Intl.DateTimeFormat('de', { weekday: 'short', day: 'numeric', month: 'short' });

        document.querySelectorAll('calcms-schedule, calcms-calendar, calcms-search').forEach(addStyles);

        function addStyles(host) {
            if (!host.shadowRoot) return;
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = styles;
            host.shadowRoot.append(link);
        }

        // Angaben koennen Markup und Entitaeten enthalten; angezeigt wird nur der Text
        const plain = value => new DOMParser().parseFromString(value || '', 'text/html').body.textContent.trim();
        const showUrl = show => calcms.programUrl + 'sendung/' + show.event_id + '.html';

        async function json(path) {
            const response = await fetch(agenda + path);
            if (!response.ok) throw new Error(response.status + ' ' + response.url);
            return response.json();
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
            if (playing) stopRecordings();
            liveTexts.forEach((text, button) => button.querySelector('[data-live-text]').textContent = playing ? 'Stopp' : text);
            liveCard.querySelector('[data-live] path').setAttribute('d', playing ? PAUSE : PLAY);
            decorate();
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
            const day = new Date(Date.now() - (Number(data.day_start) || 0) * 3600000);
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

        // ---------- Programmliste ----------
        // Anreisser, Kennzeichen und Mitschnitt je Sendung; die Liste selbst liefert diese Angaben nicht alle
        const details = new Map();
        let loadedRange = '';

        async function loadDetails(list) {
            const { firstDate, lastDate } = list.dataset;
            if (!firstDate || !lastDate) return;
            const day = (date, add) => {
                const value = new Date(date + 'T12:00:00Z');
                value.setUTCDate(value.getUTCDate() + add);
                return value.toISOString().slice(0, 10);
            };
            let [from, till] = [firstDate, lastDate].sort();
            // weit gestreute Treffer (Suche, Archiv): Mitschnitte gibt es nur aus den letzten Tagen
            if (new Date(till) - new Date(from) > 31 * 86400000) {
                till = new Date().toISOString().slice(0, 10);
                from = day(till, -8);
            }
            const range = from + '/' + till;
            if (range === loadedRange) return;
            loadedRange = range;
            try {
                // till_date zaehlt selbst nicht mehr mit
                const data = await json('events/json/?active_recording=1&from_date=' + from + '&till_date=' + day(till, 1));
                (data.events || []).forEach(show => details.set('event_' + show.event_id, show));
                decorate();
            } catch (error) {
                loadedRange = '';
                console.error('Error:', error);
            }
        }

        function element(tag, className, text) {
            const node = document.createElement(tag);
            node.className = className;
            if (text) node.textContent = text;
            return node;
        }

        function stopRecordings(except) {
            schedule.content?.querySelectorAll('audio.recording').forEach(audio => {
                if (audio !== except) audio.pause();
            });
        }

        function listenButton(event, show) {
            const live = event.classList.contains('running');
            const url = !live && show?.listen_url;
            let button = event.querySelector(':scope > button.listen');
            if (!live && !url) {
                button?.remove();
                return;
            }
            if (!button) {
                button = element('button', 'listen');
                button.type = 'button';
                button.addEventListener('click', () => {
                    if (event.classList.contains('running')) return toggleLive();
                    let audio = event.querySelector('audio.recording');
                    if (audio && !audio.paused) return audio.pause();
                    if (!audio) {
                        audio = element('audio', 'recording');
                        audio.controls = true;
                        audio.src = details.get(event.id).listen_url;
                        for (const type of ['play', 'pause']) audio.addEventListener(type, () => decorate());
                        audio.addEventListener('play', () => {
                            player?.stop();
                            stopRecordings(audio);
                        });
                        event.append(audio);
                    }
                    audio.play().catch(error => console.error('Error:', error));
                });
                event.append(button);
            }
            const audio = event.querySelector('audio.recording');
            const playing = live ? !!player?.audio : !!audio && !audio.paused;
            const text = playing ? 'Stopp' : 'Anhören';
            if (button.textContent !== text) button.textContent = text;
            button.setAttribute('aria-pressed', String(playing));
            button.disabled = live && !player;
            button.title = button.disabled ? 'Noch keine Stream-Adresse' : '';
        }

        function decorate() {
            const list = schedule.content?.querySelector('.events-base');
            if (!list) return;
            loadDetails(list);

            // in der Tagesleiste steht auch beim heutigen Tag nur das Datum
            schedule.content.querySelectorAll('.day-bar a').forEach(link => {
                const match = link.textContent.match(/^(.+?) \((.+)\)$/);
                if (!match) return;
                link.setAttribute('aria-label', link.textContent);
                link.title = match[1];
                link.textContent = match[2];
            });

            list.querySelectorAll(':scope > .date').forEach(date => {
                let count = 0;
                for (let next = date.nextElementSibling; next && !next.matches('.date'); next = next.nextElementSibling) {
                    if (next.matches('.event')) count++;
                }
                let badge = date.querySelector('.show-count');
                // bei einer einzelnen Sendung (Suche) sagt die Zahl nichts
                if (count < 2) return badge?.remove();
                const text = count + ' Sendungen';
                if (!badge) date.append(badge = element('span', 'show-count'));
                if (badge.textContent !== text) badge.textContent = text;
            });

            list.querySelectorAll(':scope > .event').forEach(event => {
                const show = details.get(event.id);
                const summary = event.querySelector('.summary');
                if (show && summary) {
                    const excerpt = summary.querySelector('.excerpt');
                    if (excerpt && !excerpt.textContent.trim()) {
                        const text = plain(show.excerpt || show.user_excerpt);
                        if (text) excerpt.textContent = text;
                    }
                    if (!summary.querySelector('.chips')) {
                        const chips = element('div', 'chips');
                        if (Number(show.live)) chips.append(element('span', 'chip', 'Live'));
                        if (Number(show.recurrence)) chips.append(element('span', 'chip', 'Wiederholung'));
                        summary.append(chips);
                    }
                }
                listenButton(event, show);
            });
        }

        // die Liste wird nachgeladen und die laufende Sendung umgesetzt: die Zusaetze jedes Mal nachfuehren
        if (schedule.content) {
            const observer = new MutationObserver(() => {
                decorate();
                // die eigenen Aenderungen nicht erneut melden
                observer.takeRecords();
            });
            observer.observe(schedule.content, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
            decorate();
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
            // im Archiv sucht auch das Suchfeld im Archiv
            const box = search.shadowRoot?.querySelector('#calcms_archive');
            if (box) box.checked = wanted;
            links.forEach(link => link.removeAttribute('aria-current'));
            (wanted ? links.find(link => link.hash === '#archiv') : current)?.setAttribute('aria-current', 'page');
        }
        window.addEventListener('hashchange', showPart);
        window.addEventListener('popstate', showPart);
        showPart();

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
