if (window.namespace_history_js) throw "stop"; window.namespace_history_js = true;
"use strict";

// Besuchte Seiten der Sitzung als Stapel (sessionStorage), oberste = aktuelle Seite.
// Gebraucht für
//  - goBack():           Knopf "Zurück" (#nav-collapse, nav.js) auf allen Seiten
//  - getBack():          zurück, wenn die Seite selbst verschwunden ist (Sendung gelöscht, Passwort geändert)
//  - backTarget():       Ziel von "Zurück"; pageTitleOf(url): Titel, mit dem die Seite zuletzt zu sehen war
//  - returnTarget():     nach dem Anlegen einer Sendung zurück in Kalender / Sendungsliste / Planung
// Gleiche Seite (gleiche Datei, action, series_id, event_id; z. B. Kalender mit anderem Datum) ersetzt den
// obersten Eintrag. Eine Seite, die schon im Stapel liegt, kürzt ihn bis dorthin (kein Hin und Her).
// Der Sendungs-Editor (broadcast.cgi) bekommt seine Herkunft zusätzlich als URL-Parameter "back" (withBack,
// über loadUrl und Links); das gilt auch in einem neuen Tab, in dem der Stapel noch leer ist.
var HKEY = 'calcms.history';
var HISTORY_MAX = 30;

var controllerOf = url => (url || '').split('#')[0].split('?')[0].split('/').pop();

// Kennung einer Seite: Datei und die Werte, die eine andere Seite bedeuten
function pageKey(url) {
    try {
        const u = new URL(url, window.location.href);
        return [controllerOf(u.pathname), ...['action', 'series_id', 'event_id'].map(k => u.searchParams.get(k) ?? '')].join('|');
    } catch { return controllerOf(url); }
}

function readHistory() {
    let h = {};
    try { h = JSON.parse(sessionStorage.getItem(HKEY)) || {}; } catch {}
    if (Array.isArray(h)) h = {};                                   // sehr altes Format
    if (!Array.isArray(h.stack)) h.stack = [h.prev, h.cur].filter(Boolean);   // altes Format { cur, prev }
    const n = h.stack.length;
    return { stack: h.stack, cur: h.stack[n - 1] ?? null, prev: h.stack[n - 2] ?? null };
}
function writeHistory(h) {
    try { sessionStorage.setItem(HKEY, JSON.stringify({ stack: h.stack.slice(-HISTORY_MAX) })); } catch {}
}

// aktuelle Seite eintragen (beim Laden, nach pushState); zweites Argument wird nicht mehr gebraucht
function appendHistory(url) {
    url ??= window.location.href;
    const h = readHistory();
    const key = pageKey(url);
    const i = h.stack.findIndex(u => pageKey(u) === key);
    if (i >= 0) h.stack = h.stack.slice(0, i);                       // schon besucht (auch nach Zurück): bis dorthin kürzen
    h.stack.push(url);
    writeHistory(h);
}

var EDITOR = 'broadcast.cgi';
var RETURN_PAGES = ['calendar.cgi', 'list-events.cgi', 'series-schedule.cgi'];   // origins the editor returns to

// aktuelle Seite als Ziel für den Rückweg, samt Reiter (#hash); ohne die Vorbelegung von "Sendeplan hinzufügen",
// sonst ginge der Dialog bei der Rückkehr wieder auf
function returnHere() {
    const u = new URL(window.location.href);
    if (controllerOf(u.pathname) === 'series-schedule.cgi')
        ['start', 'duration', 'exclude', 'show_hint_to_add_schedule'].forEach(k => u.searchParams.delete(k));
    return controllerOf(u.pathname) + u.search + u.hash;
}

// "back" of the current URL, only same origin and only a return page
function backUrl() {
    const v = new URL(window.location.href).searchParams.get('back');
    if (!v) return null;
    try {
        const u = new URL(v, window.location.href);
        return u.origin === window.location.origin && RETURN_PAGES.includes(controllerOf(u.pathname)) ? u.toString() : null;
    } catch { return null; }
}

