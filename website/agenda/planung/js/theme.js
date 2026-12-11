/*
 * Farbschema: "light", "dark" oder wie das System (kein Eintrag).
 * Wird im <head> vor dem CSS geladen und setzt <html data-theme="light|dark">, damit nichts aufblitzt.
 * Die Wahl gilt für diesen Browser (localStorage) und alle offenen Tabs.
 */
(function () {
    var KEY = 'calcms.theme';
    var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    function stored() {
        try { var t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : ''; } catch (e) { return ''; }
    }
    function apply() {
        var t = stored() || (media && media.matches ? 'dark' : 'light');
        document.documentElement.setAttribute('data-theme', t);
    }
    apply();
    if (media && media.addEventListener) media.addEventListener('change', apply);   // Systemwechsel
    window.addEventListener('storage', function (e) { if (e.key === KEY) apply(); }); // andere Tabs
    window.calcmsTheme = {
        get: stored,   // '' = System
        set: function (t) {
            try { if (t === 'light' || t === 'dark') localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch (e) { /* privater Modus */ }
            apply();
        }
    };
})();
