// Eigenstaendige Programmseite ohne Wirt: laedt, was aggregate.cgi nicht schon eingesetzt hat.
// Laeuft nach calcms.cust.js (Reihenfolge der script-Elemente), das die Adressen setzt.
document.addEventListener('DOMContentLoaded', function() {
    // ein Platzhalter enthaelt nur Text, eingesetzter Inhalt enthaelt Elemente
    function fill(id, url, callback) {
        var elem = document.getElementById(id);
        if (elem && elem.children.length === 0) calcms.updateContainer(id, url, callback);
    }

    // ohne Sendungen liefert die Liste nur den Rahmen fuer die kommenden Sendungen
    function showComingShows() {
        fill('coming_shows', '/agenda/playlistLong/');
    }

    fill('calcms_list', '/agenda/events/today/', showComingShows);
    fill('calcms_menu', '/agenda/menu/today/');
    fill('calcms_calendar', '/agenda/calendar/');
    showComingShows();

    var form = document.getElementById('calcms_search');
    if (form) form.addEventListener('submit', function(event) {
        event.preventDefault();
        var search = document.getElementById('calcms_search_field').value.trim();
        if (search === '') return;
        var archive = document.getElementById('calcms_archive').checked ? 1 : 0;
        calcms.searchEvents({ search: search, archive: archive });
    });
});
