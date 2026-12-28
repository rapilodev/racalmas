if (window.namespace_interactions_js) throw "stop"; window.namespace_interactions_js = true;
"use strict";

/* Rueckmeldungen, einheitlich fuer alle Seiten (laedt nach default.js):
   - Wartezustand: Fortschrittsbalken oben, solange der Server arbeitet; der ausloesende Knopf zeigt ein Drehsymbol
     und nimmt keinen zweiten Klick an (aria-busy). Hintergrundanfragen: quietly(() => ...)
   - Hinweise: title-Texte erscheinen als eigener Tooltip (auch bei Tastaturfokus, Esc schliesst)
   - "Bewegung reduzieren": motionBehavior() fuer Scrollen, jQuery-Animationen aus */

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
function motionBehavior() { return reducedMotion.matches ? 'auto' : 'smooth'; }

/* ------------------------------------------------------------ Warten */
const Busy = {
    CLICK_WINDOW: 800,      // ms: eine schreibende Anfrage gehoert zum zuletzt gedrueckten Knopf
    SHOW_AFTER: 300,        // ms: kurze Anfragen zeigen keinen Balken (kein Flackern)
    MIN_VISIBLE: 300,
    pending: 0, quiet: 0, button: null, clickedAt: 0, timer: null, shownAt: 0,

    bar() {
        let bar = document.getElementById('page-busy');
        if (bar) return bar;
        bar = Object.assign(document.createElement('div'), { id: 'page-busy', hidden: true });
        bar.setAttribute('aria-hidden', 'true');
        const status = Object.assign(document.createElement('span'), { id: 'page-busy-status', className: 'visually-hidden' });
        status.setAttribute('role', 'status');
        document.body.append(bar, status);
        return bar;
    },

    start() {
        if (++this.pending > 1) return;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
            this.bar().hidden = false;
            this.shownAt = Date.now();
            document.getElementById('content')?.setAttribute('aria-busy', 'true');
            document.getElementById('page-busy-status').textContent = uiText('loading');
        }, this.SHOW_AFTER);
    },

    stop() {
        if (!this.pending || --this.pending) return;
        clearTimeout(this.timer);
        const hide = () => {
            const bar = this.bar();
            bar.hidden = true;
            document.getElementById('content')?.removeAttribute('aria-busy');
            document.getElementById('page-busy-status').textContent = '';
        };
        const left = this.MIN_VISIBLE - (Date.now() - this.shownAt);
        if (left > 0) this.timer = setTimeout(hide, left); else hide();
    },

    lock(button) {
        button.busyCount = (button.busyCount || 0) + 1;
        button.setAttribute('aria-busy', 'true');
        button.setAttribute('aria-disabled', 'true');      // nicht "disabled": der Fokus bleibt am Knopf
    },

    // kurz nachlaufen lassen: nach dem Speichern folgt oft ein Seitenwechsel
    release(button) {
        setTimeout(() => {
            if (--button.busyCount > 0) return;
            button.removeAttribute('aria-busy');
            button.removeAttribute('aria-disabled');
        }, 250);
    },
};

// fn startet Anfragen, die weder Balken noch Knopf betreffen (Vorausladen, Einstellungen merken)
function quietly(fn) {
    Busy.quiet++;
    try { return fn(); } finally { Busy.quiet--; }
}

(() => {
    const realFetch = window.fetch.bind(window);
    window.fetch = (url, options = {}) => {
        const background = Busy.quiet > 0 || String(url).startsWith('user-prefs.cgi') || String(options.body ?? '').includes('action=set_pref');
        if (background) return realFetch(url, options);
        const writes = String(options.method ?? 'GET').toUpperCase() !== 'GET';
        const button = writes && Date.now() - Busy.clickedAt < Busy.CLICK_WINDOW ? Busy.button : null;
        Busy.start();
        if (button) Busy.lock(button);
        return realFetch(url, options).finally(() => { Busy.stop(); if (button) Busy.release(button); });
    };

    // vor allen anderen Klick-Behandlern (auch onclick im Template und Absenden eines Formulars)
    window.addEventListener('click', e => {
        const button = e.target.closest?.('button, input[type="submit"], a.button');
        if (!button) return;
        if (button.getAttribute('aria-busy') === 'true') { e.preventDefault(); e.stopImmediatePropagation(); return; }
        Busy.button = button;
        Busy.clickedAt = Date.now();
    }, true);
})();

