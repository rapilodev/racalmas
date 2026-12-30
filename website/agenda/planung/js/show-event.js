// Sendung lesen (show-event.html): Kommentare ein-/ausblenden, Texte kopieren. Nichts ändern.
window.calcms ??= {};
window.calcms.init_show_event = async function(el) {
    // initComponents (default.js) übergibt ein jQuery-Objekt
    const main = el?.jquery ? el.get(0) : (el ?? document.getElementById('content'));
    const eventId = main?.dataset?.eventId;
    await loadLocalization('playout');     // Texte für tr() (all.json, broadcast.json), wie im Editor
    const kind = document.getElementById('event-kind');
    if (kind) kind.outerHTML = calcms.playout.kindChip(kind.dataset.live);
    calcms.playout.renderEventAudio();

    // Kommentare (comment.js): vorladen; Knopf nur, wenn es welche gibt; Klick blendet sie ein und aus
    const button = document.querySelector('button.show-comments');
    const box = document.getElementById(`event_${eventId}_comments`);
    if (button && box && typeof loadComments === 'function') {
        box.hidden = false;
        loadComments(eventId, () => {
            $(box).hide();
            button.hidden = !box.querySelector('table');
        });
        button.addEventListener('click', () => {
            if ($(box).is(':visible')) { $(box).slideUp(); return; }
            $(box).slideDown();
            box.scrollIntoView?.({ behavior: motionBehavior(), block: 'start' });
        });
    }

    // Titelzeile bzw. Rohtexte (Kurztext, Ergänzung, Thema, Beschreibung) in die Zwischenablage
    const texts = document.getElementById('event-texts');
    document.querySelector('.sidebar.action button.copy-heading')?.addEventListener('click', () =>
        copyEventText(eventHeading(texts?.dataset ?? {})));
    document.querySelector('.sidebar.action button.copy-event')?.addEventListener('click', () =>
        copyEvent(eventHeading(texts?.dataset ?? {})));
    document.querySelector('.sidebar.action button.copy-content')?.addEventListener('click', () => {
        const body = (texts?.innerHTML ?? '')
            .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
            .replace(/\n{3,}/g, '\n\n').trim();
        copyEventText(body && body + '\n');
    });
};
