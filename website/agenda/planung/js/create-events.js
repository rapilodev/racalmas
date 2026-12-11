if (window.namespace_create_events_js) throw "stop"; window.namespace_create_events_js = true;
"use strict";

// Geplante Sendungen anlegen: offene Termine aus den Sendeplänen laden, auswählen, anlegen
const CE = { events: [], from: '', till: '', unchecked: new Set() };
const CE_KEY = 'calcms.create-events';

function ceState() { try { return JSON.parse(localStorage.getItem(CE_KEY)) || {}; } catch (e) { return {}; } }
function ceSave(patch) { try { localStorage.setItem(CE_KEY, JSON.stringify({ ...ceState(), ...patch })); } catch (e) {} }

const ceName = e => e.has_single_events ? tr('label_single_event') : e.series_name;

async function loadDates() {
    const doc = await getJson('create-events.cgi', {
        action: 'get_events',
        project_id: getProjectId(),
        studio_id: getStudioId(),
        duration: document.getElementById('duration').value,
    });
    if (!doc) return;
    CE.events = doc.events || [];
    CE.from = doc.from; CE.till = doc.till;
    renderSeriesFilter();
    render();
}

function renderSeriesFilter() {
    const select = document.getElementById('series_filter');
    const current = select.value || select.dataset.initial || '';
    const counts = new Map();
    CE.events.forEach(e => {
        const c = counts.get(e.series_id) || { name: ceName(e), title: e.title, n: 0 };
        c.n++; counts.set(e.series_id, c);
    });
    const options = [...counts.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name, undefined, { sensitivity: 'base' }));
    select.innerHTML = `<option value="">${escapeHtml(tr('label_all_series'))} (${CE.events.length})</option>`
        + options.map(([id, c]) => `<option value="${escapeHtml(id)}">${escapeHtml(c.name)}${c.title ? ' - ' + escapeHtml(c.title) : ''} (${c.n})</option>`).join('');
    select.value = counts.has(String(current)) || counts.has(Number(current)) ? String(current) : '';
    delete select.dataset.initial;
}

function visibleEvents() {
    const series = document.getElementById('series_filter').value;
    return CE.events.filter(e => !series || String(e.series_id) === series);
}

function render() {
    const tbody = document.querySelector('#events tbody');
    const events = visibleEvents();
    let lastDay = '';
    tbody.innerHTML = events.map(e => {
        const day = e.start.slice(0, 10);
        const dayStart = day !== lastDay; lastDay = day;
        return `<tr data-key="${escapeHtml(e.key)}" class="${dayStart ? 'day-start' : ''}">
            <td class="check"><input type="checkbox"${CE.unchecked.has(e.key) ? '' : ' checked'}></td>
            <td class="date">${dayStart ? escapeHtml(DTF.date(e.start)) : ''}</td>
            <td class="time">${escapeHtml(DTF.time(e.start))}–${escapeHtml(DTF.time(e.end))}</td>
            <td class="series">${escapeHtml(ceName(e))}${e.title ? ` <span class="title">${escapeHtml(e.title)}</span>` : ''}</td>
        </tr>`;
    }).join('');
    document.getElementById('events').hidden = !events.length;
    document.getElementById('empty').hidden = !!events.length;
    document.getElementById('check_all').checked = events.every(e => !CE.unchecked.has(e.key));
    document.getElementById('stats').textContent =
        tr('label_stats', events.length, DTF.date(CE.from), DTF.date(CE.till));
    updateButton();
}

function selectedKeys() {
    return [...document.querySelectorAll('#events tbody tr')]
        .filter(tr => tr.querySelector('input').checked)
        .map(tr => tr.dataset.key);
}

function updateButton() {
    const n = selectedKeys().length;
    const button = document.getElementById('create_events');
    button.disabled = !n;
    button.querySelector('.label').textContent = tr('button_create_n', n);
    document.querySelectorAll('#events tbody tr').forEach(row => {
        const checked = row.querySelector('input').checked;
        row.classList.toggle('unchecked', !checked);
        if (checked) CE.unchecked.delete(row.dataset.key); else CE.unchecked.add(row.dataset.key);
    });
}

async function createEvents() {
    const keys = selectedKeys();
    if (!keys.length) return;
    commitAction(tr('ask_create', keys.length), async () => {
        closeDialog();
        const button = document.getElementById('create_events');
        button.disabled = true;
        const json = await postJson('create-events.cgi', {
            action: 'create_events',
            project_id: getProjectId(),
            studio_id: getStudioId(),
            duration: document.getElementById('duration').value,
            dates: keys.join(','),
        });
        if (!json) { updateButton(); return; }
        showFailed(json.failed || []);
        if (json.failed?.length) showWarn(tr('label_created_failed', json.created, json.failed.length));
        else showInfo(tr('label_created', json.created));
        await loadDates();
    });
}

function showFailed(failed) {
    const box = document.getElementById('failed');
    box.hidden = !failed.length;
    box.querySelector('tbody').innerHTML = failed.map(f => `<tr>
        <td class="date">${escapeHtml(DTF.datetime(f.start))}</td>
        <td>${escapeHtml(f.series_name || tr('label_single_event'))}</td>
        <td class="error">${escapeHtml(f.error)}</td></tr>`).join('');
}

// init function
window.calcms ??= {};
window.calcms.init_create_events = async function($el) {
    const el = $el?.jquery ? $el.get(0) : $el;
    await loadLocalization();

    const duration = document.getElementById('duration');
    const wanted = el.dataset.duration && el.dataset.duration !== '28' ? el.dataset.duration : (ceState().duration || el.dataset.duration);
    if ([...duration.options].some(o => o.value === String(wanted))) duration.value = String(wanted);
    duration.addEventListener('change', () => { ceSave({ duration: duration.value }); loadDates(); });

    const filter = document.getElementById('series_filter');
    if (el.dataset.seriesId) filter.dataset.initial = el.dataset.seriesId;
    filter.addEventListener('change', render);

    document.getElementById('check_all').addEventListener('change', e => {
        document.querySelectorAll('#events tbody input').forEach(i => i.checked = e.target.checked);
        updateButton();
    });
    document.querySelector('#events tbody').addEventListener('click', e => {
        const row = e.target.closest('tr');
        if (!row) return;
        if (e.target.tagName !== 'INPUT') { const i = row.querySelector('input'); i.checked = !i.checked; }
        updateButton();
    });
    document.getElementById('create_events').addEventListener('click', createEvents);

    await loadDates();
};
