var calcms = (function() {
    // define this
    var my = {};

    // Kapseln (Shadow DOM) der Teile des Plans; document.getElementById und querySelector reichen nicht hinein
    const roots = window.calcmsRoots = window.calcmsRoots || [];

    // Element mit dieser id; bei einer Kapsel deren Inhalt
    my.content = function content(id) {
        const host = document.getElementById(id);
        if (host) return host.shadowRoot?.getElementById(id) || host;
        for (const root of roots) {
            const element = root.getElementById(id);
            if (element) return element;
        }
        return null;
    }

    // Alle Adressen folgen aus der Adresse dieses Skripts (.../agenda/js/calcms.js). Abweichungen setzt der Wirt
    // vor dem Laden in window.calcmsConfig: { agendaUrl, programUrl, privacyUrl, audioArchiveUrl }.
    const config = window.calcmsConfig || {};
    const scriptUrl = document.currentScript?.src || new URL('/agenda/js/calcms.js', document.baseURI).href;
    const directory = (value, base) => new URL(value.replace(/\/?$/, '/'), base).href;
    my.agendaUrl = config.agendaUrl ? directory(config.agendaUrl, document.baseURI) : directory('..', scriptUrl);
    my.programUrl = config.programUrl ? directory(config.programUrl, document.baseURI) : directory('../programm', my.agendaUrl);
    const privacyUrl = config.privacyUrl ?? '/datenschutzerklaerung/';
    const audioArchiveUrl = directory(config.audioArchiveUrl || '/mediathek', document.baseURI);

    // was eine Adresse der Programmseite auswaehlt: { sendung } | { tag } | { von, bis, wochentag } | { suche, archiv }
    my.viewOf = function viewOf(address) {
        const url = new URL(address, document.baseURI);
        const view = {};
        for (const key of ['sendung', 'tag', 'von', 'bis', 'wochentag', 'suche', 'archiv']) {
            const value = url.searchParams.get(key);
            if (value && (key === 'suche' || /^[\d-]+$/.test(value))) view[key] = value;
        }
        if (Object.keys(view).length) return view;
        const event = url.pathname.match(/\/sendung\/(\d+)\.html$/);
        if (event) return { sendung: event[1] };
        const date = url.pathname.match(/\/(?:sendungen|events|kalender|calendar)\/(\d{4}-\d{2}-\d{2})(?:_(\d{4}-\d{2}-\d{2})(?:_([1-7]))?)?\.html$/);
        if (!date) return view;
        if (!date[2]) return { tag: date[1] };
        return date[3] ? { von: date[1], bis: date[2], wochentag: date[3] } : { von: date[1], bis: date[2] };
    }

    // wie querySelectorAll, ueber das Dokument und alle Kapseln
    my.findAll = function findAll(selector) {
        return [document, ...roots].flatMap(root => Array.from(root.querySelectorAll(selector)));
    }

    my.find = function find(selector) {
        return my.findAll(selector)[0] || null;
    }

    // Adresse von calcms.css, wie die Seite sie einbindet (mit ?ver=...)
    my.stylesheet = function stylesheet() {
        return document.querySelector('link[href*="css/calcms.css"]')?.href || my.agendaUrl + 'css/calcms.css';
    }

    // Kapsel: Inhalt des Elements in ein Shadow DOM verschieben, damit das CSS des Wirts ihn nicht erreicht.
    // Das innere div erhaelt dieselbe id, so gelten die Regeln fuer #calcms_... unveraendert.
    my.capsule = function capsule(element, css) {
        const host = typeof element === 'string' ? document.getElementById(element) : element;
        // ein Shadow DOM geht nur an diesen Elementen und eigenen Elementen (nicht z. B. an form)
        // Platzhalter in einem Baustein (<calcms-...>) kapselt dieser selbst
        if (!host || host.parentElement?.tagName.startsWith('CALCMS-') || host.shadowRoot || !/^(DIV|SPAN|SECTION|ASIDE|MAIN|ARTICLE|NAV)$|-/.test(host.tagName)) return;
        const style = document.createElement('link');
        style.rel = 'stylesheet';
        style.href = css || my.stylesheet();
        const content = document.createElement('div');
        if (host.id) content.id = host.id;
        content.append(...host.childNodes);
        const root = host.attachShadow({ mode: 'open' });
        root.append(style, content);
        roots.push(root);
        return content;
    }

    // calcms base functions
    my.updateContainer = function updateContainer(id, url, callback) {
        if (id == null) return;
        if (my.content(id) == null) return;
        fetch( url )
            .then( response => {
                // Fehlerseiten des Servers nicht in die Seite einsetzen
                if (!response.ok) throw new Error(response.status + ' ' + url);
                return response.text();
            })
            .then( text => {
                // erst jetzt suchen: der Container kann inzwischen in eine Kapsel verschoben sein
                const target = my.content(id);
                if (target == null) return;
                target.innerHTML = text;
                if (callback != null) callback();
            })
            .catch( error => {
                console.error('Error:', error);
            });
    }

    my.load = function load(url) {
        window.location  = url;
    }

    my.show = function (elem) {
        elem.style.display = 'block';
    };

    my.hide = function (elem) {
        elem.style.display = 'none';
    };

    my.toggle = function (elem) {
        if (window.getComputedStyle(elem).display === 'block') {
            my.hide(elem);
        }else{
            my.show(elem);
        }
    };

    // get calcms setting
    my.get = function get(name) {
        if (calcms_settings[name] == null) return '';
        return calcms_settings[name];
    }

    // set calcms setting
    my.set = function set(name, value) {
        calcms_settings[name] = value;
    }

    // get select box value
    my.selectValue = function selectValue(element) {
        value = element.options[element.selectedIndex].value;
        return value;
    }

    my.selectFirstOption = function selectFirstOption(id) {
        const select = my.find(id);
        if (select) select.selectedIndex = 0;
    }

    my.contains = function contains(s, t) {
        if (s == false) return false;
        if (t == false) return false;
        return s.indexOf(t) != -1;
    }

    my.getJsName = function getJsName(s) {
        s = s.replace(/[^a-zA-Z\_0-9]/g, '_');
        s = s.replace(/_+/g, '_');
        return s;
    }

    my.isArchive = function isArchive() {
        const box = my.content('calcms_archive');
        return (box && box.value == 0) ? 0 : 1;
    }

    my.getSearchElement = function getSearchElement() {
        return my.find("#calcms_search input[name='search']");
    }

    my.resetSearch = function resetSearch() {
        const field = my.content('calcms_search_field');
        if (field) field.value = '';
    }

    // return URL from calcms_settings
    // parameters can be overwritten by field and value
    // This handles main controller interaction logics
    my.setAndGetUrlParameters = function setAndGetUrlParameters(field, value) {

        // overwrite fields by field and value
        if (field != null && value != null && field != '') my.set(field, value);

        // read fields
        var from_date = my.get('from_date');
        var till_date = my.get('till_date');
        var date = my.get('date');
        var month = my.get('month');
        var weekday = my.get('weekday');
        var time = '';
        var series_name = my.get('series_name');
        var search_field = my.get('search');

        // delete filters by current action
        if ((field == 'search' && search_field != '')
                || (field == 'series_name' && series_name != '')) {
            weekday = '';
            date = '';
            from_date = '';
            till_date = '';
        }

        if (field == 'search') {
            series_name = '';
            program = '';
        }

        if (field == 'series_name') {
            search_field = '';
            program = '';
        }

        if (field == 'month') {
            if (month != null && month != '') {
                var parts = month.split('-'); // Format "YYYY-MM"
                var year = parseInt(parts[0], 10);
                var mon = parseInt(parts[1], 10);
                var lastDay = new Date(year, mon, 0).getDate();
                from_date = parts[0] + '-' + String(mon).padStart(2, '0') + '-01';
                till_date = parts[0] + '-' + String(mon).padStart(2, '0') + '-' + String(lastDay).padStart(2, '0');
            }
            weekday = '';
            date = '';
            series_name = '';
            search_field = '';
        }

        if (field == 'week') {
            weekday = '';
            date = '';
            series_name = '';
            search_field = '';
        }

        if (field == 'weekday') {
            series_name = '';
            search_field = '';
        }

        if (field == 'date') {
            weekday = '';
            from_date = '';
            till_date = '';
            series_name = '';
            search_field = '';
        }

        if (field == 'time') {
            if (time == 'null') {
                return;
            } else {
                weekday = '';
            }
        }

        if (field == 'month' || field == 'week' || field == 'weekday') {
            time = '';
        }

        // build target URL
        var url = '';

        if (field == 'month' || field == 'week') {
            if (from_date != '') url += '/' + from_date;
            if (till_date != '') url += '/' + till_date;
        } else if (weekday != '') {
            if (from_date != '') url += '/' + from_date;
            if (till_date != '') url += '/' + till_date;
            url += '/' + weekday;
        } else if (date != '') {
            if (date == 'today') {
                url += '/today/';
            } else {
                url += '/' + date;
            }
        }

        if (search_field != '') {
            url += "/search/" + search_field;
        }

        if (series_name != null && series_name != '') {
            url += "/events/series/" + series_name;
        }

        if (url.substr(url.length - 1, url.length) != '/') {
            url += '/';
        }

        if (field == 'print') {
            url += "&print=1";
        }

        return url;
    }

    // show current series
    my.showProjectSeriesNames = function showProjectSeriesNames(project) {
        const current = 'calcms_series_name_' + calcms.getJsName(project);
        my.findAll('#calcmsSeriesNamesForm select').forEach(select => {
            select.style.display = select.id === current ? '' : 'none';
        });
    }

    // get current project
    my.getProject = function getProject() {
        const project = my.content('calcms_project');
        return project ? project.value : 'all';
    }

    // remove projects from form without series_names
    my.removeEmptyProjects = function removeEmptyProjects() {
        my.findAll('#calcms_project option').forEach(option => {
            if (!my.content('calcms_series_name_' + calcms.getJsName(option.value))) option.remove();
        });
    }

    my.clearOnChangeArchive = function clearOnChangeArchive() {
        const box = my.content('calcms_archive');
        if (box) box.onclick = null;
    }

    // register action on changing archive
    my.registerOnChangeArchive = function registerOnChangeArchive(action) {
        const box = my.content('calcms_archive');
        if (box) box.onclick = action;
    }

    // show all events for a given project
    my.searchEvents = function searchEvents(filter) {
        // als Abfrage statt im Pfad: Namen mit &, + und / kommen unveraendert an
        const query = new URLSearchParams({ template: 'event_list.html' });
        if (filter.search && filter.search != 'all') query.set('search', filter.search);
        if (filter.project && filter.project != 'all') query.set('project', filter.project);
        if (filter.series) query.set('series_name', filter.series);
        if (filter.archive != null) {
            if (filter.archive == 0) query.set('phase', 'upcoming');
            if (filter.archive == 1) query.set('phase', 'completed');
        }
        my.updateContainer('calcms_list', my.get('search_url') + 'events/?' + query);
    }

    // show next event of a given series
    my.showNextSeriesEvent = function showNextSeriesEvent(value) {
        var events_url = my.get('next_episode_url');
        my.load(events_url + '/' + value + '.html');
    }

    // show previous event of a given series
    my.showPrevSeriesEvent = function showPrevSeriesEvent(value) {
        var events_url = my.get('prev_episode_url');
        my.load(events_url + '/' + value + '.html');
    }

    my.showMenuAndList = function showMenuAndList(target, field, value) {

        var events_url = my.get('events_url');
        var menu_url = my.get('menu_url');
        var event_id = my.get('event_id');

        var url = my.setAndGetUrlParameters(field, value);

        if (target == 'window') {
            window.location = events_url + url;
        } else {
            my.updateContainer('calcms_menu', menu_url + url);

            if (event_id != '' && event_id != null && Number(event_id) != 'NaN') {
                // load list selected by url
                my.showEvents(event_id, '');
                my.set('event_id', '');
            } else {
                // load event list
                my.updateContainer('calcms_list', events_url + url);
                my.set('last_list_url', events_url + url);
            }

        }
        return false;
    }

    // load given event details into list
    my.showEvents = function showEvents(event_id, view) {
        if (view == null || view == '') view = 'list_url';
        if (event_id != '') {
            var url = my.get(view) + '/' + event_id + '/';
            my.updateContainer('calcms_list', url);
        } else {
            my.content('calcms_list').innerHTML = 'keine Sendung gefunden...';
        }
    }

    // load given event details into list
    my.showEvent = function showEvent(event_id) {
        var old_url = my.get('last_list_url');
        var url = my.get('list_url') + '/' + event_id + '/';
        if (url != old_url) {
            my.set('last_event_id', event_id);
            my
                    .updateContainer(
                            'calcms_list',
                            url,
                            function(responseText, textStatus, XMLHttpRequest) {
                                var back_link = '<a href="#" onclick="updateContainer(\'calcms_list\',\''
                                        + old_url
                                        + '\');return false;">zur&uuml;ck</a>';
                                my.content('calcms_list').innerHTML = back_link
                                        + my.content('calcms_list').innerHTML
                                        + '<p><hr/>' + back_link;
                            });
        }
    }

    // Calendar actions

    // update menu and list by given date
    my.showEventsByDate = function showEventsByDate(date) {
        my.showMenuAndList('', 'date', date);
        return false;

    };

    // update menu and list by events from weekday at given date range
    my.showEventsByWeekday = function showEventsByWeekday(from, till, weekday) {
        my.set('from_date', from);
        my.set('till_date', till);
        my.set('weekday', weekday);
        my.showMenuAndList('', 'weekday');
        return false;

    };

    // update menu and list by events from given date range
    my.showEventsByDateRange = function showEventsByDateRange(from, till) {
        my.set('from_date', from);
        my.set('till_date', till);
        my.showMenuAndList('', 'week');
        return false;
    };

    // load calendar content
    my.showCalendar = function showCalendar(target, field) {
        var calendar_url = my.get('calendar_url');
        var date = my.get('month');

        var url = calendar_url;

        if (field == 'month') {
            url += '/' + date + '/';
        }

        if (target == 'window') {
            window.location = events_url + url;
        } else {
            my.updateContainer('calcms_calendar', url);
        }

        return false;
    }

    // update menu, list and calendar widget by entries of given month YYYY-MM
    my.showCalendarAndEventsByMonth = function showCalendarAndEventsByMonth(
            month) {
        my.set('month', month);
        my.showMenuAndList('', 'month');
        my.showCalendar('', 'month');
        return false;

    };

    // end of Calendar actions

    // show comment for given event id and start time
    my.showCommentsByEventIdOrEventStart = function showCommentsByEventIdOrEventStart(
            event_id, event_start) {
        var url = my.get('comments_url') || my.agendaUrl + 'kommentare/';
        if (event_id == '' || event_start == '' || url == '') return false;

        my.set('comments_event_start', event_start);
        my.set('comments_event_id', event_id);

        url += event_id + '/' + event_start + '/';

        my.updateContainer('calcms_comments', url, function() {
            // ...#comments: der Browser springt nicht selbst in eine Kapsel
            if (window.location.hash === '#comments') my.content('calcms_comments').scrollIntoView();
        });
    }

    // add a comment to a event
    my.addComment = function addComment(id, comment) {
        var url = my.get('add_comment_url');
        if (url == '') return;

        var formElement = my.content(id);
        const data = new URLSearchParams();
        for (const pair of new FormData(formElement)) {
            data.append(pair[0], pair[1]);
        }
        fetch( url, {
            method: 'post',
            body: data
        })
        .then( response => response.text() )
        .then( result => {
            console.log('Success:', result);
            my.showCommentsByEventIdOrEventStart(
                my.get('comments_event_id'),
                my.get('comments_event_start')
            );
        })
        .catch( error => {
            console.error('Error:', error);
        });

        return false;
    }

    // insert new comment form
    my.showCommentForm = function showCommentForm(id, parent_id, event_id,
            event_start) {
        var response = '<div>';
        if (parent_id != '') response += 'Deine Antwort:';
        var html = response
        html += '<form id="add_comment_' + parent_id + '"'
        html += ' action="' + my.agendaUrl + 'kommentar_neu/?" method="post"'
        html += ' onsubmit="calcms.addComment(\'add_comment_' + parent_id
                + '\',this);return false;"'
        html += '>'
        html += 'Mit dem Absenden Ihres Kommentars erklären Sie sich mit der Veröffentlichung der Daten einverstanden.<br> ';
        html += 'Die E-Mail-Adresse ist optional, dient privaten Antworten und wird nicht veröffentlicht.<br> '
        if (privacyUrl) html += 'Details siehe <a href="' + privacyUrl + '">Datenschutzerklärung und Widerrufshinweise</a>.<br>'
        html += '<input name="author" maxlength="40" placeholder="Nickname"/><br />'
        html += '<textarea name="content" cols="60" rows="10"'
        html += ' onkeyup="javascript:if (this.value.length>1000) this.value=this.value.substr(0,1000)"'
        html += ' placeholder="Was ich sagen will, ist..."'
        html += ' ></textarea><br />'
        html += '<input name="email" maxlength="40" placeholder="E-Mail-Adresse f&uuml;r R&uuml;ckmeldungen"/><br />'
        html += '<input type="submit" value="absenden!"/>'
        html += '<input name="event_id"    value="' + event_id
                + '" type="hidden" />'
        html += '<input name="parent_id"    value="' + parent_id
                + '" type="hidden" />'
        html += '<input name="event_start" value="' + event_start
                + '" type="hidden" />'
        html += '</form>'
        html += '</div>';

        const form = my.content(id);
        form.innerHTML = html;
        my.show(form);
        form.style.visibility = "visible";
    }
    // end of Comment actions

    // used to embed playlist in external pages
    my.showPlaylist = function showPlaylist() {
        var url = my.get('playlist_url');
        my.updateContainer('calcms_playlist', url);
    }

    // load comments into #calcms_newest_comments if not embedded yet
    my.showNewestComments = function showNewestComments() {
        if (my.get('preloaded') == '') {
            var url = my.get('newest_comments_url');
            my.updateContainer('calcms_newest_comments', url);
        }
        return false;
    }

    // export selected events to ical
    my.exportSelectedToICal = function exportSelectedToICal() {
        window.location = my.get('ical_url') + my.setAndGetUrlParameters();
        return false;
    }

    // init search interface: load search form content if not loaded yet
    my.initSearch = function initSearch(target, field) {
        if (my.get('preloaded') == '') {
            var series_name_url = my.get('series_name_url');
            if (series_name_url != null && series_name_url != '')
                my.updateContainer('calcms_series_names', series_name_url);
        }
        return false;
    }

my.loadPlayer = async function loadPlayer(sender) {
    const meta = my.find('.vevent .meta');
    const target = my.content('calcms_details');
    if (!meta || !target) return;
    const startStr = meta.querySelector('.dtstart').innerText.trim();
    const [datePart, timePart] = startStr.split(' ');
    const filename = `${datePart}_${timePart.substring(0, 5).replace(':', '-')}.mp3`;
    const url = `${audioArchiveUrl}${sender}/${filename}`;
    try {
        const res = await fetch(url, { method: 'HEAD' });
        if (res.ok) {
            const player = document.createElement('audio');
            player.controls = true;
            player.preload = "metadata";
            player.src = url;
            player.style.cssText = "width: 100%; margin-top: 20px;";
            target.appendChild(player);
        }
    } catch (e) {
        console.log("Archive not available.");
    }
}

    // return instance
    return my;
}());

