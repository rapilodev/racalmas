if (window.namespace_my_overview_js) throw "stop"; window.namespace_my_overview_js = true;
"use strict";

/*
 * Meine Übersicht: Einstiegsseite mit den Dingen des angemeldeten Nutzers im gewählten Studio.
 * - Daten von my-overview.cgi?action=list; jeder Teil steht nur im JSON, wenn der Nutzer das Recht dazu hat.
 * - Prüfungen (Audio fehlt, Ampel, dringend) rechnet der Server (event_status.pm, user_overview.pm).
 * - Zeilen sind Links (data-href, default.js: Klick, Mittelklick, Strg+Klick, Enter).
 */

window.calcms ??= {};
(() => {
    const esc = escapeHtml;
    const T = tr;
    const ids = contextIds;
    const url = (file, params) => `${file}?${new URLSearchParams({ ...ids(), ...params })}`;
    const LEVEL = ['ok', 'warn', 'danger'];
    const ISSUE_CLASS = { audio_missing: 'badge-danger' };

    // "heute", "morgen", "in 3 Tagen"; laufende Sendung: "läuft"
    function relDay(start, end) {
        const now = new Date();
        if (end && toDate(start) <= now && now < toDate(end)) return T('label_running');
        const d = diffDays(now, start);
        return d <= 0 ? T('label_today') : d === 1 ? T('label_tomorrow') : T('label_in_days', d);
    }
    const when = (it, open) => `<span class="when"><span class="fmt">${esc(DTF.datetime(it.start))}</span>`
        + `<span class="badge${it.urgent && open ? ' badge-danger' : ''}">${esc(relDay(it.start, it.end))}</span></span>`;
    const seriesLabel = it => it.single ? T('label_single_events') : it.series_name ?? it.name ?? '';
    const mineBadge = it => it.mine ? `<span class="badge badge-accent">${esc(T('label_mine'))}</span>` : '';
    const eventUrl = e => url('broadcast.cgi', { action: 'edit', series_id: e.series_id, event_id: e.event_id });

    function panel(key, title, count, urgent, body) {
        const n = count == null ? '' : ` <span class="count">${count}</span>`;
        const u = urgent ? ` <span class="badge badge-danger">${esc(T('label_urgent_n', urgent))}</span>` : '';
        return `<section class="panel overview-${key}" aria-labelledby="ov_${key}"><h2 id="ov_${key}">${esc(title)}${n}${u}</h2>${body}</section>`;
    }
    const list = (items, row, empty) => items.length
        ? `<ul class="overview-list">${items.map(row).join('')}</ul>` : `<p class="empty">${esc(empty)}</p>`;

    // ---------------------------------------------------------------- Teile

    function headHtml(d) {
        const u = d.user;
        const roles = u.roles.map(r => `<span class="badge">${esc(r)}</span>`).join('');
        const admin = u.admin ? `<span class="badge badge-accent">${esc(T(`label_admin_${u.admin}`))}</span>` : '';
        const none = !roles && !admin ? `<span class="badge badge-muted">${esc(T('label_no_roles'))}</span>` : '';
        return `<section class="panel overview-head"><h2>${esc(T('label_hello', u.full_name || u.name))}</h2>`
            + `<div class="context">${esc(d.project)} &rsaquo; ${esc(d.studio)}</div>`
            + `<div class="badges">${admin}${roles}${none}</div></section>`;
    }

    // Ampel und offene Punkte einer Sendung
    function issuesHtml(e) {
        const lamp = `<span class="lamp lamp-${LEVEL[e.level]}" title="${esc(T(`label_level_${e.level}`))}" role="img" aria-label="${esc(T(`label_level_${e.level}`))}"></span>`;
        return lamp + e.issues.map(i => `<span class="badge ${ISSUE_CLASS[i] ?? 'badge-warn'}">${esc(T(`issue_${i}`))}</span>`).join('');
    }

    function eventsHtml(d) {
        const urgent = d.events.filter(e => e.urgent && e.level).length;
        const row = e => `<li class="level-${LEVEL[e.level]}" data-href="${esc(eventUrl(e))}">${when(e, e.level > 0)}`
            + `<a class="title" href="${esc(eventUrl(e))}"><small>${esc(seriesLabel(e))}</small>${esc(e.title)}</a>`
            + `<span class="badges">${issuesHtml(e)}</span></li>`;
        return panel('events', T('title_my_events'), d.events.length, urgent,
            list(d.events, row, T('label_no_events', d.days)));
    }

    // nur Sendungen, für die der Nutzer Audio hochladen darf (Server); "meine" nur, wenn auch fremde dabei sind (Planung)
    function audioHtml(d) {
        const mixed = d.audio.some(e => !e.mine);
        const row = e => `<li data-href="${esc(eventUrl(e))}">${when(e, true)}`
            + `<a class="title" href="${esc(eventUrl(e))}"><small>${esc(seriesLabel(e))}</small>${esc(e.title)}</a>`
            + `<span class="badges">${mixed ? mineBadge(e) : ''}</span></li>`;
        return panel('audio', T('title_audio_missing'), d.audio.length, d.audio.filter(e => e.urgent).length,
            `<p class="hint">${esc(T('hint_audio_missing'))}</p>` + list(d.audio, row, T('label_no_audio_missing', d.days)));
    }

    function scheduleHtml(d) {
        const row = s => `<li data-href="${esc(url('broadcast.cgi', { action: 'show_new_event_from_schedule', series_id: s.series_id, start_date: s.start }))}">`
            + `${when(s, true)}<a class="title" href="${esc(url('broadcast.cgi', { action: 'show_new_event_from_schedule', series_id: s.series_id, start_date: s.start }))}">${esc(seriesLabel(s))}</a>`
            + `<span class="badges">${mineBadge(s)}<span class="badge badge-muted">${esc(T('label_create_event'))}</span></span></li>`;
        return panel('schedule', T('title_open_schedule'), d.schedule.length, d.schedule.filter(s => s.urgent).length,
            list(d.schedule, row, T('label_no_open_schedule', d.days)));
    }

    function plansHtml(d) {
        const LINKS = { series: url('series.cgi', { action: 'list_series' }), timeslots: url('studio-timeslots.cgi', {}) };
        const items = ['timeslots', 'series'].filter(k => d.plans[k]).map(k => ({ kind: k, ...d.plans[k] }));
        if (!items.length) return '';
        const ended = p => p.days_left < 0;
        const row = p => `<li data-href="${esc(LINKS[p.kind])}"><span class="when"><span class="fmt">${esc(DTF.date(p.end))}</span>`
            + `<span class="badge ${p.urgent ? 'badge-danger' : 'badge-warn'}">${esc(ended(p) ? T('label_plans_ended') : relDay(p.end))}</span></span>`
            + `<a class="title" href="${esc(LINKS[p.kind])}"><small>${esc(T(`label_plans_${p.kind}`))}</small>${esc(T('label_plans_count', p.count))}</a>`
            + `<span class="badges"><span class="badge badge-muted">${esc(T('label_extend'))}</span></span></li>`;
        return panel('plans', T('title_plans_ending'), null, items.filter(p => p.urgent).length,
            `<p class="hint">${esc(T('hint_plans_ending', d.plan_days))}</p>` + list(items, row, ''));
    }

    function seriesHtml(d) {
        const href = s => Context.can('read_event') ? url('list-events.cgi', { series_id: s.series_id }) : url('series-schedule.cgi', { series_id: s.series_id });
        const next = s => s.next
            ? `<span class="when"><span class="fmt">${esc(DTF.datetime(s.next.start))}</span><span class="badge">${esc(relDay(s.next.start))}</span></span>`
            : `<span class="when"><span class="badge badge-muted">${esc(T('label_no_next_event'))}</span></span>`;
        const row = s => `<li data-href="${esc(href(s))}">${next(s)}<span class="title">${esc(s.single ? T('label_single_events') : s.name)}`
            + `${s.next?.title ? `<small>${esc(s.next.title)}</small>` : ''}</span></li>`;
        return panel('series', T('title_my_series'), d.series.length, 0, list(d.series, row, T('label_no_series')));
    }

    // ---------------------------------------------------------------- Aufbau

    function render(d) {
        const el = document.getElementById('my_overview');
        // Reihenfolge nach der Hierarchie: Sendereihen, Pläne, Plantermine, Sendungen, Audio
        const parts = [
            d.series   ? seriesHtml(d)   : '',
            d.plans    ? plansHtml(d)    : '',
            d.schedule ? scheduleHtml(d) : '',
            d.events && d.series?.length !== 0 ? eventsHtml(d) : '',     // ohne eigene Sendereihe: Hinweis nur bei Meine Sendereihen
            d.audio    ? audioHtml(d)    : '',
        ].filter(Boolean);
        // ohne Sendereihe und ohne Rolle: Hinweis, wer Rechte vergibt
        const start = !d.series?.length && !d.user.roles.length && !d.user.admin
            ? `<p class="hint-warn">${esc(T('hint_getting_started'))} <a href="help.cgi?">${esc(T('label_help'))}</a></p>` : '';
        el.innerHTML = headHtml(d) + start + `<div class="overview-grid">${parts.join('')}</div>`;
        el.classList.remove('loading');
        initDataHref(el);
    }

    async function load() {
        const data = await getJson('my-overview.cgi', { action: 'list', ...ids() });
        if (data) render(data);
    }

    window.calcms.init_my_overview = async function () {
        await loadLocalization();
        await Context.permissions();
        await load();
    };
})();
