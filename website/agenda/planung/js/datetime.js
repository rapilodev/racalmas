if (window.namespace_datetime_js) throw "stop"; window.namespace_datetime_js = true;
"use strict";

/* Zentrale Datums-/Zeitfunktionen für die Planung.
   Wird über templates/header-head.html auf allen Seiten geladen. */

/* ============ Picker ============ */

function getPickerLocale() {
    const userLang = (document.documentElement.lang || navigator.language).split('-')[0] || "default";
    return (window.flatpickr && flatpickr.l10ns && flatpickr.l10ns[userLang])
        ? flatpickr.l10ns[userLang]
        : "default";
}

function applyPickerOptions(defaults, options) {
    if (!options) return defaults;
    if (options["onSelect"]) defaults["onChange"] = options["onSelect"];
    if (options["onChange"]) defaults["onChange"] = options["onChange"];
    if (options["wrap"])     defaults["wrap"]     = options["wrap"];
    if (options["config"])   Object.assign(defaults, options["config"]);   // z.B. altInput:false, positionElement, clickOpens
    return defaults;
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
    const elem = $(selector).flatpickr(defaults);
    if (options && options.date) elem.setDate(options.date);
    return elem;
}

function showDatePicker(selector, options){
    const defaults = applyPickerOptions({
        locale: getPickerLocale(),
        dateFormat: "Y-m-d",
        altInput: true,
        altFormat: "D, d.m.Y"
    }, options);
    return $(selector).flatpickr(defaults);
}

// nur Uhrzeit (HH:MM), gleiche Bedienung wie die Datumsfelder
function showTimePicker(selector, options){
    const defaults = applyPickerOptions({
        locale: getPickerLocale(),
        enableTime: true,
        noCalendar: true,
        time_24hr: true,
        dateFormat: "H:i",
        allowInput: true
    }, options);
    return $(selector).flatpickr(defaults);
}

/* ============ Parsen ============ */

// "YYYY-MM-DD[ T]HH:MM[:SS]" oder "YYYY-MM-DD" -> lokales Date (oder null)
function parseDateTime(datetime){
    if (!datetime) return null;

    const [datePart, timePart] = String(datetime).split(/[ T]+/);
    const [y, m, d] = datePart.split('-').map(Number);
    if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;

    let h = 0, min = 0;
    if (timePart) {
        [h, min] = timePart.split(':').map(Number);
        if (h > 23 || min > 59) return null;
    }

    const dt = new Date(y, m - 1, d, h, min, 0);
    return isNaN(dt) ? null : dt;
}

// "2025-03-04 18:00:00" oder "2025-03-04T18:00" -> { date, time, doy, iso }
// reine String-Zerlegung ohne Zeitzonen-Umrechnung
function parseStamp(s) {
    const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/.exec(s || '');
    if (!m) return { date: '', time: '', doy: '', iso: s || '' };
    const [, y, mo, d, h, mi] = m;
    const doy = Math.round((Date.UTC(+y, +mo - 1, +d) - Date.UTC(+y, 0, 0)) / 864e5);
    return { date: `${y}-${mo}-${d}`, time: `${h}:${mi}`, doy, iso: `${y}-${mo}-${d}T${h}:${mi}` };
}

/* ============ Formatieren ============ */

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

// Sekunden -> "3 hours" / "5 minutes" / "12 seconds" (aufgerundet)
function formatDuration(seconds){
    if (seconds > 3600) return Math.ceil(seconds / 3600) + " hours";
    if (seconds > 60)   return Math.ceil(seconds / 60)   + " minutes";
    return seconds + " seconds";
}

// Lokalisierte Anzeige mit Wochentag: DTF.datetime(), DTF.date(), DTF.time()
// Akzeptiert Date-Objekte und Strings ("YYYY-MM-DD HH:MM:SS" oder ISO).
if (!window.DTF) {
    window.DTF = new (class {
        constructor() {
            const b = { year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' };
            const t = { hour: '2-digit', minute: '2-digit', hour12: false };
            const lang = document.documentElement.lang || undefined;    // Sprache der Oberflaeche
            this.f = {
                dt: new Intl.DateTimeFormat(lang, { ...b, ...t }),
                d:  new Intl.DateTimeFormat(lang, b),
                t:  new Intl.DateTimeFormat(lang, t)
            };
        }

        _fmt(s, k) {
            // "YYYY-MM-DD HH:MM" ist kein Standardformat (Safari liefert Invalid Date) -> "T" einsetzen
            const v = (typeof s === 'string') ? s.trim().replace(/^(\d{4}-\d\d-\d\d) (?=\d)/, '$1T') : s;
            const d = new Date(v);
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

function addMinutes(datetime, minutes){
    const d = toDate(datetime);
    if (!d) return null;
    return new Date(d.getTime() + Number(minutes) * 60 * 1000);
}

function addHours(datetime, hours){
    return addMinutes(datetime, Number(hours) * 60);
}

// kalendertagbasiert (sommerzeitsicher)
function addDays(datetime, days){
    const d = toDate(datetime);
    if (!d) return null;
    d.setDate(d.getDate() + Number(days));
    return d;
}

// Minuten von from bis till (Date oder String), null bei ungueltigen Werten
function diffMinutes(from, till){
    const a = toDate(from), b = toDate(till);
    if (!a || !b) return null;
    return Math.round((b - a) / 60000);
}

// Kalendertage von from bis till (nur das Datum zählt, sommerzeitsicher), null bei ungültigen Werten
function diffDays(from, till){
    const a = toDate(from), b = toDate(till);
    if (!a || !b) return null;
    const day = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.round((day(b) - day(a)) / 864e5);
}
