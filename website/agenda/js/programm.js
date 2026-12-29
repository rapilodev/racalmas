// Eigenstaendige Programmseite ohne Wirt: laedt, was aggregate.cgi nicht schon eingesetzt hat.
// Laeuft nach calcms.cust.js (Reihenfolge der script-Elemente), das die Adressen setzt.
document.addEventListener('DOMContentLoaded', function() {
    // ein Platzhalter enthaelt nur Text, eingesetzter Inhalt enthaelt Elemente
    function fill(id, url, callback) {
        // Bausteine aus calcms-widgets.js laden sich selbst
        if (document.getElementById(id)?.tagName.startsWith('CALCMS-')) return;
        var content = calcms.content(id);
        if (content && content.children.length === 0) calcms.updateContainer(id, url, callback);
    }

    // ohne Sendungen liefert die Liste nur den Rahmen fuer die kommenden Sendungen
    function showComingShows() {
        if (document.querySelector('calcms-schedule')) return;
        calcms.initDayBar();
        fill('coming_shows', calcms.agendaUrl + 'playlistLong/');
    }

    fill('calcms_list', calcms.agendaUrl + 'events/today/', showComingShows);
    fill('calcms_menu', calcms.agendaUrl + 'menu/today/');
    // ohne Datum zeigt der Kalender den ersten Monat mit Sendungen (sv-SE: JJJJ-MM-TT)
    fill('calcms_calendar', calcms.agendaUrl + 'calendar/' + new Date().toLocaleDateString('sv-SE') + '/');
    showComingShows();

    var form = !document.querySelector('calcms-search') && calcms.find('#calcms_search form');
    if (form) form.addEventListener('submit', function(event) {
        event.preventDefault();
        var search = calcms.content('calcms_search_field').value.trim();
        if (search === '') return;
        var archive = calcms.content('calcms_archive').checked ? 1 : 0;
        calcms.searchEvents({ search: search, archive: archive });
    });
});
