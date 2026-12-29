if (window.namespace_user_settings_js) throw "stop"; window.namespace_user_settings_js = true;
"use strict";

/*
 * Persönliche Einstellungen: Konto (Anzeigename, E-Mail), Darstellung, Spalten der Sendungslisten, Sprache, Passwort.
 * - Eine neue E-Mail-Adresse gilt erst nach Klick auf den Link, der an sie geschickt wird.
 * - Darstellung (hell/dunkel/System, Farbprofil, Schriftgröße, Abstände) wird je Nutzer gespeichert (js/theme.js, js/user-prefs.js).
 * Daten von user-settings.cgi?action=get; der Server prüft alles erneut.
 */

window.calcms ??= {};
(() => {
    const esc = escapeHtml;
    const T = tr;
    const ids = contextIds;
    const post = (action, params) => postAction('user-settings.cgi', action, params);

    function accountHtml(d) {
        const pending = d.pending_email
            ? `<div class="pending">${esc(T('label_email_pending').replace('{0}', d.pending_email))}`
              + ` <button type="button" class="link" id="email_cancel">${esc(T('button_email_cancel'))}</button></div>` : '';
        return `<section class="card"><h2>${esc(T('label_account'))}</h2>`
            + `<div class="row"><span class="label">${esc(T('label_user'))}</span><span>${esc(d.user)}</span></div>`
            + `<form id="profile_form" novalidate><label>${esc(T('label_full_name'))}`
            + `<input name="full_name" value="${esc(d.full_name)}" maxlength="30" autocomplete="name"></label>`
            + `<button type="submit">${esc(T('button_save_name'))}</button></form>`
            + `<form id="email_form" novalidate><label>${esc(T('label_email'))}`
            + `<input type="email" name="email" value="${esc(d.email)}" maxlength="300" autocomplete="email" required></label>`
            + pending
            + `<div class="hint">${esc(T('hint_email'))}</div>`
            + `<button type="submit">${esc(T('button_change_email'))}</button></form></section>`;
    }

    // Darstellung: gilt für diesen Browser, sofort wirksam. Die Vorschauen nutzen die echten Farben des Profils (css/default.css)
    const effectiveTheme = () => document.documentElement.getAttribute('data-theme');
    function preview(palette, theme) {
        return `<span class="theme-preview" data-palette="${palette}" data-theme="${theme}" aria-hidden="true">`
            + '<span class="pv-nav"><i></i><i></i><i></i></span><span class="pv-main">'
            + '<span class="pv-line"><b>Aa</b><span class="pv-muted">Aa</span><span class="pv-button"></span></span>'
            + '<span class="pv-cal">' + ['event', 'published', 'no-series', 'marked', 'event-error', 'schedule'].map(c => `<i style="background:var(--cal-${c})"></i>`).join('')
            + '</span></span></span>';
    }
    function tile(name, value, checked, pictures, label, note = '') {
        return `<label class="tile"><input type="radio" name="${name}" value="${value}"${checked ? ' checked' : ''}>`
            + `<span class="pictures">${pictures}</span><span class="tile-name">${esc(T(label))}</span>`
            + (note ? `<span class="tile-note">${esc(T(note))}</span>` : '') + '</label>';
    }
    function modeTiles() {
        const cur = window.calcmsTheme?.get() ?? '';
        const palette = window.calcmsTheme?.getPalette() ?? 'klar';
        return [['', 'label_theme_system', ['light', 'dark']], ['light', 'label_theme_light', ['light']], ['dark', 'label_theme_dark', ['dark']]]
            .map(([value, label, themes]) => tile('theme', value, cur === value, themes.map(t => preview(palette, t)).join(''), label)).join('');
    }
    function paletteTiles() {
        const cur = window.calcmsTheme?.getPalette() ?? 'klar';
        return (window.calcmsTheme?.palettes ?? [])
            .map(p => tile('palette', p, cur === p, preview(p, effectiveTheme()), 'label_palette_' + p, 'hint_palette_' + p)).join('');
    }
    // Schriftgroesse und Abstaende: die Vorschau zeigt das Verhaeltnis zur normalen Darstellung
    const SCALE = { klein: .875, normal: 1, gross: 1.125, 'sehr-gross': 1.25 };
    const ROWS = { kompakt: 5, normal: 4, luftig: 3 };
    function sizeTiles() {
        const cur = window.calcmsTheme?.getSize() ?? 'normal';
        return (window.calcmsTheme?.sizes ?? []).map(v => tile('size', v, cur === v,
            `<span class="pv-size" style="font-size:${SCALE[v] * 1.25}rem" aria-hidden="true">Aa</span>`, 'label_size_' + v)).join('');
    }
    function densityTiles() {
        const cur = window.calcmsTheme?.getDensity() ?? 'normal';
        return (window.calcmsTheme?.densities ?? []).map(v => tile('density', v, cur === v,
            `<span class="pv-density" aria-hidden="true">${'<i></i>'.repeat(ROWS[v])}</span>`, 'label_density_' + v, 'hint_density_' + v)).join('');
    }
    function themeHtml() {
        return `<section class="card"><h2>${esc(T('label_theme'))}</h2>`
            + `<fieldset><legend>${esc(T('label_theme_mode'))}</legend><div class="tiles modes">${modeTiles()}</div></fieldset>`
            + `<fieldset><legend>${esc(T('label_palette'))}</legend><div class="tiles palettes">${paletteTiles()}</div></fieldset>`
            + `<fieldset><legend>${esc(T('label_size'))}</legend><div class="tiles sizes">${sizeTiles()}</div></fieldset>`
            + `<fieldset><legend>${esc(T('label_density'))}</legend><div class="tiles densities">${densityTiles()}</div></fieldset>`
            + `<div class="hint">${esc(T('hint_theme'))}</div></section>`;
    }
    // nach einer Wahl nur die Vorschaubilder neu zeichnen (die Auswahlfelder behalten den Fokus)
    function refreshPreviews() {
        const palette = window.calcmsTheme.getPalette();
        document.querySelectorAll('#settings .modes .theme-preview').forEach(e => e.dataset.palette = palette);
        document.querySelectorAll('#settings .palettes .theme-preview').forEach(e => e.dataset.theme = effectiveTheme());
    }

    // Spalten der Sendungslisten; ein vom Studio ausgeblendetes Feld wird nicht angeboten
    let chosen = null, hiddenColumns = [], saving = Promise.resolve();
    const isOn = c => chosen ? chosen.includes(c.key) : c.on;
    function columnsHtml(d) {
        chosen = Array.isArray(d.event_columns) ? d.event_columns : null;
        hiddenColumns = d.hide_episode ? ['episode'] : [];
        return `<section class="card"><h2 id="columns_title">${esc(T('label_event_columns'))}</h2>`
            + `<fieldset class="columns" aria-labelledby="columns_title" aria-describedby="columns_hint">`
            + EVENT_COLUMNS.filter(c => !hiddenColumns.includes(c.key)).map(c => `<label class="inline">`
                + `<input type="checkbox" name="column" value="${c.key}"${isOn(c) ? ' checked' : ''}> ${esc(T(c.label))}</label>`).join('')
            + `</fieldset><div class="hint" id="columns_hint">${esc(T('hint_event_columns'))}</div></section>`;
    }
    async function saveColumns(box) {
        const checked = [...box.querySelectorAll('input[name=column]:checked')].map(i => i.value);
        if (!checked.length) return false;
        // ausgeblendete Spalten behalten ihre bisherige Wahl
        chosen = EVENT_COLUMNS.filter(c => hiddenColumns.includes(c.key) ? isOn(c) : checked.includes(c.key)).map(c => c.key);
        // nacheinander senden, sonst kann eine aeltere Wahl die neuere ueberholen
        const value = JSON.stringify({ columns: chosen });
        saving = saving.then(() => post('set_pref', { name: 'event_list', value })).catch(() => {});
        await saving;
        return true;
    }

    function languageHtml(d) {
        return `<section class="card"><h2>${esc(T('label_language'))}</h2>`
            + `<form id="language_form" novalidate><select name="language" aria-label="${esc(T('label_language'))}">`
            + d.languages.map(l => `<option value="${esc(l.code)}"${l.code === d.language ? ' selected' : ''}>${esc(l.label)}</option>`).join('')
            + `</select> <button type="submit">${esc(T('button_save_language'))}</button></form>`
            + `<div class="hint">${esc(T('hint_language'))}</div></section>`;
    }

    function passwordHtml(d) {
        if (d.password_ldap) return `<section class="card"><h2>${esc(T('label_change_password'))}</h2><div class="hint">${esc(T('error_password_ldap'))}</div></section>`;
        const field = (name, label, auto) => `<label>${esc(T(label))}<input type="password" name="${name}" autocomplete="${auto}" required></label>`;
        return `<section class="card"><h2>${esc(T('label_change_password'))}</h2>`
            + `<form id="password_form" novalidate>`
            // verstecktes Benutzerfeld: Passwortmanager ordnen das neue Passwort dem richtigen Konto zu
            + `<input type="text" name="username" value="${esc(d.user)}" autocomplete="username" hidden>`
            + field('current_password', 'label_current_password', 'current-password')
            + field('user_password', 'label_password', 'new-password')
            + field('user_password2', 'label_password2', 'new-password')
            + `<label class="inline"><input type="checkbox" id="show_password"> ${esc(T('label_show_password'))}</label>`
            + `<div class="hint">${esc(T('password_hint'))}</div>`
            + `<button type="submit">${esc(T('button_change_password'))}</button></form></section>`;
    }

    async function load() {
        const d = await getJson('user-settings.cgi', { action: 'get', ...ids() });
        if (!d) return;
        document.getElementById('settings').innerHTML = accountHtml(d) + themeHtml() + columnsHtml(d) + languageHtml(d) + passwordHtml(d)
            + `<div class="hint browser">${esc(T('hint_browser'))}</div>`;
    }

    window.calcms.init_user_settings = async function() {
        await loadLocalization('calendar,series,list-events');     // Spaltennamen; danach die eigenen Texte, sie haben Vorrang
        await loadLocalization();
        if (typeof set_breadcrumb === 'function') set_breadcrumb(T('title'));
        const box = document.getElementById('settings');
        // Ergebnis des Bestätigungslinks (user-settings.cgi?action=confirm_email)
        const main = document.getElementById('content');
        if (main?.dataset.message) showInfo(main.dataset.message);
        if (main?.dataset.error) showError(main.dataset.error);

        // Prüfung im Browser mit Meldungen in der Sprache der Oberfläche (forms.js checkForm); dieselben Regeln prüft der Server
        const RULES = {
            password_form: form => {
                const pw = form.elements.user_password.value, pw2 = form.elements.user_password2.value;
                return {
                    user_password: pw && T(passwordProblem(pw)) || '',
                    user_password2: pw2 && pw !== pw2 ? T('error_password_mismatch') : '',
                };
            },
        };
        box.addEventListener('input', e => { const f = e.target.form; if (f) checkForm(f, RULES[f.id]); });
        box.addEventListener('change', e => { const f = e.target.form; if (!f || !e.target.name) return; e.target.dataset.touched = '1'; checkForm(f, RULES[f.id]); });

        box.addEventListener('submit', async e => {
            e.preventDefault();
            const form = e.target;
            if (!checkForm(form, RULES[form.id], { all: true })) { form.querySelector('[aria-invalid]')?.focus(); return; }
            if (form.id === 'profile_form') {
                if (await post('profile', { full_name: form.elements.full_name.value })) showInfo(T('label_name_saved'));
            } else if (form.id === 'email_form') {
                if (await post('email', { email: form.elements.email.value.trim() })) {
                    showInfo(T('label_email_sent'));
                    await load();
                }
            } else if (form.id === 'language_form') {
                const language = form.elements.language.value;
                if (await post('language', { language })) {
                    showInfo(T('label_language_saved'));
                    location.reload();     // Texte in der neuen Sprache
                }
            } else if (form.id === 'password_form') {
                const v = Object.fromEntries(['current_password', 'user_password', 'user_password2'].map(k => [k, form.elements[k].value]));
                if (await post('password', v)) {
                    form.reset();
                    showInfo(T('label_password_changed'));
                }
            }
        });
        box.addEventListener('click', async e => {
            if (e.target.id !== 'email_cancel') return;
            if (await post('email_cancel', {})) await load();
        });
        box.addEventListener('change', e => {
            if (e.target.name === 'column') {
                const input = e.target;
                saveColumns(box).then(ok => { if (!ok) { input.checked = true; showError(T('error_no_columns')); } });
                return;
            }
            if (e.target.name === 'theme') { window.calcmsTheme?.set(e.target.value); refreshPreviews(); return; }
            if (e.target.name === 'palette') { window.calcmsTheme?.setPalette(e.target.value); refreshPreviews(); return; }
            if (e.target.name === 'size') { window.calcmsTheme?.setSize(e.target.value); return; }
            if (e.target.name === 'density') { window.calcmsTheme?.setDensity(e.target.value); return; }
            if (e.target.id !== 'show_password') return;
            box.querySelectorAll('#password_form input[name$="password"], #password_form input[name="user_password2"]')
                .forEach(i => { i.type = e.target.checked ? 'text' : 'password'; });
        });
        await load();
    };
})();