// URL to the editor: add the origin (current return page, or the "back" the editor itself got)
function withBack(url) {
    const u = new URL(url, window.location.href);
    if (controllerOf(u.pathname) !== EDITOR || u.searchParams.has('back')) return u.toString();
    const here = controllerOf(window.location.pathname);
    const back = RETURN_PAGES.includes(here) ? returnHere()
        : here === EDITOR ? new URL(window.location.href).searchParams.get('back') : null;
    if (back) u.searchParams.set('back', back);
    return u.toString();
}

// calendar, event list or series schedule the editor was opened from, otherwise null
function returnTarget() {
    const back = backUrl();
    if (back) return back;
    const { prev } = readHistory();
    return RETURN_PAGES.includes(controllerOf(prev)) ? prev : null;
}

// Titel besuchter Seiten (ohne Studio), damit "Zurück" sein Ziel nennen kann: { pageKey: titel }
var TKEY = 'calcms.history.titles';
function readTitles() { try { return JSON.parse(sessionStorage.getItem(TKEY)) || {}; } catch { return {}; } }
function rememberPageTitle(title) {
    const titles = readTitles();
    const key = pageKey(window.location.href);
    if (!title || titles[key] === title) return;
    delete titles[key];                                             // neueste ans Ende, älteste fallen heraus
    titles[key] = title;
    try { sessionStorage.setItem(TKEY, JSON.stringify(Object.fromEntries(Object.entries(titles).slice(-HISTORY_MAX)))); } catch {}
}
function pageTitleOf(url) { return url ? readTitles()[pageKey(url)] ?? '' : ''; }

// zur Seite url; liegt sie schon im Stapel, kürzt appendHistory ihn beim Laden bis dorthin
function goTo(url) {
    window.location.href = url;
}

// Ziel, wenn es keine vorige Seite gibt (neuer Tab): markierte Seite im Untermenü, sonst der aktive
// Hauptmenüpunkt, sonst die Startseite - jeweils nur, wenn es nicht die aktuelle Seite ist
function parentUrl() {
    const here = pageKey(window.location.href);
    const links = [
        document.querySelector('#nav-sub a[aria-current]'),
        document.querySelector('#nav-main a.active'),
    ];
    for (const a of links) if (a?.href && pageKey(a.href) !== here) return a.href;
    return controllerOf(window.location.pathname) === 'my-overview.cgi' ? null : 'my-overview.cgi';
}

// Knopf "Zurück" (#nav-collapse): erst Überlagerungen schließen (Bildverwaltung, Dialog), sonst zur vorigen
// Seite. Ungespeicherte Änderungen meldet beim Verlassen page-leave-handler.js (beforeunload).
function goBack() {
    if (document.getElementById('image-manager') && window.ImageManager) return window.ImageManager.close();
    const dlg = document.getElementById('dialog');
    if (dlg && getComputedStyle(dlg).display !== 'none' && typeof closeDialog === 'function') return closeDialog();
    const target = backTarget();
    if (!target) return;
    goTo(target);
}

function backTarget() {
    return readHistory().prev ?? backUrl() ?? parentUrl();
}

function getBack() {
    const target = backUrl() ?? readHistory().prev;
    if (target) goTo(target);
}

// links to the editor (e.g. "new event" in the event list): add the origin before the click
if (!window._backLinks) {
    window._backLinks = true;
    // nur Links zum Editor ändern; Anker (#…, z. B. Reiter von <tab-group>) und andere Links bleiben unberührt,
    // sonst würde aus href="#tabs-dates" eine absolute URL
    const fix = e => {
        const a = e.target.closest?.('a[href]');
        if (!a || (a.getAttribute('href') || '').startsWith('#')) return;
        const url = withBack(a.href);
        if (url !== a.href) a.href = url;
    };
    document.addEventListener('mousedown', fix, true);
    document.addEventListener('keydown', e => { if (e.key === 'Enter') fix(e); }, true);
}

// init function
window.calcms ??= {};
window.calcms.init_history = function(el){
}
