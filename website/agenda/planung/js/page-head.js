if (window.namespace_page_head_js) throw "stop"; window.namespace_page_head_js = true;
"use strict";

/* Kopfzeile über dem Inhalt (#page-head, templates/default.html): Wo bin ich?
     Sendereihen › Klangräume - Neue Musik › Ausgabe 3 #3 · Di, 22.12.2026 20:00        [veröffentlicht] [?]
   Erster Teil ist der Bereich aus dem Hauptmenü (nav.js Nav.section), der Rest kommt von <main id="content">:
     data-crumb-series   Name der Sendereihe        (Link zu ihren Sendungen, series_id aus der URL)
     data-crumb-series-title  Untertitel der Sendereihe, grau dahinter
     data-crumb-event    Name der Sendung           (Link zum Editor, event_id aus der URL), dazu data-tab-date
     data-crumb-page     Name der Seite; ohne Angabe der Seitentitel (title), außer bei Sendereihe oder Sendung
     data-event-status   draft | unpublished | published | archived: Status rechts
   Der letzte Teil ist die aktuelle Seite und kein Link. Nach Änderungen: setCrumb({ event: '…' }) bzw. setEventStatus(). */

Object.assign(UI_TEXTS.de, { back_to: 'Zurück: {0}', back: 'Zurück', unsaved: 'nicht gespeichert', status_draft: 'Entwurf', status_published: 'veröffentlicht', status_unpublished: 'nicht veröffentlicht', status_archived: 'archiviert' });
Object.assign(UI_TEXTS.en, { back_to: 'Back: {0}', back: 'Back', unsaved: 'not saved', status_draft: 'draft', status_published: 'published', status_unpublished: 'not published', status_archived: 'archived' });
Object.assign(UI_TEXTS.es, { back_to: 'Volver: {0}', back: 'Volver', unsaved: 'sin guardar', status_draft: 'borrador', status_published: 'publicado', status_unpublished: 'no publicado', status_archived: 'archivado' });
Object.assign(UI_TEXTS.fr, { back_to: 'Retour : {0}', back: 'Retour', unsaved: 'non enregistré', status_draft: 'brouillon', status_published: 'publié', status_unpublished: 'non publié', status_archived: 'archivé' });

var STATUS_BADGE = { draft: 'badge-warn', published: 'badge-ok', archived: 'badge-ok', unpublished: '' };
var _pageTitle = '';

function pageCrumbs() {
    const main = document.getElementById('content');
    const d = main?.dataset ?? {};
    const param = name => getUrlParameter(name) ?? '';
    const link = (file, params) => `${file}?${new URLSearchParams({ ...contextIds(), ...params })}`;
    const crumbs = [];

    const section = Nav.section();
    if (section) crumbs.push({ text: section.querySelector('.label')?.textContent, href: section.href });
    if (d.crumbSeries) crumbs.push({ text: d.crumbSeries, detail: d.crumbSeriesTitle, href: link('list-events.cgi', { series_id: param('series_id') }) });
    if (d.crumbEvent) crumbs.push({
        text: d.crumbEvent,
        detail: d.tabDate ? DTF.datetime(d.tabDate) : '',
        href: link('broadcast.cgi', { action: 'edit', series_id: param('series_id'), event_id: param('event_id') }),
    });
    const page = d.crumbPage ?? (d.crumbSeries || d.crumbEvent ? '' : _pageTitle);
    // Seite des Hauptmenüs selbst: ihr Titel wiederholt nur den Menüpunkt
    const isSection = section && !d.crumbPage && !d.crumbSeries && !d.crumbEvent && samePage(section.href);
    if (page && !isSection) crumbs.push({ text: page });
    return crumbs.filter(c => c.text?.trim());
}

// zeigt href auf die aktuelle Seite (gleiche Datei; action nur, wenn der Link eine nennt)?
function samePage(href) {
    const a = new URL(href, location.href), here = new URL(location.href);
    const action = a.searchParams.get('action');
    return controllerOf(a.pathname) === controllerOf(here.pathname) && (!action || action === here.searchParams.get('action'));
}

