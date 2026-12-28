/*
 * Darstellung: Modus ("light", "dark" oder wie das System = kein Eintrag) und Farbprofil.
 * Wird im <head> vor dem CSS geladen und setzt <html data-theme="light|dark" data-palette="...">, damit nichts aufblitzt.
 * Die Farben je Profil stehen in css/default.css. Die Wahl gilt für diesen Browser (localStorage) und alle offenen Tabs.
 */
(function () {
    var KEY = 'calcms.theme', PALETTE_KEY = 'calcms.palette';
    var PALETTES = ['klar', 'sand', 'wald', 'kontrast', 'farbsicht', 'klassisch'];     // der erste ist der Standard
    var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    function read(key) {
        try { return localStorage.getItem(key); } catch (e) { return null; }
    }
    function write(key, value) {
        try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch (e) { /* privater Modus */ }
    }
    function stored() { var t = read(KEY); return t === 'light' || t === 'dark' ? t : ''; }
    function palette() { var p = read(PALETTE_KEY); return PALETTES.indexOf(p) >= 0 ? p : PALETTES[0]; }
    function system() { return media && media.matches ? 'dark' : 'light'; }
    function apply() {
        document.documentElement.setAttribute('data-theme', stored() || system());
        document.documentElement.setAttribute('data-palette', palette());
    }
    apply();
    if (media && media.addEventListener) media.addEventListener('change', apply);   // Systemwechsel
    window.addEventListener('storage', function (e) { if (e.key === KEY || e.key === PALETTE_KEY) apply(); }); // andere Tabs
    window.calcmsTheme = {
        get: stored,   // '' = System
        set: function (t) { write(KEY, t === 'light' || t === 'dark' ? t : ''); apply(); },
        palettes: PALETTES,
        getPalette: palette,
        setPalette: function (p) { write(PALETTE_KEY, PALETTES.indexOf(p) > 0 ? p : ''); apply(); }
    };
})();
