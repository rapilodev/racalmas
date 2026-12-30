// Umschalter fuer die Demo-Designs aus designs/list.js, ohne Neuladen. Laeuft ohne defer im Kopf (nach list.js),
// damit die Seite gleich im gewaehlten Design erscheint. ?design=<name> waehlt per Adresse; die Wahl bleibt in
// diesem Browser gespeichert.
(function () {
    'use strict';

    const list = window.calcmsDesignList || [];
    const base = new URL('../designs/', document.currentScript.src).href;
    const KEY = 'calcms-design';
    const root = document.documentElement;
    const buttons = [];
    const modules = new Map(), loading = new Map();
    const find = name => list.find(design => design.name === name);
    let current = null, sheet = null;

    function apply(name) {
        const design = find(name) || list[0];
        if (!design || design === current) return;
        const first = !current;
        current = design;
        root.dataset.design = design.name;

        const link = sheet = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = base + design.name + '/page.css';
        link.dataset.designPage = design.name;
        link.setAttribute('blocking', 'render');
        const loaded = () => {
            // das alte Design erst entfernen, wenn das neue da ist, sonst blitzt die Seite ungestaltet auf
            if (link !== sheet) return link.remove();
            document.querySelectorAll('link[data-design-page]').forEach(other => other !== link && other.remove());
            root.style.visibility = '';
        };
        link.addEventListener('load', loaded);
        link.addEventListener('error', loaded);
        if (first) {
            root.style.visibility = 'hidden';
            setTimeout(() => root.style.visibility = '', 2000);
        }
        document.head.append(link);

        buttons.forEach(button => button.setAttribute('aria-pressed', String(button.value === design.name)));
        document.dispatchEvent(new CustomEvent('calcms-design', { detail: design.name }));
    }

    window.calcmsDesigns = {
        current: () => current || {},
        url: (name, file) => base + name + '/' + file,
        // design.js eines Designs meldet hier { activate(page), deactivate(page) } an
        register: (name, module) => modules.set(name, module),
        load(name) {
            if (!find(name)?.script) return Promise.resolve(null);
            if (!loading.has(name)) {
                loading.set(name, new Promise(done => {
                    const script = document.createElement('script');
                    script.src = base + name + '/design.js';
                    script.addEventListener('load', () => done(modules.get(name) || null));
                    script.addEventListener('error', () => done(null));
                    document.head.append(script);
                }));
            }
            return loading.get(name);
        },
    };

    function remember(name) {
        try { localStorage.setItem(KEY, name); } catch (error) { /* ohne Speicher gilt die Wahl nur jetzt */ }
    }

    const asked = new URLSearchParams(location.search).get('design');
    let stored = null;
    try { stored = localStorage.getItem(KEY); } catch (error) { /* gesperrt */ }
    if (find(asked)) remember(asked);
    apply(find(asked) ? asked : stored);

    document.addEventListener('DOMContentLoaded', () => {
        if (list.length < 2) return;
        const bar = document.createElement('div');
        bar.className = 'design-switch page-width';
        bar.setAttribute('role', 'group');
        bar.setAttribute('aria-label', 'Design');
        const label = document.createElement('span');
        label.textContent = 'Design';
        bar.append(label);
        for (const design of list) {
            const button = document.createElement('button');
            button.type = 'button';
            button.value = design.name;
            button.textContent = design.title || design.name;
            button.setAttribute('aria-pressed', String(design === current));
            button.addEventListener('click', () => {
                // sonst haette die Adresse beim naechsten Laden wieder Vorrang
                const url = new URL(location.href);
                if (url.searchParams.has('design')) {
                    url.searchParams.delete('design');
                    history.replaceState(history.state, '', url);
                }
                remember(design.name);
                apply(design.name);
            });
            buttons.push(button);
            bar.append(button);
        }
        document.querySelector('.page-header')?.before(bar);
    });
}());
