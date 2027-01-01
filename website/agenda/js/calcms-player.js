// <calcms-audio-player src="https://..." label="Radio" now-url="/agenda/event/running/json/">
// Eigenstaendig: braucht weder calcms.js noch CSS des Wirts und darf beliebig oft auf einer Seite stehen.
// src: der Stream (ohne: nichts). label: Beschriftung. now-url (wahlweise): liefert die laufende Sendung als Text.
// icon="circle": Abspielzeichen im Kreis. Gestaltung ueber --calcms-accent, --calcms-accent-text, --calcms-muted, --calcms-font, --calcms-radius und
// ::part(button), ::part(link), ::part(now). Was angezeigt wird, bestimmt die Breite des Elements.
//
// Wahlweise, einzeln kombinierbar:
//   bar            Leiste an Ort und Stelle: Abspielknopf, "Sendereihe - Titel #Folge", Beginn/Ende, Fortschritt,
//                  label am Ende. Sie wird so breit, wie der Titel es braucht und der Platz reicht, sonst bis zu drei Zeilen.
//                  Ein Klick irgendwo auf die Leiste startet oder stoppt.
//   float="bottom" ist der Player aus dem Fenster gerollt, schwebt die Leiste am Rand
//                  (bottom, top, bottom-left, bottom-right, top-left, top-right); sie schiebt sich vom Rand
//                  herein und wieder hinaus
//   live           Kennzeichen "LIVE" in der Leiste (live="ON AIR": eigener Text)
// now-url liefert Text (nur der Name) oder JSON (/agenda/event/running/json/, /agenda/playlist/utc/);
// Zeiten und Fortschritt gibt es nur mit JSON.
// Leiste: --calcms-surface, --calcms-text, --calcms-muted, --calcms-line, --calcms-live und
// ::part(bar), ::part(live), ::part(play), ::part(title), ::part(times), ::part(progress), ::part(end), ::part(close)
//
// <calcms-recording><audio controls src="..."></audio></calcms-recording>
// Bedienung zu einer Aufnahme (abspielen, spulen, Lautstaerke) in der Gestaltung der Seite statt der des Browsers;
// ohne dieses Skript bleibt der Player des Browsers. Gestaltung ueber --calcms-text, --calcms-surface, --calcms-muted,
// --calcms-line, --calcms-accent, --calcms-font, --calcms-radius.
(function () {
    'use strict';
    if (customElements.get('calcms-audio-player')) return;

    const INTERVAL = 60000;
    const players = new Set();
    const requests = new Map(); // Player mit gleicher Adresse teilen sich eine Abfrage

    // Antwort von now-url -> { title, start, end, from, to }; null, wenn nichts laeuft
    function parse(body) {
        // eine Fehlerseite ist kein Sendungsname
        if (!body || body.startsWith('<')) return null;
        if (!body.startsWith('{')) return { title: body };
        try {
            const now = Date.now() / 1000;
            // /events/json liefert start_epoch, /playlist/utc die Unix-Zeit in start
            const epoch = (event, key) => Number(event[key + '_epoch'] || event[key]) || 0;
            const data = JSON.parse(body);
            const events = data.events || [];
            const event = events.find(e => !(epoch(e, 'start') > now || (epoch(e, 'end') && epoch(e, 'end') <= now)));
            if (!event) return null;
            const single = event.series_name === '_single_';
            const series = single ? '' : event.series_name;
            const title = [event.title, event.user_title].filter(Boolean).join(': ');
            // /events/json bildet den Titel wie ueberall in calcms, mit Folge; /playlist/utc kennt nur Reihe und Titel
            const full = single ? event.full_title_no_series : event.full_title;
            // Uhrzeiten immer in der Zeitzone des Senders, nie in der des Browsers; ohne Angabe der Zone keine
            const timeZone = event.time_zone || data.time_zone;
            const clock = seconds => seconds && timeZone ? new Date(seconds * 1000).toLocaleTimeString(
                document.documentElement.lang || [], { hour: '2-digit', minute: '2-digit', timeZone }) : '';
            const start = epoch(event, 'start'), end = epoch(event, 'end');
            return {
                title: full || [series, title].filter(Boolean).join(' - '),
                start,
                end,
                from: event.start_time_name || clock(start),
                to: event.end_time_name || clock(end)
            };
        } catch (error) {
            return null;
        }
    }

    // Dauer in Stunden und Minuten: "42 min", "1 h", "1 h 05 min"
    function duration(minutes) {
        if (minutes < 60) return minutes + ' min';
        const rest = minutes % 60;
        return Math.floor(minutes / 60) + ' h' + (rest ? ' ' + String(rest).padStart(2, '0') + ' min' : '');
    }

    function running(url) {
        const cached = requests.get(url);
        if (cached && Date.now() - cached.time < INTERVAL - 5000) return cached.show;
        const show = fetch(url)
            .then(response => response.ok ? response.text() : '')
            .then(body => parse(body.trim()))
            .catch(() => null);
        requests.set(url, { time: Date.now(), show });
        return show;
    }

    // schwebende Leisten am selben Rand (oben oder unten) stapeln
    function arrange() {
        const used = { top: 0, bottom: 0 };
        players.forEach(player => {
            const float = player.floating;
            if (!float || float.hidden) return;
            const edge = float.dataset.position.startsWith('top') ? 'top' : 'bottom';
            float.style.setProperty('--offset', used[edge] + 'px');
            used[edge] += float.offsetHeight + 8;
        });
    }

    const template = document.createElement('template');
    template.innerHTML = `<style>
:host { display: inline-block; max-width: 100%; vertical-align: top; }
/* mit Sendungsanzeige richtet sich der Inhalt nach der Breite des Elements */
:host([now-url]) { display: block; container-type: inline-size; contain-intrinsic-inline-size: 13rem; }
:host([bar]) { display: block; }
:host([hidden]), :host(:not([src])), :host([src=""]) { display: none; }
.player[hidden] { display: none; }
.player {
    all: initial;
    color-scheme: inherit;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.75rem;
    font-family: var(--calcms-font, system-ui, sans-serif);
    font-size: 0.8rem;
    line-height: 1.5;
}
.controls { display: inline-flex; align-items: stretch; gap: 1px; max-width: 100%; }
.player button, .player a {
    display: inline-flex;
    align-items: center;
    border: 0;
    background: var(--calcms-accent, light-dark(#007acc, #7c3aed));
    color: var(--calcms-accent-text, #fff);
    cursor: pointer;
}
.player button {
    gap: 0.5rem;
    min-width: 0;
    padding: 0.45rem 0.85rem;
    border-radius: var(--calcms-radius, 6px) 0 0 var(--calcms-radius, 6px);
    font: inherit;
    font-weight: 600;
}
.player button::before { content: "▶"; font-size: 0.7rem; }
.player button[aria-pressed="true"]::before { content: "❚❚"; }
/* icon="circle": Abspielzeichen im gefuellten Kreis, gross genug, um auch umrandet als Player erkannt zu werden */
:host([icon="circle"]) .player button:not([aria-busy="true"])::before {
    content: "";
    width: 1.75rem;
    height: 1.75rem;
    background: currentColor;
    -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill-rule='evenodd' d='M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22ZM9.5 7v10l8-5Z'/%3E%3C/svg%3E") center / contain no-repeat;
    mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill-rule='evenodd' d='M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22ZM9.5 7v10l8-5Z'/%3E%3C/svg%3E") center / contain no-repeat;
}
:host([icon="circle"]) .player button[aria-pressed="true"]:not([aria-busy="true"])::before {
    -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill-rule='evenodd' d='M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22ZM8.5 7.5h2.5v9H8.5ZM13 7.5h2.5v9H13Z'/%3E%3C/svg%3E") center / contain no-repeat;
    mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill-rule='evenodd' d='M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22ZM8.5 7.5h2.5v9H8.5ZM13 7.5h2.5v9H13Z'/%3E%3C/svg%3E") center / contain no-repeat;
}
.player button[aria-busy="true"]::before { content: "…"; }
/* im Knopf: Beschriftung, darunter die laufende Sendung */
.text { display: flex; flex-direction: column; min-width: 0; text-align: left; line-height: 1.3; }
.label, .now { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.player a { padding: 0 0.5rem; border-radius: 0 var(--calcms-radius, 6px) var(--calcms-radius, 6px) 0; }
.player button:hover, .player a:hover { filter: brightness(1.12); }
.player button:active, .player a:active { filter: brightness(0.92); }
.player button:focus-visible, .player a:focus-visible { outline: 2px solid var(--calcms-link, light-dark(#0068ad, #c4b5fd)); outline-offset: 2px; }
@media (prefers-reduced-motion: no-preference) { .player button, .player a { transition: filter .15s; } }
.now { display: none; font-weight: 400; font-size: 0.95em; letter-spacing: normal; text-transform: none; opacity: 0.8; }
/* mit Sendungsanzeige fuellt der Knopf die Breite des Elements */
:host([now-url]) .controls { display: flex; flex: 1; min-width: 0; }
:host([now-url]) .player button { flex: 1; }
.player button::before { flex: none; }
.player button:has(.now:not(:empty)) { padding-block: 0.3rem; }
@container (min-width: 220px) {
    .now:not(:empty) { display: block; }
}
/* Leiste, an Ort und Stelle oder schwebend; ihr Inhalt richtet sich nach ihrer Breite */
.frame { container-type: inline-size; }
.bar {
    all: initial;
    color-scheme: inherit;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    box-sizing: border-box;
    padding: 0.5rem 1rem 0.5rem 0.75rem;
    border: 1px solid var(--calcms-line, light-dark(#ddd, #303036));
    border-radius: 999px;
    background: var(--calcms-surface, light-dark(#fff, #18181b));
    color: var(--calcms-text, light-dark(#222, #e4e4e7));
    font-family: var(--calcms-font, system-ui, sans-serif);
    font-size: 0.8rem;
    line-height: 1.5;
    cursor: pointer;
    user-select: none;
    -webkit-user-select: none;
}
.bar [hidden] { display: none !important; }
.badge { display: inline-flex; flex: none; align-items: center; gap: 0.3rem; padding: 0.1rem 0.55rem; border-radius: 999px;
    background: var(--calcms-live, #d32f2f); color: #fff; font-size: 0.7rem; font-weight: 700; white-space: nowrap; }
.badge::before { content: ""; width: 0.45rem; height: 0.45rem; border-radius: 50%; background: currentColor; }
.play, .close { display: grid; flex: none; place-items: center; margin: 0; padding: 0; border: 0; border-radius: 50%; cursor: pointer; }
.play { width: 2.25rem; height: 2.25rem; background: var(--calcms-accent, var(--calcms-text, light-dark(#222, #e4e4e7))); color: var(--calcms-accent-text, var(--calcms-surface, light-dark(#fff, #18181b))); }
.play svg { width: 1.2rem; height: 1.2rem; fill: currentColor; }
.play .pause, .play[aria-pressed="true"] .start { display: none; }
.play[aria-pressed="true"] .pause { display: inline; }
.play[aria-busy="true"] { opacity: 0.5; }
.bar:hover .play { filter: brightness(1.3); }
.close { width: 1.5rem; height: 1.5rem; margin-right: -0.4rem; background: none; color: var(--calcms-muted, light-dark(#666, #8e8e99)); font: inherit; font-size: 1.1rem; }
.close:hover { background: rgba(128, 128, 128, 0.15); }
.play:focus-visible, .close:focus-visible { outline: 2px solid var(--calcms-link, light-dark(#0068ad, #c4b5fd)); outline-offset: 2px; }
.info { display: grid; flex: 1; grid-template-columns: auto minmax(2rem, 1fr) auto; align-items: center; column-gap: 0.75rem; min-width: 0; }
.title { grid-column: 1 / 3; overflow: hidden; font-size: 0.9rem; font-weight: 600; white-space: nowrap; text-overflow: ellipsis; }
.title.wrap { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; white-space: normal; overflow-wrap: anywhere; }
.elapsed { grid-column: 3; justify-self: end; }
.times { grid-column: 1; }
.elapsed, .times, .end { color: var(--calcms-muted, light-dark(#666, #8e8e99)); font-variant-numeric: tabular-nums; white-space: nowrap; }
.progress { grid-column: 2 / 4; height: 4px; overflow: hidden; border-radius: 2px; background: rgba(128, 128, 128, 0.3); }
.progress span { display: block; width: var(--done, 0%); height: 100%; background: currentColor; }
.end { flex: none; max-width: 12rem; overflow: hidden; text-overflow: ellipsis; }
@container (max-width: 30rem) {
    .bar { gap: 0.5rem; padding-inline: 0.5rem 0.75rem; }
    .end { display: none; }
}
/* am Handy: Beginn, Ende und Fortschritt bleiben, die vergangene Zeit weicht dem Titel */
@container (max-width: 26rem) {
    .elapsed { display: none; }
    .title { grid-column: 1 / 4; font-size: 0.82rem; }
}
@container (max-width: 22rem) {
    .badge { display: none; }
}
@container (max-width: 17rem) {
    .times { display: none; }
    .progress { grid-column: 1 / 4; }
}
/* schwebend in der obersten Ebene (popover): unabhaengig von z-index, overflow und transform des Wirts */
.float { position: fixed; z-index: 1000; inset: auto; width: min(40rem, calc(100vw - 1.5rem)); height: auto; margin: 0; padding: 0; overflow: visible; border: 0; background: none; }
.float[hidden] { display: none; }
.float .bar { box-shadow: 0 0.25rem 1.25rem rgba(0, 0, 0, 0.2); }
.float[data-position^="bottom"] { bottom: calc(0.75rem + env(safe-area-inset-bottom, 0px) + var(--offset, 0px)); }
.float[data-position^="top"] { top: calc(0.75rem + env(safe-area-inset-top, 0px) + var(--offset, 0px)); }
.float[data-position="bottom"], .float[data-position="top"] { left: 50%; transform: translateX(-50%); }
.float[data-position$="left"] { left: 0.75rem; }
.float[data-position$="right"] { right: 0.75rem; }
</style>
<div class="player">
    <span class="controls">
        <button type="button" part="button" aria-pressed="false"><span class="text"><span class="label"></span><span class="now" part="now"></span></span></button>
        <a part="link" target="_blank" rel="noopener">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>
        </a>
    </span>
</div>`;

    const bar = document.createElement('template');
    bar.innerHTML = `<div class="frame">
    <div class="bar" part="bar" role="group">
        <span class="badge" part="live" hidden></span>
        <button type="button" class="play" part="play" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="start" d="M8 5v14l11-7Z"/><path class="pause" d="M7 5h3.5v14H7Zm6.5 0H17v14h-3.5Z"/></svg></button>
        <span class="info">
            <span class="title" part="title"></span>
            <span class="elapsed" hidden></span>
            <span class="times" part="times" hidden></span>
            <span class="progress" part="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" hidden><span></span></span>
        </span>
        <span class="end" part="end"></span>
    </div>
</div>`;

    const POSITIONS = ['bottom', 'top', 'bottom-left', 'bottom-right', 'top-left', 'top-right'];
    const PLAYER_TEXTS = {
        de: { play: 'Abspielen', stop: 'Anhalten', close: 'Schwebenden Player schlie\u00dfen', progress: 'Fortschritt der Sendung' },
        en: { play: 'Play', stop: 'Stop', close: 'Close floating player', progress: 'Progress of the show' },
        es: { play: 'Reproducir', stop: 'Detener', close: 'Cerrar el reproductor flotante', progress: 'Progreso de la emisi\u00f3n' },
        fr: { play: '\u00c9couter', stop: 'Arr\u00eater', close: 'Fermer le lecteur flottant', progress: 'Progression de l\u2019\u00e9mission' }
    };
    const playerText = () => PLAYER_TEXTS[(document.documentElement.lang || 'de').slice(0, 2)] || PLAYER_TEXTS.en;

    class CalcmsAudioPlayer extends HTMLElement {
        static get observedAttributes() { return ['src', 'label', 'now-url', 'bar', 'float', 'live']; }

        constructor() {
            super();
            this.attachShadow({ mode: 'open' }).append(template.content.cloneNode(true));
            this.toggle = () => this.audio ? this.stop() : this.play();
            this.shadowRoot.querySelector('.player button').addEventListener('click', this.toggle);
            this.show = null;
            this.onVisibility = () => this.update();
            this.onResize = () => { this.fit(); arrange(); };
        }

        connectedCallback() {
            players.add(this);
            this.render();
            this.update();
            this.timer = setInterval(() => this.update(), INTERVAL);
            this.ticker = setInterval(() => this.tick(), 1000);
            document.addEventListener('visibilitychange', this.onVisibility);
            window.addEventListener('resize', this.onResize);
            // mit der Schrift des Wirts ist der Titel anders breit
            document.fonts?.ready.then(this.onResize);
        }

        disconnectedCallback() {
            this.stop();
            players.delete(this);
            clearInterval(this.timer);
            clearInterval(this.ticker);
            document.removeEventListener('visibilitychange', this.onVisibility);
            window.removeEventListener('resize', this.onResize);
            this.observer?.disconnect();
            this.observer = null;
            this.away = false;
            // aus der Seite genommen: sofort weg, ohne Bewegung
            this.shown = false;
            if (this.floating) this.closeFloating(this.floating);
        }

        attributeChangedCallback(name, before, after) {
            if (before === after || !this.isConnected) return;
            if (name === 'src') this.stop();
            this.render();
            if (name === 'now-url') this.update();
        }

        render() {
            const src = this.getAttribute('src') || '';
            const label = this.getAttribute('label') || 'Livestream';
            const link = this.shadowRoot.querySelector('.player a');
            this.shadowRoot.querySelector('.label').textContent = label;
            link.href = src;
            link.title = src;
            link.setAttribute('aria-label', 'Stream-Adresse: ' + label);
            this.renderBar();
            this.renderFloat();
            this.fill();
        }

        createBar() {
            const frame = bar.content.firstElementChild.cloneNode(true);
            // die ganze Leiste schaltet; der Abspielknopf reicht seinen Klick hierher durch (auch per Tastatur)
            frame.firstElementChild.addEventListener('click', event => {
                if (!event.target.closest('.close')) this.toggle();
            });
            return frame;
        }

        renderBar() {
            const wanted = this.hasAttribute('bar');
            this.shadowRoot.querySelector('.player').hidden = wanted;
            if (wanted && !this.inline) {
                this.inline = this.createBar();
                this.shadowRoot.append(this.inline);
                if (this.audio) this.setState('aria-pressed', 'true');
            } else if (!wanted && this.inline) {
                this.inline.remove();
                this.inline = null;
            }
        }

        renderFloat() {
            if (!this.hasAttribute('float')) {
                this.observer?.disconnect();
                this.observer = null;
                this.motion?.cancel();
                this.floating?.remove();
                this.floating = null;
                this.shown = false;
                arrange();
                return;
            }
            if (!this.floating) {
                const float = this.floating = document.createElement('div');
                float.className = 'float';
                float.setAttribute('popover', 'manual');
                float.hidden = true;
                const frame = this.createBar();
                const close = document.createElement('button');
                close.type = 'button';
                close.className = 'close';
                close.setAttribute('part', 'close');
                close.setAttribute('aria-label', playerText().close);
                close.title = playerText().close;
                close.textContent = '\u00d7';
                // bleibt bis zum naechsten Laden der Seite geschlossen
                close.addEventListener('click', () => { this.dismissed = true; this.setFloating(); });
                frame.firstElementChild.append(close);
                float.append(frame);
                this.shadowRoot.append(float);
            }
            const position = this.getAttribute('float');
            this.floating.dataset.position = POSITIONS.includes(position) ? position : 'bottom';
            if (!this.observer) {
                // nicht zu sehen; ein vom Wirt ausgeblendeter Player (ohne Breite) schwebt nicht
                this.observer = new IntersectionObserver(entries => {
                    const entry = entries[entries.length - 1];
                    this.away = !entry.isIntersecting && entry.boundingClientRect.width > 0;
                    this.setFloating();
                });
                this.observer.observe(this);
            }
            arrange();
        }

        setFloating() {
            const float = this.floating;
            if (!float) return;
            const show = !!this.away && !this.dismissed && !!this.getAttribute('src');
            // shown ist das Ziel; beim Hinausschieben ist die Leiste noch da
            if (show === !!this.shown) return;
            this.shown = show;
            // mitten in der Bewegung geht es von dort weiter
            const from = float.hidden ? null : getComputedStyle(float).translate;
            this.motion?.cancel();
            this.motion = null;
            if (show) {
                if (float.hidden) {
                    float.hidden = false;
                    float.showPopover?.();
                }
                this.fit();
                arrange();
                this.slide(float, from, true);
                return;
            }
            if (!this.slide(float, from, false)) this.closeFloating(float);
            else this.motion.finished.then(() => this.closeFloating(float), () => {});
        }

        closeFloating(float) {
            // ein aus der Seite entfernter popover ist schon geschlossen
            if (float.isConnected) float.hidePopover?.();
            float.hidden = true;
            this.motion?.cancel();
            this.motion = null;
            this.fit();
            arrange();
        }

        // schiebt die schwebende Leiste von ihrem Rand herein oder dorthin hinaus; falsch, wenn ohne Bewegung
        slide(float, from, enter) {
            if (!float.isConnected || !float.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
            const box = float.getBoundingClientRect();
            // bis ganz aus dem Fenster, samt Schatten
            const away = float.dataset.position.startsWith('top')
                ? '0px ' + -(box.bottom + 24) + 'px'
                : '0px ' + (window.innerHeight - box.top + 24) + 'px';
            const rest = '0px 0px';
            const start = from && from !== 'none' ? from : (enter ? away : rest);
            this.motion = float.animate([{ translate: start }, { translate: enter ? rest : away }],
                { duration: 300, easing: enter ? 'ease-out' : 'ease-in', fill: enter ? 'none' : 'forwards' });
            return true;
        }

        // Sendung und Zustand in Knopf und Leisten eintragen
        fill() {
            const show = this.show;
            const now = Date.now() / 1000;
            const current = show && !(show.end && now >= show.end) ? show : null;
            const title = current ? current.title : '';
            const timed = !!(current && current.start && current.end);
            const label = this.getAttribute('label') || 'Livestream';
            const text = playerText();
            const line = this.shadowRoot.querySelector('.now');
            line.textContent = title;
            line.title = title;
            const live = this.getAttribute('live');
            const passed = timed ? Math.max(0, Math.floor(now - current.start)) : 0;
            const total = timed ? current.end - current.start : 0;
            const done = total > 0 ? Math.min(100, passed / total * 100) : 0;
            const elapsed = timed ? duration(Math.floor(passed / 60)) + ' / ' + duration(Math.round(total / 60)) : '';
            this.shadowRoot.querySelectorAll('.bar').forEach(element => {
                const part = name => element.querySelector(name);
                element.setAttribute('aria-label', label);
                part('.badge').hidden = live === null;
                part('.badge').textContent = live || 'LIVE';
                // ohne Sendung steht die Beschriftung an ihrer Stelle, nicht doppelt
                part('.title').textContent = title || label;
                part('.title').title = title || label;
                part('.end').textContent = label;
                part('.end').hidden = !title;
                part('.times').hidden = part('.elapsed').hidden = part('.progress').hidden = !timed;
                if (!timed) return;
                part('.times').textContent = current.from ? current.from + ' - ' + current.to : '';
                part('.elapsed').textContent = elapsed;
                part('.progress').setAttribute('aria-label', text.progress);
                part('.progress').setAttribute('aria-valuenow', Math.round(done));
                part('.progress').style.setProperty('--done', done + '%');
            });
            this.shadowRoot.querySelectorAll('.play').forEach(button => {
                button.setAttribute('aria-label', (this.audio ? text.stop : text.play) + ': ' + label);
            });
            // nur neu messen, wenn sich am Platz fuer den Titel etwas geaendert haben kann
            const layout = [title, label, live, timed, elapsed.length, !!this.inline, !!this.floating].join('|');
            if (layout !== this.layout) {
                this.layout = layout;
                this.fit();
            }
        }

        // Leiste so breit, wie der Titel es braucht; reicht der Platz nicht, bricht er um (hoechstens drei Zeilen).
        // An Ort und Stelle waechst das Element selbst (hoechstens bis 100 %), schwebend hoechstens bis zum Fensterrand.
        fit() {
            if (this.widened) {
                this.style.width = this.style.maxWidth = '';
                this.widened = false;
            }
            const widen = (box, title, apply) => {
                title.classList.remove('wrap');
                // zweimal nachmessen: eine breitere Leiste zeigt wieder mehr Angaben
                for (let i = 0; i < 3; i++) {
                    const missing = title.scrollWidth - title.clientWidth;
                    if (missing <= 0) return;
                    apply(Math.ceil(box.offsetWidth + missing + 1));
                }
                title.classList.toggle('wrap', title.scrollWidth > title.clientWidth);
            };
            if (this.inline && this.offsetWidth) {
                widen(this, this.inline.querySelector('.title'), width => {
                    // 100 % allein begrenzt nicht, wenn der Wirt sich nach dem Player richtet (Kopfzeile)
                    this.style.width = Math.min(width, document.documentElement.clientWidth - 64) + 'px';
                    this.style.maxWidth = '100%';
                    this.widened = true;
                    // steht links davon noch etwas (Logo, Menue), darf die Leiste nicht ueber den Fensterrand ragen
                    const over = this.getBoundingClientRect().right - (document.documentElement.clientWidth - 16);
                    if (over > 0) this.style.width = Math.floor(this.offsetWidth - over) + 'px';
                });
            }
            const float = this.floating;
            if (!float) return;
            float.style.width = '';
            if (!float.hidden) {
                widen(float, float.querySelector('.title'), width => {
                    float.style.width = `min(${width}px, calc(100vw - 1.5rem))`;
                });
            }
        }

        // jede Sekunde den Fortschritt; nach dem Ende gleich die naechste Sendung holen
        tick() {
            if (document.hidden || !this.show?.end) return;
            const url = this.getAttribute('now-url');
            const cached = requests.get(url);
            if (Date.now() / 1000 >= this.show.end) {
                // mehrere Player mit derselben Adresse teilen sich auch diese Abfrage
                if (cached && Date.now() - cached.time > 10000) requests.delete(url);
                this.update();
            } else {
                this.fill();
            }
        }

        // die laufende Sendung, schon vor dem Abspielen; ein versteckter Tab fragt nicht
        async update() {
            const url = this.getAttribute('now-url');
            if (!url) { this.show = null; this.fill(); return; }
            if (document.hidden) return;
            const show = await running(url);
            if (url !== this.getAttribute('now-url')) return;
            this.show = show;
            this.fill();
            arrange();
        }

        setState(name, value) {
            this.shadowRoot.querySelectorAll('.player button, .play').forEach(button => {
                if (value === null) button.removeAttribute(name);
                else button.setAttribute(name, value);
            });
        }

        play() {
            const src = this.getAttribute('src');
            if (!src) return;
            players.forEach(player => { if (player !== this) player.stop(); });
            const audio = this.audio = new Audio(src);
            // nimmt der Browser den Stream nicht an, oeffnet er ihn selbst
            const fail = () => { if (this.audio === audio) { this.stop(); window.location = src; } };
            audio.addEventListener('error', fail);
            // Pause ueber Kopfhoerer oder Betriebssystem
            audio.addEventListener('pause', () => { if (this.audio === audio) this.stop(); });
            this.setState('aria-busy', 'true');
            document.dispatchEvent(new CustomEvent('calcms-player'));
            audio.play().then(() => {
                if (this.audio !== audio) return;
                this.setState('aria-busy', null);
                this.setState('aria-pressed', 'true');
                this.update();
            }, fail);
        }

        // beim naechsten Start neu verbinden, damit es live bleibt
        stop() {
            const audio = this.audio;
            if (!audio) return;
            this.audio = null;
            audio.pause();
            audio.removeAttribute('src');
            audio.load();
            this.setState('aria-busy', null);
            this.setState('aria-pressed', 'false');
            this.fill();
            document.dispatchEvent(new CustomEvent('calcms-player'));
        }
    }

    customElements.define('calcms-audio-player', CalcmsAudioPlayer);

    const recording = document.createElement('template');
    recording.innerHTML = `<style>
:host { display: block; }
:host([hidden]) { display: none; }
.bar {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    box-sizing: border-box;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--calcms-line, light-dark(rgba(128, 128, 128, 0.4), #26262b));
    border-radius: var(--calcms-radius, 6px);
    color: var(--calcms-text, light-dark(#222, #e4e4e7));
    font-family: var(--calcms-font, system-ui, sans-serif);
    font-size: 0.82rem;
    line-height: 1.5;
    container-type: inline-size;
}
button { display: grid; flex: none; place-items: center; width: 2rem; height: 2rem; margin: 0; padding: 0; border: 0; border-radius: 50%; background: none; color: inherit; cursor: pointer; }
.play { background: var(--calcms-text, light-dark(#222, #e4e4e7)); color: var(--calcms-surface, light-dark(#fff, #121214)); }
.play:hover { filter: brightness(1.35); }
.mute:hover { background: rgba(128, 128, 128, 0.15); }
button:disabled { opacity: 0.4; cursor: default; }
svg { width: 1.1rem; height: 1.1rem; fill: currentColor; }
button:focus-visible, input:focus-visible { outline: 2px solid var(--calcms-link, light-dark(#0068ad, #c4b5fd)); outline-offset: 2px; }
.time { flex: none; font-variant-numeric: tabular-nums; white-space: nowrap; }
.duration { color: var(--calcms-muted, light-dark(#666, #8e8e99)); }
/* Regler in allen Browsern gleich: duenne Spur, bis zur Stelle gefuellt, runder Griff */
input { -webkit-appearance: none; appearance: none; min-width: 0; height: 1.5rem; margin: 0; padding: 0; background: none; cursor: pointer;
    --fill: var(--calcms-accent, light-dark(#007acc, #7c3aed)); --rest: rgba(128, 128, 128, 0.3); }
input::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: linear-gradient(to right, var(--fill) var(--done, 0%), var(--rest) var(--done, 0%)); }
input::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; margin-top: -4px; border: 0; border-radius: 50%; background: var(--fill); }
input::-moz-range-track { height: 4px; border-radius: 2px; background: var(--rest); }
input::-moz-range-progress { height: 4px; border-radius: 2px; background: var(--fill); }
input::-moz-range-thumb { width: 12px; height: 12px; border: 0; border-radius: 50%; background: var(--fill); }
input:disabled { cursor: default; }
.seek { flex: 1; }
.volume { flex: none; width: 4.5rem; }
/* schmal oder mit dem Finger: die Lautstaerke regelt das Geraet */
@container (max-width: 30rem) { .volume { display: none; } }
@media (hover: none) and (pointer: coarse) { .volume { display: none; } }
@container (max-width: 17rem) { .duration, .mute { display: none; } }
</style>
<div class="bar" part="bar" role="group">
    <button type="button" class="play"><svg viewBox="0 0 24 24" aria-hidden="true"><path d=""/></svg></button>
    <span class="time current">0:00</span>
    <input type="range" class="seek" min="0" max="0" step="any" value="0" disabled>
    <span class="time duration">&ndash;:&ndash;&ndash;</span>
    <button type="button" class="mute"><svg viewBox="0 0 24 24" aria-hidden="true"><path d=""/></svg></button>
    <input type="range" class="volume" min="0" max="1" step="0.05" value="1">
</div>`;

    const ICONS = {
        play: 'M8 5v14l11-7Z',
        pause: 'M7 5h3.5v14H7Zm6.5 0H17v14h-3.5Z',
        sound: 'M3 9v6h4l5 5V4L7 9Zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4ZM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6Z',
        muted: 'M3 9v6h4l5 5V4L7 9Zm12-.4-1.4 1.4 2 2-2 2 1.4 1.4 2-2 2 2 1.4-1.4-2-2 2-2L19 8.6l-2 2Z'
    };
    const TEXTS = {
        de: { group: 'Aufnahme', play: 'Abspielen', pause: 'Pause', seek: 'Stelle', mute: 'Ton aus', unmute: 'Ton an', volume: 'Lautstärke', of: 'von', error: 'nicht verfügbar' },
        en: { group: 'Recording', play: 'Play', pause: 'Pause', seek: 'Position', mute: 'Mute', unmute: 'Unmute', volume: 'Volume', of: 'of', error: 'not available' }
    };

    function clock(seconds, hours) {
        const s = Math.floor(seconds), two = n => String(n).padStart(2, '0');
        return hours ? Math.floor(s / 3600) + ':' + two(Math.floor(s / 60) % 60) + ':' + two(s % 60)
            : Math.floor(s / 60) + ':' + two(s % 60);
    }

    class CalcmsRecording extends HTMLElement {
        connectedCallback() {
            const audio = this.querySelector(':scope > audio');
            if (!audio || this.shadowRoot) return;
            // das audio-Element spielt weiter im Hellen DOM, ohne slot wird es nicht gezeigt
            const root = this.attachShadow({ mode: 'open' });
            root.append(recording.content.cloneNode(true));
            const part = name => root.querySelector(name);
            const play = part('.play'), seek = part('.seek'), mute = part('.mute'), volume = part('.volume');
            const current = part('.current'), duration = part('.duration');
            const text = TEXTS[(document.documentElement.lang || 'de').slice(0, 2)] || TEXTS.en;
            const name = (element, label) => { element.setAttribute('aria-label', label); element.title = label; };
            const icon = (button, key) => button.querySelector('path').setAttribute('d', ICONS[key]);
            part('.bar').setAttribute('aria-label', text.group);
            seek.setAttribute('aria-label', text.seek);
            volume.setAttribute('aria-label', text.volume);
            const fill = input => input.style.setProperty('--done', (input.max > 0 ? input.value / input.max * 100 : 0) + '%');
            const length = () => Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;

            const update = () => {
                const total = length(), hours = total >= 3600;
                icon(play, audio.paused ? 'play' : 'pause');
                name(play, audio.paused ? text.play : text.pause);
                const silent = audio.muted || audio.volume === 0;
                icon(mute, silent ? 'muted' : 'sound');
                name(mute, silent ? text.unmute : text.mute);
                seek.max = total;
                seek.disabled = !total;
                seek.value = audio.currentTime;
                fill(seek);
                volume.value = audio.muted ? 0 : audio.volume;
                fill(volume);
                current.textContent = clock(audio.currentTime, hours);
                duration.textContent = total ? clock(total, hours) : '–:––';
                seek.setAttribute('aria-valuetext', current.textContent + ' ' + text.of + ' ' + duration.textContent);
            };
            const fail = () => {
                play.disabled = seek.disabled = true;
                duration.textContent = text.error;
            };
            const jump = seconds => { if (length()) audio.currentTime = Math.min(length(), Math.max(0, seconds)); };

            play.addEventListener('click', () => audio.paused ? audio.play().catch(fail) : audio.pause());
            seek.addEventListener('input', () => jump(Number(seek.value)));
            seek.addEventListener('keydown', event => {
                const step = { ArrowLeft: -10, ArrowDown: -10, ArrowRight: 10, ArrowUp: 10 }[event.key];
                if (!step) return;
                event.preventDefault();
                jump(audio.currentTime + step);
            });
            mute.addEventListener('click', () => {
                if (audio.volume === 0) audio.volume = 1, audio.muted = false;
                else audio.muted = !audio.muted;
            });
            volume.addEventListener('input', () => { audio.volume = Number(volume.value); audio.muted = false; });
            for (const type of ['play', 'pause', 'ended', 'timeupdate', 'loadedmetadata', 'durationchange', 'volumechange', 'seeked']) {
                audio.addEventListener(type, update);
            }
            audio.addEventListener('error', fail);
            update();
            if (audio.error) fail();
        }
    }

    customElements.define('calcms-recording', CalcmsRecording);
}());
