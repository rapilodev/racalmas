if (window.namespace_history_js) throw "stop"; window.namespace_history_js = true;
"use strict";

const HKEY = 'calcms.history';
function getHistory() { try { return JSON.parse(sessionStorage.getItem(HKEY)) || []; } catch { return []; } }
function setHistory(h) { try { sessionStorage.setItem(HKEY, JSON.stringify(h.slice(0, 20))); } catch {} }

function comeFromCalendar() {
    const h = getHistory();
    return h.length >= 2 && h[1].includes('calendar');
}

// gleicher Controller: Eintrag ersetzen (aktuelles Datum/Filter), sonst vorne anfügen
function appendHistory(url) {
    url ??= window.location.href;
    const h = getHistory();
    if (h[0] === url) return;
    if (h.length && h[0].split('.cgi')[0] === url.split('.cgi')[0]) h.shift();
    setHistory([url, ...h]);
}

function getBack() {
    const h = getHistory();
    if (h.length < 2) return;
    h.shift();                       // aktuelle Seite
    const url = h.shift();           // Ziel
    setHistory(h);
    window.location.href = url;
}

// init function
window.calcms??={};
window.calcms.init_history = function(el){
}
