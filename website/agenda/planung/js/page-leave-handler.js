if (window.namespace_page_leave_js) throw "stop"; window.namespace_page_leave_js = true;
"use strict";

/* Ungespeicherte Änderungen – einzige Stelle mit beforeunload-Warnung.
   setUnsaved(key, dirty)   Änderung eines Bereichs melden/zurücknehmen (z. B. 'template', 'schedule_12')
   addUnsavedCheck(fn)      zusätzliche Prüfung, fn() === true heißt "ungespeichert" (z. B. Warteschlangen)
   hasUnsaved()             gibt es ungespeicherte Änderungen?
   clearUnsaved()           alles als gespeichert markieren (vor bewusstem Verlassen)
   Ältere API (Sendungseditor): pageLeaveHandler(), pageHasChanged(), leavePage(), pageHasChangedCounter */

var UNSAVED = { keys: new Set(), checks: [] };

function setUnsaved(key, dirty = true) {
    if (dirty) UNSAVED.keys.add(key); else UNSAVED.keys.delete(key);
}

function addUnsavedCheck(fn) {
    if (typeof fn === 'function' && !UNSAVED.checks.includes(fn)) UNSAVED.checks.push(fn);
}

function hasUnsaved() {
    return UNSAVED.keys.size > 0 || pageHasChangedCounter > 0 || UNSAVED.checks.some(fn => { try { return fn(); } catch { return false; } });
}

function clearUnsaved() {
    UNSAVED.keys.clear();
    pageHasChangedCounter = 0;
}

window.addEventListener('beforeunload', e => {
    if (!hasUnsaved()) return;
    e.preventDefault();
    e.returnValue = '';
});

// --- ältere API (Sendungseditor) ---
var pageHasChangedCounter = 0;
var pageIsLoaded = 0;

function pageHasChanged() {
    if (pageIsLoaded == 0) return;
    pageHasChangedCounter++;
    return 1;
}

function confirmPageLeave() {
    return hasUnsaved() ? "Unsaved changes! Continue?" : null;
}

function pageLeaveHandler() {
    $('div.editor input'   ).change(function () { pageHasChanged() });
    $('div.editor textarea').change(function () { pageHasChanged() });
    $('div.editor select'  ).change(function () { pageHasChanged() });
    pageIsLoaded = 1;
}

function leavePage() {
    clearUnsaved();
    return 1;
}
