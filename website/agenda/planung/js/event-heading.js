// Überschrift für "In Zwischenablage kopieren" (Sendungs-Editor und Leseansicht), nur gesetzte Bestandteile:
// Start - Sendereihe - Titel - Titel (Redaktion) #Folge+Wiederholung
function eventHeading({ start, series, title, userTitle, episode, recurrence }) {
    const clean = v => (v ?? '').trim();
    const date = parseDateTime(clean(start));
    const head = [date && `${formatDate(date)} ${formatTime(date)}`, clean(series), clean(title), clean(userTitle)]
        .filter(Boolean).join(' - ');
    const number = clean(episode) ? `#${clean(episode)}${clean(recurrence)}` : '';
    return [head, number].filter(Boolean).join(' ');
}

// Text in die Zwischenablage und Rückmeldung (Editor und Leseansicht)
async function copyEventText(text) {
    if (!text.trim()) return showWarn(tr('label_nothing_to_copy'));
    try {
        await navigator.clipboard.writeText(text);
    } catch (e) {
        const area = Object.assign(document.createElement('textarea'), { value: text });
        document.body.appendChild(area);
        area.select();
        const copied = document.execCommand('copy');
        area.remove();
        if (!copied) return showError(String(e));
    }
    showInfo(tr('label_copied'));
}

// "Sendung kopieren": lesbar ist nur die Überschrift, der Verweis auf die Sendung steckt unsichtbar in text/html.
// Beim Einfügen (js/edit-event.js) liest der Server alles Weitere selbst, mit den Rechten des Nutzers.
async function copyEvent(heading) {
    if (hasUnsaved()) return showWarn(tr('label_save_first'));
    const ref = [getProjectId(), getStudioId(), getUrlParameter('series_id'), getUrlParameter('event_id')].join(',');
    const html = Object.assign(document.createElement('div'), { textContent: heading });
    html.dataset.calcmsEvent = ref;
    const data = { 'text/plain': heading, 'text/html': html.outerHTML };
    try {
        const blobs = Object.entries(data).map(([type, value]) => [type, new Blob([value], { type })]);
        await navigator.clipboard.write([new ClipboardItem(Object.fromEntries(blobs))]);
    } catch (e) {
        const onCopy = event => {
            Object.entries(data).forEach(([type, value]) => event.clipboardData.setData(type, value));
            event.preventDefault();
        };
        document.addEventListener('copy', onCopy, { once: true });
        const copied = document.execCommand('copy');
        document.removeEventListener('copy', onCopy);
        if (!copied) return showError(String(e));
    }
    showInfo(tr('label_copied'));
}
