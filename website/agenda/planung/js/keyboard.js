if (window.namespace_keyboard_js) throw "stop"; window.namespace_keyboard_js = true;
"use strict";

/* Tastaturbedienung, einzige Stelle für Tastenkürzel.
   - Kürzel an einem Knopf oder Link: data-shortcut="n" im Template. Die Taste löst den Klick aus; Name und Recht kommen vom
     Knopf (kein Knopf, kein Kürzel). "mod+s" ist Strg+S bzw. ⌘S und gilt auch in Eingabefeldern.
   - ohne Knopf: registerShortcut('t', 'Heute', () => …)
   - Pfeiltasten wandern durch die Einträge von Listen, Karten und Kalender (LIST_ITEMS), Enter öffnet.
   - Bereiche: Menü, Inhalt, Aktionsspalte. F6 / Umschalt+F6 wechselt reihum (auch aus Feldern), "m" springt ins Menü.
     In Menü und Spalte wandern ↑ ↓ Pos1 Ende; ← → führen zurück in den Inhalt bzw. klappen Gruppen auf und zu.
     Aus dem Inhalt führt ← ins Menü und → in die Aktionen, wenn dort kein Eintrag mehr liegt (im Kalender wird geblättert).
   - Seiten mit Suchfeld: Fokus dort (keepSearchFocus), aus dem leeren Feld wirken die Pfeiltasten auf die Einträge.
   - Einzelne Buchstaben gelten nicht in Eingabefeldern, Dialogen und der Bildverwaltung; Esc verlässt ein Feld.
   "?" zeigt alle Kürzel der Seite (showShortcuts). */

Object.assign(UI_TEXTS.de, { keys: 'Tastenkürzel', keys_global: 'Überall', keys_page: 'Auf dieser Seite', keys_list: 'Listen und Kalender', key_help: 'Tastenkürzel zeigen', key_search: 'zum Suchfeld', key_back: 'zurück', key_goto: 'gehe zu: {0}', key_arrows: 'Eintrag wählen', key_enter: 'Eintrag öffnen', key_esc: 'Dialog schließen, Eingabefeld verlassen', key_save: 'speichern bzw. Dialog bestätigen', key_shift: 'Umschalt', key_scroll: 'Kalender hoch oder runter rollen', key_ctrl: 'Strg', keys_areas: 'Menü und Bereiche', key_menu: 'ins Menü', key_region: 'zum nächsten Bereich: Menü, Inhalt, Aktionen', key_sides: 'vom Inhalt ins Menü bzw. zu den Aktionen und zurück', key_updown: 'im Menü und bei den Aktionen wählen', key_group: 'Menügruppe auf- oder zuklappen', close: 'Schließen' });
Object.assign(UI_TEXTS.en, { keys: 'Keyboard shortcuts', keys_global: 'Everywhere', keys_page: 'On this page', keys_list: 'Lists and calendar', key_help: 'show keyboard shortcuts', key_search: 'go to search field', key_back: 'back', key_goto: 'go to: {0}', key_arrows: 'select an entry', key_enter: 'open the entry', key_esc: 'close dialog, leave input field', key_save: 'save or confirm dialog', key_shift: 'Shift', key_scroll: 'scroll the calendar up or down', key_ctrl: 'Ctrl', keys_areas: 'Menu and areas', key_menu: 'go to the menu', key_region: 'next area: menu, content, actions', key_sides: 'from the content to the menu or the actions and back', key_updown: 'select in the menu and the actions', key_group: 'open or close a menu group', close: 'Close' });
Object.assign(UI_TEXTS.es, { keys: 'Atajos de teclado', keys_global: 'En todas partes', keys_page: 'En esta página', keys_list: 'Listas y calendario', key_help: 'mostrar los atajos', key_search: 'ir a la búsqueda', key_back: 'volver', key_goto: 'ir a: {0}', key_arrows: 'elegir una entrada', key_enter: 'abrir la entrada', key_esc: 'cerrar el diálogo, salir del campo', key_save: 'guardar o confirmar el diálogo', key_shift: 'Mayús', key_scroll: 'desplazar el calendario', key_ctrl: 'Ctrl', keys_areas: 'Menú y zonas', key_menu: 'ir al menú', key_region: 'zona siguiente: menú, contenido, acciones', key_sides: 'del contenido al menú o a las acciones y volver', key_updown: 'elegir en el menú y en las acciones', key_group: 'abrir o cerrar un grupo del menú', close: 'Cerrar' });
Object.assign(UI_TEXTS.fr, { keys: 'Raccourcis clavier', keys_global: 'Partout', keys_page: 'Sur cette page', keys_list: 'Listes et calendrier', key_help: 'afficher les raccourcis', key_search: 'aller à la recherche', key_back: 'retour', key_goto: 'aller à : {0}', key_arrows: 'choisir une entrée', key_enter: 'ouvrir l’entrée', key_esc: 'fermer le dialogue, quitter le champ', key_save: 'enregistrer ou confirmer le dialogue', key_shift: 'Maj', key_scroll: 'faire défiler le calendrier', key_ctrl: 'Ctrl', keys_areas: 'Menu et zones', key_menu: 'aller au menu', key_region: 'zone suivante : menu, contenu, actions', key_sides: 'du contenu au menu ou aux actions, et retour', key_updown: 'choisir dans le menu et les actions', key_group: 'ouvrir ou fermer un groupe du menu', close: 'Fermer' });

