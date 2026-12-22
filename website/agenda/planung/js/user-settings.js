if (window.namespace_user_settings_js) throw "stop"; window.namespace_user_settings_js = true;
"use strict";

/*
 * Persönliche Einstellungen: Konto (Anzeigename, E-Mail), Darstellung, Sprache, Passwort.
 * - Eine neue E-Mail-Adresse gilt erst nach Klick auf den Link, der an sie geschickt wird.
 * - Darstellung (hell/dunkel/System) gilt für diesen Browser (js/theme.js).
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

    // Darstellung: gilt für diesen Browser, sofort wirksam
    function themeHtml() {
        const cur = window.calcmsTheme?.get() ?? '';
        const opt = (value, label) => `<label class="inline"><input type="radio" name="theme" value="${value}"${cur === value ? ' checked' : ''}> ${esc(T(label))}</label>`;
        return `<section class="card"><h2>${esc(T('label_theme'))}</h2><div class="choices">`
            + opt('', 'label_theme_system') + opt('light', 'label_theme_light') + opt('dark', 'label_theme_dark')
            + `</div><div class="hint">${esc(T('hint_theme'))}</div></section>`;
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
        document.getElementById('settings').innerHTML = accountHtml(d) + themeHtml() + languageHtml(d) + passwordHtml(d)
            + `<div class="hint browser">${esc(T('hint_browser'))}</div>`;
    }

    window.calcms.init_user_settings = async function() {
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
            if (e.target.name === 'theme') { window.calcmsTheme?.set(e.target.value); return; }
            if (e.target.id !== 'show_password') return;
            box.querySelectorAll('#password_form input[name$="password"], #password_form input[name="user_password2"]')
                .forEach(i => { i.type = e.target.checked ? 'text' : 'password'; });
        });
        await load();
    };
})();
