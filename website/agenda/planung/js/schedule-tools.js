if (window.namespace_schedule_tools_js) throw "stop"; window.namespace_schedule_tools_js = true;
"use strict";

/* Werkzeuge für Planlisten (Sendepläne einer Sendereihe, Studiozeiten); Texte: extend-schedules.po.
   Markup der Seitenleiste: templates/schedule-tools.html (.sidebar.action, wird von nav.js verschoben, daher über ids):
     #schedule-sort    Sortierung: end = spätestes Enddatum zuerst, start = nach Beginn
     #hide-past        Filter "Vergangene ausblenden", #hidden-count = Zahl der ausgeblendeten
     #extend-schedules Dialog "Pläne verlängern", data-kind = timeslots | series
   Pläne in der Liste: data-start, data-end (letzter Tag, JJJJ-MM-TT), data-recurring="1" bei Wiederholung,
   optional data-group (z. B. Studio) und data-orphan (gehört zu keinem Studio des Projekts);
   Container .schedule-group ohne sichtbaren Plan werden mit ausgeblendet.

   Filter: vergangen = Enddatum vor heute. Je Gruppe bleiben die Pläne mit dem spätesten Enddatum sichtbar
   (zum Verlängern) - unter den Wiederholungen, ohne Wiederholungen unter allen; nicht bei data-orphan.

   "Pläne verlängern" (extend-schedules.cgi): alle Pläne einer Art, die an einem Tag enden, auf ein neues
   Enddatum setzen; die Termine werden wie beim Speichern neu berechnet.
     Studiozeiten: alle Studios des Projekts, in denen das Recht besteht
     Sendepläne:   alle Sendereihen des gewählten Studios (Knopf in der Liste der Sendereihen);
                   Sendetermine entstehen nur innerhalb der Studiozeiten */

var scheduleToolsStore = prefStore('schedule-tools');

/* ------------------------------------------------------------ Filter und Sortierung */

function _scheduleEnd(el) { return (el.dataset.end || '').slice(0, 10); }

// blendet vergangene Pläne aus (hide) bzw. markiert sie nur; liefert die Zahl der ausgeblendeten
function applyPastFilter(list, hide) {
    const today = formatDate(new Date());
    const groups = new Map();
    list.querySelectorAll('[data-end]').forEach(el => {
        const key = el.dataset.group ?? '';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(el);
    });
    let hidden = 0;
    groups.forEach(items => {
        const recurring = items.filter(el => el.dataset.recurring === '1' && _scheduleEnd(el));
        const pool = recurring.length ? recurring : items;
        const latest = pool.reduce((max, el) => _scheduleEnd(el) > max ? _scheduleEnd(el) : max, '');
        items.forEach(el => {
            const end = _scheduleEnd(el);
            const keep = !el.dataset.orphan && pool.includes(el) && end === latest;
            const past = end !== '' && end < today && !keep;
            el.classList.toggle('is-past', past);
            el.hidden = hide && past;
            if (el.hidden) hidden++;
        });
    });
    // Gruppen (z. B. Studio) ohne sichtbaren Plan ausblenden
    list.querySelectorAll('.schedule-group').forEach(group => {
        group.hidden = !group.querySelector('[data-end]:not([hidden])');
    });
    return hidden;
}

// Pläne je Container sortieren; andere Elemente (Überschriften, neuer Plan) bleiben an ihrem Platz
function sortSchedules(list, by) {
    const parents = new Set([...list.querySelectorAll('[data-end]')].map(el => el.parentElement));
    const endKey = el => _scheduleEnd(el) || '9999-99-99';       // ohne Ende: zuerst
    const compare = by === 'start'
        ? (a, b) => (a.dataset.start || '').localeCompare(b.dataset.start || '')
        : (a, b) => endKey(b).localeCompare(endKey(a)) || (b.dataset.start || '').localeCompare(a.dataset.start || '');
    parents.forEach(parent => {
        const items = [...parent.children].filter(el => el.dataset.end !== undefined);
        const marker = document.createComment('');
        parent.insertBefore(marker, items[0]);
        items.sort(compare).forEach(el => parent.insertBefore(el, marker));
        marker.remove();
    });
}

// spätestes Enddatum der Wiederholungen einer Liste (Vorauswahl im Dialog)
function latestScheduleEnd(list) {
    return [...(list?.querySelectorAll('[data-recurring="1"][data-end]') ?? [])]
        .map(_scheduleEnd).filter(Boolean).sort().pop() || '';
}