// "g" und danach ein Buchstabe: Punkt des Hauptmenüs (data-nav)
var GOTO_KEYS = { k: 'calendar', s: 'series', e: 'notify', u: 'my-overview', p: 'settings', h: 'help' };
var LIST_ITEMS = '#content :is(#calendar .it:is(.event, .schedule), #calendar .ag-card, table.list > tbody > tr:is([data-href], [data-id], [data-key], .event, .schedule, .clickable), .series-card, li[data-href], article[data-id])';

var SHORTCUTS = [];      // { key, label, run }
var _prefix = '';        // "g" wartet auf den zweiten Buchstaben
var _prefixTimer = 0;

function registerShortcut(key, label, run) {
    SHORTCUTS = SHORTCUTS.filter(s => s.key !== key).concat({ key, label, run });
}

const _shown = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
const _isField = el => !!el?.closest?.('textarea, select, search-input, search-select, [contenteditable], input:not([type=checkbox], [type=radio], [type=button], [type=submit])');
const _overlay = () => !!document.querySelector('#dialog, #image-manager, .flatpickr-calendar.open');

function _shortcutElement(key) {
    return [...document.querySelectorAll('[data-shortcut]')].find(el => el.dataset.shortcut === key && !el.disabled && _shown(el));
}

function _keyName(e) {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    // Umschalt nur bei Pfeiltasten: bei Zeichen steckt sie schon in e.key ("?")
    return (e.ctrlKey || e.metaKey ? 'mod+' : '') + (e.shiftKey && key.startsWith('Arrow') ? 'shift+' : '') + key;
}

/* ------------------------------------------------------------ Einträge mit den Pfeiltasten */

function _items() { return [...document.querySelectorAll(LIST_ITEMS)].filter(_shown); }

