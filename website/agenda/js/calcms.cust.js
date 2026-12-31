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

        const agenda = calcms.agendaUrl, program = calcms.programUrl;
        calcms.set('calendar_url', agenda + 'kalender');
        calcms.set('menu_url', agenda + 'menu');

        calcms.set('events_url', agenda + 'sendungen');
        calcms.set('list_url', agenda + 'sendung');
        calcms.set('next_episode_url', program + 'event/next_episode');
        calcms.set('prev_episode_url', program + 'event/previous_episode');

        calcms.set('ical_url', agenda + 'ical');
        calcms.set('feed_url', agenda + 'feed/');
        calcms.set('playlist_url', agenda + 'playlist/');

        calcms.set('search_url', agenda);
        calcms.set('series_name_url', agenda + 'series/');

        calcms.set('comments_url', agenda + 'kommentare/');
        calcms.set('add_comment_url', agenda + 'kommentar_neu/');
        calcms.set('newest_comments_url', agenda + 'neueste_kommentare/');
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

    function initSearch() {
        const base = calcms.content('calcms_search_show_details');
        if (!base || base.querySelector('#plus')) return;
        base.insertAdjacentHTML('beforeend', '<span id="plus"> ▼ </span>');
        base.insertAdjacentHTML('afterbegin', '<span id="plus"></span>');
    }

    // Kopfzeile vor die Programmliste setzen, falls die Seite keine eigene enthält
    function initHeader() {
        const list = document.querySelector('calcms-schedule') || document.getElementById('calcms_list');
        if (!list || list.hasAttribute('noheader') || document.querySelector('calcms-header')) return;
        const header = document.createElement('calcms-header');
        header.setAttribute('stream', calcms.get('stream_url'));
        header.setAttribute('label', calcms.get('stream_label'));
        list.before(header);
    }

    // ?suche=... zeigt die Treffer; die Adresse kann man teilen und mit Zurück verlassen
    function initQuery() {
        // <calcms-schedule> wertet die Adresse selbst aus
        if (document.querySelector('calcms-schedule')) return true;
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

    // "Fruehere" und "Spaetere Sendungen" an der Liste: abgeschaltet, die Tagesleiste fuehrt zu den anderen Tagen
    const LOAD_BUTTONS = false;

    // Tage der Tagesleiste vor und nach heute
    const DAYS_BACK = 30, DAYS_AHEAD = 60;

    // nachgeladenen Abschnitt nach oben ins Fenster rollen, bei reduzierter Bewegung ohne Animation
    function showSection(section) {
        const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: section.getBoundingClientRect().top + window.scrollY - 16, behavior: smooth ? 'smooth' : 'auto' });
    }

    // heutiger Tag "JJJJ-MM-TT" in der Zeitzone des Senders; er beginnt erst um dayStart Uhr
    calcms.zoneDay = function zoneDay(zone, dayStart) {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone || undefined, hourCycle: 'h23',
            year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric' })
            .formatToParts(Date.now()).map(x => [x.type, Number(x.value)]));
        const day = p.day - (p.hour < (Number(dayStart) || 0) ? 1 : 0);
        return new Date(Date.UTC(p.year, p.month - 1, day)).toISOString().slice(0, 10);
    };

    // der laufende Sendetag des Senders: er beginnt erst um data-day-start Uhr
    function programDay(list) {
        return parseDate(calcms.zoneDay(list.dataset.timeZone, list.dataset.dayStart));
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

    const addDays = (date, n) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
    const rangeName = (from, till) => formatDate(from) + '_' + formatDate(till) + '.html';

    // div.events-base der Antwort, null wenn sie keines enthaelt
    async function fetchList(url) {
        const response = await fetch(url);
        if (!response.ok) throw new Error(response.status);
        return new DOMParser().parseFromString(await response.text(), 'text/html').querySelector('div.events-base');
    }

    // Zeitraum in der Seite nachladen; mit Zusatztaste oder mittlerer Maustaste folgt der Browser dem Link.
    // from bis till (ausschliesslich); ist er leer, folgen die Tage dahinter, zusammen hoechstens SEARCH_DAYS
    const SEARCH_DAYS = 7;
    // Sendungen entfernen, die schon in der Liste stehen: die heutige Liste enthaelt auch die noch laufende vom
    // Vortag, "Fruehere" liefert sie mit ihrem Tag noch einmal
    function withoutShown(loaded) {
        if (!loaded) return loaded;
        const shown = new Set([...calcms.findAll('div.events-base .event[id]')].map(event => event.id));
        loaded.querySelectorAll('.event[id]').forEach(event => {
            if (!shown.has(event.id)) return;
            const heading = event.previousElementSibling;
            event.remove();
            // eine Tagesueberschrift ohne Sendung darunter faellt mit weg
            if (heading?.matches('.date') && !heading.nextElementSibling?.matches('.event')) heading.remove();
        });
        return loaded;
    }

    function addSection(kind, first, from, till, text, insert) {
        const lists = calcms.findAll('div.events-base');
        const target = lists[first ? 0 : lists.length - 1];
        if (!target) return;
        const link = addLink(target, kind, first, calcms.programUrl + 'kalender/' + rangeName(from, till), text);
        let busy = false;
        link.addEventListener('click', async event => {
            if (event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            if (busy) return;
            busy = true;
            try {
                let start = from, end = till, days = 2;
                let loaded = withoutShown(await fetchList(calcms.programUrl + 'events/' + rangeName(start, end)));
                while (!loaded?.querySelector('.event') && days < SEARCH_DAYS) {
                    const step = Math.min(2, SEARCH_DAYS - days);
                    [start, end] = first ? [addDays(start, -step), start] : [end, addDays(end, step)];
                    days += step;
                    loaded = withoutShown(await fetchList(calcms.programUrl + 'events/' + rangeName(start, end)));
                }
                if (!loaded?.querySelector('.event')) return showEnd(link, first);
                insert(target, link, loaded, start, end);
            } catch (error) {
                window.location = link.href;
            } finally {
                busy = false;
            }
        });
    }

    // so lange ist nichts eingetragen: hier endet das Nachladen
    function showEnd(link, first) {
        const note = document.createElement('span');
        note.className = 'load-end';
        note.setAttribute('role', 'status');
        note.textContent = 'Keine Sendungen in den ' + SEARCH_DAYS + ' Tagen ' + (first ? 'davor' : 'danach');
        link.replaceWith(note);
    }

    function addPrevSection(till){
        addSection('load-prev', true, addDays(till, -2), till, 'Frühere Sendungen', (target, link, loaded, from) => {
            const offset = link.getBoundingClientRect().top;
            target.before(loaded);
            addPrevSection(from);
            // wie ein Klick im Kalender: dessen Oberkante an den oberen Rand, wenn er neben der Liste steht
            if (calcms.alignCalendar()) return;
            // sonst erst die gewohnte Stelle halten, dann sichtbar nach oben zum Neuen
            scrollTo(target.querySelector('.date') || target, -offset);
            showSection(loaded);
        });
    }

    function addNextSection(last){
        const from = addDays(last, 1);
        addSection('load-next', false, from, addDays(from, 2), 'Spätere Sendungen', (target, link, loaded, start, end) => {
            target.after(loaded);
            addNextSection(addDays(end, -1));
            showSection(loaded);
        });
    }

    // Tagesleiste ueber der Programmliste: die Tage vor und nach heute, waagerecht zu rollen; gleiche Ziele wie im
    // Kalender. view: die gezeigte Auswahl (calcms.viewOf); ohne Angabe nur auf der Programmseite, aus deren Adresse
    calcms.initDayBar = function initDayBar(view) {
        const list = calcms.find('div.events-base');
        if (!list || (!view && !window.location.href.match(/programm/)) || calcms.find('nav.day-bar')) return;
        view = view || calcms.viewOf(window.location.href);

        const lang = (document.documentElement.lang || 'de').slice(0, 2);
        const format = new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short' });
        const today = programDay(list);
        let todayName = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(0, 'day');
        todayName = todayName.charAt(0).toUpperCase() + todayName.slice(1);

        // nur die Seite eines einzelnen Tages markiert ihn, Zeitraeume und Wochentage markieren keinen
        const isRange = !!view.von;
        const selected = view.tag ? parseDate(view.tag) : today;

        // liegt der gezeigte Tag weit weg, liegen die Tage um ihn; "Heute" bleibt am vorderen bzw. hinteren Ende
        const near = selected >= addDays(today, -DAYS_BACK) && selected <= addDays(today, DAYS_AHEAD);
        const days = [];
        for (let i = -DAYS_BACK; i <= DAYS_AHEAD; i++) days.push(addDays(near ? today : selected, i));
        if (!near) days[selected < today ? 'push' : 'unshift'](today);

        const bar = document.createElement('nav');
        bar.className = 'day-bar';
        const strip = document.createElement('div');
        strip.className = 'days';
        let todayLink = null, current = null;
        for (const day of days) {
            const link = document.createElement('a');
            const isToday = day.getTime() === today.getTime();
            link.href = calcms.programUrl + 'sendungen/' + formatDate(day) + '.html';
            link.textContent = isToday ? todayName + ' (' + format.format(day) + ')' : format.format(day);
            if (isToday) todayLink = link;
            if (!isRange && day.getTime() === selected.getTime()) {
                link.setAttribute('aria-current', 'date');
                current = link;
            }
            strip.append(link);
        }

        const button = (className, texts, path, click) => {
            const element = document.createElement('button');
            element.type = 'button';
            element.className = className;
            element.title = texts[lang] || texts.en;
            element.setAttribute('aria-label', element.title);
            element.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"'
                + ' stroke-width="2" aria-hidden="true">' + path + '</svg>';
            element.addEventListener('click', click);
            return element;
        };
        const page = direction => () => strip.scrollBy({
            left: direction * strip.clientWidth * 0.8,
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
        });
        bar.append(
            button('day-scroll back', { de: 'Frühere Tage', en: 'Earlier days', fr: 'Jours précédents', es: 'Días anteriores' },
                '<path d="m15 6-6 6 6 6"/>', page(-1)),
            strip,
            button('day-scroll forward', { de: 'Spätere Tage', en: 'Later days', fr: 'Jours suivants', es: 'Días siguientes' },
                '<path d="m9 6 6 6-6 6"/>', page(1)));

        // Kalendersymbol: springt zum Kalender, der am Handy weit unten steht
        const calendar = document.getElementById('calcms_calendar');
        if (calendar) {
            bar.append(button('day-calendar', { de: 'Zum Kalender', en: 'Go to calendar', fr: 'Vers le calendrier', es: 'Ir al calendario' },
                '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
                () => calendar.scrollIntoView({ behavior: 'smooth', block: 'center' })));
        }
        // ohne Treffer steht vor der leeren Liste die Meldung mit den kommenden Sendungen; die Leiste bleibt obenan
        // (nur die Meldung dieser Liste: auch das Menue bringt eine eigene mit)
        (list.parentNode.querySelector(':scope > #empty_or_not') || list).before(bar);

        // zu Beginn steht heute links; ist der gezeigte Tag dann nicht ganz zu sehen, steht er links
        const position = () => {
            const offset = link => link.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft;
            let left = offset(todayLink);
            if (current && (offset(current) < left || offset(current) + current.offsetWidth > left + strip.clientWidth)) {
                left = offset(current);
            }
            strip.scrollLeft = left;
        };
        position();
        // die Masse stimmen erst mit den Stylesheets der Kapsel; nach der ersten Bedienung nicht mehr eingreifen
        const observer = new ResizeObserver(position);
        observer.observe(strip);
        observer.observe(todayLink);
        for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown']) {
            bar.addEventListener(type, () => observer.disconnect(), { once: true, passive: true });
        }
    };

    // Oberkante des Kalenders (mit seiner Ueberschrift) an den oberen Fensterrand, wenn er neben der Liste steht; sonst
    // false. Ist die Seite dafuer zu kurz, wird sie verlaengert.
    calcms.alignCalendar = function alignCalendar() {
        const calendar = document.querySelector('calcms-calendar, #calcms_calendar');
        const list = document.querySelector('calcms-schedule, #calcms_list');
        if (!calendar || !list) return false;
        let box = calendar.closest('.widget, section') || calendar;
        if (box.contains(list)) box = calendar;
        const a = box.getBoundingClientRect(), b = list.getBoundingClientRect();
        if (!a.height || (a.left < b.right && b.left < a.right)) return false;
        // WordPress rueckt die Seite fuer seine Adminleiste mit einem Rand am html-Element nach unten
        const bar = parseFloat(getComputedStyle(document.documentElement).marginTop) || 0;
        const top = Math.max(0, a.top + window.scrollY - bar);
        document.body.style.minHeight = top + window.innerHeight + 'px';
        window.scrollTo(0, top);
        return true;
    };

    // Programmseite nach dem Laden ausrichten: Kalender oben, steht er nicht neben der Liste, die Liste
    function positionPage() {
        const position = () => {
            if (!calcms.alignCalendar()) scrollTo(document.querySelector('calcms-header, calcms-schedule, #calcms_list'), -16);
        };
        position();
        // mit allen Stylesheets stimmen die Masse; wer schon selbst rollt oder ein Ziel (#) hat, bleibt dort
        if (document.readyState === 'complete' || window.location.hash) return;
        let used = false;
        for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown']) {
            window.addEventListener(type, () => used = true, { once: true, passive: true });
        }
        window.addEventListener('load', () => used || position(), { once: true });
    }

    calcms.initEventScroll = function initEventScroll(view) {
        if (!view && !window.location.href.match(/programm/)) return;
        view = view || calcms.viewOf(window.location.href);

        // bei einem Wochentag wuerden die Nachbartage den Filter ignorieren
        const isWeekday = !!view.wochentag;
        const list = isWeekday ? null : calcms.find('div.events-base');
        if (LOAD_BUTTONS && list?.dataset.firstDate) addPrevSection(parseDate(list.dataset.firstDate));
        if (LOAD_BUTTONS && list?.dataset.lastDate) addNextSection(parseDate(list.dataset.lastDate));

        const event = calcms.find('div.event-base');
        if (event) addPlanLinks(event);
    }

    // Seite einer Sendung: oben die Knoepfe zur Sendung davor und danach im Programm
    function addPlanLinks(event) {
        calcms.findAll('nav.plan-links').forEach(nav => nav.remove());
        const { prevEvent, nextEvent } = event.dataset;
        if (!prevEvent && !nextEvent) return;
        const nav = document.createElement('nav');
        nav.className = 'event-nav plan-links';
        if (prevEvent) addLink(nav, 'load-prev', true, calcms.programUrl + 'sendung/' + prevEvent + '.html', 'davor');
        if (nextEvent) addLink(nav, 'load-next', false, calcms.programUrl + 'sendung/' + nextEvent + '.html', 'danach');
        event.prepend(nav);
    }

    document.addEventListener("DOMContentLoaded", function() {
        initCalcms();
        calcms.capsule('calcms_calendar', calcms.agendaUrl + 'css/calendar.css');
        // die Liste zuerst: darin liegende Teile (Kommentare, kommende Sendungen) erhalten keine eigene Kapsel
        for (const id of ['calcms_list', 'calcms_menu', 'calcms_playlist', 'calcms_search',
                'calcms_newest_comments', 'calcms_comments', 'coming_shows']) {
            calcms.capsule(id);
        }
        initHeader();
        if (window.location.href.startsWith(calcms.programUrl)) positionPage();
        // Bausteine aus calcms-widgets.js laden sich selbst
        const own = id => document.getElementById(id)?.tagName.startsWith('CALCMS-');
        if (!own('calcms_playlist')) calcms.showPlaylist();
        if (!own('calcms_newest_comments')) calcms.showNewestComments();
        initSearch();
        if (!initQuery()) {
            calcms.initDayBar();
            calcms.initEventScroll();
        }
        //calcms.showAdvancedSearch();
        console.log("calcms inited")
    });

}(calcms));
