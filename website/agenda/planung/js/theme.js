/*
 * Darstellung: Modus ("light", "dark" oder wie das System = kein Eintrag), Farbprofil, Schriftgröße und Abstände.
 * Wird im <head> vor dem CSS geladen und setzt <html data-theme="light|dark" data-palette="..." data-size="..." data-density="...">, damit nichts aufblitzt.
 * Die Farben je Profil stehen in css/default.css. Die Wahl wird je Nutzer gespeichert (js/user-prefs.js) und gilt in allen offenen Tabs.
 */
(function () {
    var KEY = 'calcms.theme', PALETTE_KEY = 'calcms.palette', SIZE_KEY = 'calcms.size', DENSITY_KEY = 'calcms.density';
    var SIZES = ['klein', 'normal', 'gross', 'sehr-gross'], DENSITIES = ['kompakt', 'normal', 'luftig'];
    var PALETTES = ['klar', 'sand', 'wald', 'kontrast', 'farbsicht', 'klassisch'];     // der erste ist der Standard
    var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    function read(key) {
        try { return localStorage.getItem(key); } catch (e) { return null; }
    }
    function write(key, value) {
        try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch (e) { /* privater Modus */ }
        if (window.calcmsPrefs) window.calcmsPrefs.changed(key);
    }
    function stored() { var t = read(KEY); return t === 'light' || t === 'dark' ? t : ''; }
    function palette() { var p = read(PALETTE_KEY); return PALETTES.indexOf(p) >= 0 ? p : PALETTES[0]; }
    function choice(key, list) { var v = read(key); return list.indexOf(v) >= 0 ? v : 'normal'; }
    function size() { return choice(SIZE_KEY, SIZES); }
    function density() { return choice(DENSITY_KEY, DENSITIES); }
    function store(key, list, v) { write(key, v !== 'normal' && list.indexOf(v) >= 0 ? v : ''); apply(); }
    function system() { return media && media.matches ? 'dark' : 'light'; }
    function apply() {
        document.documentElement.setAttribute('data-theme', stored() || system());
        document.documentElement.setAttribute('data-palette', palette());
        document.documentElement.setAttribute('data-size', size());
        document.documentElement.setAttribute('data-density', density());
        window.dispatchEvent(new Event('calcms:appearance'));     // Ansichten mit berechneten Massen zeichnen neu
    }
    apply();
    if (media && media.addEventListener) media.addEventListener('change', apply);   // Systemwechsel
    window.addEventListener('storage', function (e) { if ([KEY, PALETTE_KEY, SIZE_KEY, DENSITY_KEY].indexOf(e.key) >= 0) apply(); }); // andere Tabs
    window.calcmsTheme = {
        get: stored,   // '' = System
        set: function (t) { write(KEY, t === 'light' || t === 'dark' ? t : ''); apply(); },
        palettes: PALETTES,
        getPalette: palette,
        setPalette: function (p) { write(PALETTE_KEY, PALETTES.indexOf(p) > 0 ? p : ''); apply(); },
        sizes: SIZES,
        getSize: size,
        setSize: function (v) { store(SIZE_KEY, SIZES, v); },
        densities: DENSITIES,
        getDensity: density,
        setDensity: function (v) { store(DENSITY_KEY, DENSITIES, v); }
    };
})();
