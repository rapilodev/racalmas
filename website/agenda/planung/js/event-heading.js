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
