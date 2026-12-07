if (window.namespace_history_js) throw "stop"; window.namespace_history_js = true;
"use strict";

// Only the current and the previous page are remembered (sessionStorage).
// Navigation itself is done by the menu; this is needed for
//  - getBack():          go back after the page itself vanished (event deleted, password changed)
//  - comeFromCalendar(): keep "calendar" highlighted in the menu while editing an event
const HKEY = 'calcms.history';

function readHistory() {
    try {
        const h = JSON.parse(sessionStorage.getItem(HKEY));
        return Array.isArray(h) ? {} : (h || {});    // old format was an array
    } catch { return {}; }
}
function writeHistory(h) { try { sessionStorage.setItem(HKEY, JSON.stringify(h)); } catch {} }
const controllerOf = url => (url || '').split('#')[0].split('?')[0].split('/').pop();

// same controller (e.g. calendar with another date): replace, otherwise current becomes previous
function appendHistory(url) {
    url ??= window.location.href;
    const h = readHistory();
    if (h.cur === url) return;
    if (h.cur && controllerOf(h.cur) !== controllerOf(url)) h.prev = h.cur;
    h.cur = url;
    writeHistory(h);
}

function comeFromCalendar() {
    return controllerOf(readHistory().prev).startsWith('calendar');
}

function getBack() {
    const { prev } = readHistory();
    if (!prev) return;
    writeHistory({ cur: prev });
    window.location.href = prev;
}

// init function
window.calcms ??= {};
window.calcms.init_history = function(el){
}