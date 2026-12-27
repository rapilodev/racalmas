// Sendung lesen (show-event.html): Kommentare ein-/ausblenden, Texte kopieren. Nichts ändern.
window.calcms ??= {};
window.calcms.init_show_event = async function(el) {
    // initComponents (default.js) übergibt ein jQuery-Objekt
    const main = el?.jquery ? el.get(0) : (el ?? document.getElementById('content'));
    const eventId = main?.dataset?.eventId;
    await loadLocalization('playout');     // Texte für tr() (all.po, broadcast.po), wie im Editor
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
            box.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
        });
    }

    // Rohtexte (Kurztext, Ergänzung, Thema, Beschreibung) in die Zwischenablage
    document.querySelector('.sidebar.action button.copy-texts')?.addEventListener('click', async () => {
        const texts = document.getElementById('event-texts');
        const body = (texts?.innerHTML ?? '')
            .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
            .replace(/\n{3,}/g, '\n\n').trim();
        const text = [eventHeading(texts?.dataset ?? {}), body].filter(Boolean).join('\n\n') + '\n';
        try {
            await navigator.clipboard.writeText(text);
            showInfo(tr('label_copied'));
        } catch (e) {
            showError(String(e));
        }
    });
};
