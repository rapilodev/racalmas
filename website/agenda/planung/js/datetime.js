if (window.namespace_datetime_js) throw "stop"; window.namespace_datetime_js = true;
"use strict";

/* Zentrale Datums-/Zeitfunktionen für die Planung.
   Wird über templates/header-head.html auf allen Seiten geladen. */

/* ============ Zeitzone ============ */

/* Die Planung rechnet in der Zeitzone der Anwendung (config date.time_zone, <meta name="calcms-time-zone">), nie in der
   des Browsers. Ein Date steht deshalb für eine Uhrzeit des Senders: getHours, getDate, ... liefern sie.
   "Jetzt" und "heute" kommen aus appNow(), nie aus new Date(). */
var _zoneFormat;

// Uhrzeit des Senders zu einem Zeitpunkt, als wäre sie UTC (Millisekunden)
function _wallTime(instant) {
    _zoneFormat ??= new Intl.DateTimeFormat('en-US', {
        timeZone: document.querySelector('meta[name="calcms-time-zone"]')?.content || undefined,
        hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: 'numeric', second: 'numeric'
    });
    const p = Object.fromEntries(_zoneFormat.formatToParts(instant).map(x => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

// Zeitpunkt (Date oder Unix-Zeit in Millisekunden) -> Date mit der Uhrzeit des Senders
function zoneDate(instant) {
    const wall = new Date(_wallTime(instant));
    return new Date(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate(),
        wall.getUTCHours(), wall.getUTCMinutes(), wall.getUTCSeconds());
}

// jetzt, als Uhrzeit des Senders
function appNow() {
    return zoneDate(Date.now());
}

/* Uhrzeit eines Date oder Textes, als wäre sie UTC (Millisekunden); NaN ohne Uhrzeit. Texte ohne Umweg über ein Date,
   das eine Uhrzeit in der Lücke der Browser-Zone nicht halten kann. */
function _wallClock(datetime) {
    if (datetime instanceof Date) {
        return Date.UTC(datetime.getFullYear(), datetime.getMonth(), datetime.getDate(),
            datetime.getHours(), datetime.getMinutes(), datetime.getSeconds());
    }
    const p = _dateParts(datetime);
    return p ? Date.UTC(p[0], p[1] - 1, p[2], p[3], p[4]) : NaN;
}

/* Zeitpunkt (Unix-Zeit in Millisekunden) zu einer Uhrzeit des Senders (_wallClock), wie lib/calcms/time.pm: in der
   doppelten Stunde der frühere, in der Lücke deren Ende, der Zeitpunkt der Umstellung (02:30 -> 03:00). */
function _zoneInstant(wall) {
    const offset = instant => _wallTime(instant) - instant;
    const valid = [-864e5, 0, 864e5].map(shift => wall - offset(wall + shift)).filter(t => _wallTime(t) === wall);
    if (valid.length) return Math.min(...valid);
    // Umstellung suchen, sekundengenau: davor gilt noch der alte Versatz
    const before = offset(wall - 864e5);
    let lo = wall - offset(wall + 864e5), hi = wall - before;
    while (hi - lo > 1000) {
        const mid = lo + Math.floor((hi - lo) / 2000) * 1000;
        if (offset(mid) === before) lo = mid; else hi = mid;
    }
    return hi;
}

/* ============ Picker ============ */

function getPickerLocale() {
    const userLang = (document.documentElement.lang || navigator.language).split('-')[0] || "default";
    return (window.flatpickr && flatpickr.l10ns && flatpickr.l10ns[userLang])
        ? flatpickr.l10ns[userLang]
        : "default";
}

function applyPickerOptions(defaults, options) {
    defaults.now = appNow();                                               // "heute" im Kalender des Pickers
    if (!options) return defaults;
    if (options["onSelect"]) defaults["onChange"] = options["onSelect"];
    if (options["onChange"]) defaults["onChange"] = options["onChange"];
    if (options["wrap"])     defaults["wrap"]     = options["wrap"];
    if (options["config"])   Object.assign(defaults, options["config"]);   // z.B. altInput:false, positionElement, clickOpens
    return defaults;
}

/* Picker erst beim ersten Zugriff anlegen (Fokus per Maus oder Tastatur), damit Seiten mit vielen Datumsfeldern
   (Planlisten) schnell aufbauen. Bis dahin zeigt ein schlichtes Feld den Wert im Anzeigeformat (altFormat) an;
   das Originalfeld (name, Wert im dateFormat) bleibt versteckt im Formular. Beim ersten Fokus ersetzt flatpickr
   das Anzeigefeld; aufgeklappt wird es nur, wenn der Fokus von einem Klick kommt (wie bei flatpickr selbst).
   Sofort anlegen: options.eager (z. B. Picker, die per Knopf geöffnet werden) oder options.wrap.
   Rückgabe: bei eager die flatpickr-Instanz(en), sonst null; Instanz später über el._flatpickr.
   Wert per Code setzen: setPickerValue(el, wert) - gilt für angelegte und noch nicht angelegte Picker. */
var PICKER_LAZY = Symbol('pickerLazy');

// letzte Nutzeraktion: der Picker öffnet sich beim ersten Fokus nur nach einem Klick aufs Feld oder sein Label
// bzw. nach Tab (wie flatpickr selbst danach) - nicht beim Fokus per Code (Dialog fokussiert sein erstes Feld)
var _pickerPointer = { el: null, time: 0 };
var _pickerKey = 0;
document.addEventListener('pointerdown', e => { _pickerPointer = { el: e.target, time: performance.now() }; }, true);
document.addEventListener('keydown', e => { if (e.key === 'Tab') _pickerKey = performance.now(); }, true);

function _pickerElements(selector) {
    if (!selector) return [];
    if (selector.jquery) return selector.get();
    if (typeof selector === 'string') return [...document.querySelectorAll(selector)];
    if (selector instanceof Element) return [selector];
    return [...selector].filter(el => el instanceof Element);
}

function _pickerLocale(config) {
    return typeof config.locale === 'object' ? config.locale : (window.flatpickr?.l10ns?.[config.locale] ?? window.flatpickr?.l10ns?.default);
}

// Wert im dateFormat -> Anzeige im altFormat (wie flatpickr, ohne Instanz)
function _pickerDisplay(value, config) {
    if (!value || !window.flatpickr) return value || '';
    const date = flatpickr.parseDate(value, config.dateFormat);
    return date ? flatpickr.formatDate(date, config.altFormat, _pickerLocale(config)) : value;
}

function _lazyPicker(selector, config, options) {
    const elements = _pickerElements(selector);
    if (!elements.length) return null;
    if (options?.eager || config.wrap || !window.flatpickr) {
        const fp = $(elements).flatpickr(config);
        if (options?.date) [].concat(fp).forEach(f => f.setDate(options.date));
        return fp;
    }
    elements.forEach(el => {
        if (el._flatpickr || el[PICKER_LAZY]) return;
        const date = options?.date instanceof Date ? options.date : parseDateTime(options?.date);
        if (date) el.value = flatpickr.formatDate(date, config.dateFormat);
        let stub = null;
        const focused = document.activeElement === el;     // das Original wird gleich versteckt
        if (config.altInput) {
            // wie das Anzeigefeld von flatpickr: Klassen des Originals plus altInputClass, schreibgeschützt
            stub = document.createElement('input');
            stub.type = 'text';
            stub.className = `${el.className} ${config.altInputClass ?? 'form-control input'}`.trim();
            stub.placeholder = el.placeholder;
            stub.required = el.required;
            stub.disabled = el.disabled;
            stub.readOnly = !config.allowInput;
            stub.value = _pickerDisplay(el.value, config);
            if (el.title) stub.title = el.title;
            if (el.id) { stub.id = el.id + '-display'; document.querySelectorAll(`label[for="${CSS.escape(el.id)}"]`).forEach(l => { l.htmlFor = stub.id; }); }
            el.type = 'hidden';
            el.after(stub);
        }
        const target = stub ?? el;
        const init = () => {
            target.removeEventListener('focus', init);
            delete el[PICKER_LAZY];
            const labelled = stub?.id ? document.querySelectorAll(`label[for="${CSS.escape(stub.id)}"]`) : [];
            stub?.remove();
            const fp = flatpickr(el, config);
            const input = fp.altInput ?? el;
            labelled.forEach(l => { if (!input.id) input.id = stub.id; l.htmlFor = input.id; });
            // Fehlerzustand und Beschreibung des Anzeigefelds mitnehmen
            ['aria-invalid', 'aria-describedby'].forEach(a => { if (stub?.hasAttribute(a)) input.setAttribute(a, stub.getAttribute(a)); });
            const { el: down, time } = _pickerPointer;
            const now = performance.now();
            const byUser = now - _pickerKey < 1000 || (now - time < 1000
                && (down === target || (target.id && down?.closest?.('label')?.htmlFor === target.id)));
            input.focus();                                   // flatpickr öffnet beim Fokus selbst (clickOpens)
            if (!byUser) fp.close();
            else if (config.clickOpens !== false && !fp.isOpen) fp.open();
        };
        target.addEventListener('focus', init);
        el[PICKER_LAZY] = { stub, config };
        if (focused) target.focus();
    });
    return null;
}

// Wert eines Datumsfelds per Code setzen (Picker angelegt oder noch nicht)
function setPickerValue(el, value) {
    if (el._flatpickr) return el._flatpickr.setDate(value, false);
    el.value = value ?? '';
    const lazy = el[PICKER_LAZY];
    if (lazy?.stub) lazy.stub.value = _pickerDisplay(el.value, lazy.config);
}

function showDateTimePicker(selector, options){
    const defaults = applyPickerOptions({
        locale: getPickerLocale(),
        enableTime: true,
        time_24hr: true,
        dateFormat: "Y-m-d H:i:S",
        altInput: true,
        altFormat: "D, d.m.Y H:i"
    }, options);
    return _lazyPicker(selector, defaults, options);
}

function showDatePicker(selector, options){
    const defaults = applyPickerOptions({
        locale: getPickerLocale(),
        dateFormat: "Y-m-d",
        altInput: true,
        altFormat: "D, d.m.Y"
    }, options);
    return _lazyPicker(selector, defaults, options);
}

// nur Uhrzeit (HH:MM), gleiche Bedienung wie die Datumsfelder; bis zum ersten Fokus ein normales Textfeld
function showTimePicker(selector, options){
    const defaults = applyPickerOptions({
        locale: getPickerLocale(),
        enableTime: true,
        noCalendar: true,
        time_24hr: true,
        dateFormat: "H:i",
        allowInput: true
    }, options);
    return _lazyPicker(selector, defaults, options);
}

/* ============ Rhythmus von Plänen ============ */
var _weekdayNames = new Intl.DateTimeFormat(document.documentElement.lang || undefined, { weekday: 'short' });
function weekdayName(n) {   // 1 = Montag
    return _weekdayNames.format(new Date(2024, 0, n));   // 01.01.2024 war ein Montag
}

/* Rhythmus eines Plans in Worten, in der Sprache des Nutzers (Texte aus extend-schedules.json):
   "wöchentlich", "alle 2 Wochen", "täglich", "alle 3 Tage", "2. Di", "2. Di, jeden 3. Monat"; einmalig: ''.
   s: period_type, frequency, week_of_month, weekday (1 = Montag), month. Gebraucht von der Liste der Pläne
   (describeSchedule, schedule-tools.js) und vom Kalender (Plantermine). */
function scheduleRhythm(s) {
    if (s.period_type === 'week_of_month') {
        const month = +s.month > 1 ? ', ' + tr('extend_label_every_nth_month', s.month) : '';
        return +s.week_of_month && +s.weekday ? `${s.week_of_month}. ${weekdayName(+s.weekday)}${month}` : '';
    }
    if (s.period_type !== 'days') return '';
    const freq = +s.frequency || 0;
    if (freq <= 0) return '';
    return freq === 1 ? tr('extend_label_daily')
        : freq === 7 ? tr('extend_label_weekly')
        : freq % 7 === 0 ? tr('extend_label_every_weeks', freq / 7)
        : tr('extend_label_every_days', freq);
}

/* ============ Parsen ============ */

// "YYYY-MM-DD[ T]HH:MM[:SS]" oder "YYYY-MM-DD" -> [Jahr, Monat, Tag, Stunde, Minute] (oder null)
function _dateParts(datetime){
    if (!datetime) return null;

    const [datePart, timePart] = String(datetime).split(/[ T]+/);
    const [y, m, d] = datePart.split('-').map(Number);
    if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;

    let h = 0, min = 0;
    if (timePart) {
        [h, min] = timePart.split(':').map(Number);
        if (h > 23 || min > 59) return null;
    }
    return [y, m, d, h, min];
}

// "YYYY-MM-DD[ T]HH:MM[:SS]" oder "YYYY-MM-DD" -> lokales Date (oder null)
function parseDateTime(datetime){
    const p = _dateParts(datetime);
    if (!p) return null;
    const dt = new Date(p[0], p[1] - 1, p[2], p[3], p[4], 0);
    return isNaN(dt) ? null : dt;
}

// Datum "YYYY-MM-DD", Uhrzeit "HH:MM" bzw. Zeitstempel ohne Sekunden aus "YYYY-MM-DD[ T]HH:MM[:SS]" (Text, ungeprüft)
function datePart(stamp) { return String(stamp ?? '').slice(0, 10); }
function timePart(stamp) { return String(stamp ?? '').slice(11, 16); }
function stripSeconds(stamp) { return String(stamp ?? '').slice(0, 16); }

// "2025-03-04 18:00:00" oder "2025-03-04T18:00" -> { date, time, doy, iso }
// reine String-Zerlegung ohne Zeitzonen-Umrechnung
function parseStamp(s) {
    const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/.exec(s || '');
    if (!m) return { date: '', time: '', doy: '', iso: s || '' };
    const [, y, mo, d, h, mi] = m;
    const doy = Math.round((Date.UTC(+y, +mo - 1, +d) - Date.UTC(+y, 0, 0)) / 864e5);
    return { date: `${y}-${mo}-${d}`, time: `${h}:${mi}`, doy, iso: `${y}-${mo}-${d}T${h}:${mi}` };
}

/* ============ Auf der Uhr zählen (Raster des Kalenders) ============ */
/* Uhrzeiten als Minuten und Tage als Nummern seit 1970, auf der Uhr gezählt: jeder Tag hat 1440 Minuten, keine
   Zeitzone. Für Positionen und Vergleiche; Dauern (verstrichene Zeit) liefert diffMinutes. */

// "YYYY-MM-DD[ T]HH:MM..." oder Date -> Uhr-Minuten, sonst NaN
function clockMinutes(datetime) {
    if (datetime instanceof Date) return Math.floor(_wallClock(datetime) / 60000);
    const m = /(\d+)-(\d+)-(\d+)[ T](\d+):(\d+)/.exec(datetime || '');
    return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) / 60000 : NaN;
}

// "YYYY-MM-DD..." -> Tagesnummer, sonst NaN
function dayNumber(date) { return clockMinutes(`${datePart(date)} 00:00`) / 1440; }

// Tagesnummer -> Date um 00:00 UTC, zur Ausgabe mit Intl und timeZone 'UTC'
function dayDate(day) { return new Date(day * 864e5); }

// Tagesnummer -> "YYYY-MM-DD"
function dayString(day) { return dayDate(day).toISOString().slice(0, 10); }

// Uhr-Minuten -> "HH:MM" bzw. "YYYY-MM-DD HH:MM:00"
function clockTime(minutes) { return new Date(minutes * 60000).toISOString().slice(11, 16); }
function clockStamp(minutes) { return new Date(minutes * 60000).toISOString().slice(0, 16).replace('T', ' ') + ':00'; }

// Wochentag einer Tagesnummer: Montag = 0 ... Sonntag = 6 (01.01.1970 war ein Donnerstag)
function weekdayIndex(day) { return (day + 3) % 7; }

// Tag im Jahr einer Tagesnummer (1. Januar = 1)
function dayOfYear(day) { return day - Date.UTC(dayDate(day).getUTCFullYear(), 0, 0) / 864e5; }

// [erste, letzte] Tagesnummer des Monats von "YYYY-MM-DD", offset Monate entfernt
function monthDays(date, offset = 0) {
    const [y, m] = String(date).split('-').map(Number);
    return [Date.UTC(y, m - 1 + offset, 1) / 864e5, Date.UTC(y, m + offset, 1) / 864e5 - 1];
}

// "2026-12-31" + 1 Jahr (29.02. -> 28.02.), sonst ''
function addYearToDate(date) {
    const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(date || '');
    if (!m) return '';
    const day = (m[2] === '02' && m[3] === '29') ? '28' : m[3];
    return `${+m[1] + 1}-${m[2]}-${day}`;
}

/* ============ Formatieren ============ */

// kurzes Datum in der Sprache der Oberfläche ("22.12."), mit Jahr nur, wenn es nicht das laufende ist
function formatShortDate(date, locale) {
    return new Intl.DateTimeFormat(locale || document.documentElement.lang || undefined, { day: 'numeric', month: 'numeric',
        ...(date.getFullYear() === appNow().getFullYear() ? {} : { year: 'numeric' }) }).format(date);
}

var pad2 = n => String(n).padStart(2, '0');

// Date -> "YYYY-MM-DD"
function formatDate(date){
    if (!(date instanceof Date) || isNaN(date)) return '';
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

// Date -> "HH:MM"
function formatTime(date){
    if (!(date instanceof Date) || isNaN(date)) return '';
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

// Sekunden -> "3 Stunden" / "5 Minuten" / "12 Sekunden" in der Sprache der Oberfläche (aufgerundet)
function formatDuration(seconds){
    const [value, unit] = seconds > 3600 ? [Math.ceil(seconds / 3600), 'hour']
        : seconds > 60 ? [Math.ceil(seconds / 60), 'minute'] : [seconds, 'second'];
    return new Intl.NumberFormat(document.documentElement.lang || undefined, { style: 'unit', unit, unitDisplay: 'long' }).format(value);
}

// Lokalisierte Anzeige mit Wochentag: DTF.datetime(), DTF.date(), DTF.time()
// Akzeptiert Date-Objekte (Uhrzeit des Senders) und Strings ("YYYY-MM-DD HH:MM:SS" oder ISO).
if (!window.DTF) {
    window.DTF = new (class {
        constructor() {
            // ausgegeben wird immer in UTC: _utc() legt die Uhrzeit des Senders so ab, die Zone des Browsers zählt nie
            const b = { year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', timeZone: 'UTC' };
            const t = { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' };
            const lang = document.documentElement.lang || undefined;    // Sprache der Oberflaeche
            this.f = {
                dt: new Intl.DateTimeFormat(lang, { ...b, ...t }),
                d:  new Intl.DateTimeFormat(lang, b),
                t:  new Intl.DateTimeFormat(lang, t)
            };
        }

        /* Uhrzeit des Senders als UTC (Millisekunden), sonst NaN. Uhrzeiten aus Strings bleiben, wie sie sind (auch
           in einer Lücke der Browser-Zone); Zeitpunkte mit Versatz ("Z", "+01:00") werden in die Zeitzone der
           Anwendung umgerechnet. */
        _utc(v) {
            if (v instanceof Date) return Date.UTC(v.getFullYear(), v.getMonth(), v.getDate(), v.getHours(), v.getMinutes());
            const s = String(v ?? '').trim();
            if (/\dT.*(Z|[+-]\d\d:?\d\d)$/.test(s)) return _wallTime(new Date(s).getTime());
            const m = /^(\d{4})-(\d\d?)-(\d\d?)(?:[ T]+(\d\d?):(\d\d))?/.exec(s);
            return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0)) : NaN;
        }

        _fmt(s, k) {
            const d = this._utc(s);
            if (isNaN(d)) return s;

            // "Di., 04.03.2025, 18:00" -> "Di, 04.03.2025 18:00":
            // Punkt am Wochentag weg, Komma nur nach dem Wochentag, sonst Leerzeichen
            return this.f[k].formatToParts(d)
                .map((p, i, a) => {
                    if (p.type === 'weekday') return p.value.replace(/\.$/, '');
                    if (p.type !== 'literal') return p.value;
                    if (i > 0 && a[i - 1].type === 'weekday') return ', ';
                    return p.value.replace(/,/g, ' ');
                })
                .join('')
                .replace(/\s+/g, ' ')
                .trim();
        }

        datetime(s) { return this._fmt(s, 'dt'); }
        date(s)     { return this._fmt(s, 'd');  }
        time(s)     { return this._fmt(s, 't');  }
    })();
}

// Element lokalisiert formatieren (kind: 'datetime' | 'date' | 'time').
// Der Originalwert (ISO, sortierbar) bleibt in data-text erhalten – tablesorter
// sortiert danach statt nach dem angezeigten Text ("Di, 04.03.2025 ...").
function formatDateElement(el, kind) {
    if (el.dataset.formatted) return;                 // nicht doppelt formatieren
    const raw = el.textContent.trim();
    if (!raw) return;                                 // leer oder <input>
    if (!el.hasAttribute('data-text')) el.setAttribute('data-text', raw);
    el.textContent = DTF[kind](raw);
    el.dataset.formatted = '1';
}

// Elemente mit .fmt-datetime / .fmt-date / .fmt-time lokalisiert formatieren
function formatDates(root = document) {
    root.querySelectorAll('.fmt-datetime').forEach(el => formatDateElement(el, 'datetime'));
    root.querySelectorAll('.fmt-date').forEach(el => formatDateElement(el, 'date'));
    root.querySelectorAll('.fmt-time').forEach(el => formatDateElement(el, 'time'));
}

function getWeekday(date){
    if (!(date instanceof Date) || isNaN(date)) return '?';
    var loc = (typeof getLocalization === 'function') ? getLocalization() : {};
    return new Intl.DateTimeFormat(loc.locale, { weekday: 'short' }).format(date).replace(/\.$/, '') + ',';
}

/* ============ Rechnen ============ */

// Date oder String -> neues Date (Original bleibt unverändert)
function toDate(datetime){
    if (datetime instanceof Date) return isNaN(datetime) ? null : new Date(datetime);
    return parseDateTime(datetime);
}

// verstrichene Zeit, in der Zeitzone der Anwendung (über eine Zeitumstellung hinweg wie auf dem Server)
function addMinutes(datetime, minutes){
    const wall = _wallClock(datetime);
    if (isNaN(wall)) return null;
    return zoneDate(_zoneInstant(wall) + Number(minutes) * 60 * 1000);
}

// kalendertagbasiert (sommerzeitsicher)
function addDays(datetime, days){
    const d = toDate(datetime);
    if (!d) return null;
    d.setDate(d.getDate() + Number(days));
    return d;
}

// verstrichene Minuten von from bis till (Date oder String; negativ, wenn till früher ist), null bei ungueltigen Werten
function diffMinutes(from, till){
    const a = _wallClock(from), b = _wallClock(till);
    if (isNaN(a) || isNaN(b)) return null;
    return Math.round((_zoneInstant(b) - _zoneInstant(a)) / 60000);
}

// Kalendertage von from bis till (nur das Datum zählt, sommerzeitsicher), null bei ungültigen Werten
function diffDays(from, till){
    const a = toDate(from), b = toDate(till);
    if (!a || !b) return null;
    const day = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.round((day(b) - day(a)) / 864e5);
}
