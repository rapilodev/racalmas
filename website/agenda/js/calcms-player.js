// <calcms-audio-player src="https://..." label="Radio" now-url="/agenda/event/running/rds/">
// Eigenstaendig: braucht weder calcms.js noch CSS des Wirts und darf beliebig oft auf einer Seite stehen.
// src: der Stream (ohne: nichts). label: Beschriftung. now-url (wahlweise): liefert die laufende Sendung als Text.
// icon="circle": Abspielzeichen im Kreis. Gestaltung ueber --calcms-accent, --calcms-accent-text, --calcms-muted, --calcms-font, --calcms-radius und
// ::part(button), ::part(link), ::part(now). Was angezeigt wird, bestimmt die Breite des Elements.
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
}());