// Seitenleiste verbinden; list: Container der Pläne (oder null, z. B. Liste der Sendereihen)
function initScheduleTools(list) {
    const sort = document.getElementById('schedule-sort');
    if (sort && list && !sort.dataset.init) {
        sort.dataset.init = '1';
        sort.value = scheduleToolsStore('sort') || 'end';
        sort.addEventListener('change', () => { scheduleToolsStore('sort', sort.value); sortSchedules(list, sort.value); });
        sortSchedules(list, sort.value);
    }

    const box = document.getElementById('hide-past');
    if (box && list && !box.dataset.init) {
        box.dataset.init = '1';
        const count = document.getElementById('hidden-count');
        const update = () => {
            const n = applyPastFilter(list, box.checked);
            if (count) { count.textContent = n ? tr('extend_label_hidden_count', n) : ''; count.hidden = !n; }
        };
        box.checked = (scheduleToolsStore('hide_past') ?? '1') === '1';    // Standard: ausblenden
        box.addEventListener('change', () => { scheduleToolsStore.bool('hide_past', box.checked); update(); });
        update();
    }

    const button = document.getElementById('extend-schedules');
    if (button && !button.dataset.init) {
        button.dataset.init = '1';
        button.addEventListener('click', () => openExtendSchedules(button.dataset.kind, latestScheduleEnd(list)));
    }

    // Meldung nach dem Verlängern (die Seite wurde neu geladen)
    const message = sessionStorage.getItem('schedule-tools.message');
    if (message) {
        sessionStorage.removeItem('schedule-tools.message');
        const { info, warn } = JSON.parse(message);
        if (warn) showWarn(warn); else if (info) showInfo(info);
    }
}

/* ------------------------------------------------------------ Dialog "Pläne verlängern" */

// "2026-12-31" + 1 Jahr (29.02. -> 28.02.)
function addYearToDate(date) {
    const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(date || '');
    if (!m) return '';
    const day = (m[2] === '02' && m[3] === '29') ? '28' : m[3];
    return `${+m[1] + 1}-${m[2]}-${day}`;
}

var _weekdayNames = new Intl.DateTimeFormat(document.documentElement.lang || undefined, { weekday: 'short' });
function weekdayName(n) {   // 1 = Montag
    return _weekdayNames.format(new Date(2024, 0, n));   // 01.01.2024 war ein Montag
}

// Rhythmus eines Plans in Worten: "Di 20:00, wöchentlich" / "2. Di 20:00"; Studiozeiten mit Endzeit
function describeSchedule(s) {
    const start = String(s.start || '');
    const end = String(s.end || '');
    const time = start.slice(11, 16) + (/\d\d:\d\d/.test(end.slice(11, 16)) ? '–' + end.slice(11, 16) : '');
    const freq = +s.frequency || 0;
    if (s.period_type === 'week_of_month') {
        const month = +s.month > 1 ? ', ' + tr('extend_label_every_nth_month', s.month) : '';
        return `${s.week_of_month}. ${weekdayName(+s.weekday)} ${time}${month}`;
    }
    const day = DTF.date(start.slice(0, 10)).split(',')[0];
    const rhythm = freq === 1 ? tr('extend_label_daily')
        : freq === 7 ? tr('extend_label_weekly')
        : freq % 7 === 0 ? tr('extend_label_every_weeks', freq / 7)
        : tr('extend_label_every_days', freq);
    return `${day} ${time}, ${rhythm}`;
}

function _extendRowsHtml(kind, rows, off) {
    return rows.map(s => {
        const name = kind === 'series' ? [s.series_name, s.title].filter(Boolean).join(' - ') : (s.studio_name ?? '');
        const exclude = +s.exclude ? ` <span class="badge badge-warn">${escapeHtml(tr('extend_label_exception'))}</span>` : '';
        const on = off.has(String(s.schedule_id)) ? '' : ' checked';
        return `<tr><td><input type="checkbox"${on} value="${escapeHtml(s.schedule_id)}" aria-label="${escapeHtml(name)}"></td>
            <td>${escapeHtml(name)}${exclude}</td><td>${escapeHtml(describeSchedule(s))}</td></tr>`;
    }).join('');
}