// Kopfzeile der Programmseiten: was gerade laeuft, Livestream (wenn konfiguriert).
// Der Player kommt aus calcms-player.js. Ohne WordPress oder andere Umgebung nutzbar: <calcms-header stream="https://..." label="Radio"></calcms-header>
class CalcmsHeader extends HTMLElement {
  connectedCallback() {
    if (this.firstChild) return;
    const content = calcms.capsule(this);
    content.className = 'calcms-header';
    content.innerHTML = `<div class="now"><span>Jetzt:</span> <a hidden></a><em>&ndash;</em></div>`;
    const stream = this.getAttribute('stream');
    if (stream) {
      const player = document.createElement('calcms-audio-player');
      player.setAttribute('src', stream);
      player.setAttribute('label', this.getAttribute('label') || 'Livestream');
      content.prepend(player);
    }
    this.showRunning();
    this.timer = setInterval(() => this.showRunning(), 60000);
  }

  disconnectedCallback() { clearInterval(this.timer); }

  async showRunning() {
    try {
      const response = await fetch(calcms.agendaUrl + 'event/running/');
      if (!response.ok) return;
      const running = new DOMParser().parseFromString(await response.text(), 'text/html').querySelector('h1.title a');
      const link = this.shadowRoot.querySelector('.now a');
      link.hidden = !running;
      this.shadowRoot.querySelector('.now em').hidden = !!running;
      if (!running) return;
      link.href = running.getAttribute('href');
      link.textContent = running.textContent.trim();
    } catch (error) {
      console.error('Error:', error);
    }
  }
}
customElements.define('calcms-header', CalcmsHeader);

