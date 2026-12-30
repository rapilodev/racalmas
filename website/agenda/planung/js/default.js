if (window.namespace_default_js) throw "stop"; window.namespace_default_js = true;
"use strict";

/* ==========================================================================
   Custom Elements
   Farben, Abstände und Radien kommen aus css/default.css (--c-*, --space-*, --radius-*).
   CSS-Variablen wirken auch im Shadow DOM, daher keine festen Farben in den Elementen.
   ========================================================================== */

/* Texte der eigenen Elemente (search-input, search-select) in der Sprache der Oberfläche (html lang) */
var UI_TEXTS = {
    de: { copy: 'Kopieren', loading: 'Lädt …', unsaved: 'nicht gespeichert', assigned: 'Zugeordnet.', copied: 'Kopiert!', clear: 'Eingabe löschen', search: 'Suche', start_search: 'Suche starten', filter: 'Suchen…', filter_label: 'Einträge filtern', select: 'Auswählen…', no_match: 'Keine Treffer',
        field_required: '{0}: bitte ausfüllen.', field_required_plain: 'Bitte dieses Feld ausfüllen.', field_email: 'Bitte eine gültige E-Mail-Adresse eingeben.',
        field_too_short: 'Mindestens {0} Zeichen.', field_too_long: 'Höchstens {0} Zeichen.', field_range: 'Erlaubt: {0} bis {1}.', field_invalid: 'Bitte die Eingabe prüfen.', field_full: 'Feld ist voll: höchstens {0} Zeichen.' },
    en: { copy: 'Copy', loading: 'Loading…', unsaved: 'not saved', assigned: 'Assigned.', copied: 'Copied!', clear: 'Clear', search: 'Search', start_search: 'Search', filter: 'Search…', filter_label: 'Filter entries', select: 'Select…', no_match: 'No matches',
        field_required: '{0}: please fill in.', field_required_plain: 'Please fill in this field.', field_email: 'Please enter a valid email address.',
        field_too_short: 'At least {0} characters.', field_too_long: 'At most {0} characters.', field_range: 'Allowed: {0} to {1}.', field_invalid: 'Please check the input.', field_full: 'Field is full: at most {0} characters.' },
    es: { copy: 'Copiar', loading: 'Cargando…', unsaved: 'sin guardar', assigned: 'Asignado.', copied: '¡Copiado!', clear: 'Borrar', search: 'Búsqueda', start_search: 'Iniciar búsqueda', filter: 'Buscar…', filter_label: 'Filtrar entradas', select: 'Elegir…', no_match: 'Sin resultados',
        field_required: '{0}: rellena este campo.', field_required_plain: 'Rellena este campo.', field_email: 'Introduce una dirección de correo válida.',
        field_too_short: 'Al menos {0} caracteres.', field_too_long: 'Como máximo {0} caracteres.', field_range: 'Permitido: de {0} a {1}.', field_invalid: 'Revisa la entrada.', field_full: 'El campo está lleno: como máximo {0} caracteres.' },
    fr: { copy: 'Copier', loading: 'Chargement…', unsaved: 'non enregistré', assigned: 'Attribué.', copied: 'Copié !', clear: 'Effacer', search: 'Recherche', start_search: 'Lancer la recherche', filter: 'Rechercher…', filter_label: 'Filtrer les entrées', select: 'Choisir…', no_match: 'Aucun résultat',
        field_required: '{0} : merci de remplir ce champ.', field_required_plain: 'Merci de remplir ce champ.', field_email: 'Saisis une adresse e-mail valide.',
        field_too_short: 'Au moins {0} caractères.', field_too_long: 'Au plus {0} caractères.', field_range: 'Autorisé : de {0} à {1}.', field_invalid: 'Vérifie la saisie.', field_full: 'Champ plein : au plus {0} caractères.' },
};
function uiText(key, ...args) {
    const lang = (document.documentElement.lang || 'de').slice(0, 2);
    const text = (UI_TEXTS[lang] ?? UI_TEXTS.en)[key];
    return args.length ? String(text).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? '') : text;
}

/* <tool-tip text="…"><button …></button></tool-tip>
   Kurzer Hinweis am ersten Kindelement; bei Maus und Tastaturfokus, Esc schließt.
   Hat das Element keinen sichtbaren Text, wird der Hinweis sein Name (aria-labelledby). */
