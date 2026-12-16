if (window.namespace_history_js) throw "stop"; window.namespace_history_js = true;
"use strict";

// Only the current and the previous page are remembered (sessionStorage).
// Navigation itself is done by the menu; this is needed for
//  - getBack():          go back after the page itself vanished (event deleted, password changed)
//  - comeFromCalendar(): keep "calendar" highlighted in the menu while editing an event
//  - returnTarget():     back to calendar / event list after an event was created
// The sendungs-editor (broadcast.cgi) gets its origin as URL parameter "back" (withBack, applied by
// loadUrl and by links); that also works in a new tab. Without it the previous page is used.
var HKEY = 'calcms.history';

function readHistory() {
    try {
        const h = JSON.parse(sessionStorage.getItem(HKEY));
        return Array.isArray(h) ? {} : (h || {});    // old format was an array
    } catch { return {}; }
}
function writeHistory(h) { try { sessionStorage.setItem(HKEY, JSON.stringify(h)); } catch {} }
var controllerOf = url => (url || '').split('#')[0].split('?')[0].split('/').pop();

// same controller (e.g. calendar with another date): replace, otherwise current becomes previous
function appendHistory(url) {
    url ??= window.location.href;
    const h = readHistory();
    if (h.cur === url) return;
    if (h.cur && controllerOf(h.cur) !== controllerOf(url)) h.prev = h.cur;
    h.cur = url;
    writeHistory(h);
}

var EDITOR = 'broadcast.cgi';
var RETURN_PAGES = ['calendar.cgi', 'list-events.cgi'];   // origins the editor returns to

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
    const back = RETURN_PAGES.includes(here) ? here + window.location.search
        : here === EDITOR ? new URL(window.location.href).searchParams.get('back') : null;
    if (back) u.searchParams.set('back', back);
    return u.toString();
}

// calendar or event list the editor was opened from, otherwise null
function returnTarget() {
    const back = backUrl();
    if (back) return back;
    const { prev } = readHistory();
    return RETURN_PAGES.includes(controllerOf(prev)) ? prev : null;
}

function comeFromCalendar() {
    return controllerOf(backUrl() ?? readHistory().prev).startsWith('calendar');
}

function goTo(url) {
    writeHistory({ cur: url });
    window.location.href = url;
}

function getBack() {
    const target = backUrl() ?? readHistory().prev;
    if (target) goTo(target);
}

// links to the editor (e.g. "new event" in the event list): add the origin before the click
if (!window._backLinks) {
    window._backLinks = true;
    // nur Links zum Editor ändern; Anker (#…, z. B. Reiter von <tab-group>) und andere Links bleiben unberührt,
    // sonst würde aus href="#tabs-events" eine absolute URL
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
