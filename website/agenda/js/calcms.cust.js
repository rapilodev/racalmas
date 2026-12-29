var calcms_settings = new Array();

(function(calcms) {

    // show current project
    calcms.selectProject = function selectProject() {
        var project = calcms.getProject();
        console.log("project=" + project)

        calcms.clearOnChangeArchive();
        calcms.showProjectSeriesNames(project);
        calcms.selectFirstOption('#calcms_series_name_'
                + calcms.getJsName(project));
    }

    // search events
    calcms.selectSearchEventListener = function selectSearchEventListener() {
        var project = calcms.getProject();
        calcms.searchEvents({
            project : project,
            search : calcms.getSearchElement()?.value,
            archive : calcms.isArchive()
        });
        calcms.selectFirstOption('#calcms_series_name_'
                + calcms.getJsName(project));

        calcms.registerOnChangeArchive(function() {
            calcms.searchEvents({
                project : project,
                search : calcms.getSearchElement()?.value,
                archive : calcms.isArchive()
            });
        })
    }

    // show events for selected series of project
    calcms.selectSeries = function selectSeries(project, seriesName) {
        calcms.searchEvents({
            project : project,
            series : seriesName,
            archive : calcms.isArchive()
        });
        calcms.resetSearch();

        calcms.registerOnChangeArchive(function() {
            calcms.searchEvents({
                project : project,
                series: seriesName,
                archive : calcms.isArchive()
            });
        });
    }

    // calendar events
    calcms.selectMonthEventListener = function selectMonthEventListener(month) {
        calcms.showCalendarAndEventsByMonth(month);
    }

    calcms.selectWeekdayEventListener = function selectWeekdayEventListener(
            start_date, end_date, weekday) {
        calcms.showEventsByWeekday(start_date, end_date, weekday);
    }

    calcms.selectDateRangeEventListener = function selectDateRangeEventListener(
            from, till) {
        calcms.showEventsByDateRange(from, till);
    }

    calcms.selectDateEventListener = function selectDateEventListener(date) {
        calcms.showEventsByDate(date);
    }

    // initial initialize
    function initCalcms() {
        calcms.set('base_url', '');
        // Adresse des Livestreams fuer den Play-Knopf der Kopfzeile (leer: kein Knopf)
        calcms.set('stream_url', '');
        calcms.set('stream_label', '');

        calcms.set('calendar_url', '/agenda/kalender');
        calcms.set('menu_url', '/agenda/menu');

        calcms.set('events_url', '/agenda/sendungen');
        calcms.set('list_url', '/agenda/sendung');
        calcms.set('next_episode_url', '/programm/event/next_episode');
        calcms.set('prev_episode_url', '/programm/event/previous_episode');

        calcms.set('ical_url', '/agenda/ical');
        calcms.set('feed_url', '/agenda/feed/');
        calcms.set('playlist_url', '/agenda/playlist/');

        calcms.set('search_url', '/agenda/');
        calcms.set('series_name_url', '/agenda/series/');

        calcms.set('comments_url', '/agenda/kommentare/');
        calcms.set('add_comment_url', '/agenda/kommentar_neu/');
        calcms.set('newest_comments_url', '/agenda/neueste_kommentare/');
        return true;
    }

    var loadedSearchComponents = 0;
    // load projects, series and show search fields
    // remove empty projects if series have been loaded
    calcms.showAdvancedSearch = function showAdvancedSearch(id) {
        searchReady = 0;
        url = calcms.get('series_name_url');
        calcms.updateContainer('calcms_series_names', url, function() {
            calcms.selectProject();
            loadedSearchComponents++;
            if (loadedSearchComponents == 2) {
                calcms.removeEmptyProjects();
            }
        });
    }

    calcms.insertDeskNextShows = function insertDeskNextShows(desk) {
        var url = '/agenda/suche/all/' + desk + '/kommende/';
        calcms.updateContainer('showDesk', url);
        return false;
    }

    calcms.insertDeskPrevShows = function insertDeskPrevShows(desk) {
        var url = '/agenda/suche/all/' + desk + '/vergangene/';
        calcms.updateContainer('showDesk', url);
        return false;
    }

    calcms.insertEditors = function insertEditors() {
        var url = document.location.href;

        var mapping = {
            "studio\-ansage" : "/agenda/redaktionen-studio-ansage",
            "studio\-pi\-radio" : "/agenda/redaktionen-piradio",
            "studio\-frb" : "/agenda/redaktionen-frb",
            "studio\-colabo" : "/agenda/redaktionen-colabo-radio",
            "studio\-frrapo" : "/agenda/redaktionen-frrapo"
        };

        for ( var key in mapping) {
            var editorsUrl = mapping[key];
            var pattern = new RegExp(key);
            var matchs = pattern.exec(url);
            if ((matchs != null) && (matchs.length > 0)) {
                document.querySelectorAll('div.entry-content').forEach(e => e.insertAdjacentHTML('beforeend', '<div id="result"> </div>'));
                calcms.updateContainer("result", editorsUrl);
            }
        }
    }

    function initSearch() {
        const base = calcms.content('calcms_search_show_details');
        if (!base || base.querySelector('#plus')) return;
        base.insertAdjacentHTML('beforeend', '<span id="plus"> ▼ </span>');
        base.insertAdjacentHTML('afterbegin', '<span id="plus"></span>');
    }

    var isCalcms = false;
    function initWordpress() {
        document.querySelectorAll('header.entry-header h1').forEach(h1 => {
            if (h1.textContent == "Programm") isCalcms = true;
        });
        document.querySelectorAll('div.site-info').forEach(e => e.remove());

        if (isCalcms == false) {
            for (const id of ['calcms_calendar', 'calcms_menu', 'calcms_search', 'calcms_playlist', 'calcms_newest_comments'])
                document.getElementById(id)?.parentElement?.parentElement?.remove();
        }
    }

    // Kopfzeile vor die Programmliste setzen, falls die Seite keine eigene enthält
    function initHeader() {
        const list = document.getElementById('calcms_list');
        if (!list || document.querySelector('calcms-header')) return;
        const header = document.createElement('calcms-header');
        header.setAttribute('stream', calcms.get('stream_url'));
        header.setAttribute('label', calcms.get('stream_label'));
        list.before(header);
    }

    // ?suche=... zeigt die Treffer; die Adresse kann man teilen und mit Zurück verlassen
    function initQuery() {
        const search = new URLSearchParams(location.search).get('suche');
        if (!search || !calcms.content('calcms_list')) return false;
        calcms.searchEvents({ search: search });
        return true;
    }

    // Öffentliche Seiten laden planung/js/datetime.js nicht (Admin-Bereich),
    // daher hier die zwei benötigten Helfer in derselben Form wie dort.
    // Date -> "YYYY-MM-DD"
    function formatDate(date) {
        var pad2 = function(n){ return String(n).padStart(2, '0') };
        return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
    }

    // "YYYY-MM-DD" -> lokales Date (new Date("YYYY-MM-DD") wäre UTC)
    function parseDate(s) {
        var p = String(s).split('-').map(Number);
        return new Date(p[0], p[1] - 1, p[2]);
    }

    function scrollTo(elem, offset){
        if (elem) window.scrollTo(0, elem.getBoundingClientRect().top + window.scrollY + (offset || 0));
    }

    // Link vor (first) oder hinter die Liste setzen; vorhandenen derselben Art ersetzen
    function addLink(target, kind, first, href, text) {
        calcms.findAll('a.' + kind).forEach(a => a.remove());
        const link = document.createElement('a');
        link.className = kind;
        link.href = href;
        link.textContent = text;
        if (first) target.prepend(link); else target.append(link);
        return link;
    }

    // Zeitraum in der Seite nachladen; mit Zusatztaste oder mittlerer Maustaste folgt der Browser dem Link
    function addSection(kind, first, from, till, text, insert) {
        const lists = calcms.findAll('div.events-base');
        const target = lists[first ? 0 : lists.length - 1];
        if (!target) return;
        const range = formatDate(from) + '_' + formatDate(till) + '.html';
        const link = addLink(target, kind, first, '/programm/kalender/' + range, text);
        link.addEventListener('click', async event => {
            if (event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            const response = await fetch('/programm/events/' + range);
            if (!response.ok) return window.location = link.href;
            const page = new DOMParser().parseFromString(await response.text(), 'text/html');
            const loaded = page.querySelector('div.events-base');
            if (loaded) insert(target, link, loaded);
        });
    }

    function addPrevSection(till){
        const from = new Date(till.getTime());
        from.setDate(from.getDate() - 2);
        addSection('load-prev', true, from, till, 'davor…', (target, link, loaded) => {
            const offset = link.getBoundingClientRect().top;
            target.before(loaded);
            addPrevSection(from);
            scrollTo(target.querySelector('.date') || target, -offset);
        });
    }

    function addNextSection(last){
        const from = new Date(last.getTime());
        from.setDate(from.getDate() + 1);
        const till = new Date(from.getTime());
        till.setDate(till.getDate() + 2);
        addSection('load-next', false, from, till, 'danach…', (target, link, loaded) => {
            target.after(loaded);
            till.setDate(till.getDate() - 1);
            addNextSection(till);
        });
    }

    // Tagesleiste ueber der Programmliste: heute und die fuenf Tage danach, gleiche Ziele wie im Kalender
    calcms.initDayBar = function initDayBar() {
        const list = calcms.find('div.events-base');
        if (!list || !window.location.href.match(/programm/) || calcms.find('nav.day-bar')) return;

        const lang = (document.documentElement.lang || 'de').slice(0, 2);
        const format = new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short' });
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        let todayName = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(0, 'day');
        todayName = todayName.charAt(0).toUpperCase() + todayName.slice(1);

        const addDays = (date, n) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
        // nur die Seite eines einzelnen Tages markiert ihn, Zeitraeume und Wochentage markieren keinen
        const match = window.location.pathname.match(/\/(\d{4}-\d{2}-\d{2})\.html$/);
        const isRange = /\d{4}-\d{2}-\d{2}_[^/]*\.html$/.test(window.location.pathname);
        const selected = match ? parseDate(match[1]) : today;

        // liegt der gezeigte Tag ausserhalb der Woche, beginnt die Leiste bei ihm, "Heute" bleibt vorn
        const days = [];
        const inWeek = selected >= today && selected <= addDays(today, 5);
        if (!inWeek) days.push(today);
        for (let i = 0; days.length < 6; i++) days.push(addDays(inWeek ? today : selected, i));

        const bar = document.createElement('nav');
        bar.className = 'day-bar';
        for (const day of days) {
            const link = document.createElement('a');
            const isToday = day.getTime() === today.getTime();
            link.href = '/programm/sendungen/' + formatDate(day) + '.html';
            link.textContent = isToday ? todayName + ' (' + format.format(day) + ')' : format.format(day);
            if (!isRange && day.getTime() === selected.getTime()) link.setAttribute('aria-current', 'date');
            bar.append(link);
        }

        // Kalendersymbol: springt zum Kalender, der am Handy weit unten steht
        const calendar = document.getElementById('calcms_calendar');
        if (calendar) {
            const button = document.createElement('button');
            const label = { de: 'Zum Kalender', en: 'Go to calendar', fr: 'Vers le calendrier', es: 'Ir al calendario' };
            button.type = 'button';
            button.title = label[lang] || label.en;
            button.setAttribute('aria-label', button.title);
            button.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">'
                + '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';
            button.addEventListener('click', () => calendar.scrollIntoView({ behavior: 'smooth', block: 'center' }));
            bar.append(button);
        }
        list.before(bar);
        // den gezeigten Tag sichtbar machen, falls die Leiste schmaler ist als die Woche
        const current = bar.querySelector('[aria-current]');
        const hidden = current ? current.getBoundingClientRect().right - bar.getBoundingClientRect().right + 48 : 0;
        if (hidden > 0) bar.scrollLeft = hidden;
    };

    function initEventScroll(){
        if (!window.location.href.match(/programm/)) return;

        // bei einem Wochentag wuerden die Nachbartage den Filter ignorieren
        const isWeekday = /_[1-7]\.html$/.test(window.location.pathname);
        const list = isWeekday ? null : calcms.find('div.events-base');
        if (list?.dataset.firstDate) addPrevSection(parseDate(list.dataset.firstDate));
        if (list?.dataset.lastDate) addNextSection(parseDate(list.dataset.lastDate));

        const event = calcms.find('div.event-base');
        if (event?.dataset.prevEvent) addLink(event, 'load-prev', true, '/programm/sendung/' + event.dataset.prevEvent + '.html', 'davor');
        if (event?.dataset.nextEvent) addLink(event, 'load-next', false, '/programm/sendung/' + event.dataset.nextEvent + '.html', 'danach');
    }

    document.addEventListener("DOMContentLoaded", function() {
        initCalcms();
        initWordpress();
        calcms.capsule('calcms_calendar', '/agenda/css/calendar.css');
        // die Liste zuerst: darin liegende Teile (Kommentare, kommende Sendungen) erhalten keine eigene Kapsel
        for (const id of ['calcms_list', 'calcms_menu', 'calcms_playlist', 'calcms_search',
                'calcms_newest_comments', 'calcms_comments', 'coming_shows']) {
            calcms.capsule(id);
        }
        initHeader();
        if (window.location.href.match(/\/programm\//)) scrollTo(document.querySelector('calcms-header') || document.querySelector('h1'), -16);
        calcms.showPlaylist();
        calcms.showNewestComments();
        calcms.insertEditors();
        initSearch();
        if (!initQuery()) {
            calcms.initDayBar();
            initEventScroll();
        }
        //calcms.showAdvancedSearch();
        console.log("calcms inited")
    });

}(calcms));
