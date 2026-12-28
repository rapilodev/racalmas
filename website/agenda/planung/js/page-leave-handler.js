if (window.namespace_page_leave_js) throw "stop"; window.namespace_page_leave_js = true;
"use strict";

/* Ungespeicherte Änderungen – einzige Stelle mit beforeunload-Warnung.
   setUnsaved(key, dirty)   Änderung eines Bereichs melden/zurücknehmen (z. B. 'template', 'schedule_12')
   addUnsavedCheck(fn)      zusätzliche Prüfung, fn() === true heißt "ungespeichert" (z. B. Warteschlangen)
   hasUnsaved()             gibt es ungespeicherte Änderungen?
   clearUnsaved()           alles als gespeichert markieren (vor bewusstem Verlassen)
   leavePage()              wie clearUnsaved, vor dem Wechsel der Seite */

var UNSAVED = { keys: new Set(), checks: [] };

function setUnsaved(key, dirty = true) {
    if (dirty) UNSAVED.keys.add(key); else UNSAVED.keys.delete(key);
    showUnsaved();
}

function showUnsaved() {
    renderPageStatus();        // js/page-head.js: "nicht gespeichert"
    const dirty = UNSAVED.keys.size > 0;
    document.querySelectorAll('[data-shortcut="mod+s"]').forEach(button => {
        button.classList.toggle('dirty', dirty);
        if (dirty) button.setAttribute('aria-description', uiText('unsaved')); else button.removeAttribute('aria-description');
    });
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
    showUnsaved();
}

window.addEventListener('beforeunload', e => {
    if (!hasUnsaved()) return;
    e.preventDefault();
    e.returnValue = '';
});

// Sendungs-Editor: vom Server vorbelegte, noch nicht gespeicherte Änderung (edit-event.html forced_change)
var pageHasChangedCounter = 0;

function leavePage() {
    clearUnsaved();
    return 1;
}
