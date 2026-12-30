// <calcms-audio-player src="https://..." label="Radio" now-url="/agenda/event/running/rds/">
// Eigenstaendig: braucht weder calcms.js noch CSS des Wirts und darf beliebig oft auf einer Seite stehen.
// src: der Stream (ohne: nichts). label: Beschriftung. now-url (wahlweise): liefert die laufende Sendung als Text.
// icon="circle": Abspielzeichen im Kreis. Gestaltung ueber --calcms-accent, --calcms-accent-text, --calcms-muted, --calcms-font, --calcms-radius und
// ::part(button), ::part(link), ::part(now). Was angezeigt wird, bestimmt die Breite des Elements.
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

    function running(url) {
        const cached = requests.get(url);
        if (cached && Date.now() - cached.time < INTERVAL - 5000) return cached.text;
        const text = fetch(url)
            .then(response => response.ok ? response.text() : '')
            .then(body => body.trim())
            // eine Fehlerseite ist kein Sendungsname
            .then(body => body.startsWith('<') ? '' : body)
            .catch(() => '');
        requests.set(url, { time: Date.now(), text });
        return text;
    }

    const template = document.createElement('template');
    template.innerHTML = `<style>
:host { display: inline-block; max-width: 100%; vertical-align: top; }
/* mit Sendungsanzeige richtet sich der Inhalt nach der Breite des Elements */
:host([now-url]) { display: block; container-type: inline-size; contain-intrinsic-inline-size: 13rem; }
:host([hidden]), :host(:not([src])), :host([src=""]) { display: none; }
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
button, a {
    display: inline-flex;
    align-items: center;
    border: 0;
    background: var(--calcms-accent, light-dark(#007acc, #7c3aed));
    color: var(--calcms-accent-text, #fff);
    cursor: pointer;
}
button {
    gap: 0.5rem;
    min-width: 0;
    padding: 0.45rem 0.85rem;
    border-radius: var(--calcms-radius, 6px) 0 0 var(--calcms-radius, 6px);
    font: inherit;
    font-weight: 600;
}
button::before { content: "▶"; font-size: 0.7rem; }
button[aria-pressed="true"]::before { content: "❚❚"; }
/* icon="circle": Abspielzeichen im gefuellten Kreis, gross genug, um auch umrandet als Player erkannt zu werden */
:host([icon="circle"]) button:not([aria-busy="true"])::before {
    content: "";
    width: 1.75rem;
    height: 1.75rem;
    background: currentColor;
    -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill-rule='evenodd' d='M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22ZM9.5 7v10l8-5Z'/%3E%3C/svg%3E") center / contain no-repeat;
    mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill-rule='evenodd' d='M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22ZM9.5 7v10l8-5Z'/%3E%3C/svg%3E") center / contain no-repeat;
}
:host([icon="circle"]) button[aria-pressed="true"]:not([aria-busy="true"])::before {
    -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill-rule='evenodd' d='M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22ZM8.5 7.5h2.5v9H8.5ZM13 7.5h2.5v9H13Z'/%3E%3C/svg%3E") center / contain no-repeat;
    mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill-rule='evenodd' d='M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22ZM8.5 7.5h2.5v9H8.5ZM13 7.5h2.5v9H13Z'/%3E%3C/svg%3E") center / contain no-repeat;
}
button[aria-busy="true"]::before { content: "…"; }
/* im Knopf: Beschriftung, darunter die laufende Sendung */
.text { display: flex; flex-direction: column; min-width: 0; text-align: left; line-height: 1.3; }
.label, .now { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
a { padding: 0 0.5rem; border-radius: 0 var(--calcms-radius, 6px) var(--calcms-radius, 6px) 0; }
button:hover, a:hover { filter: brightness(1.12); }
button:active, a:active { filter: brightness(0.92); }
button:focus-visible, a:focus-visible { outline: 2px solid var(--calcms-link, light-dark(#0068ad, #c4b5fd)); outline-offset: 2px; }
@media (prefers-reduced-motion: no-preference) { button, a { transition: filter .15s; } }
.now { display: none; font-weight: 400; font-size: 0.95em; letter-spacing: normal; text-transform: none; opacity: 0.8; }
/* mit Sendungsanzeige fuellt der Knopf die Breite des Elements */
:host([now-url]) .controls { display: flex; flex: 1; min-width: 0; }
:host([now-url]) button { flex: 1; }
button::before { flex: none; }
button:has(.now:not(:empty)) { padding-block: 0.3rem; }
@container (min-width: 220px) {
    .now:not(:empty) { display: block; }
}
</style>
<div class="player">
    <span class="controls">
        <button type="button" part="button" aria-pressed="false"><span class="text"><span class="label"></span><span class="now" part="now"></span></span></button>
        <a part="link" target="_blank" rel="noopener">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>
        </a>
    </span>
</div>`;

    class CalcmsAudioPlayer extends HTMLElement {
        static get observedAttributes() { return ['src', 'label', 'now-url']; }

        constructor() {
            super();
            this.attachShadow({ mode: 'open' }).append(template.content.cloneNode(true));
            this.button = this.shadowRoot.querySelector('button');
            this.button.addEventListener('click', () => this.audio ? this.stop() : this.play());
            this.onVisibility = () => this.update();
        }

        connectedCallback() {
            players.add(this);
            this.render();
            this.update();
            this.timer = setInterval(() => this.update(), INTERVAL);
            document.addEventListener('visibilitychange', this.onVisibility);
        }

        disconnectedCallback() {
            this.stop();
            players.delete(this);
            clearInterval(this.timer);
            document.removeEventListener('visibilitychange', this.onVisibility);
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
            const link = this.shadowRoot.querySelector('a');
            this.shadowRoot.querySelector('.label').textContent = label;
            link.href = src;
            link.title = src;
            link.setAttribute('aria-label', 'Stream-Adresse: ' + label);
        }

        // die laufende Sendung, schon vor dem Abspielen; ein versteckter Tab fragt nicht
        async update() {
            const url = this.getAttribute('now-url');
            const now = this.shadowRoot.querySelector('.now');
            if (!url) { now.textContent = ''; return; }
            if (document.hidden) return;
            const text = await running(url);
            if (url !== this.getAttribute('now-url')) return;
            now.textContent = text;
            now.title = text;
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
            this.button.setAttribute('aria-busy', 'true');
            document.dispatchEvent(new CustomEvent('calcms-player'));
            audio.play().then(() => {
                if (this.audio !== audio) return;
                this.button.removeAttribute('aria-busy');
                this.button.setAttribute('aria-pressed', 'true');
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
            this.button.removeAttribute('aria-busy');
            this.button.setAttribute('aria-pressed', 'false');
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
