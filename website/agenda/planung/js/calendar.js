if (window.namespace_calendar_js) throw "stop"; window.namespace_calendar_js = true;
"use strict";

(() => {
    /* ============ Hilfsfunktionen ============
       Alle Zeiten sind "naive" Minuten (Date.UTC-Arithmetik):
       keine Zeitzonen-/Sommerzeitfehler im Browser. */
    const esc = escapeHtml;
    const on = v => String(v) === '1';
    const L = (k, ...a) => calText(k, ...a);          // Texte nur aus po-Dateien (calendar-tools.js)
    const toMin = s => { const m = /(\d+)-(\d+)-(\d+)[ T](\d+):(\d+)/.exec(s || ''); return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) / 60000 : NaN; };
    const iso = min => new Date(min * 60000).toISOString();
    const dayNo = d => toMin(d + ' 00:00') / 1440;
    const ymd = n => iso(n * 1440).slice(0, 10);
    const hm = min => iso(min).slice(11, 16);
    const dt = min => iso(min).slice(0, 16).replace('T', ' ') + ':00';
    const nowMin = () => { const n = new Date(); return Date.UTC(n.getFullYear(), n.getMonth(), n.getDate(), n.getHours(), n.getMinutes()) / 60000; };
    const fmt = o => { try { return new Intl.DateTimeFormat(window.region || document.documentElement.lang || undefined, { timeZone: 'UTC', ...o }); } catch { return new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', ...o }); } };
    const ids = contextIds;

    const S = { date: '', range: '28', dayStart: 6, gen: 0, cache: new Map(), data: {}, first: true, view: null, pointAt: null, byId: new Map(), q: '' };
    const DAY = () => S.range === '1';
    const todayNo = () => Math.floor((nowMin() - S.dayStart * 60) / 1440);
    const FILTERS = [['event', 'e', 'show_events', 'label_events', 1], ['schedule', 's', 'show_schedule', 'label_schedule', 1],
                     ['play', 'p', 'show_playout', 'label_playout', 0], ['work', 'w', 'show_worktime', 'label_worktime', 0]];

    /* ============ Zustand <-> URL ============ */
    function readUrl() {
        const p = new URLSearchParams(location.search);
        S.dayStart = (Number(p.get('day_start') ?? window.day_start) || 0) % 24;
        // Zeitraum: Link > im Browser gemerkt (je Projekt/Studio) > Handy: 1 Tag > 28 Tage
        S.range = p.get('range') || window.cal_range || loadRange() || (innerWidth < 960 ? '1' : '28');
        const d = p.get('date') || '';
        S.date = /^\d{4}-\d\d-\d\d/.test(d) ? d.slice(0, 10) : ymd(todayNo());
    }
    function makeUrl(o = {}) {
        const u = new URL(location.href);
        const v = { date: S.date, range: S.range, day_start: S.dayStart,
                    ...Object.fromEntries(FILTERS.map(f => [f[1], +isChecked('#' + f[2])])), ...o };
        for (const k in v) v[k] === null ? u.searchParams.delete(k) : u.searchParams.set(k, v[k]);
        return u.toString();
    }
    function pushUrl(replace) {
        const url = makeUrl();
        history[replace ? 'replaceState' : 'pushState'](null, '', url);
        appendHistory(url);
    }
    // [erster Tag, letzter Tag] als Tagesnummern
    function span(date = S.date) {
        if (S.range === 'month') { const [y, m] = date.split('-').map(Number); return [Date.UTC(y, m - 1, 1) / 864e5, Date.UTC(y, m, 1) / 864e5 - 1]; }
        const n = +S.range || 7, d = dayNo(date), f = n === 28 ? d - (d + 3) % 7 : d;   // 28 Tage: ab Montag
        return [f, f + n - 1];
    }
    function shift(dir) {
        if (S.range === 'month') { const [y, m] = S.date.split('-').map(Number); return ymd(Date.UTC(y, m - 1 + dir, 1) / 864e5); }
        return ymd(dayNo(S.date) + dir * (+S.range || 7));
    }
    function go(o = {}) {
        if (o.date) S.date = o.date;
        if (o.range) S.range = o.range;
        S.first = true; syncControls(); pushUrl(); show();
    }

    /* ============ Laden (parallel, gecacht, mit Prefetch) ============ */
    function cached(k, fn) {
        const e = S.cache.get(k);
        if (e && Date.now() - e.t < 60000) return e.p;
        const p = fn().then(r => { if (!r) S.cache.delete(k); return r; });
        S.cache.set(k, { t: Date.now(), p });
        return p;
    }
    const key = (...a) => [getProjectId(), getStudioId(), ...a].join(':');

    // Sendungen wochenweise: Limit pro Request greift nie, Teilstücke sind wiederverwendbar
    async function loadEvents(f, l) {
        const end = l + 2, details = DAY() ? 1 : 0, parts = [], seen = new Map();
        for (let a = f; a < end; a += 7) parts.push([a, Math.min(a + 7, end)]);
        const res = await Promise.all(parts.map(([a, b]) => cached(key('ev', a, b, details),
            () => getJson('broadcast.cgi', { ...ids(), action: 'list', json: 1, details, from: ymd(a) + ' 00:00', till: ymd(b) + ' 00:00' }))));
        res.forEach(r => (r?.items || []).forEach(i => seen.set(i.event_id, i)));
        return [...seen.values()];
    }
    async function loadPart(part, f, l) {   // ±1 Tag Rand: start_date in der DB ist um day_starting_hour verschoben
        const r = await cached(key(part, f, l), () => getJson('calendar-content.cgi', { ...ids(), part, from: ymd(f - 1), till: ymd(l + 1) }));
        return r ? r.items || [] : null;      // null = Fehler/unbekannt (nicht "leer")
    }
    function prefetch() {
        (window.requestIdleCallback || setTimeout)(() => [1, -1].forEach(dir => {
            const [f, l] = span(shift(dir));
            loadEvents(f, l); loadPart('schedule', f, l); loadPart('grid', f, l);
        }));
    }

    async function show() {
        const gen = ++S.gen, [f, l] = span(), root = document.getElementById('calendar');
        root.classList.add('loading');
        const jobs = { event: loadEvents(f, l), schedule: loadPart('schedule', f, l), grid: loadPart('grid', f, l),
                       work: loadPart('work', f, l), play: loadPart('playout', f, l) };
        const core = await Promise.all([jobs.event, jobs.schedule, jobs.grid]);
        if (gen !== S.gen) return;
        [S.data.event, S.data.schedule, S.data.grid] = [core[0] || [], core[1] || [], core[2] || []];
        // Dienstzeiten/Playout kommen meist schnell: kurz abwarten, damit nur einmal gerendert wird.
        // Bis sie da sind (null), werden keine Playout-abhängigen Badges gezeigt, sonst blinken sie erst rot.
        const rest = Promise.all([jobs.work, jobs.play]), early = await Promise.race([rest, new Promise(r => setTimeout(r, 350, null))]);
        if (gen !== S.gen) return;
        [S.data.work, S.data.play] = early || [null, null];
        render(); root.classList.remove('loading');
        if (!early) {
            const late = await rest;
            if (gen !== S.gen) return;
            [S.data.work, S.data.play] = late;
            render();
        }
        prefetch();
        if (new URLSearchParams(location.search).has('debug')) console.table(Object.fromEntries(Object.entries(S.data).map(([k, v]) => [k, v?.length ?? 'FEHLER'])));
    }

    /* ============ Modell: normalisieren, Konflikte ============ */
    let seq = 0;
    function norm(kind, r) {
        const s = toMin(r.start);
        if (isNaN(s)) return null;
        let e = toMin(r.end); if (!(e > s)) e = s + 1;
        const n = ++seq, p = r.project_id ?? getProjectId(), st = r.studio_id ?? getStudioId(), series = r.series_id ? +r.series_id : -1;
        // gleiche id-Schemata wie bisher, calendar-tools.js zerlegt sie unverändert
        const id = { event: `event_${p}_${st}_${series}_${r.event_id}`, schedule: `event_${p}_${st}_${series}_s${n}`,
                     grid: `grid_${p}_${st}_${series}_g${n}`, work: `work_${p}_${st}_${r.schedule_id}_w${n}`, play: `play_${p}_${st}_p${n}` }[kind];
        return { kind, r, s, e, id, series_id: series };
    }
    function model() {
        const [f, l] = span(), days = [], all = [], now = nowMin();
        for (let d = f; d <= l; d++) days.push(d);
        const plPending = !S.data.play;       // Playout noch nicht geladen
        for (const k in S.data) for (const r of S.data[k] || []) { const it = norm(k, r); if (it) all.push(it); }
        const ev = all.filter(i => i.kind === 'event'), sc = all.filter(i => i.kind === 'schedule');
        const pl = new Map(all.filter(i => i.kind === 'play').map(i => [i.r.start, i.r]));
        const have = new Set(ev.map(e => `${e.series_id}|${e.s}|${e.e}`));
        sc.forEach(s => { if (have.has(`${s.series_id}|${s.s}|${s.e}`)) s.hidden = true; });   // Plantermin bereits als Sendung angelegt
        ev.forEach(e => { e.pl = pl.get(e.r.start); e.plPending = plPending; e.running = e.s <= now && now < e.e; });
        // Konflikte: echte Überschneidung von Sendungen/Planterminen (Entwürfe ausgenommen)
        const c = [...ev.filter(e => !on(e.r.draft)), ...sc.filter(s => !s.hidden)].sort((a, b) => a.s - b.s || a.e - b.e);
        for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length && c[j].s < c[i].e; j++) c[i].error = c[j].error = true;
        S.byId = new Map(all.map(i => [i.id, i]));
        return { days, all };
    }

    /* ============ Badges (Port von audio.pm) ============ */
    // Badge aus default.css; c = ok|warn|error (error -> badge-danger)
    const badge = (c, txt, title) => `<span class="badge badge-${c === 'error' ? 'danger' : c}"${title ? ` title="${esc(title)}"` : ''}>${txt}</span>`;
    const nb = (l, v) => v ? badge('ok', `<b>${l}</b>&nbsp;|&nbsp;${esc(v)}`) : '';
    const min = s => Math.floor((s + 30) / 60);
    const A = {
        dur(a, e, txt, tip) {
            if (!(a && e)) return '';
            const d = 100 * a / e;
            if (d > 101) return badge('warn', txt, L('audio_too_long', min(e), min(a)));
            if (d < 99.97) return badge('error', txt, L('audio_too_short', min(e), min(a)));
            return badge('ok', txt, tip);
        },
        loud(v, pre, round) {
            v = +(+v).toFixed(1); if (!v) return '';
            let c = 'ok'; if (v > -18.5) c = 'warn'; if (v > -16) c = 'error'; if (v < -24) c = 'warn'; if (v < -27) c = 'error';
            return badge(c, `${pre}${round ? Math.trunc(v - .5) : v} dB`);
        },
        file(file, id) {
            const m = /id(\d+)/.exec(file || '');
            if (!m) return badge('error', esc(L('label_playout')), L('audio_no_file'));
            return +m[1] === +id ? '' : badge('error', esc(L('label_playout')), L('audio_wrong_file', file));
        },
    };
    function audioLine(it) {
        if (it.plPending) return '';          // erst anzeigen, wenn die Playout-Daten da sind
        const r = it.r, p = it.pl;
        return [
            p ? A.dur(+p.duration, +p.event_duration || (it.e - it.s) * 60, `${min(p.duration)} min`, `${Math.round(p.duration)} s`) : '',
            p && p.rms_left ? A.loud(p.rms_left, 'L: ', 1) : '', p && p.rms_right ? A.loud(p.rms_right, 'R: ', 1) : '',
            !on(r.live) ? A.file(p?.file, r.event_id) : '',      // vorproduziert ohne passende Datei im Playout
        ].join('');
    }
    function playHtml(r, skipPath) {
        const f = [r.format, r.format_version, r.format_profile].filter(Boolean).join(' ').replace('MPEG Audio Version 1 Layer 3', 'MP3') + (r.format_settings ? ' ' + r.format_settings : '');
        return [
            r.errors ? `<b>${esc(L('audio_errors'))}</b>: ${esc(r.errors)}` : '',
            A.dur(+r.duration, +r.event_duration, `${+(r.duration / 3600).toPrecision(1)} h`, `${Math.round(r.duration)} s`),
            r.bitrate ? badge(r.bitrate < 192 ? 'error' : r.bitrate >= 200 ? 'warn' : 'ok', `${r.bitrate} kBit/s`) : '',
            r.bitrate_mode ? badge(r.bitrate_mode === 'CBR' ? 'ok' : 'error', esc(r.bitrate_mode)) : '',
            r.replay_gain ? `<b>${esc(L('audio_replay_gain'))}</b> ${(+r.replay_gain).toFixed(1)}` : '',
            r.sampling_rate ? badge(+r.sampling_rate === 44100 ? 'ok' : 'error', `${r.sampling_rate} Hz`) : '',
            r.channels ? badge(+r.channels === 2 ? 'ok' : 'error', `${r.channels} ch.`) : '',
            r.stream_size ? nb(esc(L('audio_size')), Math.round(r.stream_size / 1048576) + 'MB') : '',
            nb(esc(L('audio_format')), f.trim()), nb(esc(L('audio_library')), r.writing_library),
            r.rms_left ? A.loud(r.rms_left, 'L: ') : '', r.rms_right ? A.loud(r.rms_right, 'R: ') : '',
            skipPath ? '' : nb(esc(L('audio_path')), r.file), nb(esc(L('audio_updated_at')), r.updated_at), nb(esc(L('audio_modified_at')), r.modified_at),
        ].join('');
    }

    /* ============ Darstellung einzelner Einträge ============ */
    const freq = r => {
        const f = +r.frequency; if (r.period_type !== 'days' || !(f > 0)) return '';
        return f >= 7 && f % 7 === 0 ? (f / 7 === 1 ? '1 week' : `${f / 7} weeks`) : (f === 1 ? '1 day' : `${f} days`);
    };
    const schedTitle = r => [r.series_name === '_single_' ? L('single_events') : r.series_name, r.title].filter(Boolean).join(' – ');
    const title = it => it.kind === 'event' ? (it.r.full_title_no_series || it.r.title || '') : it.kind === 'schedule' ? schedTitle(it.r) : (it.r.title || it.r.type || '');
    const tip = it => `${hm(it.s)}–${hm(it.e)} ${it.kind === 'event' ? [it.r.series_name, title(it)].filter(Boolean).join(' – ') : title(it)}`
        + ({ event: L('label_edit_show'), schedule: L('label_create_show'), grid: L('label_free_slot') }[it.kind] ? '\n' + L({ event: 'label_edit_show', schedule: 'label_create_show', grid: 'label_free_slot' }[it.kind]) : '');

    function cls(it) {
        const r = it.r, c = [it.kind];
        if (it.kind === 'event' || it.kind === 'schedule') {
            if (it.kind === 'event') { if (r.content_format !== 'markdown') c.push('creole'); if (it.series_id < 0) c.push('no_series'); }
            for (const k of ['rerun', 'archived', 'playout', 'published', 'live', 'disable_event_sync', 'draft']) if (on(r[k])) c.push(k);
            if (!on(r.live)) c.push('preproduced'); if (!on(r.playout)) c.push('no_playout'); if (!on(r.rerun)) c.push('no_rerun');
            if (it.error) c.push('error');
            if (it.running) c.push('running');
        }
        if (it.kind === 'play' && it.e <= nowMin()) c.push('past');
        return c.join(' ');
    }
    function icons(it) {
        const r = it.r, i = (n, t) => `<sprite-icon name="${n}" title="${esc(t)}"></sprite-icon>`, o = [];
        if (!on(r.rerun)) o.push(on(r.live) ? i('mic', L('label_live')) : i('mic-off', L('label_preproduced')));
        else o.push(i('replay', L('label_rerun')));
        if (on(r.playout)) o.push(i('play', it.pl ? L('label_playout') + ': ' + it.pl.file : L('label_playout')));
        else if (r.upload_status) o.push(i(r.upload_status === 'uploaded' ? 'prepare' : 'processing', r.upload_status));
        if (on(r.archived)) o.push(i('archive', L('label_archived')));
        if (on(r.draft)) o.push(i('draft', L('label_draft')));
        return o.join('');
    }
    const iconImg = (r, c) => r.series_icon_url ? `<img class="${c}" loading="lazy" src="${esc(r.series_icon_url)}">` : '';

    function inner(it) {   // Inhalt in der Wochenansicht
        const r = it.r;
        if (it.kind === 'event') return `<div class="icons"><span class="header">${esc(r.series_name)}</span>${icons(it)}${iconImg(r, 'icon')}</div>`
            + `<div class="text"><div class="header">${esc(title(it))}</div><span class="weak">${audioLine(it)}</span></div>`;
        if (it.kind === 'schedule') { const f = freq(r); return `<div class="text"><div class="header">${esc(title(it))}</div>${f ? `(${f})` : ''}</div>`; }
        if (it.kind === 'work') return `<div class="header">${esc(title(it))}</div>`;
        return '';
    }

    /* ============ Wochen-/Mehrtagesansicht ============ */
    // überlappende Einträge einer Spalte nebeneinander (Lanes)
    function layout(segs) {
        const act = segs.filter(s => s.it.kind === 'event' || s.it.kind === 'schedule').sort((a, b) => a.from - b.from || b.to - a.to);
        let cluster = [], end = -1, lanes = [];
        const flush = () => { cluster.forEach(s => s.n = lanes.length); cluster = []; lanes = []; };
        for (const s of act) {
            if (s.from >= end) flush();
            let l = lanes.findIndex(e => e <= s.from);
            if (l < 0) l = lanes.push(0) - 1;
            lanes[l] = s.to; s.lane = l; cluster.push(s);
            end = cluster.length === 1 ? s.to : Math.max(end, s.to);
        }
        flush();
    }

    function renderGrid(m, sc) {
        const ds = S.dayStart * 60, hh = innerWidth < 960 ? 72 : 90, tn = todayNo(), d0 = m.days[0];
        let cols = m.days.map(d => ({ d, cs: d * 1440 + ds, segs: [] }));
        for (const it of m.all) {                       // jeden Eintrag auf die Tagesspalten aufteilen
            if (it.hidden) continue;
            const a = Math.max(0, Math.floor((it.s - ds) / 1440) - d0), b = Math.min(cols.length - 1, Math.floor((it.e - 1 - ds) / 1440) - d0);
            for (let i = a; i <= b; i++) {
                const c = cols[i], from = Math.max(it.s, c.cs), to = Math.min(it.e, c.cs + 1440);
                if (to > from) c.segs.push({ it, from, to });
            }
        }
        // nur Tage mit Sendezeit, Sendung oder Planung (Dienstzeiten nur wenn eingeblendet), wie bisher
        const work = isChecked('#show_worktime');
        cols = cols.filter(c => c.segs.some(s => ['event', 'schedule', 'grid'].includes(s.it.kind) || (work && s.it.kind === 'work')));
        if (!cols.length) { S.view = null; S.shown = null; return `<div class="ag-empty">${esc(L('label_no_events'))}</div>`; }
        sc.style.setProperty('--n', cols.length);
        const next = cols.some(c => c.d === tn) ? -1 : cols.findIndex(c => c.d > tn);   // kein Eintrag heute: nächster Tag als Marke
        let mn = 1440, mx = 0;
        for (const c of cols) { c.segs.forEach(s => { mn = Math.min(mn, s.from - c.cs); mx = Math.max(mx, s.to - c.cs); }); layout(c.segs); }
        if (mx <= mn) [mn, mx] = [0, 1440];
        const top = Math.floor(mn / 60), bot = Math.ceil(mx / 60);
        S.view = { top, hh }; S.shown = [cols[0].d, cols[cols.length - 1].d];
        sc.style.setProperty('--hh', hh + 'px');

        const wd = d => fmt({ weekday: 'short' }).format(new Date(d * 864e5)), dm = d => fmt({ day: '2-digit', month: '2-digit' }).format(new Date(d * 864e5));
        // Tag im Jahr über dem Datum nur, wenn in der Sendungsliste als Spalte gewählt (Einstellung event_list)
        const doy = d => { const y = new Date(d * 864e5).getUTCFullYear(); return d - Date.UTC(y, 0, 0) / 864e5; };
        const doyHtml = d => S.showDoy ? `<small class="doy" title="${esc(L('label_day_of_year'))}">${doy(d)}</small>` : '';
        const dayHead = (d, i) => `<div class="cal-dayhead${d === tn ? ' today' : i === next ? ' today next' : ''}" data-date="${ymd(d)}" title="${esc(fmt({ dateStyle: 'full' }).format(new Date(d * 864e5)))}">${doyHtml(d)}<b>${wd(d)}</b><span>${dm(d)}</span></div>`;
        const colHtml = c => {
            const seg = s => {
                const it = s.it, y = (s.from - c.cs - top * 60) * hh / 60, h = Math.max((s.to - s.from) * hh / 60, 12);
                const pos = s.n ? `;left:${(100 * s.lane / s.n).toFixed(2)}%;width:${(100 / s.n).toFixed(2)}%` : '';
                const cont = (s.from > it.s ? ' cu' : '') + (s.to < it.e ? ' cd' : '');
                return `<div class="${cls(it)} it${cont}" id="${it.id}${s.from > it.s ? '_' + c.d : ''}" data-iid="${it.id}" start="${esc(it.r.start)}" `
                    + `style="top:${y.toFixed(1)}px;height:${h.toFixed(1)}px;--h:${h.toFixed(1)}px${pos}" title="${esc(tip(it))}">${inner(it)}</div>`;
            };
            return `<div class="cal-col${c.d === tn ? ' today' : ''}" data-d="${c.d}" data-cs="${c.cs}">${c.segs.filter(s => !s.n).map(seg).join('')}`
                + `<div class="lanes">${c.segs.filter(s => s.n).map(seg).join('')}</div></div>`;
        };

        const tpl = ['4.5rem'], head = ['<div class="cal-corner" id="position"></div>'];
        const hours = Array.from({ length: bot - top }, (_, i) => `<span style="top:${i * hh}px">${pad2((S.dayStart + top + i) % 24)}:00</span>`).join('');
        const body = [`<div class="cal-times">${hours}</div>`];
        cols.forEach((c, i) => {
            if (i && Math.floor((c.d + 3) / 7) !== Math.floor((cols[i - 1].d + 3) / 7)) { tpl.push('.4rem'); head.push('<i class="cal-gap"></i>'); body.push('<i class="cal-gap"></i>'); }   // Wochentrenner
            tpl.push('minmax(3.4rem,1fr)'); head.push(dayHead(c.d, i)); body.push(colHtml(c));
        });
        const t = tpl.join(' ');
        return `<div class="cal-head" style="grid-template-columns:${t}">${head.join('')}</div>`
            + `<div class="cal-body" style="grid-template-columns:${t};height:${(bot - top) * hh}px">${body.join('')}</div>`;
    }

    function tickNow() {   // rote Linie "jetzt"
        document.querySelectorAll('.cal-now').forEach(l => l.remove());
        if (!S.view) return;
        const n = nowMin(), c = [...document.querySelectorAll('#calendar .cal-col')].find(c => n >= +c.dataset.cs && n < +c.dataset.cs + 1440);
        const y = c ? (n - c.dataset.cs - S.view.top * 60) * S.view.hh / 60 : -1;
        if (c && y >= 0) c.insertAdjacentHTML('beforeend', `<div class="cal-now" style="top:${y}px"></div>`);
    }

    /* ============ Tagesansicht: Agenda mit mehr Details ============ */
    function card(it) {
        const r = it.r, dur = Math.round(it.e - it.s);
        let main = '';
        if (it.kind === 'event') {
            const ex = [r.excerpt, r.user_excerpt].filter(Boolean).join(' ');
            main = `<div class="c-series">${esc(r.series_name)}</div><div class="c-title">${esc(title(it))}</div>`
                + (ex ? `<div class="c-excerpt">${esc(ex)}</div>` : '') + (r.topic ? `<div class="c-topic">${esc(r.topic)}</div>` : '')
                + `<div class="c-meta">${icons(it)}${audioLine(it)}${+r.comment_count ? ` <span title="${esc(L('label_comments'))}"><sprite-icon name="comment"></sprite-icon> ${+r.comment_count}</span>` : ''}</div>`;
        } else if (it.kind === 'schedule') { const f = freq(r); main = `<div class="c-title">${esc(title(it))}</div>${f ? `<div class="c-meta">(${f})</div>` : ''}`; }
        else if (it.kind === 'work') main = `<div class="c-title">${esc(title(it))}</div><div class="c-series">${esc(r.type)}</div>`;
        else main = `<div class="c-series">${esc(L('label_playout'))}</div><div class="c-title c-file">${esc(r.file)}</div>${r.rms_image ? `<img class="c-rms" loading="lazy" src="/media/playout/${esc(r.rms_image)}">` : ''}<div class="c-meta">${playHtml(r, true)}</div>`;
        return `<div class="${cls(it)} ag-card" id="${it.id}" data-iid="${it.id}" start="${esc(r.start)}" title="${esc(tip(it))}">`
            + `<div class="c-time"><b>${hm(it.s)}</b><span>${hm(it.e)}</span><small>${dur} min</small></div>`
            + (it.kind === 'event' ? iconImg(r, 'c-icon') : '') + `<div class="c-main">${main}</div></div>`;
    }
    function renderDay(m) {
        S.view = null; S.shown = null;
        const d = m.days[0], cs = d * 1440 + S.dayStart * 60, ce = cs + 1440, inDay = i => i.e > cs && i.s < ce;
        const rows = m.all.filter(i => !i.hidden && i.kind !== 'grid' && inDay(i)).sort((a, b) => a.s - b.s || (a.kind === 'play') - (b.kind === 'play') || a.e - b.e);   // Playout direkt nach seiner Sendung
        const slots = m.all.filter(i => i.kind === 'grid' && inDay(i)).sort((a, b) => a.s - b.s);
        return `<div class="ag-head"><h2>${esc(fmt({ dateStyle: 'full' }).format(new Date(d * 864e5)))}</h2><div class="ag-slots">`
            + slots.map(i => `<button type="button" class="grid" id="${i.id}" data-iid="${i.id}" data-at="${dt(Math.max(i.s, cs))}" title="${esc(L('label_free_slot'))}"><sprite-icon name="add"></sprite-icon> ${hm(i.s)}–${hm(i.e)}</button>`).join('')
            + `</div></div><div class="ag-list">${rows.map(card).join('') || `<div class="ag-empty">${esc(L('label_no_events'))}</div>`}</div>`;
    }

    /* ============ Render ============ */
    // Anzeige: erster/letzter Tag mit Studiozeit/Eintrag der aktuellen Ansicht (nicht der rechnerische Zeitraum)
    const RANGE_KEYS = { month: 'label_month', 28: 'label_4_weeks', 14: 'label_2_weeks', 7: 'label_1_week', 1: 'label_day' };
    const dayFmt = (d, o) => fmt(o).format(new Date(d * 864e5));
    function rangeLabel(m) {
        const [a, b] = S.shown || [m.days[0], m.days[m.days.length - 1]], r = L(RANGE_KEYS[S.range]);
        const full = a === b ? dayFmt(a, { weekday: 'short', day: 'numeric', month: 'short' })
            : `${dayFmt(a, { day: 'numeric', month: 'numeric' })} – ${dayFmt(b, { day: 'numeric', month: 'numeric' })}`;
        return `<b>${esc(full)}</b><small>${esc(dayFmt(b, { year: 'numeric' }))}${r ? ' · ' + esc(r) : ''}</small>`;
    }
    function render() {
        const root = document.getElementById('calendar'), sc = root.firstElementChild, st = sc.scrollTop, m = model();
        root.dataset.view = DAY() ? 'day' : 'grid';
        sc.innerHTML = DAY() ? renderDay(m) : renderGrid(m, sc);
        applyFilters(); applySearch(); tickNow();
        $('#current_date').html(rangeLabel(m));
        if (S.first) {      // nach Navigation: zur aktuellen Uhrzeit scrollen, sonst Position behalten
            S.first = false;
            const n = sc.querySelector('.cal-now');
            sc.scrollTop = n ? Math.max(0, n.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - sc.clientHeight / 3) : 0;
        } else sc.scrollTop = st;
    }

    function applyFilters() { FILTERS.forEach(f => document.getElementById('calendar').classList.toggle('hide-' + f[0], !isChecked('#' + f[2]))); }
    function applySearch() {
        document.querySelectorAll('#calendar .event, #calendar .schedule, #calendar .play').forEach(el => {
            el.style.display = !S.q || el.textContent.toLowerCase().includes(S.q) ? '' : 'none';
        });
    }

    /* ============ Interaktion ============ */
    // Zeit unter dem Mauszeiger (15-Minuten-Raster) bzw. Startzeit des Sendezeit-Buttons
    function timeAt(e) {
        const a = e.target.closest?.('[data-at]'); if (a) return a.dataset.at;
        const col = e.target.closest?.('.cal-col'); if (!col || !S.view) return null;
        const y = e.clientY - col.getBoundingClientRect().top;
        return dt(+col.dataset.cs + Math.floor((S.view.top * 60 + y * 60 / S.view.hh) / 15) * 15);
    }
    window.getNearestDatetime = () => S.pointAt || dt(nowMin());     // wird von calendar-tools.js::handleGrid benutzt
    window.getGridSlot = iid => { const it = S.byId.get(iid); return it ? { start: dt(it.s), end: dt(it.e) } : null; };   // Studiozeit unter dem Klick (handleGrid)

    /* ---- Playout: Hover = schwebende Vorschau (nimmt keine Maus-Ereignisse an), Klick = Dialog ---- */
    const playRec = el => { const it = S.byId.get(el.dataset.play || el.dataset.iid); return it && (el.dataset.play ? it.pl : it.r); };
    const rmsImg = (r, c = '') => r.rms_image ? `<img class="${c}" src="/media/playout/${esc(r.rms_image)}">` : '';
    let tipEl = null;
    function hideTip() { if (tipEl) tipEl.hidden = true; }
    function showTip(el, e) {
        const r = playRec(el); if (!r) return hideTip();
        if (!tipEl) { tipEl = document.createElement('div'); tipEl.id = 'play-tip'; document.body.append(tipEl); }
        if (tipEl.dataset.k !== el.id) { tipEl.dataset.k = el.id; tipEl.innerHTML = `<b>${esc(DTF.datetime(r.start))}</b>${rmsImg(r)}<div>${playHtml(r)}</div>`; }
        tipEl.hidden = false;
        const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
        let x = e.clientX + 16; if (x + w > innerWidth - 8) x = Math.max(8, e.clientX - w - 16);
        tipEl.style.left = x + 'px'; tipEl.style.top = Math.min(Math.max(8, e.clientY - 24), Math.max(8, innerHeight - h - 8)) + 'px';
    }
    function playDialog(r) {
        hideTip();
        const buttons = {};
        if (Context.can('update_event_status_playout'))
            buttons[L('button_delete')] = () => confirmDelete(`${L('label_playout')}: ${r.file ?? DTF.datetime(r.start)}`, () => deletePlayout(r));
        buttons[L('button_close')] = closeDialog;
        showDialog({ width: 'min(940px, 94vw)', title: esc(DTF.datetime(r.start)), buttons,
            content: `<div class="play-dialog">${rmsImg(r)}<div>${playHtml(r)}</div></div>` }).addClass('play-dialog-box');
    }
    async function deletePlayout(r) {
        closeDialog();
        await fetch('playout.cgi?' + new URLSearchParams({ action: 'delete', project_id: r.project_id, studio_id: r.studio_id, start_date: r.start }));
        S.cache.clear(); show();
    }

    function bindCalendar() {
        const root = document.getElementById('calendar');
        root.addEventListener('click', e => { S.pointAt = timeAt(e); }, true);   // Capture: läuft vor den jQuery-Handlern
        root.addEventListener('mousedown', e => { if (e.target.closest('[data-play]')) e.stopPropagation(); }, true);   // Playout-Button öffnet nicht den Editor
        root.addEventListener('click', e => {
            const h = e.target.closest('.cal-dayhead'); if (h) return go({ date: h.dataset.date, range: '1' });
            const p = e.target.closest('.play, [data-play]'), r = p && playRec(p); if (r) playDialog(r);
        });
        root.addEventListener('contextmenu', e => e.preventDefault());           // Rechtsklick = Ausnahme-Termin
        let raf = 0;
        root.addEventListener('mousemove', e => {
            const p = e.target.closest('.it.play'); p ? showTip(p, e) : hideTip();
            cancelAnimationFrame(raf);
            raf = requestAnimationFrame(() => { const t = timeAt(e), el = document.getElementById('position'); if (el) el.textContent = t ? DTF.datetime(t) : ''; });
        });
        root.addEventListener('mouseleave', hideTip);
        root.addEventListener('scroll', hideTip, true);
        if (!S.esc) { S.esc = 1; document.addEventListener('keydown', e => { if (e.key === 'Escape') { hideTip(); if (document.querySelector('#dialog.play-dialog-box')) closeDialog(); } }); }
    }

    /* ============ Sidebar ============ */
    const getSwitch = (id, text, active) => `<div class="switch"><label><input id="${id}" type="checkbox" ${active ? 'checked' : ''}><span class="lever"></span>${text}</label></div>`;
    function initSidebar() {
        const ranges = Object.entries(RANGE_KEYS).sort((x, y) => (y[0] === 'month') - (x[0] === 'month') || y[0] - x[0]);
        const btn = (id, ic, key) => `<button type="button" class="cal-btn" id="${id}" title="${esc(L(key))}" aria-label="${esc(L(key))}"><sprite-icon name="${ic}"></sprite-icon></button>`;
        document.getElementById('calendarTable').insertAdjacentHTML('beforebegin', `<div class="sidebar cal-sidebar">
            <div class="cal-nav">
                ${btn('previous', 'navigate-before', 'label_cal_nav_prev')}
                <button type="button" class="cal-btn cal-date" id="selectDate" title="${esc(L('label_date'))}"><span id="current_date"></span></button>
                ${btn('next', 'navigate-next', 'label_cal_nav_next')}
                <button type="button" class="primary cal-today" id="setToday"><sprite-icon name="calendar"></sprite-icon> ${esc(L('button_today'))}</button>
            </div>
            <input id="start_date" type="text" hidden style="display:none" tabindex="-1" aria-hidden="true">
            <div class="cal-opts">
                <select id="range" title="${esc(L('label_period'))}">${ranges.map(([v, k]) => `<option value="${v}">${esc(L(k))}</option>`).join('')}</select>
                <select id="day_start" title="${esc(L('label_day_start'))}">${Array.from({ length: 24 }, (_, h) => `<option value="${h}">${pad2(h)}:00</option>`).join('')}</select>
            </div>
            <search-input id="search" placeholder="${esc(L('button_search'))}"></search-input></div>`);
    }
    function syncControls() { $('#range').val(S.range); $('#day_start').val(S.dayStart); }
    // Filterwahl wird je Projekt/Studio im Browser gemerkt; ein Parameter in der URL (Link) hat Vorrang
    const fkey = () => `calcms.calendar.filters.${getProjectId()}.${getStudioId()}`;
    const prefs = prefStore('');
    const loadFilters = () => prefs.json(fkey());
    const saveFilters = () => prefs.json(fkey(), Object.fromEntries(FILTERS.map(f => [f[1], +isChecked('#' + f[2])])));
    // gewaehlter Zeitraum je Projekt/Studio im Browser (ersetzt die fruehere Benutzereinstellung)
    const rkey = () => `calcms.calendar.range.${getProjectId()}.${getStudioId()}`;
    function loadRange() { const v = prefs(rkey()); return /^(month|\d{1,3})$/.test(v || '') ? v : null; }
    function saveRange(v) { prefs(rkey(), v); }
    const go2 = dir => go({ date: shift(dir) });
    function initControls() {
        const alt = (fn, e) => e.which === 2 ? openNewTab(makeUrl(fn())) : 0;
        $('#previous').on({ click: () => go2(-1), auxclick: e => alt(() => ({ date: shift(-1) }), e) });
        $('#next').on({ click: () => go2(1), auxclick: e => alt(() => ({ date: shift(1) }), e) });
        $('#setToday').on({ click: () => go({ date: ymd(todayNo()) }), auxclick: e => alt(() => ({ date: null }), e) });
        // Datumsauswahl: #start_date ist nur Datenhalter und nie sichtbar, die angezeigte Spanne ist der Auslöser
        S.fp?.destroy();
        S.fp = showDatePicker('#start_date', { config: { altInput: false, clickOpens: false, disableMobile: true, positionElement: document.getElementById('selectDate'),
            onChange: d => d[0] && go({ date: formatDate(d[0]) }) } });
        let wasOpen = false;
        $('#selectDate').on({ mousedown: () => { wasOpen = S.fp.isOpen; }, click: () => { if (wasOpen) return S.fp.close(); S.fp.setDate(S.date, false); S.fp.open(); } });
        if (!S.keys) {      // Tastatur: ← → blättern, T = heute
            S.keys = 1;
            document.addEventListener('keydown', e => {
                if (!document.getElementById('calendar') || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('#dialog, .flatpickr-calendar.open')) return;
                if (e.target.closest?.('input, textarea, select, search-input, [contenteditable]')) return;
                const k = e.key.toLowerCase(), d = { arrowleft: -1, arrowright: 1 }[k];
                if (d) { e.preventDefault(); go2(d); } else if (k === 't') go({ date: ymd(todayNo()) });
            });
        }
        $('#range').on('change', e => { saveRange(e.target.value); go({ range: e.target.value }); });
        $('#day_start').on('change', e => {
            S.dayStart = (+e.target.value) % 24;
            fetch('set-user-day-start.cgi?' + new URLSearchParams({ ...ids(), day_start: e.target.value }));
            go();
        });
        const search = document.querySelector('#search');
        search.onInput = q => { S.q = q.toLowerCase(); applySearch(); };
        search.onSearch = q => loadUrl('list-events.cgi?' + new URLSearchParams({ action: 'search', ...ids(), search: q }));
        const sb = $('#search').closest('.sidebar');
        const saved = loadFilters();
        FILTERS.forEach(([, q, id, lab, def]) => {
            const v = getUrlParameter(q), on_ = v !== null && v !== '' ? v !== '0' : q in saved ? !!saved[q] : !!def;
            sb.append(getSwitch(id, esc(L(lab)), on_));
        });
        $(FILTERS.map(f => '#' + f[2]).join()).on('click', e => { saveFilters(); applyFilters(); pushUrl(); if (e.target.id === 'show_worktime') render(); });
    }

    /* ============ Start ============ */
    window.calcms ??= {};
    window.calcms.init_calendar = async function () {
        await loadLocalization('calendar');
        await Context.permissions();
        // Ansichtseinstellungen des Nutzers (user_settings.pm): Spalte "Tag im Jahr" der Sendungsliste gilt auch hier
        const pref = await getJson('user-settings.cgi', { json: 1, action: 'get_pref', name: 'event_list', ...contextIds() }, { showErrors: false });
        S.showDoy = (pref?.value?.columns ?? []).includes('day_of_year');
        document.getElementById('content').classList.add('conflicts');   // aktiviert die Konfliktfarben aus den Benutzereinstellungen
        readUrl();
        initSidebar();
        document.getElementById('calendarTable').innerHTML = '<div id="calendar"><div class="cal-scroll"></div></div>';
        initControls(); bindCalendar(); setup_actions(); syncControls(); pushUrl(true);
        show();
        window.calcms.reload_calendar = () => { S.cache.clear(); show(); };       // nach Änderungen in Dialogen (calendar-tools.js)
        if (!S.bound) {
            S.bound = 1;
            setInterval(tickNow, 60000);
            addEventListener('popstate', () => { if (!document.getElementById('calendar')) return; readUrl(); syncControls(); S.first = true; show(); });
            addEventListener('pageshow', e => { if (e.persisted && document.getElementById('calendar')) window.calcms.reload_calendar(); });   // Zurück aus dem Editor: frische Daten
        }
    };
})();
