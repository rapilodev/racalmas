if (window.namespace_notify_events_js) throw "stop"; window.namespace_notify_events_js = true;
"use strict";

/*
 * Redaktionen an ihre nächsten Sendungen erinnern.
 * - Eine Karte je Sendung: Zeit, Titel, Empfänger, bisherige Erinnerungen und direkt "Erinnerung senden"
 *   (mit Betreff und Text aus dem Vorschlag des Servers).
 * - Empfänger: Mitglieder der Sendereihe (vorausgewählt) und weitere Nutzer dieses Studios über "+ Empfänger".
 * - "Text anpassen" klappt Betreff, Text und "Kopie an mich" auf.
 * - Daten von notify-events.cgi?json=1&action=list; der Server prüft beim Senden alles erneut.
 */

window.calcms ??= {};
(() => {
    // sel: Sendung -> Set der gewählten Empfänger-IDs; edit: Sendung -> { subject, content, copy_me }
    const S = { data: null, days: 7, onlyOpen: false, open: new Set(), sending: new Set(), sel: new Map(), edit: new Map() };
    const esc = escapeHtml;
    const T = (key, ...args) => { let s = loc[key] ?? key; args.forEach((a, i) => { s = s.replaceAll(`{${i}}`, a); }); return s; };
    const ids = () => ({ project_id: getProjectId(), studio_id: getStudioId() });
    const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(`notify_events.${k}`); localStorage.setItem(`notify_events.${k}`, v); } catch { return null; } };
    const icon = (name, title) => `<sprite-icon name="${name}"${title ? ` title="${esc(title)}"` : ''}></sprite-icon>`;
    const fmt = s => (window.DTF ? DTF.datetime(s) : s);
    const eventById = id => S.data.events.find(e => String(e.event_id) === String(id));

    async function load() {
        const data = await getJson('notify-events.cgi', { json: 1, action: 'list', days: S.days, ...ids() });
        if (!data) return;
        S.data = data;
        S.sel.clear(); S.edit.clear();
        for (const e of data.events) S.sel.set(String(e.event_id), new Set(e.recipients.map(r => String(r.id))));
        const sel = document.getElementById('days');
        if (sel && !sel.options.length) {
            sel.innerHTML = data.day_values.map(d => `<option value="${d}">${esc(T(d === 1 ? 'label_day' : 'label_days_n', d))}</option>`).join('');
        }
        if (sel) sel.value = String(data.days);
        render();
    }

    function sentHtml(e) {
        if (!e.sent.length) return `<span class="badge">${esc(T('label_not_sent'))}</span>`;
        const s = e.sent[0];
        const more = e.sent.length > 1 ? ` (${T('label_times', e.sent.length)})` : '';
        return `<span class="badge badge-ok" title="${esc(e.sent.map(x => `${fmt(x.sent_at)} – ${x.sent_by}: ${x.recipients}`).join('\n'))}">`
            + `${esc(T('label_sent', fmt(s.sent_at), s.sent_by))}${esc(more)}</span>`;
    }

    const userById = id => S.data.users.find(u => String(u.id) === String(id));

    // Empfänger: Mitglieder der Sendereihe, danach hinzugefügte Nutzer; jeweils abwählbar
    function recipientsHtml(e) {
        const id = String(e.event_id), sel = S.sel.get(id);
        const members = e.recipients.map(r => String(r.id));
        const extra = [...sel].filter(x => !members.includes(x)).map(userById).filter(Boolean);
        const box = (r, isMember) => `<label class="inline${isMember ? '' : ' extra'}" title="${esc(r.email)}">`
            + `<input type="checkbox" class="rcpt" value="${r.id}"${sel.has(String(r.id)) ? ' checked' : ''}> ${esc(r.name)}</label>`;
        const options = S.data.users.filter(u => !members.includes(String(u.id)) && !sel.has(String(u.id)));
        const add = options.length
            ? `<select class="add-user" aria-label="${esc(T('label_add_recipient'))}"><option value="">${esc(T('label_add_recipient'))}</option>`
              + options.map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('') + `</select>` : '';
        return `<div class="recipients">${e.recipients.map(r => box(r, true)).join('')}${extra.map(r => box(r, false)).join('')}${add}</div>`;
    }

    function cardHtml(e) {
        const id = String(e.event_id);
        const open = S.open.has(id);
        const n = S.sel.get(id).size;
        const busy = S.sending.has(id);
        const ed = S.edit.get(id) ?? {};
        const head = `<div class="head">`
            + `<span class="when">${esc(fmt(e.start))}</span>`
            + `<span class="title">${esc(e.title)}</span>`
            + `<span class="icons">${e.live ? icon('mic', T('label_live')) : icon('mic-off', T('label_preproduced'))}${e.playout ? icon('play', T('label_playout')) : ''}</span>`
            + sentHtml(e)
            + `</div>`;
        const missing = e.no_email.length ? `<div class="hint warn">${esc(T('label_no_email', e.no_email.join(', ')))}</div>` : '';
        const none = !e.recipients.length ? `<div class="hint warn">${esc(T('label_no_recipient'))}</div>` : '';
        const actions = `<div class="row-actions">`
            + `<button type="button" class="toggle" aria-expanded="${open}">${esc(T(open ? 'button_close' : 'button_edit_text'))}</button>`
            + `<button type="submit" class="send"${busy || !n ? ' disabled' : ''}>${icon('notify')} ${esc(T(e.sent.length ? 'button_send_again' : 'button_send'))}${n ? ` (${n})` : ''}</button>`
            + `</div>`;
        const body = !open ? '' : `<div class="edit">`
            + `<div class="field"><span class="label">${esc(T('from'))}</span><span>${esc(S.data.from)} <small>(${esc(T('label_copy_sender'))})</small></span></div>`
            + `<label class="field"><span class="label">${esc(T('subject'))}</span><input name="subject" value="${esc(ed.subject ?? e.mail.subject)}" maxlength="200" required></label>`
            + `<label class="field"><span class="label">${esc(T('body'))}</span><textarea name="content" rows="9" maxlength="10000" required>${esc(ed.content ?? e.mail.content)}</textarea></label>`
            + (S.data.my_email ? `<label class="inline"><input type="checkbox" name="copy_me" value="1"${ed.copy_me ? ' checked' : ''}> ${esc(T('label_copy_me', S.data.my_email))}</label>` : '')
            + `</div>`;
        return `<article class="notify-card${e.sent.length ? ' done' : ''}${e.recipients.length ? '' : ' none'}" data-id="${id}">`
            + head + `<form class="mail">`
            + `<div class="field"><span class="label">${esc(T('to'))}</span>${recipientsHtml(e)}</div>`
            + none + missing + body + actions
            + `</form></article>`;
    }

    function render() {
        const el = document.getElementById('notify_list');
        if (!el || !S.data) return;
        const events = S.data.events.filter(e => !S.onlyOpen || !e.sent.length);
        el.innerHTML = `<div class="hint">${esc(T('hint_page'))}</div>`
            + (events.length ? events.map(cardHtml).join('') : `<div class="empty">${esc(T('label_no_events'))}</div>`);
    }

    // Eingaben im aufgeklappten Bereich merken (überstehen das Neuzeichnen)
    function keepEdits(card) {
        const f = card.querySelector('form.mail');
        if (!f?.elements.subject) return;
        S.edit.set(card.dataset.id, { subject: f.elements.subject.value, content: f.elements.content.value, copy_me: !!f.elements.copy_me?.checked });
    }

    async function send(card) {
        keepEdits(card);
        const e = eventById(card.dataset.id), id = String(e.event_id);
        const user_ids = [...S.sel.get(id)];
        if (!user_ids.length) { showError(T('error_recipient')); return; }
        const ed = S.edit.get(id) ?? {};
        const doSend = async () => {
            S.sending.add(id);
            render();
            // ohne eigenen Text sendet der Server seinen Vorschlag
            const res = await postJson('notify-events.cgi', {
                json: 1, action: 'send', ...ids(), series_id: e.series_id, event_id: e.event_id,
                user_ids: user_ids.join(','), subject: ed.subject ?? '', content: ed.content ?? '', copy_me: ed.copy_me ? 1 : 0,
            });
            S.sending.delete(id);
            if (res) {
                e.sent.unshift(res.sent);
                S.open.delete(id);
                S.edit.delete(id);
                showInfo(T('label_sent_ok'));
            }
            render();
        };
        // zweite Erinnerung an dieselbe Sendung nur nach Rückfrage
        if (e.sent.length) commitAction(T('ask_send_again', fmt(e.sent[0].sent_at)), () => { closeDialog(); doSend(); });
        else doSend();
    }

    window.calcms.init_notify_events = async function() {
        await loadLocalization();
        if (typeof set_breadcrumb === 'function') set_breadcrumb(T('title'));
        const url = new URLSearchParams(location.search);
        S.days = Number(url.get('days') || store('days') || 7);
        S.onlyOpen = store('onlyOpen') === '1';
        const days = document.getElementById('days');
        days?.addEventListener('change', () => { S.days = Number(days.value); store('days', days.value); load(); });
        const only = document.getElementById('only_open');
        if (only) {
            only.checked = S.onlyOpen;
            only.addEventListener('change', () => { S.onlyOpen = only.checked; store('onlyOpen', S.onlyOpen ? '1' : '0'); render(); });
        }
        const list = document.getElementById('notify_list');
        list.addEventListener('click', e => {
            const t = e.target.closest('button.toggle');
            if (!t) return;
            const card = t.closest('.notify-card'), id = card.dataset.id;
            keepEdits(card);
            if (S.open.has(id)) S.open.delete(id); else S.open.add(id);
            render();
        });
        list.addEventListener('change', e => {
            const card = e.target.closest('.notify-card');
            if (!card) return;
            const sel = S.sel.get(card.dataset.id);
            if (e.target.matches('input.rcpt')) {
                if (e.target.checked) sel.add(e.target.value); else sel.delete(e.target.value);
            } else if (e.target.matches('select.add-user') && e.target.value) {
                sel.add(e.target.value);
            } else return;
            keepEdits(card);
            render();
        });
        list.addEventListener('submit', e => {
            e.preventDefault();
            send(e.target.closest('.notify-card'));
        });
        await load();
    };
})();