if (!customElements.get('tool-tip')) {
  class ToolTip extends HTMLElement {
    #tip = null;
    connectedCallback() {
      const trigger = this.firstElementChild;
      const text = this.getAttribute('text');
      if (!trigger || !text || this.#tip) return;

      this.#tip = document.createElement('div');
      this.#tip.id = `tip-${Math.random().toString(36).slice(2, 10)}`;
      this.#tip.className = 'tooltip-bubble';
      this.#tip.setAttribute('role', 'tooltip');
      this.#tip.textContent = text;
      this.#tip.hidden = true;
      document.body.appendChild(this.#tip);

      const named = trigger.textContent.trim() || trigger.hasAttribute('aria-label');
      trigger.setAttribute(named ? 'aria-describedby' : 'aria-labelledby', this.#tip.id);

      const show = () => this.#show(trigger);
      const hide = () => this.#hide();
      this.addEventListener('mouseenter', show);
      this.addEventListener('mouseleave', hide);
      this.addEventListener('focusin', show);
      this.addEventListener('focusout', hide);
      this.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
    }
    #show(trigger) {
      const tip = this.#tip;
      if (!tip) return;
      tip.hidden = false;
      const r = trigger.getBoundingClientRect(), t = tip.getBoundingClientRect(), gap = 8;
      const top = r.top - t.height - gap < 0 ? r.bottom + gap : r.top - t.height - gap;
      const left = Math.max(gap, Math.min(window.innerWidth - t.width - gap, r.left + r.width / 2 - t.width / 2));
      Object.assign(tip.style, { top: `${top}px`, left: `${left}px` });
      requestAnimationFrame(() => tip.classList.add('visible'));
    }
    #hide() {
      if (!this.#tip) return;
      this.#tip.classList.remove('visible');
      this.#tip.hidden = true;
    }
    disconnectedCallback() { this.#tip?.remove(); this.#tip = null; }
  }
  customElements.define('tool-tip', ToolTip);
}

/* <search-input placeholder="…" label="…" value="…">
   Callbacks: onSearch(q), onInput(q), onClear() — Events: "search", "input", "clear" */
if (!customElements.get('search-input')) {
    class SearchInput extends HTMLElement {
      static observedAttributes = ['placeholder', 'value', 'label'];
      #i; #clr; #btn; #onSearch = null;
      onInput = null; onClear = null;

      get onSearch() { return this.#onSearch }
      set onSearch(fn) { this.#onSearch = typeof fn === 'function' ? fn : null; this.#syncBtn() }

      constructor() {
        super();
        this.attachShadow({ mode: 'open' }).innerHTML = `<style>
      :host{display:inline-block;width:100%;font:inherit}
      .w{display:flex;align-items:center;height:var(--control-h);overflow:hidden;background:var(--c-surface);
         border:1px solid var(--c-border);border-radius:var(--radius-sm);transition:border-color var(--transition-fast),box-shadow var(--transition-fast)}
      .w:focus-within{border-color:var(--c-focus);box-shadow:0 0 0 2px var(--c-accent-soft)}
      .ic{display:flex;align-items:center;flex-shrink:0;padding:0 var(--space-sm);color:var(--c-text-muted);pointer-events:none}
      .ic svg{width:15px;height:15px}
      input{flex:1;min-width:0;padding:0 2px;color:var(--c-text);font:inherit;font-size:var(--fs-sm);background:transparent;border:none;outline:none}
      input::placeholder{color:var(--c-text-muted)}
      input::-webkit-search-cancel-button{display:none}
      button{display:flex;align-items:center;justify-content:center;flex-shrink:0;padding:0;color:var(--c-text-muted);background:transparent;border:none;cursor:pointer}
      button:focus-visible{outline:2px solid var(--c-focus);outline-offset:-2px}
      .clr{width:24px;height:24px;margin-right:2px;border-radius:50%;opacity:0;pointer-events:none;transition:opacity var(--transition-fast),background var(--transition-fast)}
      .clr.on{opacity:1;pointer-events:auto}
      .clr:hover{color:var(--c-text);background:var(--c-hover)}
      .clr svg,.btn svg{width:14px;height:14px;stroke-width:2.5}
      .btn{width:var(--control-h);height:100%;color:var(--c-accent);background:var(--c-accent-soft);border-left:1px solid var(--c-border)}
      .btn:hover{color:var(--c-accent-text);background:var(--c-accent)}
      .btn.hidden{display:none}
    </style>
    <div class="w" part="wrapper">
      <span class="ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></span>
      <input part="input" type="search" autocomplete="off" spellcheck="false"/>
      <button class="clr" part="clear" type="button"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
      <button class="btn hidden" part="button" type="button"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg></button>
    </div>`;
      }

      connectedCallback() {
        this.#i   = this.shadowRoot.querySelector('input');
        this.#clr = this.shadowRoot.querySelector('.clr');
        this.#btn = this.shadowRoot.querySelector('.btn');
        this.#clr.setAttribute('aria-label', uiText('clear'));
        this.#btn.setAttribute('aria-label', uiText('start_search'));
        this.#i.placeholder = this.getAttribute('placeholder') ?? uiText('search');
        this.#i.value       = this.getAttribute('value') ?? '';
        this.#i.setAttribute('aria-label', this.getAttribute('label') || this.getAttribute('placeholder') || uiText('search'));
        this.#i.addEventListener('input',   () => { this.#syncClr(); this.#emit('input') });
        this.#i.addEventListener('keydown', e => {
          if (e.key === 'Enter') this.#emit('search');
          if (e.key === 'Escape' && this.#i.value) { e.stopPropagation(); this.#clr.click(); }
        });
        this.#btn.addEventListener('click', () => this.#emit('search'));
        this.#clr.addEventListener('click', () => {
          this.#i.value = ''; this.#syncClr(); this.#i.focus();
          this.dispatchEvent(new CustomEvent('clear', { bubbles: true, composed: true }));
          this.onClear?.(); this.#emit('input');
        });
        this.#syncClr(); this.#syncBtn();
      }

      attributeChangedCallback(n, _, v) {
        if (!this.#i) return;
        if (n === 'placeholder') this.#i.placeholder = v ?? '';
        if (n === 'value')     { this.#i.value = v ?? ''; this.#syncClr() }
        if (n === 'label')       this.#i.setAttribute('aria-label', v ?? '');
      }

      focus(options) { this.#i?.focus(options) }
      get value()  { return this.#i?.value ?? '' }
      set value(v) { if (this.#i) { this.#i.value = v; this.#syncClr() } }

      #syncClr() { this.#clr?.classList.toggle('on', this.#i.value.length > 0) }
      #syncBtn()  { this.#btn?.classList.toggle('hidden', !this.#onSearch) }

      #emit(type) {
        const query = this.value.trim();
        this.dispatchEvent(new CustomEvent(type, { detail: { query }, bubbles: true, composed: true }));
        if (type === 'search') this.#onSearch?.(query);
        if (type === 'input')  this.onInput?.(this.value);
      }
    }
    customElements.define('search-input', SearchInput);
}

/* <search-select name="…" id="…" placeholder="…" onchange="…" [required] [disabled]>
     <option value="…">…</option> <optgroup label="…"><option …></optgroup> …
   </search-select>
   Auswahl mit Suchfeld für lange Listen (Sendereihen, Sendungen, Projekte/Studios, Nutzer). Kurze feste Listen
   (Dauer, Sortierung, Zeitraum, Sprache) bleiben <select>.
   - verhält sich wie ein <select>: value (lesen/setzen ohne Ereignis), name/required im Formular (formAssociated),
     'input' und 'change' am Element nach Auswahl durch den Nutzer (onchange="…" funktioniert), selectedOption
   - Optionen sind die <option>/<optgroup>-Kinder; Änderungen daran werden übernommen (oder setOptions([...]))
   - Suche ohne Groß-/Kleinschreibung und Akzente, auch im Gruppennamen; Treffer hervorgehoben
   - Liste liegt in der obersten Ebene (Popover) und wird von Dialogen nicht abgeschnitten
   Tastatur: Enter/Leertaste/Pfeile öffnen, Pfeile/Pos1/Ende wählen, Enter übernimmt, Esc schließt. */
if (!customElements.get('search-select')) {
    const fold = t => String(t ?? '').toLocaleLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
    const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    let uid = 0;

    class SearchSelect extends HTMLElement {
      static formAssociated = true;
      static observedAttributes = ['disabled', 'placeholder'];

      constructor() {
        super();
        this._id = `ss${++uid}`;
        this._value = '';
        this._items = [];          // { value, text, group, el }
        this._active = -1;
        try { this._internals = this.attachInternals(); } catch { this._internals = null; }
        const root = this.attachShadow({ mode: 'open' });
        root.innerHTML = `<style>
          :host { display: block; position: relative; width: 100%; min-width: 16rem; box-sizing: border-box; }
          :host([hidden]) { display: none; }
          * { box-sizing: border-box; }
          button.field { display: flex; align-items: center; justify-content: space-between; gap: .5rem; width: 100%;
            min-height: var(--ss-height, var(--control-h, 2.25rem)); margin: 0; padding: .375rem .625rem; font: inherit; color: var(--c-text);
            text-align: left; cursor: pointer; background: var(--ss-bg, var(--c-surface)); border: 1px solid var(--ss-border, var(--c-border));
            border-radius: var(--radius-sm, .25rem); box-shadow: none; }
          button.field:hover, button.field:focus-visible { border-color: var(--c-focus); outline: none; }
          button.field:focus-visible { box-shadow: 0 0 0 2px var(--c-focus); }
          :host([disabled]) button.field { cursor: default; opacity: .6; }
          .text { flex: 1 1 auto; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
          .text, .opt { display: flex; align-items: center; gap: .5rem; }
          .text > .label, .opt > .label { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
          .opt > .label { white-space: normal; }
          .logo { flex: none; width: 1.5rem; height: 1.5rem; object-fit: cover; border-radius: var(--radius-sm, .25rem); }
          span.logo { background: var(--c-border-subtle); }
          .text.placeholder { color: var(--c-text-muted); }
          .arrow { flex: none; color: var(--c-text-muted); }
          .drop { position: fixed; inset: auto; margin: 0; padding: 0; display: flex; flex-direction: column;
            color: var(--c-text); background: var(--c-surface); border: 1px solid var(--c-border);
            border-radius: var(--radius-sm, .25rem); box-shadow: var(--shadow-light); z-index: 10000; overflow: hidden; }
          .drop[hidden] { display: none; }
          input { width: 100%; margin: 0; padding: .5rem .625rem; font: inherit; color: var(--c-text); background: var(--c-surface);
            border: 0; border-bottom: 1px solid var(--c-border-subtle); border-radius: 0; outline: none; }
          .list { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
          .group { padding: .375rem .625rem .125rem; font-size: .85em; font-weight: 600; color: var(--c-text-muted); }
          .opt { padding: .375rem .625rem; cursor: pointer; }
          .opt[aria-selected="true"] { font-weight: 600; }
          .opt.active { color: var(--c-accent-text); background: var(--c-accent); }
          .opt mark { color: inherit; background: var(--c-accent-soft); font-weight: 600; }
          .opt.active mark { background: transparent; text-decoration: underline; }
          .empty { padding: .5rem .625rem; color: var(--c-text-muted); }
          [hidden] { display: none !important; }
        </style>
        <button class="field" type="button" part="field" aria-haspopup="listbox" aria-expanded="false" aria-controls="list">
          <span class="text" part="text"></span><span class="arrow" aria-hidden="true">▾</span>
        </button>
        <div class="drop" part="drop" hidden>
          <input type="search" part="search" autocomplete="off" spellcheck="false" aria-controls="list">
          <div class="list" id="list" role="listbox"></div>
          <div class="empty" hidden></div>
        </div>`;
        this._btn = root.querySelector('button.field');
        this._text = root.querySelector('.text');
        this._drop = root.querySelector('.drop');
        this._search = root.querySelector('input');
        this._list = root.querySelector('.list');
        this._empty = root.querySelector('.empty');
        if ('popover' in HTMLElement.prototype) this._drop.setAttribute('popover', 'manual');

        this._btn.addEventListener('click', () => this._isOpen() ? this.close() : this.open());
        this._btn.addEventListener('keydown', e => {
          if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); this.open(); }
        });
        this._search.addEventListener('input', () => this._filter());
        this._search.addEventListener('keydown', e => this._keydown(e));
        this._list.addEventListener('mousedown', e => e.preventDefault());     // Fokus bleibt im Suchfeld
        this._list.addEventListener('click', e => {
          const el = e.target.closest('.opt');
          if (el) this._pick(this._items.find(i => i.el === el));
        });
        // fehlendes Logo: grauer Platzhalter statt kaputtem Bild
        root.addEventListener('error', e => {
          if (e.target.matches?.('img.logo')) e.target.replaceWith(Object.assign(document.createElement('span'), { className: 'logo' }));
        }, true);
        this._outside = e => { if (!e.composedPath().includes(this)) this.close(false); };
        this._reposition = () => this._place();
        // nur Änderungen an Optionen; das eigene versteckte Feld (Fallback) nicht beachten
        this._observer = new MutationObserver(records => {
          if (records.some(r => r.target !== this._hidden
              && (r.type !== 'childList' || [...r.addedNodes, ...r.removedNodes].some(n => n !== this._hidden))))
            this._readOptions();
        });
      }

      connectedCallback() {
        this._readOptions();
        this._observer.observe(this, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['selected', 'value', 'label'] });
        this._labelFrom();
      }
      disconnectedCallback() { this._observer.disconnect(); this.close(false); }
      attributeChangedCallback(name) {
        if (name === 'disabled') this._btn.disabled = this.hasAttribute('disabled');
        if (name === 'placeholder') this._render();
      }

      // --- wie <select>
      get value() { this._sync(); return this._value; }
      set value(v) { this._sync(); this._explicit = true; this._setValue(v); }
      get name() { return this.getAttribute('name'); }
      get form() { return this._internals?.form ?? null; }
      get type() { return 'select-one'; }
      get disabled() { return this.hasAttribute('disabled'); }
      set disabled(v) { this.toggleAttribute('disabled', !!v); }
      // Optionen gleich übernehmen, wenn sie eben geändert wurden (innerHTML = …; value = …),
      // ohne auf den MutationObserver zu warten
      _sync() {
        const options = this.querySelectorAll('option');
        if (options.length !== this._items.length || [...options].some((o, n) => o !== this._items[n].option)) this._readOptions();
      }
      get selectedOption() { return this._items.find(i => i.value === this._value)?.option ?? null; }
      get selectedIndex() { return this._items.findIndex(i => i.value === this._value); }
      get options() { return this._items.map(i => i.option); }
      val(v) { if (v === undefined) return this.value; this.value = v; return this; }
      focus() { this._btn.focus(); }
      formResetCallback() { this._readOptions(true); }

      // Optionen ersetzen: [{ value, text, group?, selected?, image? }]
      setOptions(list) {
        const groups = new Map();
        const nodes = [];
        for (const o of list) {
          const opt = new Option(o.text ?? o.value, o.value, !!o.selected, !!o.selected);
          if (o.image) opt.dataset.image = o.image;
          if (o.group) {
            if (!groups.has(o.group)) { const g = document.createElement('optgroup'); g.label = o.group; groups.set(o.group, g); nodes.push(g); }
            groups.get(o.group).append(opt);
          } else nodes.push(opt);
        }
        this.replaceChildren(...nodes);
        this._readOptions(true);
      }

      _readOptions(reset = false) {
        const options = [...this.querySelectorAll('option')];
        this._items = options.map(o => ({
          option: o, value: o.value, text: o.textContent.trim(), image: o.dataset.image || '',
          group: o.parentElement?.tagName === 'OPTGROUP' ? o.parentElement.label : '',
        }));
        this._logos = this._items.some(i => i.image);
        const selected = options.find(o => o.hasAttribute('selected'));
        const keep = !reset && this._explicit && this._items.some(i => i.value === this._value);
        this._setValue(keep ? this._value : (selected ?? options[0])?.value ?? '', false);
        this._build();
      }

      _setValue(v, fromUser = false) {
        v = v == null ? '' : String(v);
        if (!this._items.some(i => i.value === v) && this._items.length) v = fromUser ? this._value : (this._items[0]?.value ?? '');
        this._value = v;
        if (fromUser) this._explicit = true;
        if (typeof this._internals?.setFormValue !== 'function' && this.hasAttribute('name')) {
          // Browser ohne formAssociated: verstecktes Feld trägt den Wert ins Formular
          this._hidden ??= Object.assign(document.createElement('input'), { type: 'hidden' });
          if (this._hidden.name !== this.getAttribute('name')) this._hidden.name = this.getAttribute('name');
          if (this._hidden.value !== v) this._hidden.value = v;
          if (this._hidden.parentNode !== this) this.append(this._hidden);
        }
        if (typeof this._internals?.setFormValue === 'function') {
          this._internals.setFormValue(v);
          const missing = this.hasAttribute('required') && (v === '' || v === '-1');
          this._internals.setValidity(missing ? { valueMissing: true } : {}, missing ? uiText('select') : '');
        }
        this._render();
      }

      _render() {
        const item = this._items.find(i => i.value === this._value);
        const empty = !item || item.value === '' || item.value === '-1';
        const text = item?.text || this.getAttribute('placeholder') || uiText('select');
        this._text.innerHTML = this._html({ image: item?.image || '' }, text, '', this._logos && !empty);
        this._text.classList.toggle('placeholder', empty && !item?.text);
        this._nameButton();
        this._items.forEach(i => i.el?.setAttribute('aria-selected', String(i.value === this._value)));
      }

      _build() {
        this._list.replaceChildren();
        let group = null;
        let header = null;
        this._items.forEach((item, n) => {
          if (item.group !== group) {
            group = item.group;
            header = null;
            if (group) {
              header = Object.assign(document.createElement('div'), { className: 'group', textContent: group });
              header.setAttribute('role', 'presentation');
              this._list.append(header);
            }
          }
          item.header = header;           // Gruppenkopf, wird beim Filtern mit ein-/ausgeblendet
          item.el = Object.assign(document.createElement('div'), { id: `o${n}`, className: 'opt' });
          item.el.setAttribute('role', 'option');
          item.el.innerHTML = this._html(item, item.text, '', this._logos);
          this._list.append(item.el);
        });
        this._render();
        if (this._isOpen()) this._filter();
      }

      // Name des Knopfes: Beschriftung des Felds und gewaehlter Wert, sonst hoert man nur eines von beiden
      _nameButton() {
        const value = this._text.textContent.trim();
        if (this._labelText) this._btn.setAttribute('aria-label', value ? `${this._labelText}: ${value}` : this._labelText);
      }

      _labelFrom() {
        const label = this.id && document.querySelector(`label[for="${CSS.escape(this.id)}"]`)
          || this.closest('label')
          || this.parentElement?.querySelector(':scope > label');
        const text = label?.textContent.trim() || this.getAttribute('aria-label') || '';
        this._labelText = text;
        this._nameButton();
        if (text) { this._search.setAttribute('aria-label', `${text}: ${uiText('filter_label')}`); }
        else this._search.setAttribute('aria-label', uiText('filter_label'));
        this._search.placeholder = uiText('filter');
        this._empty.textContent = uiText('no_match');
      }

      _isOpen() { return !this._drop.hidden; }

      open() {
        if (this.disabled || this._isOpen()) return;
        this._labelFrom();
        this._drop.hidden = false;
        try { this._drop.showPopover?.(); } catch { /* ohne Popover: fixed */ }
        this._btn.setAttribute('aria-expanded', 'true');
        this._search.value = '';
        this._filter();
        this._place();
        this._search.focus();
        const cur = this._visible().findIndex(i => i.value === this._value);
        this._mark(Math.max(0, cur));
        document.addEventListener('mousedown', this._outside, true);
        window.addEventListener('resize', this._reposition);
        window.addEventListener('scroll', this._reposition, true);
      }

      close(focus = true) {
        if (!this._isOpen()) return;
        try { this._drop.hidePopover?.(); } catch { /* */ }
        this._drop.hidden = true;
        this._btn.setAttribute('aria-expanded', 'false');
        document.removeEventListener('mousedown', this._outside, true);
        window.removeEventListener('resize', this._reposition);
        window.removeEventListener('scroll', this._reposition, true);
        if (focus) this._btn.focus();
      }

      // unter (oder über) dem Feld, so breit wie das Feld, mindestens 16rem, im Fenster
      _place() {
        if (!this._isOpen()) return;
        const r = this._btn.getBoundingClientRect();
        const vw = window.innerWidth, vh = window.innerHeight, gap = 4;
        const width = Math.min(Math.max(r.width, 256), vw - 16);
        const below = vh - r.bottom - gap - 8, above = r.top - gap - 8;
        const up = below < 200 && above > below;
        const maxH = Math.min(352, up ? above : below);
        Object.assign(this._drop.style, {
          left: `${Math.max(8, Math.min(r.left, vw - width - 8))}px`,
          width: `${width}px`,
          maxHeight: `${Math.max(120, maxH)}px`,
          top: up ? 'auto' : `${r.bottom + gap}px`,
          bottom: up ? `${vh - r.top + gap}px` : 'auto',
        });
      }

      _visible() { return this._items.filter(i => !i.el.hidden); }

      _filter() {
        const q = fold(this._search.value.trim());
        const headers = new Set();
        for (const item of this._items) {
          const hay = fold(item.text);
          const hit = !q || hay.includes(q) || fold(item.group).includes(q);
          item.el.hidden = !hit;
          if (hit && item.header) headers.add(item.header);
          item.el.innerHTML = this._html(item, item.text, q ? hay.indexOf(q) >= 0 ? q : '' : '', this._logos);
        }
        this._list.querySelectorAll('.group').forEach(g => { g.hidden = !headers.has(g); });
        this._empty.hidden = this._visible().length > 0;
        this._render();
        this._mark(0);
      }

      // Eintrag: Logo (data-image an der Option; sonst Platzhalter, wenn andere ein Logo haben) und Text mit Treffer
      _html(item, text, q, logos) {
        const at = q ? fold(text).indexOf(q) : -1;
        const label = at < 0 ? esc(text)
          : esc(text.slice(0, at)) + '<mark>' + esc(text.slice(at, at + q.length)) + '</mark>' + esc(text.slice(at + q.length));
        const logo = item.image
          ? `<img class="logo" src="${esc(item.image)}" alt="" loading="lazy">`
          : (logos ? '<span class="logo"></span>' : '');
        return `${logo}<span class="label">${label}</span>`;
      }

      _mark(idx) {
        const v = this._visible();
        this._items.forEach(i => i.el.classList.remove('active'));
        if (!v.length) { this._active = -1; this._search.removeAttribute('aria-activedescendant'); return; }
        this._active = Math.max(0, Math.min(idx, v.length - 1));
        v[this._active].el.classList.add('active');
        this._search.setAttribute('aria-activedescendant', v[this._active].el.id);
        v[this._active].el.scrollIntoView?.({ block: 'nearest' });
      }

      _keydown(e) {
        const v = this._visible();
        const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key];
        if (step) { e.preventDefault(); this._mark(this._active + step); }
        else if (e.key === 'Home' && e.ctrlKey) { e.preventDefault(); this._mark(0); }
        else if (e.key === 'End' && e.ctrlKey) { e.preventDefault(); this._mark(v.length - 1); }
        else if (e.key === 'Enter') { e.preventDefault(); this._pick(v[this._active]); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); }
        else if (e.key === 'Tab') this.close(false);
      }

      _pick(item) {
        if (!item) return;
        const changed = item.value !== this._value;
        this._setValue(item.value, true);
        this.close();
        if (!changed) return;
        this.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        this.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    customElements.define('search-select', SearchSelect);
}

/* <sprite-icon name="save"> – Symbol aus icons/sprite.svg.
   Standard: dekorativ (aria-hidden). Mit label="…" ist es ein Bild mit Namen (role=img). */
if (!customElements.get('sprite-icon')) {
    class SpriteIcon extends HTMLElement {
        static get observedAttributes() { return ['name', 'label']; }
        connectedCallback() { this.renderIcon(); }
        attributeChangedCallback(attrName, oldValue, newValue) {
            if (oldValue !== newValue && this.isConnected) this.renderIcon();
        }
        renderIcon() {
            const iconName = this.getAttribute('name');
            if (!iconName) return;
            const label = this.getAttribute('label');
            this.innerHTML = '';
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            if (this.className) svg.setAttribute('class', this.className);
            if (label) {
                this.setAttribute('role', 'img');
                this.setAttribute('aria-label', label);
            } else {
                this.removeAttribute('role');
                this.setAttribute('aria-hidden', 'true');
            }
            svg.setAttribute('aria-hidden', 'true');
            svg.setAttribute('focusable', 'false');
            const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
            use.setAttribute('href', `icons/sprite.svg#icon-${iconName}`);
            // Die Symbole bringen eine eigene Groesse (1.3em) mit. Ohne diese Angaben ragen sie ueber ein kleineres <svg> hinaus
            // und werden rechts und unten abgeschnitten (z.B. in den Badges, 1em).
            use.setAttribute('width', '100%');
            use.setAttribute('height', '100%');
            svg.appendChild(use);
            this.appendChild(svg);
        }
    }
    customElements.define('sprite-icon', SpriteIcon);
}

/* <tab-group> mit .tabs > a.tab[href="#bereich"] (oder button.tab[data-tab]) und den Bereichen als Elemente mit dieser id.
   Setzt role=tablist/tab/tabpanel, aria-selected/-controls, Pfeiltasten, Pos1/Ende.
   Startreiter: #hash in der URL, sonst data-active, sonst der erste. Wechsel aktualisiert den #hash (ohne Sprung). */
if (!customElements.get('tab-group')) {
    class TabGroup extends HTMLElement {
        connectedCallback() {
            if (this._init) return;
            this._init = true;
            const bar = this.querySelector(':scope > .tabs');
            if (!bar) return;
            bar.setAttribute('role', 'tablist');
            this._tabs = [...bar.querySelectorAll('.tab')];
            this._tabs.forEach(tab => {
                const id = this.#panelId(tab);
                const panel = id && document.getElementById(id);
                tab.setAttribute('role', 'tab');
                if (!tab.id) tab.id = `tab-${id}`;
                tab.setAttribute('aria-controls', id);
                if (panel) {
                    panel.setAttribute('role', 'tabpanel');
                    panel.setAttribute('aria-labelledby', tab.id);
                    if (!panel.hasAttribute('tabindex')) panel.tabIndex = 0;
                }
                tab.addEventListener('click', e => { e.preventDefault(); this.select(id, true); });
            });
            bar.addEventListener('keydown', e => {
                const i = this._tabs.indexOf(document.activeElement);
                if (i < 0) return;
                const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: this._tabs.length - 1 }[e.key];
                if (next === undefined) return;
                e.preventDefault();
                const tab = this._tabs[(next + this._tabs.length) % this._tabs.length];
                this.select(this.#panelId(tab), true);
                tab.focus();
            });
            const ids = this._tabs.map(t => this.#panelId(t));
            const hash = location.hash.slice(1);
            this.select(ids.includes(hash) ? hash : (ids.includes(this.dataset.active) ? this.dataset.active : ids[0]));
            window.addEventListener('hashchange', () => {
                const h = location.hash.slice(1);
                if (ids.includes(h)) this.select(h);
            });
        }
        #panelId(tab) { return tab.dataset.tab || (tab.getAttribute('href') || '').replace(/^[^#]*#/, ''); }   // auch absolute URL mit #bereich
        select(id, updateHash = false) {
            this._tabs.forEach(tab => {
                const on = this.#panelId(tab) === id;
                tab.classList.toggle('active', on);
                tab.setAttribute('aria-selected', String(on));
                tab.tabIndex = on ? 0 : -1;
                const panel = document.getElementById(this.#panelId(tab));
                if (panel) panel.hidden = !on;
            });
            if (updateHash && location.hash !== '#' + id) history.replaceState(history.state, '', '#' + id);
            this.dispatchEvent(new CustomEvent('tab-change', { detail: { id }, bubbles: true }));
        }
        get active() { return this._tabs?.find(t => t.classList.contains('active')) && this.#panelId(this._tabs.find(t => t.classList.contains('active'))); }
    }
    customElements.define('tab-group', TabGroup);
}

/* load() erst aufrufen, wenn der Reiter des Bereichs panelId aktiv ist (einmal; z. B. Termine nachladen, damit die
   Seite schneller lädt). Ohne <tab-group> um den Bereich sofort. Ist der Reiter schon aktiv (#hash), auch sofort. */
/* tablesorter-Parser "data-sort": sortiert nach data-sort der Zelle (z. B. Datum als ISO), angezeigt und gefiltert
   wird der Text der Zelle. Vor .tablesorter() aufrufen, Spalte mit headers: { i: { sorter: 'data-sort' } }. */
function addSortValueParser() {
    if (!window.jQuery?.tablesorter || jQuery.tablesorter.getParserById?.('data-sort')) return;
    jQuery.tablesorter.addParser({
        id: 'data-sort',
        is: () => false,
        format: (s, table, cell) => cell?.getAttribute('data-sort') ?? s,
        parsed: false,
        type: 'text',
    });
}

/* Tabelle mit tablesorter: Sortieren je Spalte und Filterzeile, überall gleich.
   columns: je Spalte { key, sorter, filter, order }; sorter: 'text' (Standard), 'digit', 'data-sort' (Wert aus
            data-sort der Zelle, gefiltert wird der angezeigte Text) oder false; filter: false = kein Filterfeld;
            order: 'desc' = erster Klick sortiert absteigend
   state:   { sort: { key, dir: 'asc'|'desc' }, filters: { key: text } }: Vorgabe und Merker; dasselbe Objekt wieder
            übergeben, damit ein Neuaufbau der Tabelle Sortierung und Filter behält
   filter:  false = ohne Filterzeile;  onFilter: nach jedem Filtern (z. B. Anzahl anzeigen)
   Kopfzeilen und Datumsangaben müssen vorher fertig formatiert sein. Nach geänderten Zeilen:
   jQuery(table).trigger('update', [true]). */
function sortableTable(table, columns, { state = {}, filter = true, onFilter } = {}) {
    if (!table || !window.jQuery?.fn?.tablesorter) return;
    addSortValueParser();
    const withFilter = filter && !!jQuery.tablesorter.filter;
    const headers = {};
    columns.forEach((c, i) => {
        headers[i] = { sorter: c.sorter ?? 'text', sortInitialOrder: c.order ?? 'asc' };
        if (c.filter === false) headers[i].filter = false;
    });
    const idx = columns.findIndex(c => c.key === state.sort?.key);
    // gemerkte Filter erst setzen, wenn tablesorter die Filterzeile eingerichtet hat (vorher ohne Wirkung)
    const filters = columns.map(c => state.filters?.[c.key] ?? '');
    if (withFilter && filters.some(Boolean))
        jQuery(table).one('filterInit', () => jQuery.tablesorter.setFilters(table, filters, true));
    jQuery(table)
        .tablesorter({
            headers,
            sortList: idx >= 0 ? [[idx, state.sort.dir === 'desc' ? 1 : 0]] : [],
            textExtraction: node => node.textContent.trim(),       // nicht data-text: gefiltert wird, was man sieht
            usNumberFormat: false,
            emptyTo: 'bottom',
            sortLocaleCompare: true,
            widgets: withFilter ? ['filter'] : [],
            widgetOptions: { filter_ignoreCase: true, filter_searchDelay: 200, filter_hideFilters: false },
        })
        .on('sortEnd', function () {
            const l = this.config.sortList[0];
            if (l && columns[l[0]]) state.sort = { key: columns[l[0]].key, dir: l[1] ? 'desc' : 'asc' };
        })
        .on('filterEnd', function () {
            const values = jQuery.tablesorter.getFilters(this) || [];
            state.filters = {};
            columns.forEach((c, i) => { if (values[i]) state.filters[c.key] = values[i]; });
            onFilter?.();
        });
}

function whenTabActive(panelId, load) {
    const group = document.getElementById(panelId)?.closest('tab-group');
    if (!group) { load(); return; }
    customElements.whenDefined('tab-group').then(() => {
        if (group.active === panelId) { load(); return; }
        const handler = e => {
            if (e.target !== group || e.detail?.id !== panelId) return;
            group.removeEventListener('tab-change', handler);
            load();
        };
        group.addEventListener('tab-change', handler);
    });
}

/* <copyable-id>123</copyable-id> – Kennung, ein Klick markiert sie zum Kopieren */
if (!customElements.get('copyable-id')) {
    class CopyableID extends HTMLElement {
      constructor() {
        super();
        this.attachShadow({ mode: 'open' });
      }
      connectedCallback() {
        this.render();
      }
      render() {
        this.shadowRoot.innerHTML = `
          <style>
            :host{display:inline-block;vertical-align:middle}
            .b{display:inline-flex;align-items:center;padding:2px var(--space-xs);color:var(--copy-id-text);
               background:var(--copy-id-bg);border:1px solid var(--copy-id-border);border-radius:var(--radius-sm);cursor:pointer;transition:opacity .1s}
            .b:active{opacity:.7}
            .c{font-family:var(--font-mono);font-size:1em;line-height:1.2;white-space:nowrap;user-select:all}
          </style>
          <span class="b" id="b"><span class="c" id="t"><slot></slot></span></span>
        `;
        this.shadowRoot.getElementById('b').addEventListener('click', () => {
          const s = window.getSelection();
          const r = document.createRange();
          r.selectNodeContents(this);
          s.removeAllRanges();
          s.addRange(r);
        });
      }
    }
    customElements.define('copyable-id', CopyableID);
}

function getController() {
    var url = window.location.href;
    var parts = url.split('.cgi');
    url = parts[0];
    parts = url.split('/');
    var usecase = parts[parts.length - 1];
    return usecase;
}

function openNewTab(url) {
    window.open(url, '_blank');
}

function getProjectId() { return Context.projectId; }
function getStudioId()  { return Context.studioId; }

// kept for old inline handlers
function set_project(id) { return Context.setProject(id); }
function set_studio(id)  { return Context.setStudio(id); }

function contains(s, t) {
    if (s == false) return false;
    if (t == false) return false;
    if (s == null) return false;
    return s.indexOf(t) != -1;
}

function element(tag, params) {
    return Object.assign(document.createElement(tag), params);
}

function button({ id, text, onClick, title = "" }) {
    var button = element("button", {
        id, textContent: text, className: "button", title
    });
    button.addEventListener("click", onClick);
    return button;
}

function icon(project_id, studio_id, filename) {
    return element('img', {
        id: "imagePreview",
        src: imageUrl({ project_id, studio_id }, filename)
    });
}

function set_breadcrumb(s) {
    _pageTitle = String(s ?? '').replace(/\s+/g, ' ').trim();
    renderPageHead();              // js/page-head.js: Kopfzeile über dem Inhalt
    updateTabTitle(_pageTitle);
}

/* Titel des Browser-Tabs: kurz und das Unterscheidende zuerst, weil von einem Tab nur der Anfang zu sehen ist.
   Angaben an <main id="content">:
     data-tab-title   Text, z. B. "Planung: Nachtfunk"; ohne Angabe der Seitentitel
     data-tab-date    Zeitpunkt der Sendung (ISO), wird als kurzes Datum angehängt
     data-tab-studio  Seite zeigt das gewählte Studio: Name des Studios anhängen
   setTabTitle(text) ändert den Text, z. B. nach einer Eingabe. */
function updateTabTitle(fallback = '') {
    const main = document.getElementById('content');
    const parts = [main?.dataset.tabTitle || fallback || _pageTitle];
    const date = main?.dataset.tabDate ? toDate(main.dataset.tabDate) : null;
    if (date) parts.push(new Intl.DateTimeFormat(window.loc?.locale || document.documentElement.lang || undefined, { day: 'numeric', month: 'numeric',
        ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }).format(date));
    rememberPageTitle(parts.map(s => String(s ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · '));     // für "Zurück" (history.js)
    if (main && 'tabStudio' in main.dataset) parts.push(document.getElementById('ctx-studio')?.textContent);
    document.title = parts.map(s => String(s ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · ') || 'calcms';
}

function setTabTitle(text) {
    const main = document.getElementById('content');
    if (main) main.dataset.tabTitle = text ?? '';
    updateTabTitle();
}

/* Meldungen: Text (kein HTML), Farbe nach Art; Fehler bleiben stehen (role=alert),
   Infos/Warnungen verschwinden nach einer Lesedauer abhängig von der Textlänge (role=status). */
function showError(s) {
    console.log("showError: " + s);
    if (document.getElementById('error')) { document.getElementById('error').textContent = s; return; }
    showToast(s, { type: 'danger', duration: 0 });
}

function showInfo(s) {
    if (document.getElementById('info')) { document.getElementById('info').textContent = s; return; }
    showToast(s, { type: 'ok' });
}

function showWarn(s) {
    if (document.getElementById('warn')) { document.getElementById('warn').textContent = s; return; }
    showToast(s, { type: 'warn', duration: 8000 });
}

// icon: Symbol vor dem Text (eigener Knopf); ohne icon der kleine Knopf in Meldungen
function createCopyButton(source, { label = uiText('copy'), copiedLabel = uiText('copied'), icon = '', className = 'copy-btn sm' } = {}) {
    const btn = Object.assign(document.createElement('button'), { type: 'button', className });
    const show = (text, name) => {
        btn.textContent = text;
        if (name) btn.prepend(document.createElement('sprite-icon'));
        if (name) btn.firstChild.setAttribute('name', name);
    };
    show(label, icon);
    btn.addEventListener('click', async e => {
        e.stopPropagation();
        const text = typeof source === "function" ? source()
                   : source?.jquery ? source.text()
                   : source instanceof Element ? source.textContent
                   : String(source ?? "");
        try {
            await navigator.clipboard.writeText(text);
        } catch {
            const tmp = Object.assign(document.createElement('textarea'), { value: text });
            document.body.appendChild(tmp); tmp.select(); document.execCommand('copy'); tmp.remove();
        }
        show(copiedLabel, icon && 'check');
        setTimeout(() => show(label, icon), 1500);
    });
    return $(btn);
}

// options: type = ok|warn|danger|info, duration in ms (0 = bleibt bis zum Schließen)
// Meldungen stapeln sich und verdraengen keine Fehler. Zeitlich begrenzte warten, solange Maus oder Fokus darauf sind.
const TOAST_MAX = 4;
function toastList() {
    let list = document.getElementById('toasts');
    if (!list) {
        list = Object.assign(document.createElement('div'), { id: 'toasts' });
        list.setAttribute('aria-live', 'polite');
        document.body.appendChild(list);
    }
    return list;
}

// Unsichtbarer Bereich nur zum Vorlesen; urgent unterbricht (Fehler)
function announcer(urgent) {
    const id = urgent ? 'announce-urgent' : 'announce';
    let box = document.getElementById(id);
    if (!box) {
        box = Object.assign(document.createElement('div'), { id, className: 'announcer visually-hidden' });
        box.setAttribute('role', urgent ? 'alert' : 'status');
        document.body.appendChild(box);
    }
    return box;
}

function announce(text, urgent = false) {
    const box = announcer(urgent);
    box.textContent = '';
    setTimeout(() => { box.textContent = text; }, 50);     // auch derselbe Text wird erneut gelesen
}

// Die Bereiche muessen vor der ersten Meldung da sein, sonst bleibt sie stumm
function initLiveRegions() { toastList(); announcer(false); announcer(true); }
if (document.body) initLiveRegions(); else document.addEventListener('DOMContentLoaded', initLiveRegions);

function removeToast(toast) {
    clearTimeout(toast.timer);
    toast.remove();
}

// Meldungen dieser Art(en) entfernen, z. B. Fehler eines frueheren Versuchs
function clearToasts(...types) {
    document.querySelectorAll('#toasts .toast').forEach(t => { if (!types.length || types.some(type => t.classList.contains(type))) removeToast(t); });
}

function showToast(s, options = {}) {
    const text = String(s ?? '');
    const type = options.type || 'info';
    const list = toastList();
    [...list.children].filter(t => t.dataset.key === type + text).forEach(removeToast);     // gleiche Meldung nur einmal
    const toast = Object.assign(document.createElement('div'), { className: `toast ${type}` });
    toast.dataset.key = type + text;
    if (type === 'danger') toast.setAttribute('role', 'alert');
    const msg = Object.assign(document.createElement('span'), { className: 'toast-text', textContent: text });
    const close = Object.assign(document.createElement('button'), { type: 'button', className: 'icon sm' });
    close.setAttribute('aria-label', window.loc?.button_close || 'Schließen');
    close.innerHTML = '<sprite-icon name="cancel"></sprite-icon>';
    close.addEventListener('click', () => removeToast(toast));
    toast.append(msg);
    if (type === 'danger') toast.append(createCopyButton(text).get(0));     // Fehlertext zum Weitergeben
    toast.append(close);
    list.appendChild(toast);
    while (list.children.length > TOAST_MAX) removeToast(list.querySelector('.toast:not(.danger)') ?? list.firstElementChild);

    // Lesedauer: mind. 3 s, ca. 60 ms je Zeichen
    const duration = options.duration ?? Math.max(3000, text.length * 60);
    if (duration > 0) {
        const wait = () => { clearTimeout(toast.timer); toast.timer = setTimeout(() => removeToast(toast), duration); };
        const hold = () => clearTimeout(toast.timer);
        toast.addEventListener('mouseenter', hold);
        toast.addEventListener('focusin', hold);
        toast.addEventListener('mouseleave', wait);
        toast.addEventListener('focusout', wait);
        wait();
    }
    return toast;
}

function loadCss(url) {
    let link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = url;
    document.head.appendChild(link);
}

// should replace updateContainer
async function loadHtmlFragment ({url, selector = null, target = null } = {}) {
    try {
        const response = await fetch(url);
        if (!response.ok) {
            if (response.status == 401) Session.expired();     // einmalig zum Anmelden
            throw new Error(`HTTP Error: ${response.status} ${response.statusText}`);
        }
        console.log(response);
        const rawHtml = await response.text();
        let content = rawHtml;
        if (selector) {
            const temp = document.createElement('template');
            temp.innerHTML = rawHtml.trim();
            const element = temp.content.querySelector(selector);
            if (element) {
                content = element.outerHTML;
            } else {
                console.warn(`Selector "${selector}" not found in response. Returning full response.`);
                content = rawHtml;
            }
        }
        if (target) {
            const targetElem = document.querySelector(target);
            if (targetElem) {
                targetElem.innerHTML = content;
            }
        }
        return content;
    } catch (error) {
        console.error('Failed to load HTML fragment:', error);
        throw error;
    }
};

/* Navigation per JS. Mit Ereignis (Klick) werden mittlere Maustaste und Strg/⌘/Umschalt+Klick
   wie bei Links behandelt: neuer Tab. Ohne Ereignis: im selben Fenster. */
function resolveUrl(uri) {
    return new URL(uri, window.location.href).toString();
}

function opensNewTab(event) {
    return !!event && (event.button === 1 || event.ctrlKey || event.metaKey || event.shiftKey);
}

function loadUrl(uri, event) {
    const url = typeof withBack === "function" ? withBack(resolveUrl(uri)) : resolveUrl(uri);   // Editor: Herkunft mitgeben (history.js)
    if (opensNewTab(event)) {
        event.preventDefault?.();
        window.open(url, '_blank', 'noopener');
        return;
    }
    document.body.style.cursor = 'wait';
    // gleiche Seite (nur anderer #hash): assign() würde nicht neu laden
    const strip = u => u.replace(/#.*$/, '');
    if (strip(url) === strip(window.location.href)) {
        history.replaceState(history.state, '', url);
        window.location.reload();
        return;
    }
    window.location.assign(url);
}

/* Klickbare Zeilen/Karten: <tr data-href="…"> oder <div class="panel" data-href="…">.
   Klick, mittlere Maustaste, Strg+Klick und Enter navigieren; Klicks auf Links, Buttons und Felder darin nicht. */
function initDataHref(root = document) {
    root.querySelectorAll('[data-href]:not([data-href-init])').forEach(el => {
        el.dataset.hrefInit = '1';
        if (!el.matches('a, button')) {
            // Listeneintraege bleiben Listeneintraege: der Link darin ist fuer Tab und Screenreader da
            const ownLink = el.tagName === 'LI' && el.querySelector('a[href]');
            if (!el.hasAttribute('tabindex')) el.tabIndex = ownLink ? -1 : 0;
            if (!el.hasAttribute('role') && !ownLink && el.tagName !== 'TR') el.setAttribute('role', 'link');
        }
    });
}
if (!window._dataHrefInit) {
    window._dataHrefInit = true;
    const target = e => {
        const el = e.target.closest?.('[data-href]');
        if (!el || el.matches('a')) return null;            // echte Links navigieren selbst
        const inner = e.target.closest('a, button, input, select, textarea, label, search-select, [data-no-href]');
        if (inner && inner !== el && el.contains(inner)) return null;
        return el;
    };
    document.addEventListener('click', e => {
        const el = target(e);
        if (el && e.button === 0) loadUrl(el.dataset.href, e);
    });
    document.addEventListener('auxclick', e => {
        const el = target(e);
        if (el && e.button === 1) loadUrl(el.dataset.href, e);
    });
    document.addEventListener('mousedown', e => { if (e.button === 1 && target(e)) e.preventDefault(); });   // kein Autoscroll
    document.addEventListener('keydown', e => {
        if (e.key !== 'Enter' || !e.target.matches?.('[data-href]:not(a)')) return;
        loadUrl(e.target.dataset.href, e);
    });
}

function missing(...args) {
    if (args.filter(v => v).length == args.length) return false;
    showError("Missing param");
    return true;
}

async function fetchJson(url, options = {}) {
    const {
        method = 'GET',
        params = null,
        headers = {},
        showErrors = true
    } = options;

    try {
        const fetchOptions = {
            method: method.toUpperCase(),
            cache: "no-store",
            headers: {
                "accept": 'application/json',
                ...headers
            }
        };

        // Handle URL params for GET/DELETE or body for POST/PUT/PATCH
        if (['GET', 'HEAD', 'DELETE'].includes(fetchOptions.method)) {
            // Add params to URL
            if (params) {
                const searchParams = new URLSearchParams(params);
                url += (url.includes('?') ? '&' : '?') + searchParams.toString();
            }
        } else {
            // Add body for POST/PUT/PATCH
            if (params) {
                // Check if params is FormData or plain object
                if (params instanceof FormData) {
                    fetchOptions.body = new URLSearchParams(params);
                } else if (typeof params === 'object') {
                    fetchOptions.body = new URLSearchParams(params);
                } else {
                    fetchOptions.body = params;
                }
            }
        }
        //console.log(["fetch",url, fetchOptions])
        const response = await fetch(url, fetchOptions);

        // Check authentication
        if (response.status === 401) {
            const error = new Error(loc.login_required);
            error.type = 'UNAUTHORIZED';
            throw error;
        }

        // Check content type
        const contentType = response.headers.get("content-type") || '';
        if (!contentType.startsWith("application/json")) {
            const error = new Error(`Invalid response type for ${url}`);
            error.type = 'INVALID_CONTENT_TYPE';
            throw error;
        }

        // Parse JSON
        let json;
        try {
            json = await response.json();
        } catch (e) {
            const error = new Error(`Invalid JSON response from ${url}`);
            error.type = 'INVALID_JSON';
            error.cause = e;
            throw error;
        }

        // Check application-level errors
        if (json.error) {
            const error = new Error(json.error);
            error.type = 'APPLICATION_ERROR';
            throw error;
        }

        // Check HTTP status
        if (!response.ok) {
            const error = new Error(response.statusText || `HTTP ${response.status}`);
            error.type = 'HTTP_ERROR';
            error.status = response.status;
            throw error;
        }

        return json;

    } catch (error) {
        if (error.type === 'UNAUTHORIZED') { Session.expired(); return null; }   // kein Fehlertext, nur Anmelden
        if (showErrors) {
            showError(error.message);
        }
        console.error(`fetchJson [${method}] ${url}:`, error);
        return null;
    }
}

// Hilfetexte (help-texts.cgi) als Tooltip an die Felder eines Editors haengen.
// table: calcms_events, calcms_series, calcms_series_schedule; root: Bereich, in dem die Felder liegen
async function applyHelpTexts(table, root = document.getElementById('content')) {
    if (!root) return;
    const texts = await getJson('help-texts.cgi', {
        project_id: getProjectId(), studio_id: getStudioId(), action: 'get', table,
    });
    if (!texts || texts.error) return;
    for (const [key, value] of Object.entries(texts)) {
        root.querySelectorAll(`[name="${CSS.escape(key)}"], textarea.${CSS.escape(key)}`).forEach(el => {
            if (el.type === 'hidden') return;
            el.title = value;
            const label = el.closest('div')?.querySelector('label');
            if (label && !label.title) label.title = value;
        });
    }
}

// Convenience wrappers
async function getJson(url, params = null, options = {}) {
    return fetchJson(url, { method: 'GET', params, ...options });
}

async function postJson(url, params = null, options = {}) {
    return fetchJson(url, { method: 'POST', params, ...options });
}

async function putJson(url, params = null, options = {}) {
    return fetchJson(url, { method: 'PUT', params, ...options });
}

async function deleteJson(url, params = null, options = {}) {
    return fetchJson(url, { method: 'DELETE', params, ...options });
}

async function patchJson(url, params = null, options = {}) {
    return fetchJson(url, { method: 'PATCH', params, ...options });
}

function getFormValues(form, allowed) {
    return Object.fromEntries(
        new FormData(form).filter(
            ([name]) => allowed.includes(name)
        )
    )
}

function formToParams(form) {
    let params = new URLSearchParams();
    for (let pair of new FormData(form)) {
        params.append(pair[0], pair[1]);
    }
    return params;
}

// init getTextWidth
function initTextWidth() {
    if ($('#textWidth').length > 0) return;
    $('#content').append('<span id="textWidth" style="padding:0;margin:0;visibility:hidden; white-space:nowrap;"></span>')
}

// get width of selected text
function getTextWidth(s) {
    $("#textWidth").html(s);
    return $("#textWidth").width();
}

// check width of all selected elements and set width to max of it
function setTextWidth(select, minValue) {
    var maxWidth = minValue;
    $(select).each(
        function() {
            var width = getTextWidth($(this).val()) - 8;
            if (width > maxWidth) maxWidth = width;
        }
    );
    $(select).each(
        function() {
            $(this).css('width', maxWidth);
        }
    );
}

// escapeHtml: forms.js

// Rückfrage vor einer Aktion (OK/Abbrechen)
// Löschen bestätigen, überall gleich: Was gelöscht wird (fett), Hinweis "nicht rückgängig", roter Knopf mit
// dem Wort der Aktion (Standard "Löschen"), Abbrechen hat den Fokus. action läuft nach dem Schließen des Dialogs.
// what: Text, z. B. "Sendung: Nachtfunk, 12.12.2026"; label: z. B. "Entfernen" statt "Löschen"
function confirmDelete(what, action, label) {
    const del = label ?? loc.button_delete ?? 'Löschen';
    return showDialog({
        title: '<div class="commit-ask"><sprite-icon name="delete"></sprite-icon><div>'
               + '<b>' + escapeHtml(what ?? '') + '</b><br>'
               + escapeHtml(loc.label_ask_for_delete ?? loc.label_ask_for_commit ?? '') + '</div></div>',
        role: 'alertdialog',
        danger: [del],
        buttons: {
            [del]: async () => { closeDialog(); await action(); },
            [loc.button_cancel ?? 'Abbrechen']: () => closeDialog(),
        },
    });
}

function commitAction(title, action) {
    if (title == null) { console.error("commitAction: missing title"); return; }
    if (action == null) { console.error("commitAction: missing action"); return; }
    return showDialog({
        title: '<div class="commit-ask"><sprite-icon name="error"></sprite-icon><div>'
               + (title ? '<b>' + escapeHtml(title) + '</b><br>' : '')
               + escapeHtml(loc.label_ask_for_commit ?? '') + '</div></div>',
        role: 'alertdialog',
        buttons: {
            [loc.button_ok ?? 'OK']: function() { action(); },
            [loc.button_cancel ?? 'Abbrechen']: function() { closeDialog(); }
        }
    });
}

/* Dialog: <dialog id="dialog" role="dialog" aria-modal="true">, Hintergrund #dialog-backdrop.
   Nicht modal geöffnet (show), damit Bildverwaltung und Datumsauswahl außerhalb bedienbar bleiben;
   Fokus wird im Dialog gehalten (Tab), Esc schließt, danach geht der Fokus zurück.
   Rückgabe: jQuery-Objekt (wie bisher). options: title (HTML), content (HTML), buttons {Text: fn},
   danger [Texte], icons {Text: Symbolname|null}, width, height, role, onOpen
   Knöpfe bekommen ein Symbol nach ihrem Textschlüssel (dialogButtonIcon); Abbrechen/Schließen erscheint
   schwach (Textknopf). */
var DIALOG_ICONS = [
    [/^button_(cancel|close)$/, 'cancel'],
    [/^button_delete/, 'delete'],
    [/^(button_create_schedule|button_schedule|label_add_schedule|extend_button_extend)$/, 'schedule'],
    [/^button_(create|add)/, 'create'],
    [/^button_save/, 'save'],
    [/^button_assign/, 'assign'],
    [/^button_impersonate$/, 'person'],
    [/^button_apply$/, 'rerun'],
    [/^button_paste_template$/, 'copy'],
    [/^button_paste_rerun$/, 'rerun'],
    [/^button_(apply|sync)_takeovers?$/, 'rerun'],
    [/^button_import_series$/, 'rerun'],
];
// Textschlüssel zum Knopftext (window.loc) -> Symbolname bzw. null
function dialogButtonIcon(label) {
    const key = Object.keys(window.loc ?? {}).find(k => window.loc[k] === label);
    return key ? DIALOG_ICONS.find(([re]) => re.test(key))?.[1] ?? null : null;
}
function isCancelLabel(label) {
    return [window.loc?.button_cancel, window.loc?.button_close, 'Abbrechen', 'Cancel'].includes(label);
}

function showDialog(options) {
    closeDialog();
    const opener = document.activeElement;
    const backdrop = Object.assign(document.createElement('div'), { id: 'dialog-backdrop' });
    const dlg = document.createElement('dialog');
    dlg.id = 'dialog';
    dlg.className = 'panel';
    dlg.setAttribute('role', options.role || 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.innerHTML = (options.title ? '<div id="dialog-title">' + options.title + '</div>' : '') + (options.content ?? '');
    if (options.title) dlg.setAttribute('aria-labelledby', 'dialog-title');
    if (options.width) dlg.style.width = options.width;
    if (options.height) dlg.style.height = options.height;

    if (options.buttons) {
        const bar = Object.assign(document.createElement('div'), { id: 'buttons' });
        Object.entries(options.buttons).forEach(([label, fn]) => {
            const btn = Object.assign(document.createElement('button'), { type: 'button' });
            btn.className = 'dialog-' + label.toLowerCase().replace(/[^a-zA-Z0-9]/g, '-');
            const icon = options.icons && label in options.icons ? options.icons[label] : dialogButtonIcon(label);
            if (icon) {
                const si = document.createElement('sprite-icon');
                si.setAttribute('name', icon);
                btn.append(si);
            }
            btn.append(Object.assign(document.createElement('span'), { textContent: label }));
            if (options.danger?.includes(label)) btn.classList.add('danger');
            else if (isCancelLabel(label)) btn.classList.add('text', 'cancel');
            btn.addEventListener('click', fn);
            bar.appendChild(btn);
        });
        dlg.appendChild(bar);
    }
    backdrop.addEventListener('click', () => closeDialog());
    document.body.append(backdrop, dlg);
    dlg.show();
    dlg._opener = opener;
    lockBackground(dlg);       // vor onOpen: was dort an body angehaengt wird (Datumswahl), bleibt bedienbar

    // Esc und Fokus im Dialog halten
    dlg.addEventListener('cancel', e => { e.preventDefault(); closeDialog(); });
    dlg.addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.preventDefault(); closeDialog(); return; }
        if (e.key !== 'Tab') return;
        const f = [...dlg.querySelectorAll('a[href], button, input, select, textarea, search-select .ss-button, [tabindex]:not([tabindex="-1"])')]
            .filter(el => !el.disabled && !el.hidden && el.type !== 'hidden' && el.offsetParent !== null);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    });
    if (options.onOpen) options.onOpen();
    initForms(dlg);
    // Fokus: erstes sichtbares Feld, sonst erster Button (bei Rückfragen: Abbrechen ist der sichere Standard)
    const shown = list => [...list].find(el => el.getClientRects().length);
    const first = shown(dlg.querySelectorAll('input:not([type=hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled])'))
        || shown([...dlg.querySelectorAll(options.role === 'alertdialog' ? '#buttons button:last-child' : '#buttons button')]);
    if (first) first.focus();
    else { dlg.tabIndex = -1; dlg.focus(); }
    return $(dlg);
}

// Solange der Dialog offen ist, sind die anderen Teile der Seite weder mit Tastatur noch Screenreader erreichbar
function lockBackground(dlg) {
    dlg._locked = [...document.body.children].filter(el => el !== dlg && !el.inert
        && !el.matches('#dialog-backdrop, #toasts, .announcer, [popover], script'));
    dlg._locked.forEach(el => { el.inert = true; });
}
function unlockBackground(dlg) {
    dlg._locked?.forEach(el => { el.inert = false; });
    dlg._locked = [];
}

// schließt und entfernt den Dialog; Fokus zurück zum auslösenden Element
function closeDialog() {
    const dlg = document.getElementById('dialog');
    document.getElementById('dialog-backdrop')?.remove();
    if (!dlg) return;
    const opener = dlg._opener;
    unlockBackground(dlg);
    dlg.remove();
    if (opener?.isConnected) opener.focus();
}

// set action=<action> at form and submit the form after confirmation
function commitForm(formElement, action, title, callback) {
    if (formElement == null) { alert("missing id"); return }
    if (action == null) { alert("missing action"); return }
    if (title == null) { alert("missing title"); return }
    formElement = '#' + formElement;
    if ($(formElement).length != 1) { alert("id " + formElement + " exists not only once, but " + $(formElement).length + " times"); return }
    if ($(formElement).is('form') == 0) { alert("id " + formElement + " this is not a form"); return }
    if (callback == null) {
        callback = function() {
            alert("trigger form submit (missing callback!)")
            $(formElement).append('<input type="hidden" name="action" value="' + action + '">');
            $(formElement).submit();
        }
    }
    commitAction(title, callback);
}

function setUrlParameter(url, name, value) {
    const u = new URL(url, window.location.href);
    u.searchParams.set(name, value);
    return u.toString();
}

function removeUrlParameter(url, name) {
    var r = new RegExp("[\\?]" + name + "=[^&#]*");
    url = url.replace(r, '?');
    var r = new RegExp("&" + name + "=[^&#]*");
    url = url.replace(r, '');
    return url;
}

function getUrlParameter(name) {
    const params = new URLSearchParams(window.location.search);
    return params.get(name);
}

/* Sitzung: Jede Anfrage verlaengert sie serverseitig um data-session-timeout Sekunden (#logout).
   - kurz vor Ablauf genau ein Hinweis (Toast, bleibt stehen),
   - bei Ablauf (Timer, Rueckkehr nach Ruhezustand oder 401 einer Anfrage) genau eine Umleitung zum
     Anmelden; das Anmeldeformular zeigt dann "Sitzung abgelaufen" (auth::show_login_form).
   Anfragen melden sich ueber Session.touch() / Session.expired() (js/context.js). */
var Session = {
    timeout: 0, deadline: 0, warned: false, ended: false, timer: null,

    init() {
        this.timeout = Number(document.getElementById('logout')?.dataset.sessionTimeout) * 1000 || 0;
        if (!this.timeout) return;
        this.touch();
        this.timer = setInterval(() => this.check(), 15000);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) this.check(); });
    },

    // erfolgreiche Anfrage: Sitzung wurde verlaengert
    touch() {
        if (!this.timeout || this.ended) return;
        // der Server verlängert höchstens einmal je Minute (user_sessions.pm keep_alive)
        this.deadline = Date.now() + this.timeout - Math.min(60000, this.timeout / 10);
        if (this.warned) { this.warned = false; this.hint?.remove(); }
    },

    check() {
        if (!this.deadline || this.ended) return;
        const left = this.deadline - Date.now();
        if (left <= 0) return this.expired();
        if (left < 120000 && !this.warned) {
            this.warned = true;
            this.hint = showToast(tr('label_session_expires_soon', Math.max(1, Math.round(left / 60000))), { type: 'warn', duration: 0 });
        }
    },

    expired() {
        if (this.ended) return;
        this.ended = true;
        clearInterval(this.timer);
        if (typeof leavePage === 'function') leavePage();     // keine Rueckfrage "ungespeicherte Aenderungen"
        const url = new URL(window.location.href);
        url.searchParams.set('login_message', 'session_expired');
        if (document.documentElement.lang) url.searchParams.set('login_lang', document.documentElement.lang);
        window.location.replace(url.toString());
    },
};

function checkLabel(element) {
    var value = element.val();
    if (value == '') {
        element.parent().find('div.label').hide();
        element.css("padding-top", "8px");
    } else {
        element.parent().find('div.label').show();
        element.css("padding-top", "0");
    }
}

function initLabels() {
    var selector = 'div.formField input';
    $(selector).each(function() {
        checkLabel($(this));
        $(selector).keyup(function() { checkLabel($(this)); });
    });
};

function copyToClipboard(text) {
    if (text.length == 0) return;
    $('body').append('<textarea style="display:none" id="clipboard">' + text + '</textarea>');
    var copyText = document.getElementById('clipboard');
    copyText.select();
    copyText.setSelectionRange(0, 99999);
    document.execCommand("copy");
}

// alte Seiten: <div id="tabs"><ul><li><a href="#x">… werden zu <tab-group> mit .tabs/.tab umgebaut
function setTabs(id) {
    const old = document.querySelector(id);
    if (!old || old.tagName === 'TAB-GROUP' || !old.querySelector(':scope > ul')) return;
    const group = document.createElement('tab-group');
    [...old.attributes].forEach(a => group.setAttribute(a.name, a.value));
    group.removeAttribute('style');
    const ul = old.querySelector(':scope > ul');
    const bar = Object.assign(document.createElement('div'), { className: 'tabs' });
    ul.querySelectorAll('li > a').forEach(a => { a.classList.add('tab'); bar.appendChild(a); });
    ul.replaceWith(bar);
    group.append(...old.childNodes);
    old.replaceWith(group);
}

// Localization

var loc={};
function getLocalization() {
    if (loc == null) {
        loc = new Array();
        loc['back'] = 'zurück';
    }
    return loc;
}

async function loadLocalization(usecases) {
    const usecaseList = ['all', getController(), usecases].filter(Boolean).join(",");
    const url = `localization.cgi?usecase=${encodeURIComponent(usecaseList)}`;
    try {
        Object.assign(loc, await getJson(url));
    } catch (error) {
        console.error("Failed to load localization:", error, url);
    }
}

function getInputWidth(input) {
    const labelText = [...input.parentNode.children]
      .slice(0, [...input.parentNode.children].indexOf(input))
      .reverse()
      .find(e => e.tagName === 'LABEL')?.textContent.trim();
    const text = [input.value, labelText].filter(Boolean).reduce((a, b) => a.length >= b.length ? a : b, "");
    const canvas = getInputWidth.canvas || (getInputWidth.canvas = document.createElement("canvas"));
    const ctx = canvas.getContext("2d");
    const style = window.getComputedStyle(input);
    ctx.font = `${style.fontSize} ${style.fontFamily}`;
    const metrics = ctx.measureText(text+"----");
    return metrics.width +"px";
}

function setInputAutoWidth() {
    document.querySelectorAll("input").forEach(input => {
        if (input.type=="checkbox")return;
        if (input.type=="file")return;
        if (input.type=="submit")return;
        input.style.width = getInputWidth(input);
    });
    document.body.addEventListener("input", function(e) {
        if (e.target.tagName.toLowerCase() === "input") {
            const input = e.target;
            if (input.type=="checkbox")return;
            input.style.width = getInputWidth(input);
        }
    });
}

/* Textfelder wachsen mit dem Inhalt. CSS (field-sizing: content) übernimmt das in aktuellen Browsern;
   nur wo es fehlt, setzt dieses Skript die Höhe (auch für per JS eingefügte und vorbefüllte Felder). */
var SUPPORTS_FIELD_SIZING = window.CSS?.supports?.('field-sizing', 'content') ?? false;

function autoSizeTextarea(ta) {
    if (SUPPORTS_FIELD_SIZING || !ta || ta.tagName !== 'TEXTAREA') return;
    const cs = getComputedStyle(ta);
    const border = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
    ta.style.height = 'auto';
    ta.style.height = (cs.boxSizing === 'border-box' ? ta.scrollHeight + border : ta.scrollHeight) + 'px';
}

function setTextareaAutoHeight() {
    if (SUPPORTS_FIELD_SIZING) return;
    document.querySelectorAll('textarea').forEach(autoSizeTextarea);
    document.addEventListener('input', e => autoSizeTextarea(e.target));
    new MutationObserver(mutations => mutations.forEach(m => m.addedNodes.forEach(node => {
        if (node.nodeType !== 1) return;
        if (node.tagName === 'TEXTAREA') autoSizeTextarea(node);
        node.querySelectorAll?.('textarea').forEach(autoSizeTextarea);
    }))).observe(document.body, { childList: true, subtree: true });
    // Wert per JS gesetzt (z. B. Wiederholung übernehmen): Höhe bei Fokus/Änderung nachziehen
    document.addEventListener('change', e => autoSizeTextarea(e.target));
    document.addEventListener('focusin', e => autoSizeTextarea(e.target));
}

/* Barrierefreiheit für Formulare:
   - verbindet <label> in div.editor/.formField mit dem folgenden Feld (for/id), wo das fehlt
   - Felder ohne Namen bekommen das Label als aria-label */
var _formFieldSeq = 0;
function initForms(root = document) {
    root.querySelectorAll(':is(div.editor, .formField, #dialog) label:not([for])').forEach(label => {
        if (label.querySelector('input, select, textarea')) return;      // Feld im Label: schon verbunden
        let field = label.nextElementSibling;
        while (field && field.matches('input[type=hidden], br')) field = field.nextElementSibling;
        if (!field) return;
        if (!field.matches('input, select, textarea')) field = field.querySelector?.(':scope > :is(input:not([type=hidden]), select, textarea)');
        if (!field) return;
        if (!field.id) field.id = 'ff-' + (++_formFieldSeq);
        label.htmlFor = field.id;
    });
    root.querySelectorAll('search-select').forEach(ss => {
        const label = ss.parentElement?.querySelector(':scope > label');
        const btn = ss.querySelector('.ss-button');
        if (label && btn && !btn.hasAttribute('aria-labelledby') && !btn.hasAttribute('aria-label')) {
            label.id ||= 'ffl-' + (++_formFieldSeq);
            btn.setAttribute('aria-labelledby', label.id);
        }
    });
    // Icon-Buttons ohne Text: title als Name verwenden
    root.querySelectorAll('button, a.button').forEach(b => {
        if (b.hasAttribute('aria-label') || b.textContent.trim()) return;
        if (b.title) b.setAttribute('aria-label', b.title);
    });
    initDataHref(root);
}

function fullwidth(el) {
    const style = getComputedStyle(el);
    return el.offsetWidth +
        parseFloat(style.marginLeft) +
        parseFloat(style.marginRight);
}

function fullheight(el) {
    const style = getComputedStyle(el);
    return el.offsetHeight +
        parseFloat(style.marginTop) +
        parseFloat(style.marginBottom);
}

function selectCheckbox(selector) {
    $(selector).each(function() {
        $(this).prop('checked', 'checked');
    })
}

function unselectCheckbox(selector) {
    $(selector).each(function() {
        $(this).removeProp('checked');
    })
}

function isChecked(selector) {
    return $(selector).prop('checked');
}

function debounce(func, wait) {
    let timeout;
    return function(...args) {
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(this, args), wait);
    };
}

function adjustGrowYElements() {
    document.querySelectorAll('.grow-y').forEach(el => {
        const s = window.getComputedStyle(el);
        const b = parseFloat(s.marginBottom) || 0;
        const h = window.innerHeight - el.getBoundingClientRect().top - b;
        Object.assign(el.style, {
            maxHeight: Math.floor(h) + 'px',
            overflowY: 'auto',
            boxSizing: 'border-box'
        });

        if (el.tagName === 'TBODY') {
            el.style.display = 'block';
            el.querySelectorAll('tr').forEach(r => {
                Object.assign(r.style, { display: 'table', width: '100%', tableLayout: 'fixed' });
            });
        }
    });
}

async function initComponents(container){
    const scope = container ? $(container) : $(document);
    const initElements = scope.find('[data-js-init]').addBack('[data-js-init]');
    for (const el of initElements) {
        const $el = $(el);
        const funcName = $el.data('js-init');
        const initFunc = funcName.split('.').reduce((obj, prop) => obj && obj[prop], window);

        if (el.getAttribute("data-get-back")) getBack();
        let title = el.getAttribute("data-title") ?? el.getAttribute("title");
        if (title) {
            set_breadcrumb(title);
        }

        if (typeof initFunc === 'function') {
            try {
                await initFunc($el);
                initForms(el);

                $el.removeAttr('data-js-init');
                $el.attr('data-js-initialized', funcName);
            } catch (error) {
                console.error(`Fehler bei der Initialisierung von "${funcName}" auf Element:`, el, error);
            }
        } else {
            console.log(`Warnung: Initialisierungs-Funktion "${funcName}" wurde nicht gefunden.`);
        }
    }
}

async function setupComponents(container) {
    $('body').css("visibility", "hidden");
    Session.init();

    appendHistory();
    initLabels();
    setInputAutoWidth();
    $('.scrollable').focus();
    formatDates();

    // rotate on click (for up/down lists)
    $(document).on('click', '.toggle-rotate', function() {
        $(this).toggleClass('rotated');
    });

    initComponents(container);

    const observer = new ResizeObserver(() => adjustGrowYElements());
    document.querySelectorAll('.grow-y').forEach(el => {
        if (el.parentElement) observer.observe(el.parentElement);
        observer.observe(el);
    });
    adjustGrowYElements();
    $(window).resize(() => debounce(adjustGrowYElements, 500));
    setTabs('#tabs');
    initForms();
    setTextareaAutoHeight();
    $('body').css("visibility", "visible");
}

function assert(input) {
    if (typeof input === "number") {
      if (input < 0) throw new Error(`Invalid ${name}: ${input}`);
      return;
    }
    for (const [key, value] of Object.entries(input)) {
      if (value < 0) throw new Error(`Invalid ${key}: ${value}`);
    }
}

document.addEventListener("DOMContentLoaded",async function() {
    await setupComponents();

    Nav.init();
    renderPageHead();
    labelBackButton();
    initKeyboard();
});