function focusItem(el) {
    if (!el) return;
    if (!el.hasAttribute('tabindex') && !el.matches('a')) el.tabIndex = -1;
    el.focus({ preventScroll: true, focusVisible: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// erster Eintrag im sichtbaren Bereich
function _firstVisible(items) {
    const top = document.getElementById('content').getBoundingClientRect().top + 48;
    return items.find(el => { const r = el.getBoundingClientRect(); return r.top >= top && r.top < innerHeight && r.left < innerWidth; }) ?? items[0];
}

function _moveInCalendar(cur, items, dir) {
    const rect = el => el.getBoundingClientRect(), col = el => el.closest('.cal-col');
    const c = rect(cur);
    if (dir === 'up' || dir === 'down') {
        const same = items.filter(el => col(el) === col(cur)).sort((a, b) => rect(a).top - rect(b).top || rect(a).left - rect(b).left);
        return same[same.indexOf(cur) + (dir === 'down' ? 1 : -1)];
    }
    const cols = [...document.querySelectorAll('#calendar .cal-col')], at = cols.indexOf(col(cur));
    // nächster Tag mit Einträgen, darin der zeitlich nächste; gleichzeitige Sendungen liegen nebeneinander
    const beside = items.filter(el => el !== cur && col(el) === col(cur) && rect(el).top < c.bottom && rect(el).bottom > c.top
        && (dir === 'right' ? rect(el).left > c.left : rect(el).left < c.left));
    if (beside.length) return beside.sort((a, b) => Math.abs(rect(a).left - c.left) - Math.abs(rect(b).left - c.left))[0];
    for (let i = at + (dir === 'right' ? 1 : -1); i >= 0 && i < cols.length; i += dir === 'right' ? 1 : -1) {
        const there = items.filter(el => col(el) === cols[i]);
        if (there.length) return there.sort((a, b) => Math.abs(rect(a).top - c.top) - Math.abs(rect(b).top - c.top))[0];
    }
    return null;
}

function _moveInList(cur, items, dir) {
    const i = items.indexOf(cur), grid = cur.matches('.series-card, article');
    if (!grid) return dir === 'down' ? items[i + 1] : dir === 'up' ? items[i - 1] : null;
    if (dir === 'left' || dir === 'right') return items[i + (dir === 'right' ? 1 : -1)];
    // Kartenraster: nächste Reihe, darin die Karte mit dem kleinsten seitlichen Abstand
    const c = cur.getBoundingClientRect(), down = dir === 'down';
    const other = items.map(el => ({ el, r: el.getBoundingClientRect() })).filter(x => down ? x.r.top >= c.bottom : x.r.bottom <= c.top);
    if (!other.length) return null;
    const line = down ? Math.min(...other.map(x => x.r.top)) : Math.max(...other.map(x => x.r.bottom));
    return other.filter(x => Math.abs((down ? x.r.top : x.r.bottom) - line) < 8)
        .sort((a, b) => Math.abs(a.r.left - c.left) - Math.abs(b.r.left - c.left))[0]?.el;
}

function moveSelection(dir) {
    const items = _items();
    const cur = document.activeElement?.closest?.(LIST_ITEMS);
    const week = document.querySelector('#calendar[data-view=grid]');
    if (!cur || !items.includes(cur)) {
        if (dir === 'left' && !document.getElementById('calendar')) return focusMenu();
        if (dir === 'right' && !items.length && !week) return focusActions();
        if (items.length) focusItem(items.includes(_resume) ? _resume : _firstVisible(items));
        else if (week && (dir === 'left' || dir === 'right')) window.calcms.calendar_page?.(dir);
        return true;
    }
    const next = week ? _moveInCalendar(cur, items, dir) : _moveInList(cur, items, dir);
    if (next) focusItem(next);
    else if (document.getElementById('calendar') && (dir === 'left' || dir === 'right')) window.calcms.calendar_page?.(dir);   // über den Rand: blättern
    else if (dir === 'up') focusSearch();
    else if (dir === 'left') focusMenu();
    else if (dir === 'right') focusActions();
    return true;
}

// Enter auf einem Eintrag: dieselben Maus-Ereignisse wie ein Klick (calendar-tools.js hört auf mousedown).
// Links, [data-href] und Zeilen mit eigenem Enter (Nutzer, Studios, Projekte) öffnen sich selbst
function activateItem(el, e) {
    if (el.matches('a, [data-href], [data-id]')) return false;
    const r = el.getBoundingClientRect();
    const init = { bubbles: true, cancelable: true, view: window, button: 0, ctrlKey: e.ctrlKey, metaKey: e.metaKey,
        clientX: r.left + 4, clientY: r.top + 4 };
    ['mousedown', 'mouseup', 'click'].forEach(type => el.dispatchEvent(new MouseEvent(type, init)));
    return true;
}

/* ------------------------------------------------------------ Bereiche: Menü, Inhalt, Aktionen */

var SIDE = '#calcms_nav, #page-actions, #content .sidebar';
var FOCUSABLE = 'a[href], button:not([disabled]), summary, input:not([type=hidden], [type=file], [disabled]), select:not([disabled]), textarea, search-input, search-select, [tabindex="0"]';
var _contentFocus = null;    // zuletzt im Inhalt benutztes Element: dorthin geht es zurück

// Elemente eines Bereichs, ohne die in zugeklappten Gruppen
function _focusables(area) {
    return area ? [...area.querySelectorAll(FOCUSABLE)].filter(el => _shown(el) && (el.checkVisibility?.() ?? true)
        && !el.parentElement.closest('details:not([open]) > :not(summary)')) : [];
}

function _focus(el) {
    if (!el) return false;
    el.focus({ focusVisible: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return true;
}

// ins Menü: auf den Punkt der aktuellen Seite; auf schmalen Bildschirmen wird es dafür geöffnet
function focusMenu() {
    const nav = document.getElementById('calcms_nav');
    if (!nav) return false;
    const toggle = document.getElementById('bars');
    if (toggle && _shown(toggle) && !nav.classList.contains('open')) {
        toggle.click();
        setTimeout(focusMenu, 250);             // erst sichtbar fokussierbar
        return true;
    }
    const items = _focusables(nav);
    return _focus(items.find(el => el.matches('#nav-main a.active, #nav-account a.active')) ?? items.find(el => el.closest('#nav-main')) ?? items[0]);
}

function focusActions() {
    return _focus(_focusables(document.getElementById('page-actions'))[0]);
}

function focusContent() {
    const content = document.getElementById('content');
    if (!content) return false;
    const nav = document.getElementById('calcms_nav');
    if (nav?.classList.contains('open')) document.getElementById('bars')?.click();
    if (_contentFocus?.isConnected && _shown(_contentFocus)) return _focus(_contentFocus);
    const items = _items();
    if (items.length) { focusItem(_firstVisible(items)); return true; }
    const field = _searchField();
    if (field && _shown(field)) { field.focus(); return true; }
    const first = _focusables(content).find(el => !el.closest('.sidebar'));
    if (first) return _focus(first);
    content.tabIndex = -1;
    return _focus(content);
}

function _cycleRegion(back) {
    const at = document.activeElement?.closest?.('#calcms_nav') ? 0 : document.activeElement?.closest?.('#page-actions') ? 2 : 1;
    const go = [focusMenu, focusContent, focusActions];
    for (let i = 1; i < 3; i++) if (go[(at + (back ? 3 - i : i)) % 3]()) return;
}

// Tasten in Menü und Aktionsspalte
function _moveInSide(area, el, key) {
    const items = _focusables(area), i = items.indexOf(el);
    const step = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: items.length - 1 }[key];
    if (step !== undefined) { _focus(items[Math.max(0, Math.min(items.length - 1, step))]); return true; }
    if (key === 'Escape') return focusContent();
    if (key !== 'ArrowLeft' && key !== 'ArrowRight') return false;
    if (area.id !== 'calcms_nav') { if (key === 'ArrowLeft') focusContent(); return true; }
    const group = el.matches('summary') ? el.parentElement : null;
    if (key === 'ArrowRight') {
        if (!group) focusContent();
        else if (!group.open) group.open = true;
        else _focus(items[i + 1]);
    } else if (group?.open) {
        group.open = false;
    } else {
        const parent = el.parentElement.closest('details');
        if (parent && area.contains(parent)) _focus(parent.querySelector(':scope > summary'));
    }
    return true;
}

/* ------------------------------------------------------------ Suche */

function _searchField() {
    return document.querySelector('search-input#search')
        ?? document.querySelector('#content input[name=search]')
        ?? [...document.querySelectorAll('#content .tablesorter-filter:not(.disabled)')].find(_shown);
}
function focusSearch() {
    const field = _searchField();
    field?.focus();
    return !!field;
}

/* Auf Seiten mit Suchfeld steht der Cursor dort, so dass man direkt suchen kann: beim Oeffnen, nach Mausklicks ins Leere,
   auf Filter und Werkzeuge und beim Zurueckkehren ins Fenster. Nicht am Touchgeraet (Bildschirmtastatur), nicht neben
   Dialogen. In Editoren zaehlen Spaltenfilter nicht als Suchfeld. Wer mit der Tastatur bedient, behaelt seinen Fokus. */
var _resume = null;          // Eintrag, bei dem die Pfeiltasten aus dem Suchfeld beginnen (Rueckkehr aus dem Editor)
function resumeAt(el) { _resume = el; }

function keepSearchFocus(clicked = false) {
    if (!matchMedia('(pointer: fine)').matches || _overlay() || String(getSelection())) return false;
    const active = document.activeElement;
    const idle = !active || active === document.body || active.matches('#content, .scrollable, .cal-scroll')
        || (clicked && active.matches('.filters input[type=checkbox], #page-actions button'));
    if (!idle) return false;
    const field = document.querySelector('#content div.editor, #content form.schedule-form')
        ? document.querySelector('search-input#search') : _searchField();
    if (!field || !_shown(field)) return false;
    field.focus({ preventScroll: true });
    return document.activeElement === field;
}

function initSearchFocus() {
    // Suchfeld und Spaltenfilter entstehen oft erst mit den Daten: bis dahin beobachten, aber nicht nach einer Eingabe
    if (!keepSearchFocus()) {
        const stop = () => { observer.disconnect(); ['pointerdown', 'keydown'].forEach(t => document.removeEventListener(t, stop, true)); };
        const observer = new MutationObserver(() => { if (keepSearchFocus()) stop(); });
        observer.observe(document.body, { childList: true, subtree: true });
        ['pointerdown', 'keydown'].forEach(t => document.addEventListener(t, stop, true));
        setTimeout(stop, 10000);
    }
    // detail > 0: echter Mausklick, nicht Enter oder Leertaste
    document.addEventListener('click', e => { if (e.detail > 0) setTimeout(() => keepSearchFocus(true), 0); });
    window.addEventListener('focus', () => keepSearchFocus());
}

/* ------------------------------------------------------------ Hilfe */

function _keyHtml(key) {
    const names = { mod: uiText('key_ctrl'), shift: uiText('key_shift'), PageUp: 'Bild ↑', PageDown: 'Bild ↓', ArrowLeft: '←', ArrowRight: '→', Enter: '↵', Escape: 'Esc' };
    if (document.documentElement.lang.slice(0, 2) !== 'de') Object.assign(names, { PageUp: 'PgUp', PageDown: 'PgDn' });
    return key.split(' ').map(k => k.split('+').map(p => `<kbd>${escapeHtml(names[p] ?? (p.length === 1 ? p.toUpperCase() : p))}</kbd>`).join('+')).join(' ');
}

function showShortcuts() {
    const section = (title, rows) => rows.length
        ? `<h4>${escapeHtml(title)}</h4><table class="shortcuts">${rows.map(([k, text]) => `<tr><td>${k}</td><td>${escapeHtml(text)}</td></tr>`).join('')}</table>` : '';
    const label = el => (el.dataset.shortcutLabel || el.textContent.replace(/\s+/g, ' ').trim() || el.title);
    const page = [...document.querySelectorAll('[data-shortcut]')].filter(el => !el.disabled && _shown(el)).map(el => [_keyHtml(el.dataset.shortcut), label(el)])
        .concat(SHORTCUTS.map(s => [_keyHtml(s.key), s.label]));
    const nav = Object.entries(GOTO_KEYS).map(([k, name]) => [k, document.querySelector(`#calcms_nav a[data-nav="${name}"]`)])
        .filter(([, a]) => a).map(([k, a]) => [_keyHtml('g ' + k), uiText('key_goto', a.querySelector('.label')?.textContent.trim())]);
    const list = [['<kbd>←</kbd> <kbd>↑</kbd> <kbd>↓</kbd> <kbd>→</kbd>', uiText('key_arrows')], [_keyHtml('Enter'), uiText('key_enter')]];
    showDialog({
        title: escapeHtml(uiText('keys')),
        width: 'min(36rem, 94vw)',
        content: `<div class="shortcuts-list" tabindex="0">${section(uiText('keys_page'), page)}${section(uiText('keys_list'), list)}`
            + section(uiText('keys_areas'), [
                [_keyHtml('m'), uiText('key_menu')], ['<kbd>F6</kbd>', uiText('key_region')],
                ['<kbd>←</kbd> <kbd>→</kbd>', uiText('key_sides')], ['<kbd>↑</kbd> <kbd>↓</kbd>', uiText('key_updown')],
                ['<kbd>→</kbd> <kbd>←</kbd>', uiText('key_group')],
            ])
            + section(uiText('keys_global'), [
                [_keyHtml('/'), uiText('key_search')], [_keyHtml('b'), uiText('key_back')], ...nav,
                [_keyHtml('mod+s'), uiText('key_save')], [_keyHtml('Escape'), uiText('key_esc')], [_keyHtml('?'), uiText('key_help')],
            ]) + '</div>',
        buttons: { [uiText('close')]: () => closeDialog() },
        icons: { [uiText('close')]: 'cancel' },
    });
}

/* ------------------------------------------------------------ Tasten */

// Formular, das Strg+S meint, wenn die Seite keinen eigenen Knopf dafür hat: das mit dem Fokus, sonst der geänderte Plan
function _saveForm() {
    return document.activeElement?.closest?.('#content form, #dialog form')
        ?? document.querySelector('form.schedule-form.selected.dirty, form.schedule-form.dirty, form.schedule-form');
}

function _onKey(e) {
    if (e.defaultPrevented || e.isComposing || e.altKey) return;
    const key = _keyName(e), done = () => { e.preventDefault(); return true; };

    // schmaler Bildschirm: Esc schliesst das Menue (nav.js), der Fokus geht in den Inhalt statt verloren
    const toggle = document.getElementById('bars');
    if (key === 'Escape' && toggle && _shown(toggle) && e.target.closest?.('#calcms_nav')) { Tooltip.hide(); done(); return focusContent(); }

    if (key === 'Escape' && (Tooltip.hide() || window.calcms?.close_entry?.())) return done();

    // Strg+S: Dialog bestätigen bzw. Hauptaktion der Seite, auch aus einem Feld heraus
    if (key === 'mod+s') {
        const dlg = document.getElementById('dialog');
        const button = dlg ? dlg.querySelector('#buttons button:not(.cancel, .danger)') : _overlay() ? null : _shortcutElement(key);
        const form = dlg || _overlay() ? null : _saveForm();
        if (!button && !dlg && !form) return;
        done();                                       // nie der Speichern-Dialog des Browsers
        return (button ?? form?.querySelector('.save-schedule:not([disabled]), .add-schedule:not([disabled]), button[type=submit]:not([disabled])'))?.click();
    }
    if (_overlay()) return;
    if (e.key === 'F6') { done(); return _cycleRegion(e.shiftKey); }

    const field = _isField(e.target);
    const oneLine = field && e.target.matches('search-input, .tablesorter-filter, input[name=search]');
    // im leeren Suchfeld haben Pfeil- und Bildtasten nichts zu tun: sie wirken wie ausserhalb (Eintraege, Kalender rollen)
    const pass = oneLine && !e.composedPath()[0].value && /^(Arrow|Page)/.test(e.key);
    if (field && !pass) {
        if (e.key === 'Escape') { e.target.blur(); document.activeElement?.blur?.(); return; }
        if (e.key === 'ArrowDown' && oneLine) { const items = _items(); if (items.length) { done(); focusItem(items[0]); } }
        return;
    }

    const side = e.target.closest?.(SIDE);
    if (side && !field && !e.shiftKey && !key.startsWith('mod+') && !e.target.matches('input[type=radio]') && _moveInSide(side, e.target, e.key)) return done();

    const arrow = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[key];
    // Pfeiltaste als Kuerzel eines Knopfs (Blaettern im Fassungsvergleich)
    if (arrow && !e.shiftKey && _shortcutElement(key)) { done(); return _shortcutElement(key).click(); }
    // Griffe, Reiter und Menüs behalten ihre eigenen Pfeiltasten
    if (arrow && !e.shiftKey && (pass || !e.target.closest?.('[role=separator], [role=tab], [role=listbox], input'))) {
        if (document.querySelector(LIST_ITEMS) || document.getElementById('calendar')) { done(); moveSelection(arrow); }
        else if (arrow === 'left') { done(); focusMenu(); }
        else if (arrow === 'right') { done(); focusActions(); }
        else if (!e.target.closest?.('.scrollable')) {       // Seiten ohne Liste: ↑ ↓ rollen den Inhalt
            const box = [...document.querySelectorAll('#content.scrollable, #content .scrollable')].find(el => _shown(el) && el.scrollHeight > el.clientHeight);
            if (box) { box.tabIndex = -1; box.focus({ preventScroll: true, focusVisible: false }); box.scrollBy({ top: arrow === 'up' ? -48 : 48 }); done(); }
        }
        return;
    }
    if (key === 'Enter' || key === 'mod+Enter' || key === ' ') {
        const item = e.target.closest?.(LIST_ITEMS);
        if (item && item === e.target && activateItem(item, e)) done();
        return;
    }
    if (key.startsWith('mod+')) return;

    clearTimeout(_prefixTimer);
    if (_prefix) {
        _prefix = '';
        const a = document.querySelector(`#calcms_nav a[data-nav="${GOTO_KEYS[key] ?? ''}"]`);
        if (a) { done(); a.click(); }
        return;
    }
    if (key === 'g') { _prefix = 'g'; _prefixTimer = setTimeout(() => { _prefix = ''; }, 1500); return; }
    if (key === '?') { done(); return showShortcuts(); }
    if (key === 'm') { done(); return focusMenu(); }
    if (key === '/') { if (focusSearch()) done(); return; }
    if (key === 'b') { done(); return goBack(); }
    const own = SHORTCUTS.find(s => s.key === key);
    if (own) { done(); return own.run(); }
    const el = _shortcutElement(key);
    if (el) { done(); el.click(); }
}

// nach dem Aufbau der Seite (default.js)
function initKeyboard() {
    document.addEventListener('keydown', _onKey);
    document.addEventListener('focusin', e => {
        const el = e.target;
        if (el.closest?.('#content') && !el.closest('.sidebar') && el.id !== 'content') _contentFocus = el;
    });
    document.getElementById('show-shortcuts')?.addEventListener('click', showShortcuts);
    document.querySelectorAll('[data-shortcut]').forEach(el => {
        el.setAttribute('aria-keyshortcuts', el.dataset.shortcut.replace('mod+', 'Control+'));
        const keys = el.dataset.shortcut.replace('mod', uiText('key_ctrl')).replace('ArrowLeft', '←').replace('ArrowRight', '→').replace(/(^|\+)(\w)$/, (m, a, b) => a + b.toUpperCase());
        el.title = `${el.title || el.textContent.replace(/\s+/g, ' ').trim()} (${keys})`;
    });
    initSearchFocus();
}
