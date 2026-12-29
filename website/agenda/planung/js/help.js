if (window.namespace_help_js) throw "stop"; window.namespace_help_js = true;
"use strict";

// Hilfeseite: Kapitel (h1) als Untermenue (#help-toc, sidebar nav), jede Ueberschrift bekommt eine id.
// Beim Scrollen wird das sichtbare Kapitel im Untermenue markiert.
function helpSlug(text, used) {
    let id = 'help-' + (text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
        .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'section');
    let n = id, i = 2;
    while (used.has(n)) n = `${id}-${i++}`;
    used.add(n);
    return n;
}

function initHelpToc(root, toc) {
    const used = new Set();
    root.querySelectorAll('h1, h2, h3, h4').forEach(h => { if (!h.id) h.id = helpSlug(h.textContent, used); });
    const chapters = [...root.querySelectorAll('h1')];
    toc.innerHTML = chapters.map(h => `<a class="button" href="#${h.id}">${escapeHtml(h.textContent)}</a>`).join('');

    const links = new Map([...toc.querySelectorAll('a')].map(a => [a.getAttribute('href').slice(1), a]));
    const page = document.getElementById('content')?.dataset.pageTitle ?? '';
    const mark = id => {
        links.forEach((a, key) => key === id ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
        if (links.has(id)) setTabTitle(`${page}: ${links.get(id).textContent}`);      // Browser-Tab: sichtbares Kapitel
    };
    if (!chapters.length) return;
    mark(location.hash.slice(1) || chapters[0].id);
    if (!('IntersectionObserver' in window)) return;
    const visible = new Set();
    const io = new IntersectionObserver(entries => {
        entries.forEach(e => e.isIntersecting ? visible.add(e.target.id) : visible.delete(e.target.id));
        const first = chapters.find(h => visible.has(h.id));
        if (first) mark(first.id);
    }, { rootMargin: '0px 0px -70% 0px' });
    chapters.forEach(h => io.observe(h));
}

// init function
window.calcms ??= {};
window.calcms.init_help = function(el) {
    const root = document.getElementById('help'), toc = document.getElementById('help-toc');
    if (root && toc) initHelpToc(root, toc);
    const content = document.getElementById('content');
    if (content) content.tabIndex = 0;    // scrollbarer Bereich, auch ohne Maus
}
