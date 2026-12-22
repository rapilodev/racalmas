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
                     ['work', 'w', 'show_worktime', 'label_worktime', 0]];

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
        const v = { p: null, date: S.date, range: S.range, day_start: S.dayStart,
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
            () => getJson('broadcast.cgi', { ...ids(), action: 'list', details, from_date: ymd(a), till_date: ymd(b) }))));
        res.forEach(r => (r?.items || []).forEach(i => seen.set(i.event_id, i)));
        return [...seen.values()];
    }
    async function loadPart(part, f, l) {   // ±1 Tag Rand: start_date in der DB ist um day_starting_hour verschoben
        const r = await cached(key(part, f, l), () => getJson('calendar-content.cgi', { ...ids(), part, from_date: ymd(f - 1), till_date: ymd(l + 1) }));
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
                     grid: `grid_${p}_${st}_${series}_g${n}`, work: `work_${p}_${st}_${r.schedule_id}_w${n}` }[kind];
        return { kind, r, s, e, id, series_id: series };
    }
    function model() {
        const [f, l] = span(), days = [], all = [], now = nowMin();
        for (let d = f; d <= l; d++) days.push(d);
        const plPending = !S.data.play;       // Playout noch nicht geladen
        for (const k of ['event', 'schedule', 'grid', 'work']) for (const r of S.data[k] || []) { const it = norm(k, r); if (it) all.push(it); }
        const ev = all.filter(i => i.kind === 'event'), sc = all.filter(i => i.kind === 'schedule');
        // Playout-Einträge gehören immer zu einer Sendung mit demselben Beginn (playout::get_scheduled) und stehen an ihr
        const pl = new Map((S.data.play || []).map(r => [r.start, r]));
        // Plantermin bereits als Sendung angelegt: wird immer gezeigt, liegt aber genau unter der Sendung und ist bei
        // eingeblendeten Sendungen verdeckt (CSS .covered); ohne Sendungsfilter sieht man so den ganzen Sendeplan
        // (Entwürfe zuerst: gibt es am selben Platz auch eine feste Sendung, gilt diese)
        const have = new Map([...ev].sort((a, b) => on(b.r.draft) - on(a.r.draft)).map(e => [`${e.series_id}|${e.s}|${e.e}`, e]));
        sc.forEach(s => { s.covered = have.get(`${s.series_id}|${s.s}|${s.e}`) ?? null; });
        ev.forEach(e => { e.pl = pl.get(e.r.start); e.plPending = plPending; e.running = e.s <= now && now < e.e; });
        // Konflikte: echte Überschneidung von Sendungen/Planterminen. Ein Entwurf belegt keinen Platz und zählt nicht,
        // sein Plantermin aber schon; der liegt unter dem Entwurf, deshalb trägt dieser dann die Markierung
        const isDraft = e => on(e?.r.draft);
        const c = [...ev.filter(e => !isDraft(e)), ...sc.filter(s => !s.covered || isDraft(s.covered))].sort((a, b) => a.s - b.s || a.e - b.e);
        for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length && c[j].s < c[i].e; j++) c[i].error = c[j].error = true;
        sc.forEach(s => { if (s.error && s.covered) s.covered.error = true; });
        S.byId = new Map(all.map(i => [i.id, i]));
        return { days, all };
    }

    /* ============ Badges: live/vorproduziert und Playout, js/playout.js (auch Sendungsliste und Editor) ============ */
    // Zustand des Audios erst anzeigen, wenn die Playout-Daten da sind; ein Entwurf braucht noch kein Audio
    // .audio-status: Auslöser des Infofelds (hoverInfoBox)
    const audioChip = it => {
        const chip = it.plPending || on(it.r.draft) ? '' : calcms.playout.statusChip(it.r, it.pl, false);
        return chip && `<span class="audio-status">${chip}</span>`;
    };
    /* ============ Darstellung einzelner Einträge ============ */
    // Rhythmus des Sendeplans in der Sprache des Nutzers, wie in der Liste der Pläne (datetime.js scheduleRhythm)
    const freq = r => scheduleRhythm({ period_type: r.period_type, frequency: r.frequency, week_of_month: r.week_of_month,
                                       weekday: r.schedule_weekday, month: r.schedule_month });
    const schedTitle = r => [r.series_name === '_single_' ? L('single_events') : r.series_name, r.title].filter(Boolean).join(' – ');
    const title = it => it.kind === 'event' ? (it.r.full_title_no_series || it.r.title || '') : it.kind === 'schedule' ? schedTitle(it.r) : (it.r.title || it.r.type || '');
    // Browser-Tooltip für Plantermine, Studiozeiten und Dienste; Sendungen haben keinen, nur ihr Audio-Badge das Infofeld (showInfoBox)
    const titleAttr = it => it.kind === 'event' ? '' : ` title="${esc(tip(it))}"`;
    const tip = it => `${hm(it.s)}–${hm(it.e)} ${it.kind === 'event' && on(it.r.draft) ? L('label_draft') + ': ' : ''}${it.kind === 'event' ? [it.r.series_name, title(it)].filter(Boolean).join(' – ') : title(it)}`
        + ({ event: L('label_edit_show'), schedule: L('label_create_show'), grid: L('label_free_slot') }[it.kind] ? '\n' + L(it.covered ? 'label_edit_show' : { event: 'label_edit_show', schedule: 'label_create_show', grid: 'label_free_slot' }[it.kind]) : '');

    function cls(it) {
        const r = it.r, c = [it.kind];
        if (it.kind === 'event' || it.kind === 'schedule') {
            if (it.kind === 'event') { if (r.content_format !== 'markdown') c.push('creole'); if (it.series_id < 0) c.push('no_series'); }
            for (const k of ['rerun', 'archived', 'playout', 'published', 'live', 'draft']) if (on(r[k])) c.push(k);
            if (!on(r.live)) c.push('preproduced'); if (!on(r.playout)) c.push('no_playout'); if (!on(r.rerun)) c.push('no_rerun');
            if (it.error) c.push('error');
            if (it.covered) c.push('covered');
            if (it.running) c.push('running');
        }
        return c.join(' ');
    }
    // höchstens vier Badges mit Text: Entwurf, live/vorproduziert, Wiederholung, Audio. Ist die Spalte zu schmal, bleiben
    // die Symbole (css/calendar.css, @container), der Text steht im Tooltip
    function chips(it) {
        const r = it.r, chip = (icon, text) => calcms.playout.chip('', icon, text);
        return `<div class="chips">${audioChip(it)}${on(r.draft) ? chip('draft', L('label_draft')) : ''}${calcms.playout.kindChip(r.live)}`
            + `${on(r.rerun) ? chip('replay', L('label_rerun')) : ''}${on(r.archived) ? chip('archive', L('label_archived')) : ''}</div>`;
    }
    // angelegter Plantermin: Klick öffnet die Sendung statt "Sendung anlegen" (calendar-tools.js)
    const coveredBy = it => it.covered ? ` data-event="${esc(it.covered.id)}"` : '';
    const iconImg = (r, c) => r.series_icon_url ? `<img class="${c}" loading="lazy" src="${esc(r.series_icon_url)}">` : '';

    function inner(it) {   // Inhalt in der Wochenansicht
        const r = it.r;
        if (it.kind === 'event') return `<div class="event-body${it.e - it.s < 45 ? ' short' : ''}"><div class="icons"><span class="header">${esc(r.series_name)}</span>${iconImg(r, 'icon')}</div>`
            + `<div class="header">${esc(title(it))}</div>${chips(it)}</div>`;
        if (it.kind === 'schedule') { const f = freq(r); return `<div class="text"><div class="header">${esc(title(it))}</div>${f ? `(${f})` : ''}</div>`; }
        if (it.kind === 'work') return `<div class="header">${esc(title(it))}</div>`;
        return '';
    }

    /* ============ Wochen-/Mehrtagesansicht ============ */
    // überlappende Einträge einer Spalte nebeneinander (Lanes)
    // Plantermine, die als Sendung angelegt sind (covered), bekommen keine eigene Lane, sondern die ihrer Sendung
    function layout(segs) {
        const act = segs.filter(s => s.it.kind === 'event' || (s.it.kind === 'schedule' && !s.it.covered)).sort((a, b) => a.from - b.from || b.to - a.to);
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
        const bySeg = new Map(act.map(s => [s.it, s]));
        segs.forEach(s => {
            const ev = s.it.covered && bySeg.get(s.it.covered);
            if (ev) { s.lane = ev.lane; s.n = ev.n; }
        });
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
                return `<div class="${cls(it)} it${cont}" id="${it.id}${s.from > it.s ? '_' + c.d : ''}" data-iid="${it.id}" data-key="${esc(entryKey(it))}" tabindex="-1"${coveredBy(it)} start="${esc(it.r.start)}" `
                    + `style="top:${y.toFixed(1)}px;height:${h.toFixed(1)}px;--h:${h.toFixed(1)}px${pos}"${titleAttr(it)}>${inner(it)}</div>`;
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

    // rote Linie "jetzt": über die ganze Breite des Kalenders (alle Tage und Zeitspalte), solange heute angezeigt wird
    function tickNow() {
        document.querySelectorAll('.cal-now').forEach(l => l.remove());
        if (!S.view) return;
        const n = nowMin(), c = [...document.querySelectorAll('#calendar .cal-col')].find(c => n >= +c.dataset.cs && n < +c.dataset.cs + 1440);
        const y = c ? (n - c.dataset.cs - S.view.top * 60) * S.view.hh / 60 : -1;
        if (c && y >= 0) c.closest('.cal-body')?.insertAdjacentHTML('beforeend', `<div class="cal-now" style="top:${y}px"></div>`);
    }

    /* ============ Tagesansicht: Agenda mit mehr Details ============ */
    function card(it) {
        const r = it.r, dur = Math.round(it.e - it.s);
        let main = '';
        if (it.kind === 'event') {
            const ex = [r.excerpt, r.user_excerpt].filter(Boolean).join(' ');
            main = `<div class="c-series">${esc(r.series_name)}</div><div class="c-title">${esc(title(it))}</div>`
                + (ex ? `<div class="c-excerpt">${esc(ex)}</div>` : '') + (r.topic ? `<div class="c-topic">${esc(r.topic)}</div>` : '')
                + `<div class="c-meta">${chips(it)}${it.pl && !on(r.draft) ? `<span class="c-play">${esc(calcms.playout.summary(it.pl))}</span>` : ''}${+r.comment_count ? ` <span title="${esc(L('label_comments'))}"><sprite-icon name="comment"></sprite-icon> ${+r.comment_count}</span>` : ''}</div>`;
        } else if (it.kind === 'schedule') { const f = freq(r); main = `<div class="c-title">${esc(title(it))}</div>${f ? `<div class="c-meta">(${f})</div>` : ''}`; }
        else main = `<div class="c-title">${esc(title(it))}</div><div class="c-series">${esc(r.type)}</div>`;
        return `<div class="${cls(it)} ag-card" id="${it.id}" data-iid="${it.id}" data-key="${esc(entryKey(it))}" tabindex="-1"${coveredBy(it)} start="${esc(r.start)}"${titleAttr(it)}>`
            + `<div class="c-time"><b>${hm(it.s)}</b><span>${hm(it.e)}</span><small>${dur} min</small></div>`
            + (it.kind === 'event' ? iconImg(r, 'c-icon') : '') + `<div class="c-main">${main}</div></div>`;
    }
    function renderDay(m) {
        S.view = null; S.shown = null;
        const d = m.days[0], cs = d * 1440 + S.dayStart * 60, ce = cs + 1440, inDay = i => i.e > cs && i.s < ce;
        const rows = m.all.filter(i => !i.hidden && i.kind !== 'grid' && inDay(i)).sort((a, b) => a.s - b.s || a.e - b.e);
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
        hideInfoBox();
        const selected = document.activeElement?.closest?.('#calendar [data-key]')?.dataset.key;      // beim Nachladen behalten
        root.dataset.view = DAY() ? 'day' : 'grid';
        sc.innerHTML = DAY() ? renderDay(m) : renderGrid(m, sc);
        applyFilters(); applySearch(); tickNow();
        $('#current_date').html(rangeLabel(m));
        setCrumb({ page: document.querySelector('#current_date b')?.textContent ?? '' });       // Kopfzeile: Kalender › Zeitraum
        // Browser-Tab: Zeitraum zuerst, z. B. "21.12. – 27.12. Kalender"
        setTabTitle(`${document.querySelector('#current_date b')?.textContent ?? ''} ${document.getElementById('content')?.getAttribute('title') ?? ''}`);
        if (S.first) {      // nach Navigation: zur aktuellen Uhrzeit scrollen, sonst Position behalten
            S.first = false;
            const n = sc.querySelector('.cal-now');
            sc.scrollTop = n ? Math.max(0, n.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - sc.clientHeight / 3) : 0;
        } else sc.scrollTop = st;
        const back = byKey(S.remembered);
        const el = S.selectEdge ? selectEdge() : byKey(selected) ?? back;
        if (el) {
            focusItem(el);
            if (el === back) { el.scrollIntoView({ block: 'center', inline: 'nearest' }); S.remembered = null; }
        }
    }

    function applyFilters() { FILTERS.forEach(f => document.getElementById('calendar').classList.toggle('hide-' + f[0], !isChecked('#' + f[2]))); }
    function applySearch() {
        document.querySelectorAll('#calendar .event, #calendar .schedule').forEach(el => {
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

    /* ---- Infofeld einer Sendung (#event-info): alles zur Sendung und zu ihrem Audio, auch die technischen Angaben.
       Öffnet nach kurzem Zögern neben dem Audio-Badge und bleibt stehen, solange die Maus auf dem Badge oder im Feld ist -
       man kann hineinfahren, blättern, Text markieren. Tastatur: "i" für die ausgewählte Sendung, Esc schließt. ---- */
    const INFO = { open: 400, close: 300 };      // Millisekunden bis zum Öffnen bzw. Schließen
    let infoEl = null, infoFor = null, infoTimer = 0;
    const eventItem = el => { const it = S.byId.get(el?.closest('[data-iid]')?.dataset.iid); return it?.kind === 'event' ? it : null; };

    function infoHtml(it) {
        const P = calcms.playout, r = it.r, p = it.pl, draft = on(r.draft);
        const notes = it.plPending || draft ? [] : P.notes(r, p);
        return `<div class="info-when">${esc(DTF.datetime(r.start))}–${hm(it.e)} · ${Math.round(it.e - it.s)} min</div>`
            + `<div class="info-title">${esc([r.series_name, title(it)].filter(Boolean).join(' – '))}</div>`
            + chips(it)
            + (notes.length ? `<ul class="info-notes">${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : '')
            + (p ? `<div class="info-head">${esc(L('audio_file_in_playout'))}</div>${P.table(p)}${P.rmsImg(p)}` : '')
            + (p && P.canRemove() ? `<button type="button" class="text danger" data-remove-playout><sprite-icon name="delete"></sprite-icon>${esc(L('audio_remove'))}</button>` : '');
    }

    // neben dem Badge; ist dort kein Platz (Handy), darunter bzw. darüber
    function placeInfoBox(el, x) {
        const r = el.getBoundingClientRect(), w = infoEl.offsetWidth, h = infoEl.offsetHeight, m = 8;
        let left = r.right, top = r.top;
        if (left + w > innerWidth - m) left = r.left - w;
        if (left < m) {
            left = Math.min(Math.max(m, x - 40), innerWidth - w - m);
            top = r.bottom + h > innerHeight - m && r.top - h > m ? r.top - h : r.bottom;
        }
        infoEl.style.left = `${left}px`;
        infoEl.style.top = `${Math.max(m, Math.min(top, innerHeight - h - m))}px`;
    }

    function showInfoBox(el, x = 0) {
        const it = eventItem(el);
        if (!it || !el.isConnected || document.getElementById('dialog')) return;
        if (!infoEl) {
            infoEl = document.createElement('div');
            infoEl.id = 'event-info';
            infoEl.setAttribute('role', 'region');
            infoEl.setAttribute('aria-label', L('audio_info'));
            infoEl.addEventListener('mouseenter', () => clearTimeout(infoTimer));
            infoEl.addEventListener('mouseleave', leaveInfoBox);
            infoEl.addEventListener('click', e => {
                if (!e.target.closest('[data-remove-playout]')) return;
                const play = eventItem(infoFor)?.pl;
                hideInfoBox();
                if (play) calcms.playout.remove(play, () => { S.cache.clear(); show(); });
            });
            // Grafik kommt nach: Platz neu berechnen
            infoEl.addEventListener('load', () => { if (infoFor) placeInfoBox(infoFor, x); }, true);
            document.body.append(infoEl);
        }
        infoFor = el;
        infoEl.innerHTML = infoHtml(it);
        infoEl.hidden = false;
        infoEl.scrollTop = 0;
        placeInfoBox(el, x);
    }
    function hideInfoBox() { clearTimeout(infoTimer); infoFor = null; if (infoEl) infoEl.hidden = true; }
    function leaveInfoBox() { clearTimeout(infoTimer); infoTimer = setTimeout(hideInfoBox, INFO.close); }
    function hoverInfoBox(e) {
        const el = e.target.closest('#calendar .audio-status');
        clearTimeout(infoTimer);
        if (!el) return leaveInfoBox();
        if (el === infoFor) return;
        infoTimer = setTimeout(() => showInfoBox(el, e.clientX), INFO.open);
    }
    function toggleInfoBox() {
        const event = document.activeElement?.closest?.('#calendar .event'), el = event?.querySelector('.audio-status') ?? event;
        if (infoFor && (!el || el === infoFor)) return hideInfoBox();
        if (el) showInfoBox(el, el.getBoundingClientRect().left + 40);
    }

    function bindCalendar() {
        const root = document.getElementById('calendar');
        root.addEventListener('click', e => { S.pointAt = timeAt(e); }, true);   // Capture: läuft vor den jQuery-Handlern
        root.addEventListener('mousedown', e => { if (e.button === 0 && !e.ctrlKey && !e.metaKey) rememberEntry(e.target.closest('.event, .schedule')); }, true);
        root.addEventListener('mousedown', hideInfoBox, true);
        root.addEventListener('click', e => {
            const h = e.target.closest('.cal-dayhead'); if (h) return go({ date: h.dataset.date, range: '1' });
        });
        root.addEventListener('contextmenu', e => e.preventDefault());           // Rechtsklick = Ausnahme-Termin
        let raf = 0;
        root.addEventListener('mousemove', e => {
            hoverInfoBox(e);
            cancelAnimationFrame(raf);
            raf = requestAnimationFrame(() => { const t = timeAt(e), el = document.getElementById('position'); if (el) el.textContent = t ? DTF.datetime(t) : ''; });
        });
        root.addEventListener('mouseleave', leaveInfoBox);
        root.addEventListener('scroll', hideInfoBox, true);
        if (!S.esc) { S.esc = 1; document.addEventListener('keydown', e => { if (e.key === 'Escape') hideInfoBox(); }); }
    }

    /* ============ Auswahl (Tastatur, Rückkehr aus dem Editor) ============ */
    const SEL = 'calcms.calendar.selected';
    const entryKey = it => `${it.series_id}|${it.r.start}`;      // gilt für Plantermin und daraus angelegte Sendung
    // geöffneten Eintrag merken, damit der Kalender bei der Rückkehr wieder dort steht
    function rememberEntry(el) { try { if (el?.dataset.key) sessionStorage.setItem(SEL, el.dataset.key); } catch {} }
    function takeRemembered() {
        try { const key = sessionStorage.getItem(SEL); sessionStorage.removeItem(SEL); return key; } catch { return null; }
    }
    const byKey = key => {
        const all = key ? [...document.querySelectorAll('#calendar [data-key]')].filter(el => el.dataset.key === key && el.getClientRects().length) : [];
        return all.find(el => el.classList.contains('event')) ?? all[0];
    };
    // über den Rand hinaus blättern; danach ist der erste bzw. letzte Tag ausgewählt (bis dahin kein weiteres Blättern)
    window.calcms.calendar_page = dir => { if (S.selectEdge) return; S.selectEdge = dir === 'right' ? 'first' : 'last'; go2(dir === 'right' ? 1 : -1); };
    function selectEdge() {
        const cols = [...document.querySelectorAll('#calendar .cal-col')];
        if (S.selectEdge === 'last') cols.reverse();
        S.selectEdge = null;
        const items = cols.length ? cols.flatMap(c => [...c.querySelectorAll('.it.event, .it.schedule')]) : [...document.querySelectorAll('#calendar .ag-card')];
        return items.find(el => el.getClientRects().length);
    }
    // "n": Sendung oder Sendeplan anlegen, im Anschluss an den ausgewählten Eintrag, sonst zur nächsten vollen Stunde
    function newAtSelection() {
        const it = S.byId.get(document.activeElement?.closest?.('#calendar [data-iid]')?.dataset.iid);
        if (checkStudio() == 0) return;
        const start = it ? it.e : Math.ceil(nowMin() / 60) * 60;
        const slot = [...S.byId.values()].find(i => i.kind === 'grid' && i.s <= start && start < i.e);
        show_free_slot_dialog(getProjectId(), getStudioId(), dt(start), slot ? dt(slot.e) : null, Context.can('create_event'), Context.can('update_schedule'));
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
        S.fp = showDatePicker('#start_date', { eager: true, config: { altInput: false, clickOpens: false, disableMobile: true, positionElement: document.getElementById('selectDate'),
            onChange: d => d[0] && go({ date: formatDate(d[0]) }) } });
        let wasOpen = false;
        $('#selectDate').on({ mousedown: () => { wasOpen = S.fp.isOpen; }, click: () => { if (wasOpen) return S.fp.close(); S.fp.setDate(S.date, false); S.fp.open(); } });
        // Tastatur (js/keyboard.js): Pfeile wandern durch die Einträge und blättern am Rand weiter (calendar_page)
        registerShortcut('shift+ArrowLeft', L('label_cal_nav_prev'), () => go2(-1));
        registerShortcut('shift+ArrowRight', L('label_cal_nav_next'), () => go2(1));
        // Bild ↑/↓ rollt senkrecht durch den Tag, auch ohne Fokus im Kalender
        const scrollPage = dir => { const sc = document.querySelector('#calendar .cal-scroll'); sc?.scrollBy({ top: dir * sc.clientHeight * .8, behavior: 'smooth' }); };
        registerShortcut('PageUp', uiText('key_scroll'), () => scrollPage(-1));
        registerShortcut('PageDown', uiText('key_scroll'), () => scrollPage(1));
        registerShortcut('t', L('button_today'), () => go({ date: ymd(todayNo()) }));
        [['1', '1'], ['2', '7'], ['3', '14'], ['4', '28'], ['5', 'month']].forEach(([key, range]) =>
            registerShortcut(key, L(RANGE_KEYS[range]), () => { saveRange(range); go({ range }); }));
        registerShortcut('i', L('audio_info'), toggleInfoBox);
        if (canCalendarAction('free-slot')) registerShortcut('n', L('label_free_slot'), newAtSelection);
        $('#range').on('change', e => { saveRange(e.target.value); go({ range: e.target.value }); });
        $('#day_start').on('change', e => {
            S.dayStart = (+e.target.value) % 24;
            postJson('set-user-day-start.cgi', { ...ids(), day_start: e.target.value }, { showErrors: false });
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
        await loadLocalization('calendar,extend-schedules,playout');     // extend-schedules: Rhythmus der Plantermine
        await Context.permissions();
        // Ansichtseinstellungen des Nutzers (user_settings.pm): Spalte "Tag im Jahr" der Sendungsliste gilt auch hier
        const pref = await getJson('user-settings.cgi', { action: 'get_pref', name: 'event_list', ...contextIds() }, { showErrors: false });
        S.showDoy = (pref?.value?.columns ?? []).includes('day_of_year');
        document.getElementById('content').classList.add('conflicts');   // aktiviert die Konfliktfarben aus den Benutzereinstellungen
        readUrl();
        initSidebar();
        document.getElementById('calendarTable').innerHTML = '<div id="calendar"><div class="cal-scroll"></div></div>';
        S.remembered = takeRemembered();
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