// kind: timeslots | series; end: vorgewähltes Enddatum
async function openExtendSchedules(kind, end = '') {
    const ids = { ...contextIds(), kind };
    const info = await getJson('extend-schedules.cgi', { action: 'end_dates', ...ids });
    if (!info) return;
    const label = (name, ...args) => escapeHtml(tr(`extend_${name}`, ...args));

    if (!info.end_dates.some(d => d.end === end)) end = info.end_dates[0]?.end ?? '';
    const options = info.end_dates.length
        ? info.end_dates.map(d => `<option value="${d.end}"${d.end === end ? ' selected' : ''}>`
            + `${escapeHtml(DTF.date(d.end))} (${label(kind === 'series' ? 'label_count_series' : 'label_count_timeslots', d.count)})</option>`).join('')
        : `<option value="">${label('label_no_end_dates')}</option>`;

    const content = `
        <p class="hint">${label(kind === 'series' ? 'hint_extend_series' : 'hint_extend_timeslots')}</p>
        <div class="extend-dates">
            <div><label for="f_end">${label('label_end')}</label>
                <select id="f_end" name="end" required>${options}</select></div>
            <div><label for="f_new_end">${label('label_new_end')}</label>
                <input id="f_new_end" name="new_end" class="datepicker" placeholder=" " required value="${addYearToDate(end)}"></div>
        </div>
        <p class="msg warn extend-timeslot-warning" hidden></p>
        <div class="extend-preview" aria-live="polite"></div>`;

    const buttonExtend = tr('extend_button_extend');
    const { dlg, form, submit } = showFormDialog({
        title: label(kind === 'series' ? 'button_extend_series' : 'button_extend_timeslots'),
        width: 'min(760px, 94vw)',
        content,
        buttons: {
            [buttonExtend]: () => submit(),
            [tr('button_cancel')]: () => closeDialog(),
        },
    }, form => runExtend(form));
    showDatePicker(form.elements.new_end);
    const setNewEnd = value => { const fp = form.elements.new_end._flatpickr; fp ? fp.setDate(value, false) : (form.elements.new_end.value = value); };
    const extendButton = dlg.find('#buttons button').get(0);
    extendButton.classList.add('primary');
    const preview = form.querySelector('.extend-preview');
    const warning = form.querySelector('.extend-timeslot-warning');

    const off = new Set();    // abgewählte Pläne
    const selected = () => [...preview.querySelectorAll('tbody input:checked')].map(el => el.value);
    const update = () => {
        const n = selected().length;
        extendButton.textContent = n ? `${buttonExtend} (${n})` : buttonExtend;
        extendButton.disabled = !n;
        // Sendepläne: Studiozeiten des Studios reichen nicht bis zum neuen Enddatum
        const newEnd = form.elements.new_end.value;
        const short = kind === 'series' && newEnd && (info.timeslot_end ?? '') < newEnd;
        warning.hidden = !short;
        warning.textContent = short
            ? (info.timeslot_end ? tr('extend_label_timeslots_until', DTF.date(info.timeslot_end)) : tr('extend_label_no_timeslots'))
            : '';
    };
    const load = async () => {
        off.clear();
        const value = form.elements.end.value;
        const rows = value ? (await getJson('extend-schedules.cgi', { action: 'preview', ...ids, end: value }))?.schedules ?? [] : [];
        const head = kind === 'series' ? label('label_series') : label('label_studio');
        preview.innerHTML = rows.length
            ? `<table class="list"><thead><tr>
                   <th><input type="checkbox" class="check-all" checked aria-label="${label('label_select_all')}"></th>
                   <th>${head}</th><th>${label('label_schedule')}</th>
               </tr></thead><tbody>${_extendRowsHtml(kind, rows, off)}</tbody></table>`
            : `<p class="empty">${label('label_nothing_to_extend')}</p>`;
        update();
    };

    preview.addEventListener('change', e => {
        if (e.target.classList.contains('check-all')) {
            preview.querySelectorAll('tbody input').forEach(el => { el.checked = e.target.checked; });
        }
        preview.querySelectorAll('tbody input').forEach(el => off[el.checked ? 'delete' : 'add'](el.value));
        update();
    });
    form.elements.end.addEventListener('change', () => {
        setNewEnd(addYearToDate(form.elements.end.value));
        update();
        load();
    });
    form.elements.new_end.addEventListener('change', update);

    async function runExtend(form) {
        const end = form.elements.end.value, newEnd = form.elements.new_end.value;
        if (!end) return;
        if (newEnd <= end) return showError(tr('extend_error_new_end_before'));
        const schedules = selected();
        if (!schedules.length) return showError(tr('extend_error_nothing_selected'));
        extendButton.disabled = true;
        const json = await postJson('extend-schedules.cgi',
            { action: 'extend', ...ids, end, new_end: newEnd, schedule_ids: schedules.join(',') });
        if (!json) { extendButton.disabled = false; return; }
        const info = kind === 'series'
            ? tr('extend_label_extended_series', json.extended, json.series_count, DTF.date(newEnd), json.dates)
            : tr('extend_label_extended_timeslots', json.extended, DTF.date(newEnd), json.dates, json.series_dates, json.series_count);
        const warn = json.dates_outside ? info + ' ' + tr('extend_label_dates_outside', json.dates_outside) : '';
        // Seite neu laden: Formulare und Termine zeigen das neue Enddatum; Meldung danach (initScheduleTools)
        try { sessionStorage.setItem('schedule-tools.message', JSON.stringify({ info, warn })); } catch {}
        closeDialog();
        location.reload();
    }

    await load();
}
