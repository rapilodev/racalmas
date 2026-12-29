if (window.namespace_image_js) throw "stop";
window.namespace_image_js = true;
"use strict";

/* Bildverwaltung: ein Bild finden oder hochladen und an ein Objekt hängen (Sendung, Sendereihe, Studio, Projekt).
   Ablauf, links nach rechts:
     1. finden     Suche über alle Bilder des Projekts; Filter Studio, Sendereihe, eigene, veröffentlichte
                   oder "Neues Bild hochladen" (Titel Pflicht, Lizenz und Beschreibung optional)
     2. prüfen     Vorschau, Angaben, Voraussetzungen: Titel, Urheber/Lizenz, veröffentlicht
     3. handeln    "Übernehmen": wer das Ziel bearbeiten darf, trägt dabei eine fehlende Lizenz nach;
                   das Bild wird veröffentlicht und übernommen (image.cgi action=assign).
                   Speichern, Veröffentlichen, Depublizieren, Löschen nur mit dem Recht am Bild.
   Doppelte Dateien gibt es nicht: der Dateiname ist die Prüfsumme des Inhalts (image-upload.cgi). */
class ImageManager {
    constructor() {
        this.commitHandler = null;
        this.closeHandler = null;
        this.container = null;
        this.isLoading = false;
        this.images = [];
        this.current = null;     // ausgewähltes Bild
        this.offset = 0;
        this.canAssign = false;  // Recht, das Ziel zu bearbeiten (vom Server)
    }

    $(sel) { return this.container?.querySelector(sel); }

    _btn(icon, text, cb, cls = "") {
        const b = document.createElement("button");
        b.type = "button";
        b.className = cls;
        b.innerHTML = `<sprite-icon name="${icon}"></sprite-icon> `;
        b.append(document.createTextNode(text));
        b.addEventListener("click", e => { e.preventDefault(); cb(e); });
        return b;
    }

    ctx(extra = {}) { return { project_id: this.projectId, studio_id: this.studioId, ...extra }; }

    thumbUrl(filename, type = "thumbs") {
        return imageUrl(this.ctx(), filename, type);
    }

    isPublic(image) { return image?.public == 1; }
    hasLicence(image) { return (image?.licence ?? "").trim().length > 0; }

    // --- öffnen und schließen ---
    async open(options, callback) {
        if (this.isLoading) return;
        this.isLoading = true;
        this.commitHandler = callback;
        this.closeHandler = typeof options.onClose === "function" ? options.onClose : null;   // z.B. Dialog wieder einblenden
        this.target = options.target;
        this.projectId = options.project_id;
        this.studioId = options.studio_id;
        this.seriesId = options.series_id || "";
        this.initialFilename = options.filename || null;
        this.images = [];
        this.current = null;

        this.opener = document.activeElement;       // dorthin kehrt der Fokus zurueck
        const mainContent = document.querySelector("body > #content");
        if (mainContent) mainContent.style.display = "none";
        this.container = document.createElement("div");
        this.container.id = "image-manager";
        document.body.appendChild(this.container);
        this.onKey = (e) => {
            const dlg = document.getElementById("dialog");    // sichtbarer Dialog (z. B. Rückfrage) hat Vorrang
            if (e.key === "Escape" && !e.defaultPrevented && !(dlg && getComputedStyle(dlg).display !== "none")) this.close();
        };
        document.addEventListener("keydown", this.onKey);

        try {
            await this.init();
        } catch (err) {
            console.error("Image Manager failed:", err);
            this.close();
        } finally {
            this.isLoading = false;
        }
    }

    close() {
        const mainContent = document.querySelector("body > #content");
        if (mainContent) mainContent.style.display = "flex";
        this.container?.remove();
        this.container = null;
        if (this.onKey) document.removeEventListener("keydown", this.onKey);
        this.onKey = null;
        const onClose = this.closeHandler;
        this.closeHandler = null;
        if (onClose) onClose();
        if (this.opener?.isConnected && this.opener !== document.body) this.opener.focus();
        this.opener = null;
    }

    async init() {
        await loadLocalization("image");
        const [perms] = await Promise.all([
            getJson("permissions.cgi", this.ctx()),
            loadHtmlFragment({ url: "image.cgi?" + new URLSearchParams({ action: "show", ...this.ctx() }), target: "#image-manager" })
        ]);
        this.permissions = perms ?? {};
        if (!this.container) return;
        this.bindSearch();
        this.bindUpload();
        // mit Sendereihe: zuerst ihre Bilder zeigen (statt einer Textsuche nach dem Namen)
        if (this.seriesId) {
            this.$("#filter-series-label").hidden = false;
            this.$("#filter-series").checked = true;
        }
        await this.search();
        // nichts in der Sendereihe: Filter lösen, damit die Liste nicht leer startet
        if (this.seriesId && this.images.length <= (this.initialFilename ? 1 : 0)) {
            this.$("#filter-series").checked = false;
            await this.search();
        }
    }

