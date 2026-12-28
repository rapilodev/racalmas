/*
 * Einstellungen je Nutzer: Der Server ist massgebend (user_settings.pm, Ansichtseinstellung "ui"), der Browser
 * haelt eine Kopie im localStorage, damit beim Laden nichts aufblitzt. Wird im <head> vor theme.js geladen.
 * Wer einen dieser Werte schreibt, meldet ihn mit window.calcmsPrefs.changed(schluessel).
 * Ohne angemeldeten Nutzer (Ersatzseite, Rollenwechsel) bleibt alles nur im Browser.
 */
(function () {
    var script = document.currentScript;
    var user = script && script.dataset.user;
    if (!user) return;
    var SYNC = /^(calcms|roles|users|user-stats|projects|notify_events|help_texts|schedule-tools)\./;
    var OWNER = 'calcmsprefs.owner', QUEUE = 'calcmsprefs.queue.' + user;
    var server = {}, queue = {}, known = {}, timer = null;
    try { server = JSON.parse(script.dataset.prefs || '{}') || {}; } catch (e) { server = {}; }

    function localKeys() {
        var keys = [];
        for (var i = 0; i < localStorage.length; i++) if (SYNC.test(localStorage.key(i))) keys.push(localStorage.key(i));
        return keys;
    }
    function saveQueue() {
        if (Object.keys(queue).length) localStorage.setItem(QUEUE, JSON.stringify(queue));
        else localStorage.removeItem(QUEUE);
    }
    try {
        var owner = localStorage.getItem(OWNER);
        // anderer Nutzer am selben Browser: nichts von ihm uebernehmen
        if (owner && owner !== user) localKeys().forEach(function (k) { localStorage.removeItem(k); });
        queue = JSON.parse(localStorage.getItem(QUEUE) || '{}') || {};
        localKeys().forEach(function (k) {
            if (k in server || k in queue) return;
            // noch nie gespeichert: ins Konto uebernehmen; anderswo entfernt: auch hier entfernen
            if (owner === user && Object.keys(server).length) localStorage.removeItem(k);
            else queue[k] = localStorage.getItem(k);
        });
        Object.keys(server).forEach(function (k) {
            if (SYNC.test(k) && !(k in queue)) localStorage.setItem(k, server[k]);
        });
        localStorage.setItem(OWNER, user);
        localKeys().forEach(function (k) { known[k] = localStorage.getItem(k); });
        saveQueue();
    } catch (e) { return; }     // localStorage gesperrt

    function flush() {
        clearTimeout(timer);
        if (!Object.keys(queue).length) return;
        var sent = JSON.stringify(queue), values = JSON.parse(sent);
        fetch('user-prefs.cgi', {
            method: 'POST', credentials: 'same-origin', keepalive: true, headers: { Accept: 'application/json' },
            body: new URLSearchParams({ action: 'save', value: sent })
        }).then(function (r) { return r.ok ? r.json() : null; }).then(function (answer) {
            if (!answer || answer.error) return;     // bleibt vorgemerkt, naechster Versuch beim naechsten Laden
            Object.keys(values).forEach(function (k) { if (queue[k] === values[k]) delete queue[k]; });
            saveQueue();
        }).catch(function () { /* offline: bleibt vorgemerkt */ });
    }
    function later() { clearTimeout(timer); timer = setTimeout(flush, 600); }
    window.calcmsPrefs = {
        changed: function (key) {
            if (!SYNC.test(key)) return;
            try {
                var value = localStorage.getItem(key);
                if (value === (key in known ? known[key] : null)) return;
                known[key] = value;
                queue[key] = value;     // null = entfernt
                saveQueue();
                later();
            } catch (e) { /* localStorage gesperrt */ }
        }
    };
    window.addEventListener('pagehide', flush);
    later();
})();
