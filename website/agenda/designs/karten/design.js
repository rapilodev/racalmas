// Verhalten des Designs "Karten": Anreisser, Kennzeichen, "Anhoeren" und Zahl der Sendungen in der Programmliste.
// activate/deactivate bekommen die Seite von js/programm.js: schedule, player, toggleLive, json, plain, details,
// loadDetails.
(function () {
    'use strict';

    let page = null, observer = null;

    function element(tag, className, text) {
        const node = document.createElement(tag);
        node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    function stopRecordings(except) {
        page.schedule.content?.querySelectorAll('audio.recording').forEach(audio => {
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
                if (event.classList.contains('running')) return page.toggleLive();
                let audio = event.querySelector('audio.recording');
                if (audio && !audio.paused) return audio.pause();
                if (!audio) {
                    audio = element('audio', 'recording');
                    audio.controls = true;
                    audio.src = page.details.get(event.id).listen_url;
                    for (const type of ['play', 'pause']) audio.addEventListener(type, () => observer && decorate());
                    audio.addEventListener('play', () => {
                        page.player?.stop();
                        stopRecordings(audio);
                    });
                    event.append(audio);
                }
                audio.play().catch(error => console.error('Error:', error));
            });
            event.append(button);
        }
        const audio = event.querySelector('audio.recording');
        const playing = live ? !!page.player?.audio : !!audio && !audio.paused;
        const text = playing ? 'Stopp' : 'Anhören';
        if (button.textContent !== text) button.textContent = text;
        button.setAttribute('aria-pressed', String(playing));
        button.disabled = live && !page.player;
        button.title = button.disabled ? 'Noch keine Stream-Adresse' : '';
    }

    function decorate() {
        const content = page.schedule.content;
        const list = content?.querySelector('.events-base');
        if (!list) return;
        page.loadDetails(list).then(fresh => fresh && observer && decorate());

        // in der Tagesleiste steht auch beim heutigen Tag nur das Datum
        content.querySelectorAll('.day-bar a').forEach(link => {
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
            const show = page.details.get(event.id);
            const summary = event.querySelector('.summary');
            if (show && summary) {
                const excerpt = summary.querySelector('.excerpt');
                if (excerpt && !excerpt.textContent.trim()) {
                    const text = page.plain(show.excerpt || show.user_excerpt);
                    if (text) {
                        excerpt.textContent = text;
                        excerpt.dataset.added = '';
                    }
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
        // die eigenen Aenderungen nicht erneut melden
        observer.takeRecords();
    }

    const onPlayer = () => {
        if (page.player?.audio) stopRecordings();
        decorate();
    };

    window.calcmsDesigns.register('karten', {
        activate(context) {
            page = context;
            if (!page.schedule.content) return;
            // die Liste wird nachgeladen und die laufende Sendung umgesetzt: die Zusaetze jedes Mal nachfuehren
            observer = new MutationObserver(decorate);
            observer.observe(page.schedule.content, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
            document.addEventListener('calcms-player', onPlayer);
            decorate();
        },

        // beim Wechsel in ein anderes Design die Zusaetze wieder entfernen
        deactivate() {
            observer?.disconnect();
            observer = null;
            document.removeEventListener('calcms-player', onPlayer);
            const content = page.schedule.content;
            if (!content) return;
            content.querySelectorAll('audio.recording').forEach(audio => audio.pause());
            content.querySelectorAll('.show-count, .chips, button.listen, audio.recording').forEach(node => node.remove());
            content.querySelectorAll('.excerpt[data-added]').forEach(excerpt => {
                excerpt.textContent = '';
                delete excerpt.dataset.added;
            });
            content.querySelectorAll('.day-bar a[aria-label]').forEach(link => {
                link.textContent = link.getAttribute('aria-label');
                link.removeAttribute('aria-label');
                link.removeAttribute('title');
            });
        },
    });
}());
