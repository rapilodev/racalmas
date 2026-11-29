if (window.namespace_default_js) throw "stop"; window.namespace_default_js = true;
"use strict";

if (!customElements.get('tool-tip')) {
  const tooltipStyle = new CSSStyleSheet();
  tooltipStyle.replaceSync(`
    :host {
      display: inline-block;
      position: relative;
    }

    .tooltip-box {
      position: fixed; /* Prevents overflow cropping */
      z-index: 999999;
      pointer-events: none;
      white-space: nowrap;
      
      display: block;
      padding: 8px 14px; 
      background: #666;
      color: #ffffff;
      border-radius: 6px;
      font-size: 0.875rem;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
      
      opacity: 0.0;
      transform: translateY(4px);
      transition: opacity 0.5s ease, transform 0.5s ease;
    }

    .tooltip-box.visible {
      opacity: 1;
      transform: translateY(0);
    }
  `);

  class ToolTip extends HTMLElement {
    #tipEl = null;
    #shouldShowVisual = false;

    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this.shadowRoot.adoptedStyleSheets = [tooltipStyle];
      this.shadowRoot.innerHTML = `<slot></slot>`;
    }

    connectedCallback() {
      const trigger = this.firstElementChild;
      const tipText = this.getAttribute('text');
      
      if (!trigger || !tipText) return;

      const visibleText = trigger.textContent.trim();
      const hasVisibleText = visibleText.length > 0;
      const hasAriaLabel = trigger.hasAttribute('aria-label');

      const tipId = `tip-${Math.random().toString(36).slice(2, 10)}`;

      this.#tipEl = document.createElement('div');
      this.#tipEl.id = tipId;
      this.#tipEl.className = 'tooltip-box';
      this.#tipEl.role = 'tooltip';
      this.#tipEl.textContent = tipText;
      this.shadowRoot.appendChild(this.#tipEl);

      if (!hasVisibleText && !hasAriaLabel) {
        this.#shouldShowVisual = true;
        trigger.setAttribute('aria-labelledby', tipId);
        trigger.setAttribute('title', tipText); // Native fallback
      } else {
        this.#shouldShowVisual = false;
        trigger.setAttribute('aria-describedby', tipId);
      }

      if (this.#shouldShowVisual) {
        this.addEventListener('mouseenter', () => this.#showTooltip());
        this.addEventListener('mouseleave', () => this.#hideTooltip());
        this.addEventListener('focusin', () => this.#showTooltip());
        this.addEventListener('focusout', () => this.#hideTooltip());
      }
    }

    #showTooltip() {
      if (!this.#tipEl || !this.#shouldShowVisual) return;

      const trigger = this.firstElementChild;
      const triggerRect = trigger.getBoundingClientRect();
      
      this.#tipEl.style.display = 'block';
      const tipRect = this.#tipEl.getBoundingClientRect();

      const gap = 8;
      const spaceAtTop = triggerRect.top - tipRect.height - gap;
      
      let topPosition;
      let leftPosition = triggerRect.left + (triggerRect.width / 2) - (tipRect.width / 2);

      if (spaceAtTop < 0) {
        topPosition = triggerRect.bottom + gap;
      } else {
        topPosition = triggerRect.top - tipRect.height - gap;
      }

      this.#tipEl.style.top = `${topPosition}px`;
      this.#tipEl.style.left = `${leftPosition}px`;
      
      requestAnimationFrame(() => {
        this.#tipEl.classList.add('visible');
      });
    }

    #hideTooltip() {
      if (!this.#tipEl) return;
      this.#tipEl.classList.remove('visible');
    }

    disconnectedCallback() {
      this.#tipEl?.remove();
    }
  }

  customElements.define('tool-tip', ToolTip);
}


if (!customElements.get('search-input')) {
    // <search-input> — Attributes: placeholder, value, label
    // Callbacks: onSearch(q), onInput(q), onClear() — Events: "search", "input", "clear"
    class SearchInput extends HTMLElement {
      static observedAttributes = ['placeholder', 'value', 'label'];
      #i; #clr; #btn; #onSearch = null;
      onInput = null; onClear = null;

      get onSearch() { return this.#onSearch }
      set onSearch(fn) { this.#onSearch = typeof fn === 'function' ? fn : null; this.#syncBtn() }

      constructor() {
        super();
        this.attachShadow({ mode: 'open' }).innerHTML = `<style>
      :host{display:inline-block;width:100%;font-family:system-ui,sans-serif}
      .w{display:flex;align-items:center;border:1px solid #b0bec5;border-radius:4px;overflow:hidden;background:#fff;height:34px;transition:border-color .15s,box-shadow .15s}
      .w:focus-within{border-color:#26a69a;box-shadow:0 0 0 2px rgba(38,166,154,.2)}
      .ic{display:flex;align-items:center;padding:0 8px;color:#90a4ae;pointer-events:none;flex-shrink:0}
      .ic svg{width:15px;height:15px}
      input{flex:1;border:none;outline:none;padding:0 2px;font-size:13px;color:#212121;background:transparent;min-width:0}
      input::placeholder{color:#90a4ae}
      input::-webkit-search-cancel-button{display:none}
      .clr{display:flex;align-items:center;justify-content:center;width:24px;height:24px;margin-right:2px;border:none;border-radius:50%;background:transparent;color:#90a4ae;cursor:pointer;flex-shrink:0;transition:background .15s,color .15s,opacity .15s,transform .15s;opacity:0;pointer-events:none}
      .clr.on{opacity:1;pointer-events:auto}
      .clr:hover{background:#eceff1;color:#546e7a}
      .clr:active,.btn:active{transform:scale(.92)}
      .clr svg{width:13px;height:13px;stroke-width:2.5}
      .btn{display:flex;align-items:center;justify-content:center;width:34px;height:34px;flex-shrink:0;border:none;border-left:1px solid #b0bec5;background:#e3f2fd;color:#1976d2;cursor:pointer;transition:background .15s,color .15s}
      .btn:hover{background:#1976d2;color:#fff}
      .btn.hidden{display:none}
      .btn svg{width:15px;height:15px;stroke-width:2.5}
    </style>
    <div class="w" part="wrapper">
      <span class="ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></span>
      <input part="input" type="search" autocomplete="off" spellcheck="false"/>
      <button class="clr" part="clear" type="button" aria-label="Eingabe löschen"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
      <button class="btn hidden" part="button" type="button" aria-label="Suche starten"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg></button>
    </div>`;
      }

      connectedCallback() {
        this.#i   = this.shadowRoot.querySelector('input');
        this.#clr = this.shadowRoot.querySelector('.clr');
        this.#btn = this.shadowRoot.querySelector('.btn');
        this.#i.placeholder = this.getAttribute('placeholder') ?? 'Suche';
        this.#i.value       = this.getAttribute('value') ?? '';
        this.#i.setAttribute('aria-label', this.getAttribute('label') ?? 'Suche');
        this.#i.addEventListener('input',   () => { this.#syncClr(); this.#emit('input') });
        this.#i.addEventListener('keydown', e => e.key === 'Enter' && this.#emit('search'));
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
        if (n === 'label')       this.#i.setAttribute('aria-label', v ?? 'Suche');
      }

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

if (!customElements.get('enhanced-select')) {
    class SearchSelect extends HTMLElement {
      constructor() {
        super();
        this._realSelect = null;
        this._btnText = null;
      }
      get value() { return this._realSelect?.value; }
      set value(val) { 
        if (this._realSelect) {
          this._realSelect.value = val;
          this._realSelect.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
      connectedCallback() {
        const originalOptions = Array.from(this.querySelectorAll('option'));
        this._realSelect = document.createElement('select');
        for (let attr of this.attributes) this._realSelect.setAttribute(attr.name, attr.value);
        this._realSelect.style.display = "none";
        this._realSelect.innerHTML = originalOptions.map(o => o.outerHTML).join('');
        this.innerHTML = `
          <style>search-select{z-index:999;}</style>
          <div style="position:relative; width:100%;z-index:999">
            <div id="btn" style="border:1px solid #ccc; padding:8px; cursor:pointer; background:#fff; border-radius:4px; display:flex; justify-content:space-between;">
              <span></span><small style="opacity:0.3">▼</small>
            </div>
            <div id="drop" style="display:none; top:100%; left:0; right:0; border:1px solid #ccc; background:#fff; box-shadow:0 2px 5px rgba(0,0,0,0.1);">
              <input type="text" id="sch" placeholder="Search..." style="width:100%; box-sizing:border-box; padding:8px; border:0; border-bottom:1px solid #eee; outline:none;">
              <div id="list" style="max-height:20rem; overflow-y:auto;">
                ${originalOptions.map(o => `<div data-val="${o.value}" style="padding:8px; cursor:pointer;" class="opt">${o.text}</div>`).join('')}
              </div>
            </div>
          </div>`;

        this.prepend(this._realSelect);
        const btn = this.querySelector('#btn'), drop = this.querySelector('#drop');
        const sch = this.querySelector('#sch'), items = [...this.querySelectorAll('.opt')];
        this._btnText = btn.querySelector('span');

        const updateUI = () => {
          const opt = this._realSelect.options[this._realSelect.selectedIndex];
          this._btnText.innerText = opt ? opt.text : 'Select...';
        };
        updateUI();
        this._realSelect.onchange = updateUI;
        btn.onclick = () => {
          drop.style.display = drop.style.display === 'none' ? 'block' : 'none';
          if(drop.style.display === 'block') sch.focus();
        };
        sch.oninput = () => {
          const v = sch.value.toLowerCase();
          items.forEach(i => i.style.display = i.innerText.toLowerCase().includes(v) ? 'block' : 'none');
        };
        items.forEach(i => i.onclick = () => {
          this.value = i.dataset.val; // Uses the setter above
          drop.style.display = 'none';
          sch.value = '';
          items.forEach(el => el.style.display = 'block');
        });
        document.addEventListener('click', e => { if(!this.contains(e.target)) drop.style.display = 'none'; });
      }
      val(v) {
        if (v === undefined) return this.value;
        this.value = v;
        return this;
      }
    }
    customElements.define('search-select', SearchSelect);
} // search-select end

// <sprite-icon name="help"> support
if (!customElements.get('sprite-icon')) {
    class SpriteIcon extends HTMLElement {
        static get observedAttributes() {
            return ['name'];
        }
    
        connectedCallback() {
            this.renderIcon();
        }
    
        attributeChangedCallback(attrName, oldValue, newValue) {
            if (attrName === 'name' && oldValue !== newValue) {
                this.renderIcon();
            }
        }
    
        renderIcon() {
            const iconName = this.getAttribute('name');
            if (!iconName) return;
            this.innerHTML = '';
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.setAttribute('role', 'img');
            svg.setAttribute('aria-hidden', 'true');
            if (this.className) svg.setAttribute('class', this.className);
            const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
            use.setAttributeNS('http://www.w3.org/1999/xlink', 'href', `icons/sprite.svg#icon-${iconName}`);
            svg.appendChild(use);
            this.appendChild(svg);
        }
    }
    customElements.define('sprite-icon', SpriteIcon);
    // use it as <sprite-icon name="save">…</sprite-icon>
}

if (!customElements.get('link-button')) {
    class LinkButton extends HTMLButtonElement {
      connectedCallback() {
        this.style.cursor = 'pointer';
        if (!this.getAttribute('role')) this.setAttribute('role', 'link');
        const handleNavigation = (event) => {
          const url = this.getAttribute('data-href');
          if (!url) return;
          const isMiddleClick = event.button === 1;
          const isPrimaryWithModifiers = event.button === 0 && (event.ctrlKey || event.metaKey || event.shiftKey);
    
          if (isMiddleClick || isPrimaryWithModifiers) {
            window.open(url, '_blank', 'noopener,noreferrer');
            return;
          }
          if (event.button === 0) {
            event.preventDefault();
            window.location.href = url;
          }
        };
        this.addEventListener('click', handleNavigation);
        this.addEventListener('auxclick', handleNavigation);
        this.addEventListener('mousedown', (e) => {
          if (e.button === 1) e.preventDefault();
        });
      }
    }
    customElements.define('link-button', LinkButton, { extends: 'button' });
    // use it as <button is="button-link" data-href="https://google.com">…</button>
}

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
            :host{
                display:inline-block;
                vertical-align:middle;
                --bg:#eee;
                --txt:#222;
                --brd:#ddd;
            }
            @media(prefers-color-scheme:dark){
              :host{
                --bg:#333;
                --txt:#f5f5f5;
                --brd:#444;
              }
            }
            b{
                display:inline-flex;align-items:center;
                background:var(--bg);
                color:var(--txt);
                border:1px solid var(--brd);
                padding:2px 6px;
                border-radius:4px;
                cursor:pointer;
                transition:opacity .1s
            }
            .b:active{
                opacity:0.7;
            }
            .c{
                font-size:1em;
                line-height:1.2;
                user-select:all;
                white-space:nowrap
            }
          </style>
          <div class="b" id="b">
            <span class="c" id="t"><slot></slot></span>
          </div>
        `;
    
        this.shadowRoot.getElementById('b').addEventListener('click', () => {
          const s = window.getSelection();
          const r = document.createRange();
          // Targets the span containing the slot
          r.selectNodeContents(this.shadowRoot.getElementById('t'));
          s.removeAllRanges();
          s.addRange(r);
        });
      }
    }
    customElements.define('copyable-id', CopyableID);
}

function formatDates(root = document) {
    root.querySelectorAll('.fmt-datetime').forEach(el => {
        el.innerHTML = DTF.datetime(el.innerHTML);
    });
    root.querySelectorAll('.fmt-date').forEach(el => {
        el.innerHTML = DTF.date(el.innerHTML);
    });
    root.querySelectorAll('.fmt-time').forEach(el => {
        el.innerHTML = DTF.time(el.innerHTML);
    });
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

function set_studio(id) {
    var url = window.location.href;
    //split by #
    var comment = url.split(/\#/);
    url = comment.shift();
    comment = comment.join('#');
    //split by ?
    var parts = url.split(/\?/);
    url = parts.shift();
    //split by &
    parts = parts.join('?').split(/\&+/);
    var params = [];
    if (parts.length > 0) {
        for (index in parts) {
            //add all name value pairs but studio id
            var pair = parts[index];
            if (!pair.match(/^studio_id=/)) params.push(pair);
        }
    }
    //add studio id
    if (id == null) id = -1;
    if (id == '') id = -1;
    params.push('studio_id=' + id);
    //append parameters to url
    url += '?' + params.join('&');
    if ((comment != null) && (comment != '')) url += '#' + comment;
    window.location = url;
}

function set_project(id) {
    var url = window.location.href;
    //split by #
    var comment = url.split(/\#/);
    url = comment.shift();
    comment = comment.join('#');
    //split by ?
    var parts = url.split(/\?/);
    url = parts.shift();
    //split by &
    parts = parts.join('?').split(/\&+/);
    var params = [];
    if (parts.length > 0) {
        for (index in parts) {
            //add all name value pairs but project id
            var pair = parts[index];
            if (
                (!pair.match(/^project_id=/))
                && (!pair.match(/^studio_id=/))
            ) params.push(pair);
        }
    }
    //add project id
    if (id == null) id = -1;
    if (id == '') id = -1;
    params.push('project_id=' + id);
    //append parameters to url
    url += '?' + params.join('&');
    if ((comment != null) && (comment != '')) url += '#' + comment;
    window.location = url;
}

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
        src: `show-image.cgi?project_id=${project_id}&studio_id=${studio_id}&filename=${filename}&type=icon`
    });
}

function set_breadcrumb(s) {
    document.getElementById('breadcrumb').innerHTML = s;
    document.title = s;    
}

function showError(s) {
    console.log("showError: "+s);
    if ($('#error').length) {
        $('#error').html(s);
    } else {
        showToast(s, { color: "white", background: "red", duration: 30000 })
    }
}

function showInfo(s) {
    if ($('#info').length) {
        $('#info').html(s);
    } else {
        showToast(s, { color: "white", background: "green" })
    }
}

function showWarn(s) {
    if ($('#warn').length) {
        $('#warn').html(s);
    } else {
        showToast(s, { color: "black", background: "yellow" })
    }
}

function createCopyButton(source, { label = "Kopieren", copiedLabel = "Kopiert!" } = {}) {
    return $("<button type='button' class='copy-btn'></button>")
        .text(label)
        .on("click", async function (e) {
            e.stopPropagation();
            const text = typeof source === "function" ? source()
                       : source?.jquery ? source.text()
                       : source instanceof Element ? source.textContent
                       : String(source ?? "");

            try {
                await navigator.clipboard.writeText(text);
            } catch {
                const $tmp = $("<textarea>").val(text).appendTo("body").select();
                document.execCommand("copy");
                $tmp.remove();
            }

            $(this).text(copiedLabel);
            setTimeout(() => $(this).text(label), 1500);
        });
}

function showToast(s, options) {
    console.log("showToast", s)
    $('#toast').remove();
    let duration = options.duration || 1000;
    let color = options.color || "#000";
    let background = options.background || '#ccc';
    $('body').append("<div class='toast' id='toast'>" + s + "</div>");
    $('#toast').hide().css({
        "color": color,
        "background": background,
    }).fadeIn();
    $("#toast").append(createCopyButton(s));
    $('#toast').on("click", () => $('#toast').remove());
    setTimeout(function() {
        $('#toast').fadeOut(
            () => $('#toast').remove()
        );
    }, duration);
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
            if (response.status == 401) {
                showWarn("Session expired");
                window.location.reload();
            }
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

function loadUrl(uri) {
    if (uri.startsWith("/")) {
        // relative to base
        uri = window.location.origin + uri;
    } else if (!uri.startsWith("http")) {
        // relative to directory
        var path = window.location.pathname.replace(/\/$/, "");
        path = path.split("/");
        path.pop();
        uri = window.location.origin + path.join("/") + "/" + uri;
    }
    var url = new URL(uri);
    url.searchParams.append("_", Date.now());
    window.location = url;
    $('body').css('cursor', 'wait');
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
        if (showErrors) {
            showError(error.message);
        }
        console.error(`fetchJson [${method}] ${url}:`, error);
        return null;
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

// trigger action on commit
function commitAction(title, action) {
    if (title == null) { alert("missing title"); return; }
    if (action == null) { alert("missing action"); return; }
    return showDialog({
        title: '<img src="image/alert.svg">' + loc.ask_for_commit + '</p>',
        buttons: {
            OK: function() { action(); },
            Cancel: function() { $(this).closest('div#dialog').hide().remove(); }
        }
    });

}

function showDialog(options) {
    if ($("#dialog").length > 0) $("#dialog").remove();
    $("body").append(
        '<div id="dialog" class="panel">'
        + (options.title ? '<div id="title">' + options.title + '</div>' : '')
        + (options.content ? options.content : '')
        + '</div>'
    );
    var dialog = $('#dialog');
    if (options.width) dialog.css("width", options.width);
    if (options.height) dialog.css("height", options.height);
    if (options.buttons) {
        dialog.append('<div id="buttons">');
        let buttons = $('#dialog #buttons');
        Object.keys(options.buttons).forEach(function(key) {
            var value = options.buttons[key];
            buttons.append("<button>" + key + "</button>");
            var button = $("#dialog button").last();
            button.on("click", value);
            button.addClass('dialog-' + key.toLowerCase().replace(/[^a-zA-Z0-9]/g, '-'))
        });
    }
    if (options.onOpen) options.onOpen();
    return dialog;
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

function getProjectId() {
    return $('#project_id').val();
}

function getStudioId() {
    return $('#studio_id').val();
}

//set project id and studio id
function setMissingUrlParameters() {
    console.log("check");
    var project_id = $('#project_id').val();
    var studio_id = $('#studio_id').val();
    if (project_id == null) project_id = '';
    if (studio_id == null) studio_id = '';
    if (
        (project_id != getUrlParameter('project_id'))
        || (studio_id != getUrlParameter('studio_id'))
    ) {
        var project_id = $('#project_id').val();
        var studio_id = $('#studio_id').val();
        var url = window.location.href;
        if (project_id == null) {
            console.log("check called too fast");
            return;
        }
        if (studio_id == null) {
            console.log("check called too fast");
            return;
        }
        url = setUrlParameter(url, 'project_id', project_id);
        url = setUrlParameter(url, 'studio_id', studio_id);
    }
}

function checkSession() {
    var datetime = $('#logout').attr('expires');
    if (datetime == '') return;

    var date1 = parseDateTime(datetime);
    if (date1 == null) return;
    if (date1.getTime() < 0) return;

    var intervalID = setInterval(
        function() {
            var now = new Date().getTime();

            var expiry = Math.floor((date1.getTime() - now) / 1000);
            $('#logout').attr('title', "session expires in " + expiry + " seconds");

            if (expiry < 120) {
                alert("session expires soon!");
            }

            if (expiry < 0) {
                alert("session expired!");
                clearInterval(intervalID);
            }
        }, 5000
    );
}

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

function setTabs(id) {
    var key = id + ' ul li';
    var i = 0;

    // preselect by URL hash
    var pos = 0;
    $(key).each(function() {
        if (window.location.hash == "#" + $(this).children(":first").attr("href").substr(1))
            pos = i;
        i++
    })

    var i = 0;
    $(key).each(function() {
        var elem = $(this);
        var id = elem.children(":first").attr("href").substr(1);
        if (i == pos) {
            elem.addClass("active");
            $('#' + id).show();
        } else {
            $('#' + id).hide();
            elem.removeClass("active");
        }
        i++;
    });

    $(key).on("click", function() {
        var id2 = $(this).children(":first").attr("href").substr(1);
        $(key).each(function() {
            var elem = $(this);
            var id = elem.children(":first").attr("href").substr(1);
            if (id == id2) {
                $('#' + id).show();
                elem.addClass("active");
            } else {
                $('#' + id).hide();
                elem.removeClass("active");
            }
        });
        return false;
    });
    $(id + ' ul').addClass("tabContainer");
    $(id).show()
    return false;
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

function getTextareaHeight(textarea) {
    textarea.style.height = "auto"; 
    return textarea.scrollHeight + 32; 
}

function setTextareaAutoHeight() {
    document.body.addEventListener("input", function(e) {
        if (e.target.tagName.toLowerCase() === "textarea") {
            e.target.style.height = getTextareaHeight(e.target) + "px";
        }
    });
    const observer = new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
            mutation.addedNodes.forEach((node) => {
                if (node.tagName && node.tagName.toLowerCase() === "textarea") {
                    node.style.height = getTextareaHeight(node) + "px";
                }
                if (node.querySelectorAll) {
                    node.querySelectorAll("textarea").forEach(textarea => {
                        textarea.style.height = getTextareaHeight(textarea) + "px";
                    });
                }
            });
        });
    });
    observer.observe(document.body, { childList: true, subtree: true });
    document.querySelectorAll("textarea").forEach(textarea => {
        textarea.style.height = getTextareaHeight(textarea) + "px";
    });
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
    console.log("initElemnts",initElements)
    for (const el of initElements) {
        const $el = $(el);
        const funcName = $el.data('js-init');
        const initFunc = funcName.split('.').reduce((obj, prop) => obj && obj[prop], window);
        console.log("find "+funcName)

        if (el.getAttribute("data-get-back")) getBack();
        let title = el.getAttribute("data-title");
        if (title) {
            set_breadcrumb(title);
            document.title = title;
        }
        
        if (typeof initFunc === 'function') {
            try {
                console.log("run "+funcName)
                await initFunc($el);
                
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
  //  $('body').css("visibility", "hidden");
    checkSession();
    setMissingUrlParameters();

    /*
//    if (getController() == 'calendar') {
        addBackButton();
        return;
    } else {
        await loadLocalization();
        addBackButton();
    }
    */
   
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
    setTextareaAutoHeight();
//    $('body').css("visibility", "visible");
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
    document.getElementById('bars').addEventListener('click', () => {
        document.getElementById('calcms_nav').classList.toggle('open');
    });


    document.getElementById('sidebar-left-btn').addEventListener('click', function() {
        const sidebars = document.querySelectorAll('.sidebar');
        sidebars[0].classList.add('left');
        sidebars[0].classList.add('glas');
        sidebars[0].classList.toggle('active');
    });

    document.getElementById('sidebar-right-btn').addEventListener('click', function() {
        const sidebars = document.querySelectorAll('.sidebar');
        sidebars[1].classList.add('right');
        sidebars[1].classList.add('glas');
        sidebars[1].classList.toggle('active');
    });
        
    document.querySelector('#content').addEventListener('click', function() {
        document.querySelectorAll('.sidebar').forEach(side => {
            side.classList.remove('active');
        });
    });
    
});

