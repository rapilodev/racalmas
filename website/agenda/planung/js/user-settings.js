if (window.namespace_user_settings_js) throw "stop"; window.namespace_user_settings_js = true;
"use strict";

/*
 * Persönliche Einstellungen: Konto (nur Anzeige), Sprache, Passwort.
 * Farben gelten global; Kalenderzeitraum, Filter und Projekt/Studio merkt sich der Browser.
 * Daten von user-settings.cgi?json=1&action=get; der Server prüft alles erneut.
 */

window.calcms ??= {};
(() => {
    const esc = escapeHtml;
    const T = key => loc[key] ?? key;
    const ids = () => ({ project_id: getProjectId(), studio_id: getStudioId() });
    const post = (action, params) => postJson('user-settings.cgi', { json: 1, action, ...ids(), ...params });

    function accountHtml(d) {
        const row = (label, value) => `<div class="row"><span class="label">${esc(T(label))}</span><span>${esc(value || '–')}</span></div>`;
        return `<section class="card"><h2>${esc(T('label_account'))}</h2>`
            + row('label_user', d.user) + row('label_full_name', d.full_name) + row('label_email', d.email)
            + `<div class="hint">${esc(T('hint_account'))}</div></section>`;
    }

    function languageHtml(d) {
        return `<section class="card"><h2>${esc(T('label_language'))}</h2>`
            + `<form id="language_form"><select name="language" aria-label="${esc(T('label_language'))}">`
            + d.languages.map(l => `<option value="${esc(l.code)}"${l.code === d.language ? ' selected' : ''}>${esc(l.label)}</option>`).join('')
            + `</select> <button type="submit">${esc(T('button_save_language'))}</button></form>`
            + `<div class="hint">${esc(T('hint_language'))}</div></section>`;
    }

    function passwordHtml(d) {
        const field = (name, label, auto) => `<label>${esc(T(label))}<input type="password" name="${name}" autocomplete="${auto}" required></label>`;
        return `<section class="card"><h2>${esc(T('label_change_password'))}</h2>`
            + `<form id="password_form">`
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
        const d = await getJson('user-settings.cgi', { json: 1, action: 'get', ...ids() });
        if (!d) return;
        document.getElementById('settings').innerHTML = accountHtml(d) + languageHtml(d) + passwordHtml(d)
            + `<div class="hint browser">${esc(T('hint_browser'))}</div>`;
    }

    window.calcms.init_user_settings = async function() {
        await loadLocalization();
        if (typeof set_breadcrumb === 'function') set_breadcrumb(T('title'));
        const box = document.getElementById('settings');

        box.addEventListener('submit', async e => {
            e.preventDefault();
            const form = e.target;
            if (form.id === 'language_form') {
                const language = form.elements.language.value;
                if (await post('language', { language })) {
                    showInfo(T('label_language_saved'));
                    location.reload();     // Texte in der neuen Sprache
                }
            } else if (form.id === 'password_form') {
                const v = Object.fromEntries(['current_password', 'user_password', 'user_password2'].map(k => [k, form.elements[k].value]));
                if (v.user_password !== v.user_password2) { showError(T('error_password_mismatch')); return; }
                if (await post('password', v)) {
                    form.reset();
                    showInfo(T('label_password_changed'));
                }
            }
        });
        box.addEventListener('change', e => {
            if (e.target.id !== 'show_password') return;
            box.querySelectorAll('#password_form input[name$="password"], #password_form input[name="user_password2"]')
                .forEach(i => { i.type = e.target.checked ? 'text' : 'password'; });
        });
        await load();
    };
})();