function renderPageHead() {
    const el = document.getElementById('breadcrumb');
    if (!el) return;
    const crumbs = pageCrumbs();
    const list = document.createElement('ol');
    crumbs.forEach((c, i) => {
        const last = i === crumbs.length - 1;
        const li = document.createElement('li');
        const item = document.createElement(last ? 'h1' : 'a');    // die Seite ist die Hauptueberschrift
        if (last) item.setAttribute('aria-current', 'page'); else item.href = c.href;
        item.textContent = c.text;
        item.title = [c.text, c.detail].filter(Boolean).join(' · ');
        li.append(item);
        if (c.detail) li.append(Object.assign(document.createElement('span'), { className: 'detail', textContent: c.detail }));
        list.append(li);
    });
    el.replaceChildren(list);
    renderPageStatus();
    markNavTitle();
    markEventInNav();
}

function setCrumb({ series, event, page } = {}) {
    const d = document.getElementById('content')?.dataset;
    if (!d) return;
    if (series !== undefined) d.crumbSeries = series;
    if (event !== undefined) d.crumbEvent = event;
    if (page !== undefined) d.crumbPage = page;
    renderPageHead();
}

function setEventStatus(status) {
    const d = document.getElementById('content')?.dataset;
    if (d) d.eventStatus = status;
    renderPageStatus();
}

// Status der Sendung und "nicht gespeichert" (page-leave-handler.js ruft bei jeder Änderung auf)
function renderPageStatus() {
    const el = document.getElementById('page-status');
    if (!el) return;
    const status = document.getElementById('content')?.dataset.eventStatus;
    const badges = [];
    if (hasUnsaved()) badges.push(['badge-danger', uiText('unsaved')]);
    if (status in STATUS_BADGE) badges.push([STATUS_BADGE[status], uiText('status_' + status)]);
    el.replaceChildren(...badges.map(([cls, text]) =>
        Object.assign(document.createElement('span'), { className: `badge ${cls}`.trim(), textContent: text })));
}

// Untermenü der Sendereihe: Die Sendung steht als eigene Zeile unter "Sendungen" und ist die markierte Seite
/* Kopf des Untermenüs: zu welchem Listeneintrag die Unterseiten gehören. Sendereihe aus data-crumb-series,
   sonst data-nav-title (Projekt, Studio). Ohne gewählten Eintrag kein Kopf. */
function markNavTitle() {
    const d = document.getElementById('content')?.dataset ?? {};
    const name = (d.crumbSeries || d.navTitle || '').trim();
    const bar = document.querySelector('.sidebar.nav');
    let head = document.getElementById('nav-title');
    if (!name || !bar) return head?.remove();
    head ??= Object.assign(document.createElement('div'), { id: 'nav-title' });
    head.textContent = name;
    head.title = [name, d.crumbSeriesTitle].filter(Boolean).join(' · ');
    if (bar.firstElementChild !== head) bar.prepend(head);
}

function markEventInNav() {
    const name = document.getElementById('content')?.dataset.crumbEvent;
    const parent = document.querySelector('.sidebar.nav a.button[aria-current]');
    if (!name || !parent) return;
    parent.setAttribute('aria-current', 'true');
    let item = document.getElementById('nav-event');
    if (!item) {
        item = Object.assign(document.createElement('a'), { id: 'nav-event' });
        parent.after(item);
    }
    item.textContent = name;
    item.title = name;
    const params = new URLSearchParams(location.search);
    item.href = 'broadcast.cgi?' + new URLSearchParams({ action: 'edit', ...contextIds(), series_id: params.get('series_id') ?? '', event_id: params.get('event_id') ?? '' });
    const sub = [...document.querySelectorAll('.sidebar.nav a.nav-of-event')]
        .find(a => controllerOf(new URL(a.href, location.href).pathname) === controllerOf(location.pathname));
    sub?.setAttribute('aria-current', 'page');
    item.setAttribute('aria-current', sub ? 'true' : 'page');
}

// Knopf "Zurück" oben im Menü: nennt das Ziel, z. B. "Zurück: 4.1. – 10.1. Kalender" (history.js backTarget)
function labelBackButton() {
    const button = document.getElementById('nav-collapse');
    if (!button) return;
    const title = pageTitleOf(backTarget());
    const text = title ? uiText('back_to', title) : uiText('back');
    button.title = text;
    button.setAttribute('aria-label', text);
    const label = button.querySelector('.label');
    if (label) label.textContent = text;
}

// Sprunglink zum Inhalt (ohne #content in der Adresse, das stoerte den Seitenstapel)
document.addEventListener('click', e => {
    if (!e.target.closest?.('a.skip-link')) return;
    e.preventDefault();
    const content = document.getElementById('content');
    if (!content) return;
    if (!content.hasAttribute('tabindex')) content.tabIndex = -1;
    content.focus();
});