/* ------------------------------------------------------------ Hinweise (Tooltip) */
const Tooltip = {
    OPEN: 500, CLOSE: 150,
    bubble: null, anchor: null, timer: null,

    element() {
        if (this.bubble) return this.bubble;
        const b = this.bubble = Object.assign(document.createElement('div'), { id: 'ui-tooltip', className: 'tooltip-bubble', hidden: true });
        b.setAttribute('role', 'tooltip');
        b.addEventListener('pointerenter', () => clearTimeout(this.timer));
        b.addEventListener('pointerleave', () => this.later());
        document.body.appendChild(b);
        return b;
    },

    // title uebernehmen (sonst zeigt der Browser zusaetzlich seinen eigenen); Elemente ohne Text behalten so ihren Namen
    take(el) {
        if (el.hasAttribute('title')) {
            const text = el.getAttribute('title');
            el.removeAttribute('title');
            el.dataset.tip = text;
            const named = el.textContent.trim() || el.labels?.length || (el.hasAttribute('aria-label') && !el.dataset.tipNamed);
            if (!named) { el.setAttribute('aria-label', text); el.dataset.tipNamed = '1'; }
        }
        return el.dataset.tip;
    },

    find(target) {
        const el = target?.closest?.('[title], [data-tip]');
        return el && !el.matches('html, body, main, iframe') ? el : null;
    },

    show(el) {
        const text = this.take(el), b = this.element();
        if (!text || !el.isConnected) return;
        // steht derselbe Text schon vollstaendig da (Menuepunkt), verdeckt der Hinweis nur den Nachbarn
        const label = el.querySelector('.label') ?? el;
        if (el.textContent.trim() === text.trim() && label.getClientRects().length && label.scrollWidth <= label.clientWidth) return;
        this.anchor = el;
        b.textContent = text;
        b.hidden = false;
        // Beschreibung nur, wenn der Text nicht schon der Name ist
        if (!el.dataset.tipNamed && !el.hasAttribute('aria-describedby')) el.setAttribute('aria-describedby', b.id);
        const r = el.getBoundingClientRect(), t = b.getBoundingClientRect(), gap = 6;
        const top = r.top - t.height - gap < 0 ? Math.min(innerHeight - t.height - gap, r.bottom + gap) : r.top - t.height - gap;
        const left = Math.max(gap, Math.min(innerWidth - t.width - gap, r.left + r.width / 2 - t.width / 2));
        Object.assign(b.style, { top: `${top}px`, left: `${left}px` });
        b.classList.add('visible');
    },

    hide() {
        clearTimeout(this.timer);
        if (this.anchor?.getAttribute('aria-describedby') === 'ui-tooltip') this.anchor.removeAttribute('aria-describedby');
        this.anchor = null;
        if (!this.bubble || this.bubble.hidden) return false;
        this.bubble.hidden = true;
        this.bubble.classList.remove('visible');
        return true;
    },

    later() { clearTimeout(this.timer); this.timer = setTimeout(() => this.hide(), this.CLOSE); },

    init() {
        document.addEventListener('pointerover', e => {
            if (e.pointerType === 'touch') return;
            const el = this.find(e.target);
            if (!el) return;
            this.take(el);                       // sofort, bevor der Browser seinen Hinweis zeigt
            if (el === this.anchor) return clearTimeout(this.timer);
            this.hide();
            this.timer = setTimeout(() => this.show(el), this.OPEN);
        });
        document.addEventListener('pointerout', e => {
            const el = this.find(e.target);
            if (el && !el.contains(e.relatedTarget)) this.later();
        });
        document.addEventListener('focusin', e => {
            const el = this.find(e.target);
            if (el === e.target && el.matches(':focus-visible')) { this.hide(); this.show(el); }
        });
        document.addEventListener('focusout', () => this.hide());
        // beim Tippen, Klicken und Rollen ist der Hinweis im Weg
        for (const type of ['input', 'pointerdown', 'scroll']) document.addEventListener(type, e => { if (e.target !== this.bubble) this.hide(); }, true);
    },
};

/* ------------------------------------------------------------ Start */
document.addEventListener('DOMContentLoaded', () => {
    // der Seitentitel steht am <main> und erschiene sonst ueberall als Hinweis
    const main = document.getElementById('content');
    if (main?.hasAttribute('title')) { main.dataset.pageTitle = main.title; main.removeAttribute('title'); }
    Tooltip.init();
    Busy.bar();
    if (window.jQuery) {
        jQuery.fx.off = reducedMotion.matches;
        jQuery(document).on('ajaxStart', () => Busy.start()).on('ajaxStop', () => Busy.stop());
    }
});