// "Kommende Sendungen" und Tagesleiste: mit der Maus ziehen. Am Dokument angemeldet, damit es auch fuer nachgeladene
// Leisten gilt (Skripte in per innerHTML eingesetztem HTML laufen nicht).
(function () {
    const DRAGGABLE = '#cs .lane, .day-bar .days';
    let lane = null, startX = 0, startScroll = 0, moved = false;
    document.addEventListener('mousedown', event => {
        moved = false;
        // composedPath: am Dokument waere event.target nur der Wirt der Kapsel
        lane = event.button === 0 ? event.composedPath()[0].closest?.(DRAGGABLE) : null;
        if (!lane) return;
        startX = event.clientX;
        startScroll = lane.scrollLeft;
        event.preventDefault();
    });
    document.addEventListener('mousemove', event => {
        if (!lane) return;
        if (Math.abs(event.clientX - startX) > 5) moved = true;
        lane.scrollLeft = startScroll - (event.clientX - startX);
    });
    document.addEventListener('mouseup', () => lane = null);
    // nach dem Ziehen nicht die Sendung oeffnen, ueber der die Maus losgelassen wird
    document.addEventListener('click', event => {
        if (moved && event.composedPath()[0].closest?.(DRAGGABLE)) event.preventDefault();
        moved = false;
    }, true);

    // "Kommende Sendungen" laeuft alle 10 Sekunden um einen Eintrag weiter, am Ende wieder von vorn
    setInterval(() => {
        // calcms.content findet die Leiste auch in einer Kapsel
        const shows = calcms.content('coming_shows')?.querySelector('#cs .lane');
        // nicht, waehrend jemand darauf zeigt, zieht oder mit der Tastatur darin ist
        if (!shows || document.hidden || lane || shows.matches(':hover, :focus-within')) return;
        const [first, second] = shows.children;
        if (!second || shows.scrollWidth <= shows.clientWidth) return;
        const step = second.offsetLeft - first.offsetLeft;
        const atEnd = shows.scrollLeft + shows.clientWidth >= shows.scrollWidth - 1;
        shows.scrollTo({
            left: atEnd ? 0 : (Math.round(shows.scrollLeft / step) + 1) * step,
            behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
        });
    }, 10000);
}());
