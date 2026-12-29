if (window.Nav) throw "stop";
"use strict";
window.Nav = (function () {
  // controller (file name) -> data-nav key of the menu entry
  const MAP = {
    'my-overview':'my-overview',
    'calendar':'calendar','calendar-content':'calendar',
    'series':'series','series-schedule':'series','series-members':'series',
    'list-events':'series','broadcast':'series','event-history':'series',
    'audio-recordings':'series','assign-series':'series',
    'comment':'comment','create-events':'series','notify-events':'notify',
    'studio-timeslots':'timeslots','work-time':'worktime',
    'projects':'projects','studios':'studios','users':'users','roles':'roles',
    'user-stats':'users','help-texts':'help-texts','user-settings':'settings','help':'help'
  };
  const KEY = 'calcms.nav.';
  const WIDTH = { def: 256, min: 180, max: 480, snap: 120 };
  const MIN_CONTENT = 700;   // px the page content needs
  const ACTIONS = { def: 250, min: 180 };             // px of the right action column (--actions-width); nach oben frei
  const CONTENT_MIN = 360;                            // px; schmaler zieht der Griff den Inhalt nicht (default.css min-width)
  const EDITOR_COLUMN_MAX = 480;                      // px; so breit wird die Spalte, wenn der Editor schmaler gezogen wird
  const root = document.documentElement;
  const mobile = window.matchMedia('(max-width: 960px)');
  const store = {
    get(k, d = null) { return prefStore('')(KEY + k) ?? d; },      // prefStore: forms.js
    set(k, v)        { prefStore('')(KEY + k, v); },
  };
  const bars = new Set();    // all page sidebars
  let nav, main, sub, actions, actionsBar, toggle, raf = 0;

  const storedWidth = parseInt(store.get('width'), 10);
  if (storedWidth >= WIDTH.min && storedWidth <= WIDTH.max) root.style.setProperty('--nav-width', storedWidth + 'px');
  if (store.get('collapsed') === '1') root.classList.add('nav-collapsed');
  const actionsWidth = () => parseInt(getComputedStyle(root).getPropertyValue('--actions-width'), 10) || ACTIONS.def;
  // ohne eigene Breite gilt die normale aus event.css bzw. series.css
  function applyEditorWidth(w) {
    root.classList.toggle('editor-sized', w >= CONTENT_MIN);
    if (w >= CONTENT_MIN) root.style.setProperty('--editor-width', w + 'px');
    else root.style.removeProperty('--editor-width');
  }
  applyEditorWidth(parseInt(store.get('editor_width'), 10));
  const isEditorPage = () => !!main.querySelector('.event-editor, #series-template, #record-edit');
  // Spaltenbreite getrennt gemerkt: Ziehen im Editor verstellt die anderen Seiten nicht und umgekehrt
  const actionsKey = () => isEditorPage() ? 'editor_actions_width' : 'actions_width';

  const isCollapsed = () => root.classList.contains('nav-collapsed') && !mobile.matches;
  const isNavBar = el => el.classList.contains('nav');     // .sidebar.nav = navigation, everything else = actions

  // Hauptmenüpunkt der Seite. Eine Seite gehört immer zum selben Punkt, egal woher man kommt (eine Sendung zu
  // "Sendereihen"); den Rückweg nennt der Knopf "Zurück".
  function section() {
    const key = MAP[getController()];
    return key ? document.querySelector(`#nav-main a[data-nav="${key}"], #nav-account a[data-nav="${key}"]`) : null;
  }

  // Untermenue: Link auf die aktuelle Seite markieren, falls das Template es nicht schon tut.
  // Gleich = gleiche Datei und gleiche Werte fuer action, series_id, event_id.
  function markCurrent(bar) {
    if (bar.querySelector('a[aria-current="page"]')) return;
    const here = new URL(location.href);
    const file = u => u.pathname.split('/').pop();
    const same = u => file(u) === file(here)
      && ['action', 'series_id', 'event_id'].every(k => (u.searchParams.get(k) ?? '') === (here.searchParams.get(k) ?? ''));
    for (const a of bar.querySelectorAll('a.button[href]')) {
      let u; try { u = new URL(a.getAttribute('href'), here); } catch (e) { continue; }
      if (same(u)) { a.setAttribute('aria-current', 'page'); break; }
    }
  }

  const wantOpen = d => !!d.querySelector('a.active') || store.get('group.' + d.dataset.group) === '1';

  // ---- width / collapse -------------------------------------------------
  function setWidth(w, persist) {
    w = Math.round(Math.min(WIDTH.max, Math.max(WIDTH.min, w)));
    root.style.setProperty('--nav-width', w + 'px');
    if (persist) store.set('width', w);
  }

  function setCollapsed(c, persist = true) {
    root.classList.toggle('nav-collapsed', c);
    if (persist) store.set('collapsed', c ? '1' : '0');
    nav.querySelectorAll('details.nav-group').forEach(d => { d.open = c || wantOpen(d); });
    place();
  }

  // Griff als Trennlinie: Screenreader brauchen die aktuelle Breite
  function describeResizer(bar, box) {
    const update = () => {
      bar.setAttribute('aria-valuenow', Math.round(box.offsetWidth));
      bar.setAttribute('aria-valuemin', 0);
      bar.setAttribute('aria-valuemax', window.innerWidth);
    };
    new ResizeObserver(update).observe(box);
    update();
  }

  function initResizer() {
    const bar = document.getElementById('nav-resizer');
    if (!bar) return;
    describeResizer(bar, nav);
    bar.addEventListener('pointerdown', e => {
      if (mobile.matches) return;
      e.preventDefault();
      bar.setPointerCapture(e.pointerId);
      root.classList.add('nav-dragging');
      const left = nav.getBoundingClientRect().left;
      const move = ev => {
        const w = ev.clientX - left;
        if (w < WIDTH.snap) { if (!isCollapsed()) setCollapsed(true, false); }
        else { if (isCollapsed()) setCollapsed(false, false); setWidth(w, false); }
      };
      const up = () => {
        bar.removeEventListener('pointermove', move);
        bar.removeEventListener('pointerup', up);
        bar.removeEventListener('pointercancel', up);
        root.classList.remove('nav-dragging');
        store.set('collapsed', isCollapsed() ? '1' : '0');
        if (!isCollapsed()) store.set('width', nav.offsetWidth);
      };
      bar.addEventListener('pointermove', move);
      bar.addEventListener('pointerup', up);
      bar.addEventListener('pointercancel', up);
    });
    bar.addEventListener('dblclick', () => { setCollapsed(false); setWidth(WIDTH.def, true); });
    bar.addEventListener('keydown', e => {
      const d = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
      if (!d) return;
      e.preventDefault();
      if (isCollapsed()) { if (d > 0) setCollapsed(false); return; }
      setWidth(nav.offsetWidth + d, true);
    });
  }

  // ---- right action column: same handle as the menu (drag, double click = default, arrow keys) ----
  function setActionsWidth(w, persist) {
    w = Math.round(Math.max(ACTIONS.min, w));
    root.style.setProperty('--actions-width', w + 'px');
    if (persist) store.set(actionsKey(), w);
    queuePlace();                                   // less room for the content: maybe move actions into the menu
  }

  // Editorseiten: Der Griff folgt der Maus und stellt die Breite des Editors ein, von schmal bis zum Fensterrand.
  // Die Spalte nimmt bis EDITOR_COLUMN_MAX auf, was der Editor abgibt, und umgekehrt; was übrig ist, bleibt rechts frei.
  function editorDrag() {
    const left = main.getBoundingClientRect().left;
    const start = main.offsetWidth, column = actions.offsetWidth;
    const max = window.innerWidth - left - actionsBar.offsetWidth - ACTIONS.min;
    const columnMax = Math.max(column, EDITOR_COLUMN_MAX);
    return d => {
      const w = Math.round(Math.max(CONTENT_MIN, Math.min(max, start + d)));
      applyEditorWidth(w);
      setActionsWidth(Math.min(columnMax, column - (w - start)), false);
    };
  }

  function saveEditorWidth() {
    store.set('editor_width', main.offsetWidth);
    store.set(actionsKey(), actionsWidth());
  }

  function initActionsResizer() {
    const bar = actionsBar;
    bar.addEventListener('pointerdown', e => {
      if (mobile.matches) return;
      e.preventDefault();
      bar.setPointerCapture(e.pointerId);
      root.classList.add('nav-dragging');
      const x = e.clientX, right = actions.getBoundingClientRect().right;
      const drag = isEditorPage() ? editorDrag() : null;
      const max = right - main.getBoundingClientRect().left - bar.offsetWidth - CONTENT_MIN;
      let moved = false;
      const move = ev => {
        if (ev.clientX !== x) moved = true;
        if (!moved) return;                           // ein Klick allein legt keine Breite fest
        if (drag) drag(ev.clientX - x);
        else setActionsWidth(Math.min(max, right - ev.clientX), false);
      };
      const up = () => {
        bar.removeEventListener('pointermove', move);
        bar.removeEventListener('pointerup', up);
        bar.removeEventListener('pointercancel', up);
        root.classList.remove('nav-dragging');
        if (!moved) return;
        if (drag) saveEditorWidth();
        else store.set(actionsKey(), actionsWidth());
      };
      bar.addEventListener('pointermove', move);
      bar.addEventListener('pointerup', up);
      bar.addEventListener('pointercancel', up);
    });
    bar.addEventListener('dblclick', () => {
      if (isEditorPage()) { applyEditorWidth(); store.set('editor_width', ''); }
      setActionsWidth(ACTIONS.def, true);
    });
    bar.addEventListener('keydown', e => {
      const d = { ArrowLeft: 16, ArrowRight: -16 }[e.key];      // left = wider (handle is on the left side)
      if (!d) return;
      e.preventDefault();
      if (isEditorPage()) { editorDrag()(-d); saveEditorWidth(); }   // Editor: rechts = breiter, wie der Griff wandert
      else setActionsWidth(Math.min(actions.offsetWidth + main.offsetWidth - CONTENT_MIN, actions.offsetWidth + d), true);
    });
  }

  // ---- page sidebars ----------------------------------------------------
  // keep `list` in `host` in exactly this order (moves only when needed; handlers survive)
  function put(host, list, section) {
    list.forEach((el, i) => {
      el.classList.toggle('nav-section', section);
      if (host.children[i] !== el) host.insertBefore(el, host.children[i] || null);
    });
  }

  function place() {
    if (!nav) return;
    for (const el of [...bars]) if (!el.isConnected) bars.delete(el);
    const all  = [...bars];
    const navs = all.filter(isNavBar);
    const acts = all.filter(e => !isNavBar(e));

    const room = !mobile.matches
      && (isCollapsed() || window.innerWidth - nav.offsetWidth >= MIN_CONTENT + Math.min(actionsWidth(), ACTIONS.def));
    const menuVisible = !isCollapsed();                  // icon-only menu cannot show sections

    const right = room ? (menuVisible ? acts : [...navs, ...acts]) : [];
    const menu  = all.filter(e => !right.includes(e));
    menu.sort((a, b) => isNavBar(b) - isNavBar(a));      // navigation first

    put(sub, menu, true);
    put(actions, right, false);
    if (actionsBar) actionsBar.hidden = getComputedStyle(actions).display === 'none';   // handle only with the column
  }

  const queuePlace = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(place); };

  function adopt(el) {
    if (!(el instanceof HTMLElement) || !el.classList.contains('sidebar') || bars.has(el)) return;
    if (el.dataset.nav === 'keep') return;                          // opt-out
    if (el.closest('#image-manager')) return;                       // image manager has its own layout
    if (el.parentElement?.closest('.sidebar')) return;              // nested: parent moves along
    el.classList.remove('left', 'right', 'glas', 'active');
    if (isNavBar(el)) markCurrent(el);
    bars.add(el);
    queuePlace();
  }
  const scan = node => {
    if (!(node instanceof Element)) return;
    if (node.matches('.sidebar')) adopt(node);
    node.querySelectorAll('.sidebar').forEach(adopt);
  };

  // ---- mobile off-canvas ------------------------------------------------
  function setOpen(open) {
    nav.classList.toggle('open', open);
    document.body.classList.toggle('nav-open', open);
    toggle?.setAttribute('aria-expanded', String(open));
  }

  function init() {
    nav  = document.getElementById('calcms_nav');
    main = document.querySelector('body > #content');
    sub  = document.getElementById('nav-sub');
    toggle = document.getElementById('bars');
    if (!nav || !main || !sub) return;

    const storedActions = parseInt(store.get(actionsKey()), 10);
    if (storedActions >= ACTIONS.min) root.style.setProperty('--actions-width', storedActions + 'px');

    actions = document.createElement('aside');
    actions.id = 'page-actions';
    actionsBar = Object.assign(document.createElement('div'), { id: 'actions-resizer', tabIndex: 0, hidden: true });
    actionsBar.setAttribute('role', 'separator');
    actionsBar.setAttribute('aria-orientation', 'vertical');
    const texts = document.getElementById('nav-resizer')?.dataset ?? {};
    actionsBar.setAttribute('aria-label', texts.actionsResizeLabel ?? '');
    actions.setAttribute('aria-label', texts.actionsLabel ?? '');
    describeResizer(actionsBar, actions);
    main.after(actionsBar, actions);
    initActionsResizer();

    const link = section();
    if (link) {
      link.classList.add('active');
      link.setAttribute('aria-current', 'page');
      link.after(sub);
    }

    nav.querySelectorAll('details.nav-group').forEach(d => {
      d.querySelector(':scope > summary')?.addEventListener('click', () => setTimeout(() => {
        if (!isCollapsed()) store.set('group.' + d.dataset.group, d.open ? '1' : '0');
      }));
    });

    const ctx = document.getElementById('nav-context');
    ctx?.querySelector('summary').addEventListener('click', e => {
      if (!isCollapsed()) return;
      e.preventDefault();
      setCollapsed(false);
      ctx.open = true;
    });

    // #nav-collapse ist der einheitliche Knopf "Zurück" (history.js); zusammenklappen nur noch über den Griff
    document.getElementById('nav-collapse')?.addEventListener('click', () => goBack());
    initResizer();

    // sidebars: existing ones (also nested) and everything inserted later
    main.querySelectorAll('.sidebar').forEach(adopt);
    new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(scan)))
      .observe(main, { childList: true, subtree: true });

    setCollapsed(isCollapsed(), false);     // group state + first placement (synchronous)

    toggle?.addEventListener('click', () => setOpen(!nav.classList.contains('open')));
    document.addEventListener('click', e => {
      if (nav.classList.contains('open') && !nav.contains(e.target) && !toggle?.contains(e.target)) setOpen(false);
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') setOpen(false); });
    nav.addEventListener('click', e => {
      if (mobile.matches && e.target.closest('#nav-sub button, #nav-sub a')) setOpen(false);
    });
    mobile.addEventListener('change', () => { setOpen(false); place(); });

    window.addEventListener('resize', queuePlace);
    new ResizeObserver(queuePlace).observe(nav);
  }
  return { init, section };
})();
