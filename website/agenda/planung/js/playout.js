if (window.namespace_playout_js) throw "stop"; window.namespace_playout_js = true;
"use strict";

/* Audio und Playout einer Sendung, gemeinsam für Kalender, Sendungsliste, Editor und Leseansicht. Texte: playout.json,
   die Seite lädt sie mit loadLocalization('playout').
     kindChip(live)          "live" oder "vorproduziert"
     statusChip(event, play) ein Badge mit dem Ergebnis: "im Playout", "Playout: zu kurz, zu leise", "Playout fehlt",
                             "hochgeladen", bei Live-Sendungen "Reserve im Playout"; Einzelheiten im Tooltip
     infoBox, infoHtml()     Infofeld am Badge mit allen Einzelheiten (Kalender, Editor, Leseansicht)
     renderEventAudio(live)  Badge mit Infofeld im Editor und in der Leseansicht
     details(play), dialog() alle Angaben zur Datei als Badges in einer Zeile (Sendungsliste) bzw. als Dialog
   Ein Playout-Eintrag (calendar-content.cgi?part=playout, list-events.cgi, Feld play) hat
   start, file, duration, event_duration, bitrate, rms_left/right, rms_image, ... (playout::get_scheduled) */
window.calcms ??= {};
window.calcms.playout = (() => {
    const esc = s => escapeHtml(s);
    const L = (k, ...a) => tr(k, ...a);          // Texte: playout.json
    const on = v => String(v) === '1';
    // Badge aus default.css; c = ok|warn|error (error -> badge-danger)
    const badge = (c, txt, title) => `<span class="badge badge-${c === 'error' ? 'danger' : c}"${title ? ` title="${esc(title)}"` : ''}>${txt}</span>`;
    const nb = (l, v) => v ? badge('ok', `<b>${l}</b>&nbsp;|&nbsp;${esc(v)}`) : '';
    const min = s => Math.floor((s + 30) / 60);
    // Lautheit in dB: level 0 = gut, 1 = auffällig, 2 = deutlich daneben
    function loudness(v) {
        if (v > -18.5) return { level: v > -16 ? 2 : 1, key: 'audio_too_loud' };
        if (v < -24) return { level: v < -27 ? 2 : 1, key: 'audio_too_quiet' };
        return { level: 0 };
    }
    const A = {
        dur(a, e, txt, tip) {
            if (!(a && e)) return '';
            const d = 100 * a / e;
            if (d > 101) return badge('warn', txt, L('audio_too_long', min(a), min(e)));
            if (d < 99.97) return badge('error', txt, L('audio_too_short', min(a), min(e)));
            return badge('ok', txt, tip);
        },
        loud(v, pre, round) {
            v = +(+v).toFixed(1); if (!v) return '';
            const l = loudness(v);
            return badge(['ok', 'warn', 'error'][l.level], `${pre}${round ? Math.trunc(v - .5) : v} dB`, l.level ? `${L(l.key)}. ${L('audio_loudness_hint')}` : '');
        },
    };
    function details(r, skipPath) {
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
    const rmsImg = (r, c = '', lazy = false) => r.rms_image ? `<img class="${c}"${lazy ? ' loading="lazy"' : ''} src="/media/playout/${esc(r.rms_image)}" alt="" onerror="this.remove()">` : '';
    // Playout-Eintrag löschen: Recht update_event_status_playout, mit Rückfrage, danach onDeleted()
    const canRemove = () => Context.can('update_event_status_playout');
    const remove = (r, onDeleted) => confirmDelete(L('ask_delete_playout', r.file ?? DTF.datetime(r.start)), async () => {
        closeDialog();
        await postJson('playout.cgi', { action: 'delete', project_id: r.project_id, studio_id: r.studio_id, start: r.start });
        onDeleted?.();
    });
    // alle Angaben zur Datei: Bezeichnung und Wert; farbig, was geprüft wird
    function table(r) {
        const format = [r.format, r.format_version, r.format_profile].filter(Boolean).join(' ').replace('MPEG Audio Version 1 Layer 3', 'MP3') + (r.format_settings ? ' ' + r.format_settings : '');
        const check = (ok, text) => badge(ok ? 'ok' : 'error', esc(text));
        const rows = [
            ['audio_errors', r.errors ? badge('error', esc(r.errors)) : ''],
            ['audio_length', +r.duration ? A.dur(+r.duration, +r.event_duration, hms(r.duration)) || hms(r.duration) : ''],
            ['audio_loudness', A.loud(r.rms_left, 'L ') + A.loud(r.rms_right, 'R ')],
            ['audio_replay_gain', r.replay_gain ? (+r.replay_gain).toFixed(1) : ''],
            ['audio_bitrate', (r.bitrate ? badge(r.bitrate < 192 ? 'error' : r.bitrate >= 200 ? 'warn' : 'ok', `${esc(r.bitrate)} kBit/s`) : '') + (r.bitrate_mode ? check(r.bitrate_mode === 'CBR', r.bitrate_mode) : '')],
            ['audio_sampling_rate', r.sampling_rate ? check(+r.sampling_rate === 44100, `${r.sampling_rate} Hz`) : ''],
            ['audio_channels', r.channels ? check(+r.channels === 2, r.channels) : ''],
            ['audio_format', esc(format.trim())],
            ['audio_library', esc(r.writing_library ?? '')],
            ['audio_size', r.stream_size ? `${Math.round(r.stream_size / 1048576)} MB` : ''],
            ['audio_path', esc(r.file ?? '')],
            ['audio_modified_at', r.modified_at ? esc(DTF.datetime(r.modified_at)) : ''],
            ['audio_updated_at', r.updated_at ? esc(DTF.datetime(r.updated_at)) : ''],
        ];
        return factList(rows);
    }
    const factList = rows => `<dl class="play-facts">${rows.filter(([, v]) => v).map(([k, v]) => `<dt>${esc(L(k))}</dt><dd>${v}</dd>`).join('')}</dl>`;
    // Klick auf einen Playout-Eintrag der Sendungsliste
    function dialog(r, onDeleted) {
        const buttons = {};
        if (canRemove()) buttons[L('button_delete')] = () => remove(r, onDeleted);
        buttons[L('button_close')] = closeDialog;
        showDialog({ width: 'min(940px, 94vw)', title: esc(DTF.datetime(r.start)), buttons,
            content: `<div class="play-dialog">${rmsImg(r)}${table(r)}</div>` }).addClass('play-dialog-box');
    }
    const hms = s => { s = Math.round(s); const p = n => String(n).padStart(2, '0'); return `${Math.floor(s / 3600) ? Math.floor(s / 3600) + ':' : ''}${p(Math.floor(s % 3600 / 60))}:${p(s % 60)}`; };
    const db = v => `${(+v).toLocaleString(document.documentElement.lang || undefined, { maximumFractionDigits: 1 })} dB`;

    // Auffälligkeiten einer Datei im Playout: [{ level, short: "zu kurz", long: "Audio ist zu kurz: …" }]
    function issues(p, seconds, eventId, live) {
        const out = [], add = (level, short, long) => out.push({ level, short, long });
        const id = /id(\d+)/.exec(p.file || '');
        // vorproduziert: die Datei muss zur Sendung gehören; als Reserve einer Live-Sendung darf es eine beliebige sein
        if (!live && eventId && id?.[1] !== String(eventId)) add(2, L('audio_wrong'), L('audio_wrong_file', p.file ?? ''));
        const percent = +p.duration && seconds ? 100 * p.duration / seconds : 100;
        if (percent > 101) add(1, L('audio_long'), L('audio_too_long', min(p.duration), min(seconds)));
        if (percent < 99.97) add(2, L('audio_short'), L('audio_too_short', min(p.duration), min(seconds)));
        const worst = [p.rms_left, p.rms_right].filter(v => +v).map(v => loudness(+(+v).toFixed(1))).sort((a, b) => b.level - a.level)[0];
        if (worst?.level) add(worst.level, L(worst.key === 'audio_too_loud' ? 'audio_loud' : 'audio_quiet'), `${L(worst.key)}. ${L('audio_loudness_hint')}`);
        if (p.errors) add(2, L('audio_faulty'), `${L('audio_errors')}: ${p.errors}`);
        return out.sort((a, b) => b.level - a.level);
    }

    // Länge, Lautheit und Datei als Text (Tooltip)
    const facts = p => [
        +p.duration ? `${L('audio_length')}: ${hms(p.duration)}` : '',
        +p.rms_left || +p.rms_right ? `${L('audio_loudness')}: L ${db(p.rms_left)}, R ${db(p.rms_right)}` : '',
        p.file ? `${L('audio_path')}: ${p.file}` : '',
    ].filter(Boolean);

    /* Audio einer Sendung in Worten, überall gleich (Kalender, Sendungsliste, Editor, Leseansicht):
         e: { live, playout, upload_status, audio_missing, start, end, event_id }, p: Playout-Eintrag oder null
       Ergebnis { level, icon, text, title } oder null, wenn es nichts zu sagen gibt; level: ok | warn | error | '' */
    function status(e, p) {
        const live = on(e.live), seconds = +p?.event_duration || (parseDateTime(e.end) - parseDateTime(e.start)) / 1000;
        if (p) {
            const found = issues(p, seconds, e.event_id, live);
            const level = !found.length ? 'ok' : live || found[0].level < 2 ? 'warn' : 'error';      // Reserve: nie rot
            const name = L(live ? 'audio_backup' : 'audio_in_playout');
            return {
                level: live && !found.length ? '' : level, icon: found.length ? 'error' : 'play',
                text: found.length ? `${live ? name : L('audio_playout')}: ${found.map(i => i.short).join(', ')}` : name,
                notes: [live ? L('audio_backup_hint') : '', ...found.map(i => i.long)].filter(Boolean),      // Erklärungen ohne Messwerte
                title: [live ? L('audio_backup_hint') : L('audio_in_playout'), ...found.map(i => i.long), ...facts(p)].join('\n'),
            };
        }
        if (on(e.playout)) return { level: live ? '' : 'ok', icon: 'play', text: L(live ? 'audio_backup' : 'audio_in_playout'), title: L('audio_no_details') };
        if (live) return null;
        if (e.upload_status === 'upload failed') return { level: 'error', icon: 'error', text: L('audio_upload_failed'), title: L('audio_missing_hint') };
        if (e.upload_status === 'uploaded') return { level: 'warn', icon: 'upload', text: L('audio_uploaded'), title: L('audio_uploaded_hint') };
        if (e.upload_status) return { level: 'warn', icon: 'processing', text: L('audio_uploading'), title: '' };
        // Regel "fehlt" (vorproduziert, noch nicht vorbei) nur im Server: event_status.pm
        return on(e.audio_missing) ? { level: 'error', icon: 'error', text: L('audio_missing'), title: L('audio_missing_hint') } : null;
    }

    // Badge mit Symbol und Text; der Text liegt in .chip-text, damit schmale Kalenderspalten ihn ausblenden können
    // title = false: ohne Browser-Tooltip (Kalender, dort zeigt das Infofeld alles)
    const chip = (c, icon, text, title) => `<span class="badge chip${c ? ' badge-' + (c === 'error' ? 'danger' : c) : ''}" ${title === false ? `role="img" aria-label="${esc(text)}"` : `title="${esc(title || text)}"`}>`
        + `<sprite-icon name="${icon}"></sprite-icon><span class="chip-text">${esc(text)}</span></span>`;
    const kindChip = (live, tip = true) => on(live) ? chip('', 'mic', L('audio_live'), tip && L('audio_live_hint')) : chip('', 'mic-off', L('audio_preproduced'), tip && L('audio_preproduced_hint'));
    const statusChip = (e, p, tip = true) => { const s = status(e, p); return s ? chip(s.level, s.icon, s.text, tip && s.title) : ''; };

    /* Infofeld (#event-info) am Audio-Badge, im Kalender, im Editor und in der Leseansicht. Öffnet nach kurzem Zögern neben
       dem Badge und bleibt stehen, solange die Maus auf dem Badge oder im Feld ist - man kann hineinfahren, blättern, Text
       markieren. Esc schließt.
         infoBox.watch(root, selector, htmlOf)   mit der Maus über den Elementen selector in root
         infoBox.show(el, htmlOf) / toggle(…) / hide()
       htmlOf(el): Inhalt (infoHtml) oder '' für kein Feld. onRemove(el): Knopf "Playout-Eintrag löschen" (data-remove-playout) */
    const infoBox = (() => {
        const DELAY = { open: 400, close: 300 };      // Millisekunden
        let box = null, anchor = null, timer = 0, removeHandler = null;

        // neben dem Badge; ist dort kein Platz (Handy), darunter bzw. darüber
        function place() {
            const r = anchor.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, m = 8;
            let left = r.right, top = r.top;
            if (left + w > innerWidth - m) left = r.left - w;
            if (left < m) {
                left = Math.min(Math.max(m, r.left), innerWidth - w - m);
                top = r.bottom + h > innerHeight - m && r.top - h > m ? r.top - h : r.bottom;
            }
            box.style.left = `${left}px`;
            box.style.top = `${Math.max(m, Math.min(top, innerHeight - h - m))}px`;
        }
        function create() {
            box = document.createElement('div');
            box.id = 'event-info';
            box.setAttribute('role', 'region');
            box.setAttribute('aria-label', L('audio_info'));
            box.addEventListener('mouseenter', () => clearTimeout(timer));
            box.addEventListener('mouseleave', leave);
            box.addEventListener('click', e => {
                if (!e.target.closest('[data-remove-playout]')) return;
                const el = anchor;
                hide();
                removeHandler?.(el);
            });
            box.addEventListener('load', () => { if (anchor) place(); }, true);      // die Grafik kommt nach
            document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
            document.body.append(box);
        }
        function show(el, htmlOf, onRemove) {
            if (!el?.isConnected || document.getElementById('dialog')) return;
            const html = htmlOf(el);
            if (!html) return;
            if (!box) create();
            anchor = el;
            removeHandler = onRemove;
            box.innerHTML = html;
            box.hidden = false;
            box.scrollTop = 0;
            place();
        }
        function hide() { clearTimeout(timer); anchor = null; if (box) box.hidden = true; }
        function leave() { clearTimeout(timer); timer = setTimeout(hide, DELAY.close); }
        function toggle(el, htmlOf, onRemove) {
            if (anchor && (!el || el === anchor)) return hide();
            if (el) show(el, htmlOf, onRemove);
        }
        function watch(root, selector, htmlOf, onRemove) {
            root.addEventListener('mousemove', e => {
                const el = e.target.closest(selector);
                clearTimeout(timer);
                if (!el) return leave();
                if (el !== anchor) timer = setTimeout(() => show(el, htmlOf, onRemove), DELAY.open);
            });
            root.addEventListener('mouseleave', leave);
            root.addEventListener('scroll', hide, true);
        }
        return { watch, show, hide, toggle };
    })();

    /* Inhalt des Infofelds: when/title Kopfzeilen (nur Kalender), chips HTML, e/play wie bei status(), file HTML zur
       hochgeladenen Datei, removable: Knopf zum Löschen des Playout-Eintrags anbieten */
    function infoHtml({ when = '', title = '', chips = '', e = null, play = null, file = '', removable = false }) {
        const texts = e ? notes(e, play) : [];
        return (when ? `<div class="info-when">${esc(when)}</div>` : '') + (title ? `<div class="info-title">${esc(title)}</div>` : '') + chips
            + (texts.length ? `<ul class="info-notes">${texts.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : '')
            + (play ? `<div class="info-head">${esc(L('audio_file_in_playout'))}</div>${table(play)}${rmsImg(play)}` : '')
            + (play && removable && canRemove() ? `<button type="button" class="text delete" data-remove-playout><sprite-icon name="delete"></sprite-icon>${esc(L('audio_remove'))}</button>` : '')
            + file;
    }

    // hochgeladene Vorproduktion: die aktuelle Datei mit Länge und Lautstärke
    function uploadHtml(recordings, seconds) {
        const r = recordings.find(r => on(r.active)) ?? recordings[0], older = recordings.length - 1;
        const rows = r ? [
            ['audio_path', `<a href="recordings/${encodeURI(r.path)}" target="_blank" rel="noopener" title="${esc(L('audio_listen'))}"><sprite-icon name="play"></sprite-icon> ${esc(r.path)}</a>`],
            ['audio_length', +r.audioDuration ? A.dur(+r.audioDuration, seconds, hms(r.audioDuration)) || hms(r.audioDuration) : ''],
            ['audio_loudness', A.loud(r.rmsLeft, 'L ') + A.loud(r.rmsRight, 'R ')],
            ['audio_uploaded_at', esc(`${DTF.datetime(r.created_at)}, ${r.created_by}`)],
            ['audio_older_files', older > 0 ? older : ''],
        ] : [];
        return `<div class="info-head">${esc(L('audio_title'))}</div>` + (r ? factList(rows) : `<div>${esc(L('audio_none'))}</div>`);
    }

    /* Badge zum Audio im Editor und in der Leseansicht: <span id="event-audio" data-audio="JSON"> (broadcast.cgi get_audio):
       event, play, recordings (neueste zuerst). Einzelheiten im Infofeld, mit der Maus oder per Klick bzw. Enter.
       live überschreibt den gespeicherten Wert (Auswahl im Editor). Ohne Badge (live ohne Reserve) bleibt es leer */
    function renderEventAudio(live) {
        const el = document.getElementById('event-audio');
        if (!el) return;
        const { event, play, recordings } = JSON.parse(el.dataset.audio || '{}');
        if (!event) return;
        const e = { ...event, live: live ?? event.live };
        if (live !== undefined && !on(live) && on(event.live)) e.audio_missing = !play && !recordings.length && !on(event.over) ? 1 : 0;
        const badge = statusChip(e, play, false);
        infoBox.hide();
        el.hidden = !badge;
        el.innerHTML = badge;
        el.infoHtml = () => infoHtml({ chips: badge, e, play, file: recordings.length || !play ? uploadHtml(recordings, +event.duration) : '' });
        if (el.dataset.ready) return;
        el.dataset.ready = '1';
        el.tabIndex = 0;
        el.setAttribute('role', 'button');
        const toggle = () => infoBox.toggle(el, () => el.infoHtml());
        infoBox.watch(el, '#event-audio', () => el.infoHtml());
        el.addEventListener('click', () => infoBox.show(el, () => el.infoHtml()));      // Klick öffnet sofort (auch auf dem Handy)
        el.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); toggle(); } });
        document.addEventListener('scroll', infoBoxScroll, true);
        document.addEventListener('mousedown', ev => { if (!ev.target.closest('#event-info, #event-audio')) infoBox.hide(); });
    }
    // Seite gerollt: das Feld stünde nicht mehr am Badge; Rollen im Feld selbst zählt nicht
    const infoBoxScroll = ev => { if (!ev.target.closest?.('#event-info')) infoBox.hide(); };

    // Länge und Lautstärke als kurze Zeile (Tagesansicht)
    const summary = p => facts(p).slice(0, 2).join(' · ');
    // Erklärungen zum Zustand für das Infofeld
    const notes = (e, p) => { const s = status(e, p); return s ? s.notes ?? [s.title].filter(Boolean) : []; };
    return { summary, infoBox, infoHtml, details, rmsImg, dialog, remove, chip, statusChip, kindChip, renderEventAudio };
})();