    // --- 1. finden ---
    bindSearch() {
        const field = this.$("#search-field");
        if (matchMedia("(pointer: fine)").matches) field.focus({ preventScroll: true });
        let timer;
        field.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => this.search(), 300); });
        field.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); clearTimeout(timer); this.search(); } });
        this.$(".filter").addEventListener("change", () => this.search());
        this.$("#more-images").addEventListener("click", () => this.search(true));
        this.$("#new-image")?.addEventListener("click", () => this.showUpload());
        this.$(".images").addEventListener("keydown", e => {
            if (!["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"].includes(e.key)) return;
            const items = [...this.container.querySelectorAll(".images .image")];
            const i = items.indexOf(document.activeElement);
            const next = items[i + (["ArrowDown", "ArrowRight"].includes(e.key) ? 1 : -1)];
            if (next) { e.preventDefault(); next.focus(); next.click(); }
        });
    }

    searchParams() {
        const q = this.$("#search-field").value.trim();
        const p = { action: "get", ...this.ctx(), target: this.target ?? "", limit: 60 };
        if (q) p.search = q;
        if (this.$("#filter-studio").checked) p.sid = this.studioId;
        if (this.$("#filter-series").checked && this.seriesId) { p.in_series = 1; p.series_id = this.seriesId; }
        if (this.$("#filter-mine").checked) p.mine = 1;
        if (this.$("#filter-public").checked) p.public_only = 1;
        return p;
    }

    async search(more = false) {
        const seq = this.searchSeq = (this.searchSeq ?? 0) + 1;
        if (!more) this.offset = 0;
        const json = await getJson("image.cgi", { ...this.searchParams(), offset: this.offset });
        if (!this.container || seq !== this.searchSeq) return;
        this.canAssign = !!json?.assign;
        let found = json?.images ?? [];
        this.offset += found.length;
        found = [...new Map(found.map(i => [i.filename, i])).values()];   // alte Doppelzeilen je Datei
        if (more) {
            const known = new Set(this.images.map(i => i.filename));
            found = found.filter(i => !known.has(i.filename));
            this.images.push(...found);
        } else {
            this.images = found;
            // aktuelles Bild des Objekts steht vorn, auch wenn es nicht zum Filter passt
            if (this.initialFilename && !this.images.some(i => i.filename === this.initialFilename)) {
                const one = await getJson("image.cgi", { action: "get", ...this.ctx(), filename: this.initialFilename });
                if (!this.container) return;
                if (one?.images?.[0]) this.images.unshift({ ...one.images[0], _current: true, _extra: true });
            }
        }
        this.images.forEach(i => { if (i.filename === this.initialFilename) i._current = true; });
        this.$("#more-images").hidden = !json?.more;
        this.renderList(more ? found : this.images, more);
        // Treffer ohne das vorangestellte aktuelle Bild, das nicht zur Suche passt
        const hits = this.images.filter(i => !i._extra).length;
        this.$("#search-hits").textContent = tr("label_hits", hits + (json?.more ? "+" : ""));
        if (!more) {
            const keep = this.current && this.images.find(i => i.filename === this.current.filename);
            const first = keep ?? this.images.find(i => i._current) ?? this.images[0];
            if (first) this.select(first);
            else if (this.$("#upload-form").hidden) this.showEmpty();   // Hochladen bleibt sonst offen
        }
    }

    statusOf(image) {
        if (this.isPublic(image)) return ["public", tr("status_public")];
        if (!this.hasLicence(image)) return ["no-licence", tr("status_no_licence")];
        return ["private", tr("status_private")];
    }

    renderList(images, append) {
        const list = this.$(".images");
        if (!append) list.innerHTML = "";
        images.forEach(image => {
            const [cls, label] = this.statusOf(image);
            const item = document.createElement("div");
            item.className = "image";
            item.tabIndex = -1;
            item.setAttribute("role", "option");
            item.dataset.filename = image.filename;
            item.title = image.name ?? "";
            item.innerHTML = `<img src="${escapeHtml(this.thumbUrl(image.filename))}" alt="" loading="lazy">`
                + `<span class="image-name">${escapeHtml(image.name ?? "")}</span>`
                + `<span class="image-status ${cls}">${escapeHtml(label)}</span>`
                + (image._current ? `<span class="image-current">${escapeHtml(tr("label_current_image"))}</span>` : "");
            item.addEventListener("click", () => this.select(image));
            list.append(item);
        });
    }

    markActive(filename) {
        this.container.querySelectorAll(".images .image").forEach(el => {
            const on = el.dataset.filename === filename;
            el.classList.toggle("active", on);
            el.setAttribute("aria-selected", on ? "true" : "false");
            el.tabIndex = on ? 0 : -1;
        });
    }

    showEmpty() {
        this.current = null;
        this.$("#image-detail").hidden = true;
        this.$("#upload-form").hidden = true;
        this.$("#image-empty").hidden = false;
        this.renderTools();
    }

    // --- 2. prüfen ---
    select(image) {
        this.current = image;
        this.markActive(image.filename);
        this.$("#upload-form").hidden = true;
        this.$("#image-empty").hidden = true;
        this.$("#image-detail").hidden = false;
        this.$("#image-large").src = this.thumbUrl(image.filename, "images");
        this.$("#image-large").alt = image.name ?? "";
        this.$("#filename").value = image.filename;
        this.$("#name").value = image.name ?? "";
        this.$("#licence").value = image.licence ?? "";
        this.$("#description").value = image.description ?? "";

        const canEdit = !!image.permissions?.update_image;
        // fehlende Lizenz darf auch nachtragen, wer das Ziel bearbeiten darf (wird beim Übernehmen gespeichert)
        const canLicence = canEdit || (this.canAssign && !this.hasLicence(image));
        this.$("#name").readOnly = !canEdit;
        this.$("#description").readOnly = !canEdit;
        this.$("#licence").readOnly = !canLicence;

        const props = this.$("#image-properties");
        props.innerHTML = `${escapeHtml(tr("label_created_at"))} <span class="fmt-datetime">${escapeHtml(image.created_at ?? "")}</span> `
            + `${escapeHtml(tr("label_created_by"))} ${escapeHtml(image.created_by ?? "")}<br>`
            + `${escapeHtml(tr("label_modified_at"))} <span class="fmt-datetime">${escapeHtml(image.modified_at ?? "")}</span> `
            + `${escapeHtml(tr("label_modified_by"))} ${escapeHtml(image.modified_by ?? "")}`;
        if (typeof formatDates === "function") formatDates(props);

        const form = this.$("#image-form");
        form.oninput = () => { this.renderSteps(); this.renderTools(); };
        this.renderSteps();
        this.renderTools();
    }

    // Formularwerte (bei schreibgeschützten Feldern die gespeicherten)
    values() {
        return {
            name: this.$("#name").value.trim(),
            licence: this.$("#licence").value.trim(),
            description: this.$("#description").value,
        };
    }

    isDirty() {
        const c = this.current, v = this.values();
        return !!c && (v.name !== (c.name ?? "").trim() || v.licence !== (c.licence ?? "").trim()
            || v.description !== (c.description ?? ""));
    }

    // Voraussetzungen für die Übernahme als Liste mit Haken
    renderSteps() {
        const ul = this.$("#image-steps");
        const c = this.current, v = this.values();
        if (!c) { ul.innerHTML = ""; return; }
        const steps = [
            [!!v.name, "step_title"],
            [!!v.licence, "step_licence"],
            [this.isPublic(c), this.isPublic(c) ? "step_public" : "step_public_todo"],
        ];
        ul.innerHTML = `<li class="steps-head">${escapeHtml(tr("step_heading"))}</li>` + steps.map(([ok, key]) =>
            `<li class="${ok ? "done" : "open"}">${escapeHtml(tr(key))}</li>`).join("");
    }

    // --- 3. handeln ---
    renderTools() {
        const tools = this.$("#image-tools");
        if (!tools) return;
        tools.innerHTML = "";
        const c = this.current;
        const hint = (key, cls = "") => {
            const p = document.createElement("p");
            p.className = "hint " + cls;
            p.textContent = tr(key);
            tools.append(p);
        };

        if (c) {
            const v = this.values();
            const canEdit = !!c.permissions?.update_image;
            const assign = this._btn("assign", tr("label_assign_to_" + this.target), () => this.assign(), "primary");
            tools.append(assign);
            if (!this.canAssign) { assign.disabled = true; hint("hint_no_assign_right"); }
            else if (!v.name) { assign.disabled = true; hint("error_title_missing", "error"); }
            else if (!this.isPublic(c) && !v.licence) {
                assign.disabled = true;
                hint(this.$("#licence").readOnly ? "hint_licence_by_owner" : "hint_need_licence", "error");
            }
            else if (!this.isPublic(c)) hint("hint_assign_publishes");

            if (canEdit) {
                const save = this._btn("save", tr("button_save_image"), () => this.save());
                save.disabled = !this.isDirty() || !v.name;
                tools.append(save);
                if (this.isPublic(c)) {
                    tools.append(this._btn("private", tr("button_depublish_image"), () => this.depublish()));
                } else {
                    const pub = this._btn("public", tr("button_publish_image"), () => this.publish());
                    pub.disabled = !v.licence || !v.name;
                    tools.append(pub);
                }
            }
            if (c.permissions?.delete_image) {
                tools.append(this._btn("delete", tr("button_delete_image"),
                    () => confirmDelete(tr('ask_delete_image', c.name || c.filename), () => this.remove(c.filename)), "delete"));
            }
        }
        tools.append(this._btn("cancel", tr("button_cancel"), () => this.close(), "text cancel"));
    }

    async post(params) {
        return postJson("image.cgi", { ...this.ctx(), ...params });
    }

    // nach dem Speichern: Bild neu laden und in der Liste ersetzen
    async reload(filename) {
        const json = await getJson("image.cgi", { action: "get", ...this.ctx(), filename });
        const image = json?.images?.[0];
        if (!image || !this.container) return null;
        const i = this.images.findIndex(x => x.filename === filename);
        if (i > -1) { Object.assign(image, { _current: this.images[i]._current, _extra: this.images[i]._extra }); this.images[i] = image; }
        else this.images.unshift(image);
        this.renderList(this.images);
        this.select(image);
        return image;
    }

    async save(extra = {}) {
        const v = this.values();
        const res = await this.post({ action: "save", filename: this.current.filename, ...v,
            public: this.isPublic(this.current) ? 1 : 0, ...extra });
        if (!res) return false;
        // depubliziert, aber ein anderes Projekt hat das Bild veröffentlicht: die Datei bleibt online
        showInfo(tr(res.still_public ? "label_still_public" : "label_saved"));
        await this.reload(this.current.filename);
        return true;
    }

    publish() { return this.save({ public: 1 }); }

    // vor dem Depublizieren zeigen, wo das Bild verwendet wird
    async depublish() {
        const c = this.current;
        const json = await getJson("image.cgi", { action: "usage", ...this.ctx(), filename: c.filename });
        const u = json?.usage ?? {};
        const used = ["events", "series", "studios", "projects"].filter(k => +u[k] > 0)
            .map(k => tr("usage_" + k, u[k])).join(", ");
        showDialog({
            title: '<div class="commit-ask"><sprite-icon name="private"></sprite-icon><div>'
                + `<b>${escapeHtml(c.name || c.filename)}</b><br>`
                + escapeHtml(used ? tr("ask_depublish_used", used) : tr("ask_depublish_unused")) + "</div></div>",
            role: "alertdialog",
            buttons: {
                [tr("button_depublish_image")]: async () => { closeDialog(); await this.save({ public: 0 }); },
                [tr("button_cancel")]: () => closeDialog(),
            },
        });
    }

    // Übernehmen: fehlende Lizenz nachtragen und veröffentlichen (Rückfrage), dann ans Objekt hängen
    async assign() {
        const c = this.current, v = this.values();
        const run = async () => {
            if (c.permissions?.update_image && this.isDirty()) {
                if (!await this.save()) return;
            }
            const res = await this.post({ action: "assign", filename: c.filename, target: this.target, licence: v.licence });
            if (!res?.image) return;
            const commit = this.commitHandler;
            this.close();
            commit?.(res.image);
        };
        if (this.isPublic(c)) return run();
        showDialog({
            title: '<div class="commit-ask"><sprite-icon name="public"></sprite-icon><div>'
                + `<b>${escapeHtml(v.name || c.filename)}</b><br>`
                + escapeHtml(tr("ask_publish_assign", v.licence)) + "</div></div>",
            role: "alertdialog",
            buttons: {
                [tr("button_publish_assign")]: async () => { closeDialog(); await run(); },
                [tr("button_cancel")]: () => closeDialog(),
            },
            icons: { [tr("button_publish_assign")]: "assign" },
        });
    }

    async remove(filename) {
        const res = await this.post({ action: "delete", filename });
        if (!res) return;
        this.current = null;
        await this.search();
    }

    // --- neues Bild ---
    bindUpload() {
        const form = this.$("#upload-form");
        const input = this.$("#upload-file");
        const zone = this.$("#drop-zone");
        const setFile = file => {
            if (!file) return;
            if (!file.type.startsWith("image/")) { showError(tr("error_not_an_image")); return; }
            this.file = file;
            const img = this.$("#upload-preview");
            img.src = URL.createObjectURL(file);
            img.hidden = false;
            this.$("#upload-file-label").textContent = file.name;
            this.renderUploadTools();
            this.$("#upload-name").focus();
        };
        input.addEventListener("change", () => { setFile(input.files?.[0]); input.value = ""; });
        zone.addEventListener("click", () => input.click());
        zone.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
        zone.addEventListener("dragover", e => { e.preventDefault(); zone.classList.add("drag"); });
        zone.addEventListener("dragleave", e => { if (!zone.contains(e.relatedTarget)) zone.classList.remove("drag"); });
        zone.addEventListener("drop", e => { e.preventDefault(); zone.classList.remove("drag"); setFile(e.dataTransfer?.files?.[0]); });
        form.addEventListener("input", () => this.renderUploadTools());
    }

    showUpload() {
        this.current = null;
        this.markActive(null);
        this.file = null;
        const form = this.$("#upload-form");
        form.reset();
        this.$("#upload-preview").hidden = true;
        this.$("#upload-file-label").innerHTML = `<sprite-icon name="upload"></sprite-icon> ${escapeHtml(tr("label_choose_file"))}`;
        this.$("#image-detail").hidden = true;
        this.$("#image-empty").hidden = true;
        form.hidden = false;
        this.$("#drop-zone").focus();
        this.renderUploadTools();
    }

    renderUploadTools() {
        const tools = this.$("#image-tools");
        tools.innerHTML = "";
        const name = this.$("#upload-name").value.trim();
        const up = this._btn("upload", tr("button_upload_image"), () => this.upload(), "primary");
        up.disabled = !this.file || !name;
        tools.append(up);
        if (!this.file || !name) {
            const p = document.createElement("p");
            p.className = "hint";
            p.textContent = tr(!this.file ? "hint_choose_file" : "error_title_missing");
            tools.append(p);
        }
        tools.append(this._btn("cancel", tr("button_cancel"), () => {
            this.$("#upload-form").hidden = true;
            const back = this.images.find(i => i._current) ?? this.images[0];
            back ? this.select(back) : this.showEmpty();
        }, "text cancel"));
    }

    async upload() {
        const name = this.$("#upload-name").value.trim();
        if (!this.file || !name) return;
        const fd = new FormData();
        Object.entries({ ...this.ctx(), action: "upload", json: 1, name,
            licence: this.$("#upload-licence").value.trim(), description: this.$("#upload-description").value })
            .forEach(([k, v]) => fd.append(k, v));
        fd.append("upload", this.file, this.file.name);
        const res = await fetch("image-upload.cgi", { method: "POST", body: fd });
        const result = await res.json().catch(() => ({}));
        if (!res.ok || result.error) { showError(result.error || res.statusText); return; }
        showInfo(tr(result.existing ? "label_upload_existing" : "label_uploaded"));
        this.$("#upload-form").hidden = true;
        // Filter zurücksetzen, damit das Bild in der Liste steht, und es auswählen
        this.$("#search-field").value = "";
        this.container.querySelectorAll(".filter input").forEach(el => { el.checked = false; });
        this.current = { filename: result.filename };
        await this.search();
        if (!this.images.some(i => i.filename === result.filename)) await this.reload(result.filename);
    }
}

window.ImageManager = new ImageManager();

function registerImageHandler() {
    document.querySelectorAll("button.select-image").forEach((btn) => {
        if (btn.dataset.hasImageHandler) return;
        btn.dataset.hasImageHandler = "true";
        btn.addEventListener("click", () => {
            window.ImageManager.open(btn.dataset, (image) => {
                const parent = btn.closest("div");
                const hiddenInput = parent.querySelector("input.image");
                const previewImg = parent.querySelector("#imagePreview");
                if (hiddenInput) hiddenInput.value = image.filename;
                if (previewImg) previewImg.src = imageUrl(btn.dataset, image.filename);
                btn.dataset.filename = image.filename;
            });
        });
    });
}

window.calcms = window.calcms || {};
window.calcms.init_image = async function(el) { await loadLocalization("image"); registerImageHandler(); };
