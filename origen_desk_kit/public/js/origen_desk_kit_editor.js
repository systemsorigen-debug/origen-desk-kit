frappe.provide("origen_desk_kit");

/*
 * "Customize Desk" visual editor. Draft-based, not DOM-as-source-of-truth:
 * opening the editor snapshots the active theme into an in-memory draft;
 * every control change mutates only the draft and re-renders the live page
 * from it (via origen_desk_kit.apply_theme, the same function the always-on
 * runtime engine uses — one rendering path, not two); nothing reaches the
 * database until Save; Cancel discards the draft and re-renders from the
 * last-saved theme untouched.
 */

/*
 * Draft persistence across page loads.
 *
 * The panel and draft already survive SPA navigation on their own (Frappe swaps
 * the page container, not the navbar or body-level nodes — verified live). What
 * they don't survive is a FULL page load, because the draft lives in memory.
 * sessionStorage is used rather than a URL parameter (?odk=edit) precisely
 * because frappe.router rewrites the URL on every route change, so a query
 * param would be wiped the moment the user clicks anything — whereas
 * sessionStorage survives both SPA navigation and hard reloads, and clears
 * itself when the tab closes, so an abandoned draft never haunts a later
 * session.
 */
const ODK_DRAFT_KEY = "odk_editor_draft";

// Named shadow presets for the toolbar chrome's Panel Shadow select field.
const ODK_SHADOW_VALUES = {
	None: "none",
	Small: "0 1px 4px rgba(0, 0, 0, 0.12)",
	Medium: "-2px 0 12px rgba(0, 0, 0, 0.08)",
	Large: "-4px 0 24px rgba(0, 0, 0, 0.18)",
};

// Fixed, known set of panel sections — mirrors KNOWN_SECTION_KEYS in
// origen_theme_toolbar.py and slot_registry.js's own fixed-known-slots
// philosophy. An unrecognized section_key from a stale/future boot payload
// is simply skipped when building the tab strip, never throws.
const ODK_SECTION_LABELS = {
	colors: () => __("Colors"),
	typography: () => __("Typography"),
	navbar: () => __("Navbar"),
	sidebar: () => __("Sidebar"),
	logo: () => __("Logo"),
	element_styles: () => __("Element Styles"),
	advanced: () => __("Advanced"),
};

origen_desk_kit.editor = {
	is_open: false,
	draft: null,
	theme_name: null,
	panel_el: null,
	// Tab-strip state — survives re-renders within one panel session (Save,
	// theme-chrome refresh, Preview enter/exit) but resets on a fresh open().
	active_tab: null,
	active_advanced_kind: "css",
	active_advanced_scope: "global",
	_config: null,
	_preview_overrides: null,

	persist_session() {
		try {
			sessionStorage.setItem(
				ODK_DRAFT_KEY,
				JSON.stringify({ theme_name: this.theme_name, draft: this.draft })
			);
		} catch (e) {
			// private mode / storage disabled — editing still works, it just
			// won't survive a reload. Never break the editor over this.
		}
	},

	clear_session() {
		try {
			sessionStorage.removeItem(ODK_DRAFT_KEY);
		} catch (e) {
			/* ignore */
		}
	},

	/** Re-open mid-edit after a full page load, with the draft and its preview intact. */
	restore_session() {
		let stored;
		try {
			const raw = sessionStorage.getItem(ODK_DRAFT_KEY);
			if (!raw) return false;
			stored = JSON.parse(raw);
		} catch (e) {
			return false;
		}
		const odk = frappe.boot.odk;
		// Only restore onto the same theme that's still active — if ODK was
		// disabled or the active theme changed in another tab, drop the draft
		// rather than silently previewing a stale one over a different theme.
		if (!odk || !odk.enabled || !odk.theme || !stored || odk.theme.name !== stored.theme_name) {
			this.clear_session();
			return false;
		}
		this.theme_name = stored.theme_name;
		this.draft = stored.draft;
		this.is_open = true;
		this.render_panel();
		this.apply_preview();
		return true;
	},

	open() {
		const odk = frappe.boot.odk;
		// open() is a public entry point, so it carries its own check rather than
		// trusting whichever caller reached it.
		if (!odk || !odk.can_customize) {
			frappe.msgprint(__("You don't have permission to customize Desk."));
			return;
		}
		if (!odk.enabled || !odk.theme) {
			frappe.msgprint(
				__("Origen Desk Kit is disabled, or no theme is active. Set an active theme in Origen Desk Kit Settings first.")
			);
			return;
		}
		this.theme_name = odk.theme.name;
		this.draft = JSON.parse(JSON.stringify(odk.theme));
		this.is_open = true;
		// A fresh open() always starts from the default tab, unlike a re-render
		// mid-session (Save, chrome refresh, Preview) which keeps whatever the
		// admin was looking at.
		this.active_tab = null;
		this.active_advanced_kind = "css";
		this.active_advanced_scope = "global";
		this._preview_overrides = null;
		this.render_panel();
		this.apply_preview();
	},

	cancel() {
		this.is_open = false;
		this.clear_session();
		this.remove_panel();
		// Also exits Preview mode (render_toolbar_preview reuses this same
		// button) — the next real open() resolves toolbar chrome from
		// frappe.boot.odk.toolbar again, not the previewed draft.
		this._preview_overrides = null;
		// Re-render from the last-saved theme, discarding the draft entirely —
		// no frappe.call happens on Cancel.
		origen_desk_kit.apply_theme(frappe.boot.odk && frappe.boot.odk.theme);
	},

	apply_preview() {
		origen_desk_kit.apply_theme(this.draft);
		// Every draft mutation routes through here, so this is the one place
		// that needs to keep the persisted copy in step.
		this.persist_session();
	},

	save() {
		const structural_changed = JSON.stringify(this.draft.layout_config) !== JSON.stringify(frappe.boot.odk.theme.layout_config);
		frappe.call({
			method: "origen_desk_kit.api.save_theme_draft",
			args: { theme: this.theme_name, data: this.draft },
			freeze: true,
			freeze_message: __("Saving theme..."),
			callback: () => {
				frappe.boot.odk.theme = JSON.parse(JSON.stringify(this.draft));
				this.is_open = false;
				this.clear_session();
				this.remove_panel();
				frappe.show_alert({ message: __("Theme saved."), indicator: "green" });
				if (structural_changed) {
					frappe.confirm(
						__("Layout changes (navbar icon order, sidebar) apply most reliably after a reload. Reload now?"),
						() => window.location.reload()
					);
				} else {
					this.apply_preview_from_saved();
				}
			},
		});
	},

	apply_preview_from_saved() {
		origen_desk_kit.apply_theme(frappe.boot.odk.theme);
	},

	reset() {
		frappe.confirm(
			__("This clears colors, font, density and layout for the active theme back to Frappe's own defaults. The theme record itself is kept. Continue?"),
			() => {
				frappe.call({
					method: "origen_desk_kit.api.reset_theme_to_defaults",
					args: { theme: this.theme_name },
					freeze: true,
					callback: () => {
						// Drop the stored draft too, otherwise the reload below
						// would restore the pre-reset draft straight back over
						// the defaults we just wrote.
						this.clear_session();
						window.location.reload();
					},
				});
			}
		);
	},

	remove_panel() {
		if (this.panel_el) {
			this.panel_el.remove();
			this.panel_el = null;
		}
		// Un-hides the floating toggle (see .odk-editing in the stylesheet).
		document.documentElement.classList.remove("odk-editing");
		document.querySelectorAll(".odk-slot-outline").forEach((el) => el.classList.remove("odk-slot-outline"));
	},

	render_panel() {
		this.remove_panel();
		this._config = origen_desk_kit.resolve_toolbar_config(this._preview_overrides);
		const resolved = origen_desk_kit.resolve_slots();
		this._resolved_slots = resolved;

		// Visible, known sections in configured order — an unrecognized/removed
		// section_key from a stale boot payload is skipped, never throws
		// (slot_registry.js's own tolerance for unavailable slots).
		let sections = (this._config.sections || []).filter((s) => s.visible && ODK_SECTION_LABELS[s.section_key]);
		if (!sections.length) sections = [{ section_key: "colors", label: "" }];
		const keys = sections.map((s) => s.section_key);
		if (!this.active_tab || !keys.includes(this.active_tab)) {
			this.active_tab = keys.includes(this._config.default_tab) ? this._config.default_tab : keys[0];
		}

		const tabs_html = `
			<div class="odk-panel-tabs" role="tablist">
				${sections
					.map(
						(s) => `<button type="button" class="odk-panel-tab ${s.section_key === this.active_tab ? "is-active" : ""}" data-tab="${s.section_key}" role="tab">${frappe.utils.escape_html(s.label || ODK_SECTION_LABELS[s.section_key]())}</button>`
					)
					.join("")}
			</div>
			<div class="odk-panel-body" data-region="tab-body">${this._render_tab(this.active_tab, resolved)}</div>
		`;

		const panel = document.createElement("div");
		panel.className = "odk-panel";
		panel.innerHTML = `
			<div class="odk-panel-header odk-panel-drag-handle">
				<h4>${__("Customize Desk")}</h4>
				<div class="odk-panel-subtitle">${__("Customize the Frappe Desk appearance")}</div>
			</div>
			${this._render_body_html(tabs_html)}
			<div class="odk-panel-actions">
				<button class="btn btn-sm btn-danger" data-action="reset">${__("Reset")}</button>
				<div class="odk-panel-actions-right">
					<button class="btn btn-sm btn-default" data-action="cancel">${__("Cancel")}</button>
					<button class="btn btn-sm btn-primary" data-action="save">${__("Save")}</button>
				</div>
			</div>
			${this._config.resizable ? '<div class="odk-resize-handle"></div>' : ""}
		`;
		document.body.appendChild(panel);
		this.panel_el = panel;
		// Hides the floating toggle while the panel is open — the panel has its
		// own Cancel/Save, and the two would otherwise overlap on the right edge.
		document.documentElement.classList.add("odk-editing");
		this._apply_chrome(panel);

		if (this._config.draggable) {
			origen_desk_kit.make_draggable(panel, panel.querySelector(".odk-panel-drag-handle"), "odk:customize-panel-position");
		}
		if (this._config.resizable) {
			const handle = panel.querySelector(".odk-resize-handle");
			if (handle) {
				origen_desk_kit.make_resizable(panel, handle, this._config.remember_position ? "odk:customize-panel-size" : null, {
					minWidth: this._config.panel_min_width,
					maxWidth: this._config.panel_max_width,
					minHeight: this._config.panel_min_height,
					maxHeight: this._config.panel_max_height,
				});
			}
		}

		this._wire_panel_events(panel, resolved);
		this._wire_tab_events(panel, resolved);

		// Toolbar-chrome advanced JS — exactly once per real render (open, Save,
		// Reset, Preview enter/exit). Tab clicks never reach here (they only swap
		// .odk-panel-body via _wire_tab_events), so no extra re-run guard is needed.
		origen_desk_kit.run_toolbar_custom_js(this._config.custom_js_global, panel);
		if (origen_desk_kit.toolbar_route_matches(this._config.page_route)) {
			origen_desk_kit.run_toolbar_custom_js(this._config.custom_js_page, panel);
		}
	},

	/** Applies the resolved toolbar config's chrome (colors/shape/size/font) as
	 * CSS custom properties + inline size on the panel element. Re-callable on
	 * its own (see apply_toolbar_chrome) without rebuilding any DOM. */
	_apply_chrome(panel) {
		const c = this._config;
		const set = (name, value) => {
			if (value !== undefined && value !== null && value !== "") panel.style.setProperty(name, value);
			else panel.style.removeProperty(name);
		};
		set("--odk-panel-bg", c.panel_background);
		set("--odk-panel-text", c.panel_text_color);
		set("--odk-panel-header", c.panel_header_background || c.panel_background);
		set("--odk-panel-border", c.panel_border_color);
		set("--odk-panel-shadow", ODK_SHADOW_VALUES[c.panel_shadow] || null);
		set("--odk-panel-radius", c.panel_radius != null ? `${c.panel_radius}px` : null);
		set("--odk-tab-height", c.tab_height != null ? `${c.tab_height}px` : null);
		set("--odk-tab-radius", c.tab_radius != null ? `${c.tab_radius}px` : null);
		set("--odk-header-height", c.header_height != null ? `${c.header_height}px` : null);
		// --odk-toolbar-font-family, deliberately NOT --odk-font-family: that
		// other variable name is the content theme's own (set on <html> by
		// apply_theme()). Reusing it here meant "Toolbar Font = Default" fell
		// through to whatever font the content theme had chosen instead of a
		// real independent default, since removing an inline override on this
		// element just inherits the ancestor's value for the same variable name.
		if (c.font_family && c.font_family !== "Default (System Font)") {
			origen_desk_kit.ensure_font_loaded(c.font_family);
			const stack = origen_desk_kit.FONT_STACKS[c.font_family];
			set("--odk-toolbar-font-family", stack);
		} else {
			set("--odk-toolbar-font-family", null);
		}
		if (c.panel_width) panel.style.width = `${c.panel_width}px`;
		if (c.panel_height) panel.style.height = `${c.panel_height}px`;

		// Default docked position only applies until the first drag — once a
		// position is saved, make_draggable's own load_position() takes over.
		if (!origen_desk_kit.has_saved_position("odk:customize-panel-position")) {
			origen_desk_kit.apply_default_corner(panel, c);
		}
	},

	/** Chrome-only refresh for an already-open panel (theme flip) — never
	 * rebuilds the tab DOM, so active_tab, active_advanced_kind/scope, scroll
	 * position, and any unsaved draft field values are all left untouched. */
	apply_toolbar_chrome() {
		if (!this.panel_el) return;
		this._config = origen_desk_kit.resolve_toolbar_config(this._preview_overrides);
		this._apply_chrome(this.panel_el);
	},

	_render_tab(key, resolved) {
		const fn = this[`_tab_${key}`];
		return fn ? fn.call(this, resolved) : "";
	},

	_wire_tab_events(panel) {
		panel.querySelectorAll("[data-tab]").forEach((btn) => {
			btn.addEventListener("click", () => {
				if (btn.getAttribute("data-tab") === this.active_tab) return;
				this.active_tab = btn.getAttribute("data-tab");
				panel.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("is-active", b === btn));
				const body = panel.querySelector('[data-region="tab-body"]');
				body.innerHTML = this._render_tab(this.active_tab, this._resolved_slots);
				// Re-wire only what the freshly-rendered tab body needs — the
				// panel-wide listeners (Save/Cancel/Reset/tabs) are unaffected.
				this._wire_panel_events(panel, this._resolved_slots, body);
			});
		});
	},

	/** custom_html (toolbar chrome) wraps the tab strip + active tab body —
	 * never the panel's header/footer, which stay the app's own regardless. */
	_render_body_html(tabs_html) {
		const template = this._config.custom_html && this._config.custom_html.trim();
		if (!template) return tabs_html;
		if (template.includes("<!-- odk:sections -->")) {
			return template.replace("<!-- odk:sections -->", tabs_html);
		}
		return template + tabs_html;
	},

	_tab_colors() {
		return `
			${this._color_row("primary_color", __("Primary"))}
			${this._color_row("accent_color", __("Accent"))}
			${this._color_row("page_background", __("Page Background"))}
			${this._color_row("text_color", __("Text"))}
			<div class="odk-panel-hint">${__("Blank = Frappe's own color. Text auto-picks black/white from Page Background when left blank.")}</div>
		`;
	},

	_tab_typography() {
		return `
			<div class="odk-panel-row">
				<label>${__("Font")}</label>
				<select class="odk-input" data-field="font_family">
					${Object.keys(origen_desk_kit.FONT_STACKS)
						.map((f) => `<option value="${f}" ${this.draft.font_family === f ? "selected" : ""}>${f}</option>`)
						.join("")}
				</select>
			</div>
			<div class="odk-panel-row">
				<label>${__("Font Size")}</label>
				<select class="odk-input" data-field="font_size">
					${["Default (14px)", "12px", "13px", "14px", "15px", "16px", "17px", "18px"]
						.map((s) => `<option value="${s}" ${this.draft.font_size === s ? "selected" : ""}>${s}</option>`)
						.join("")}
				</select>
			</div>
			<div class="odk-panel-row">
				<label>${__("Density")}</label>
				<select class="odk-input" data-field="density">
					${["Compact", "Comfortable", "Spacious"]
						.map((d) => `<option value="${d}" ${this.draft.density === d ? "selected" : ""}>${d}</option>`)
						.join("")}
				</select>
			</div>
			<div class="odk-panel-hint">${__("\"Default\" leaves Frappe's own font/size untouched — nothing is applied unless you pick a value here.")}</div>
		`;
	},

	_tab_navbar(resolved) {
		return `
			${this._color_row("navbar_background", __("Background"))}
			${this._color_row("navbar_text_color", __("Text"))}
			<div class="odk-panel-hint">${__("Text auto-picks black/white from Background when left blank. Also applies to every page's title bar.")}</div>
			<div class="odk-panel-subsection-label">${__("Icons")}</div>
			${this._navbar_icons_html(resolved.navbar_icons)}
		`;
	},

	_tab_sidebar(resolved) {
		return `
			${this._availability_note(resolved.sidebar)}
			${this._color_row("sidebar_background", __("Background"))}
			${this._color_row("sidebar_text_color", __("Text"))}
			<div class="odk-panel-hint">${__("Text auto-picks black/white from Background when left blank.")}</div>
			<div class="odk-panel-row">
				<label>${__("Visible")}</label>
				<input type="checkbox" class="odk-input" data-field="sidebar_visible" ${this._sidebar().visible !== false ? "checked" : ""}>
			</div>
			<div class="odk-panel-row">
				<label>${__("Width (px)")}</label>
				<input type="number" class="odk-input" data-field="sidebar_width" min="160" max="400" value="${this._sidebar().width || 240}">
			</div>
			<div class="odk-panel-row">
				<a href="#" data-action="open-native-sidebar-editor">${__("Reorder sidebar items (native editor)")} &rarr;</a>
			</div>
		`;
	},

	_tab_logo(resolved) {
		return `
			${this._availability_note(resolved.logo)}
			<div class="odk-panel-row">
				<label>${__("Width (px)")}</label>
				<input type="number" class="odk-input" data-field="logo_width" min="16" max="80" value="${this._logo().width || 32}">
			</div>
		`;
	},

	_tab_element_styles() {
		return `
			<button class="btn btn-xs btn-default" data-action="pick-element" style="width:100%;margin-bottom:8px;">
				${__("Pick an element to style")}
			</button>
			<div class="odk-rule-list" data-region="rule-list">${this._rules_html()}</div>
		`;
	},

	/** Nested tabs: CSS|JS, each with Global|Page Specific — restructures the
	 * theme's own existing custom_css/custom_js/page_css/page_js fields (this
	 * is the CONTENT theme's advanced code, unrelated to the toolbar chrome's
	 * own custom_css_global/etc. on the Origen Theme Toolbar doctype, which is
	 * never edited from inside this panel — see origen_theme_toolbar.js). */
	_tab_advanced() {
		const kind = this.active_advanced_kind;
		const scope = this.active_advanced_scope;
		const kind_tabs = ["css", "js"]
			.map((k) => `<button type="button" class="odk-subtab ${k === kind ? "is-active" : ""}" data-advanced-kind="${k}">${k.toUpperCase()}</button>`)
			.join("");
		const scope_tabs = ["global", "page"]
			.map(
				(s) =>
					`<button type="button" class="odk-subtab ${s === scope ? "is-active" : ""}" data-advanced-scope="${s}">${s === "global" ? __("Global") : __("Page Specific")}</button>`
			)
			.join("");

		let body;
		if (kind === "css" && scope === "global") {
			body = `<textarea class="odk-input odk-code-input" data-field="custom_css" rows="8" placeholder="${__("Applied on every Desk page. Scope with .odk-theme where practical.")}">${this.draft.custom_css || ""}</textarea>`;
		} else if (kind === "css" && scope === "page") {
			body = `<div class="odk-panel-hint">${__("This page")}: ${this._current_route_label()}</div>
				<textarea class="odk-input odk-code-input" data-field="page_css" rows="8" placeholder="${__("Applied only while viewing this page.")}">${this._page_style("css")}</textarea>`;
		} else if (kind === "js" && scope === "global") {
			body = `<textarea class="odk-input odk-code-input" data-field="custom_js" rows="8" placeholder="${__("Runs once per page boot.")}">${this.draft.custom_js || ""}</textarea>`;
		} else {
			body = `<div class="odk-panel-hint">${__("This page")}: ${this._current_route_label()}</div>
				<textarea class="odk-input odk-code-input" data-field="page_js" rows="8" placeholder="${__("Re-runs every time this page is opened — write it idempotently.")}">${this._page_style("js")}</textarea>`;
		}

		return `
			<div class="odk-subtabs">${kind_tabs}</div>
			<div class="odk-subtabs">${scope_tabs}</div>
			<div data-region="advanced-body">${body}</div>
			<div class="odk-panel-hint odk-panel-warning">${__("JavaScript runs with administrator-level Desk privileges (same trust level as a Client Script). Use trusted code only.")}</div>
		`;
	},

	_sidebar() {
		return (this.draft.layout_config.slots && this.draft.layout_config.slots.sidebar) || { visible: true, width: 240 };
	},
	_logo() {
		return (this.draft.layout_config.slots && this.draft.layout_config.slots.logo) || { position: "left", width: 32 };
	},

	// "Current Page" CSS/JS read/write against this route's entry in
	// layout_config.page_styles — created on first write, never assumed present.
	_current_route() {
		return origen_desk_kit.get_odk_route_key();
	},
	_current_route_label() {
		// Human-readable, not the raw key ("form/vendor" -> "Form / Vendor") —
		// just enough so the admin isn't staring at a bare route slug while
		// editing what "this page" actually refers to.
		const route = this._current_route();
		if (route === "home") return __("Workspace / Home");
		return route
			.split("/")
			.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
			.join(" / ");
	},
	_page_style(kind) {
		const styles = this.draft.layout_config.page_styles || {};
		const entry = styles[this._current_route()];
		return (entry && entry[kind]) || "";
	},

	_color_row(field, label) {
		return `<div class="odk-panel-row">
			<label>${label}</label>
			<input type="color" class="odk-input" data-field="${field}" value="${this.draft[field] || "#ffffff"}">
		</div>`;
	},

	_availability_note(slot) {
		if (slot && slot.available) return "";
		return `<div class="odk-panel-row" style="color:var(--alert-text-warning,#92660a);font-size:11px;">
			&#9888; ${__("Not available on this Frappe version — control has no effect here.")}
		</div>`;
	},

	_navbar_icons_html(navbarSlot) {
		const order = (this.draft.layout_config.slots.navbar_icons && this.draft.layout_config.slots.navbar_icons.order) || [];
		const visible = new Set((this.draft.layout_config.slots.navbar_icons && this.draft.layout_config.slots.navbar_icons.visible) || order);
		const items = (navbarSlot && navbarSlot.items) || {};
		return `<ul class="odk-sortable-list" id="odk-navbar-sortable">
			${order
				.map((key) => {
					const item = items[key] || { label: key, available: false };
					const hidden = !visible.has(key);
					return `<li data-key="${key}" class="${hidden ? "odk-item-hidden" : ""}" ${item.available ? "" : 'style="opacity:0.4;cursor:not-allowed;"'}>
						<span>${item.available ? "" : "&#9888; "}${item.label || key}</span>
						<input type="checkbox" data-nav-visible="${key}" ${hidden ? "" : "checked"} ${item.available ? "" : "disabled"}>
					</li>`;
				})
				.join("")}
		</ul>`;
	},


	// ---- element rules ------------------------------------------------------

	_rules() {
		if (!Array.isArray(this.draft.layout_config.element_rules)) {
			this.draft.layout_config.element_rules = [];
		}
		return this.draft.layout_config.element_rules;
	},

	_rules_html() {
		const rules = this._rules();
		if (!rules.length) {
			return `<div class="text-muted" style="font-size:11px;">${__("No element styles yet. Pick an element to add one.")}</div>`;
		}
		// Listed in array order because that IS the cascade order — a later rule
		// beats an earlier one at equal specificity.
		return rules
			.map((rule) => {
				const count = origen_desk_kit.count_matches(rule.selector);
				const scope = rule.scope === "global" ? __("everywhere") : __("this page");
				const name = frappe.utils.escape_html(rule.label || rule.selector);
				return `<div class="odk-rule" data-rule-id="${rule.id}">
					<div class="odk-rule-head">
						<input type="checkbox" data-rule-enabled="${rule.id}" ${rule.enabled === false ? "" : "checked"}>
						<span class="odk-rule-label" title="${frappe.utils.escape_html(rule.selector)}">${name}</span>
						<button class="btn btn-xs" data-rule-edit="${rule.id}">&#9998;</button>
						<button class="btn btn-xs" data-rule-delete="${rule.id}">&times;</button>
					</div>
					<div class="odk-rule-meta">${scope} &middot; ${__("matches")} ${count}</div>
				</div>`;
			})
			.join("");
	},

	_refresh_rule_list() {
		const region = this.panel_el && this.panel_el.querySelector('[data-region="rule-list"]');
		if (!region) return;
		region.innerHTML = this._rules_html();
		this._wire_rule_list(region);
	},

	start_pick() {
		origen_desk_kit.picker.start((el) => this.open_rule_dialog(el));
	},

	open_rule_dialog(el, existing_rule) {
		const narrow = existing_rule ? existing_rule.selector : origen_desk_kit.generate_narrow_selector(el);
		const group = el ? origen_desk_kit.generate_group_selector(el) : narrow;
		const rule = existing_rule || {
			id: frappe.utils.get_random(12),
			label: "",
			selector: narrow,
			scope: "global",
			styles: {},
			force: {},
			enabled: true,
		};
		const route_key = origen_desk_kit.get_odk_route_key();
		const THIS_EL = __("This element");
		const ALL_LIKE = __("All elements like this");
		const EVERYWHERE = __("Everywhere");
		const THIS_PAGE = __("This page only");

		const d = new frappe.ui.Dialog({
			title: __("Style element"),
			size: "small",
			fields: [
				{ fieldname: "selector", fieldtype: "Data", label: __("Selector"), default: rule.selector, reqd: 1 },
				{ fieldname: "match_info", fieldtype: "HTML" },
				{
					fieldname: "breadth", fieldtype: "Select", label: __("Applies to"),
					options: [THIS_EL, ALL_LIKE].join("\n"),
					default: rule.selector === group ? ALL_LIKE : THIS_EL,
				},
				{
					fieldname: "scope", fieldtype: "Select", label: __("Where"),
					options: [EVERYWHERE, THIS_PAGE].join("\n"),
					default: rule.scope === "global" ? EVERYWHERE : THIS_PAGE,
					description: __("This page = {0}", [route_key]),
				},
				{ fieldname: "label", fieldtype: "Data", label: __("Name (optional)"), default: rule.label },
				{ fieldname: "sec", fieldtype: "Section Break", label: __("Colors") },
				{ fieldname: "color", fieldtype: "Color", label: __("Text colour"), default: rule.styles["color"] },
				{ fieldname: "background_color", fieldtype: "Color", label: __("Background"), default: rule.styles["background-color"] },
				{ fieldname: "sec_typography", fieldtype: "Section Break", label: __("Typography") },
				{ fieldname: "font_size", fieldtype: "Data", label: __("Font size"), default: rule.styles["font-size"] },
				{ fieldname: "font_weight", fieldtype: "Select", label: __("Font weight"), options: ["", "400", "500", "600", "700"].join("\n"), default: rule.styles["font-weight"] },
				{ fieldname: "col_typography", fieldtype: "Column Break" },
				{
					fieldname: "font_family", fieldtype: "Select", label: __("Font family"),
					options: ["", ...Object.keys(origen_desk_kit.FONT_STACKS)].join("\n"),
					// Stored styles carry the resolved CSS stack, not the label — reverse-
					// lookup which label produced it (blank if a custom stack was typed via
					// Advanced, which still works, just won't populate this dropdown).
					default: Object.keys(origen_desk_kit.FONT_STACKS).find((k) => origen_desk_kit.FONT_STACKS[k] === rule.styles["font-family"]) || "",
				},
				{ fieldname: "line_height", fieldtype: "Data", label: __("Line height"), default: rule.styles["line-height"] },
				{ fieldname: "text_align", fieldtype: "Select", label: __("Text alignment"), options: ["", "left", "center", "right", "justify"].join("\n"), default: rule.styles["text-align"] },
				{ fieldname: "sec2", fieldtype: "Section Break", label: __("Box") },
				{ fieldname: "border_radius", fieldtype: "Data", label: __("Corner radius"), default: rule.styles["border-radius"] },
				{ fieldname: "border_color", fieldtype: "Color", label: __("Border colour"), default: rule.styles["border-color"] },
				{ fieldname: "border_width", fieldtype: "Data", label: __("Border width"), default: rule.styles["border-width"] },
				{ fieldname: "border_style", fieldtype: "Select", label: __("Border style"), options: ["", "solid", "dashed", "dotted", "none"].join("\n"), default: rule.styles["border-style"] },
				{ fieldname: "col2", fieldtype: "Column Break" },
				{ fieldname: "padding", fieldtype: "Data", label: __("Padding"), default: rule.styles["padding"] },
				{ fieldname: "margin", fieldtype: "Data", label: __("Margin"), default: rule.styles["margin"] },
				{ fieldname: "sec_size", fieldtype: "Section Break", label: __("Size") },
				{ fieldname: "width", fieldtype: "Data", label: __("Width"), default: rule.styles["width"] },
				{ fieldname: "col_size", fieldtype: "Column Break" },
				{ fieldname: "height", fieldtype: "Data", label: __("Height"), default: rule.styles["height"] },
				{ fieldname: "sec_visibility", fieldtype: "Section Break", label: __("Visibility") },
				{ fieldname: "display_none", fieldtype: "Check", label: __("Hide this element"), default: rule.styles["display"] === "none" ? 1 : 0 },
				{ fieldname: "col_visibility", fieldtype: "Column Break" },
				{ fieldname: "opacity", fieldtype: "Data", label: __("Opacity (0-1)"), default: rule.styles["opacity"] },
				{ fieldname: "sec3", fieldtype: "Section Break", label: __("Advanced") },
				{
					fieldname: "advanced", fieldtype: "Small Text", label: __("Extra properties"),
					default: this._advanced_text(rule),
					description: __("One per line, property: value. Custom properties (--my-var) allowed. End a line with ! to force it over Frappe's own styling."),
				},
			],
			primary_action_label: existing_rule ? __("Update") : __("Add"),
			primary_action: (values) => {
				const built = this._rule_from_dialog(rule, values, THIS_PAGE);
				if (!built) return;
				d.hide();
				this._refresh_rule_list();
				this.apply_preview();
			},
		});

		// Live match count — the consequence must be visible BEFORE saving.
		// New rules get pick-time self-match guaranteed by element_picker.js now,
		// so a 0-match new-rule selector should be rare — this stays as a visible
		// safety net, not the primary defense.
		const render_match = () => {
			const sel = d.get_value("selector");
			const check = origen_desk_kit.validate_selector(sel);
			const wrapper = d.fields_dict.match_info.$wrapper;
			if (!check.ok) {
				wrapper.html(`<div class="text-danger" style="font-size:11px;">${frappe.utils.escape_html(check.error)}</div>`);
				return;
			}
			const count = origen_desk_kit.count_matches(sel);
			const broad = count > origen_desk_kit.LIMITS.BROAD_WARN_THRESHOLD;
			// This dialog only ever opens against the page the element was just
			// picked on, so for a brand-new rule (not editing an existing one),
			// 0 matches here is diagnostic of a real generation problem — not the
			// expected "different route" case, which only shows up later in the
			// rule-list card. Existing rules keep the plain informational style.
			const suspicious = !existing_rule && count === 0;
			const cls = broad || suspicious ? "text-warning" : "text-muted";
			const tail = broad
				? " — " + __("that's a lot of elements; check this is what you meant")
				: suspicious
					? " — " + __("this doesn't match the element you just picked; check the selector")
					: "";
			wrapper.html(`<div style="font-size:11px;" class="${cls}">${__("Matches")}: <b>${count}</b>${tail}</div>`);
			origen_desk_kit.flash_matches(sel);
		};
		d.fields_dict.selector.$input.on("input", frappe.utils.debounce(render_match, 200));
		d.fields_dict.breadth.$input.on("change", () => {
			d.set_value("selector", d.get_value("breadth") === ALL_LIKE ? group : narrow);
			render_match();
		});
		d.show();
		render_match();
	},

	_advanced_text(rule) {
		const known = [
			"color", "background-color", "font-size", "font-weight", "font-family", "line-height", "text-align",
			"border-radius", "border-color", "border-width", "border-style", "padding", "margin",
			"width", "height", "display", "opacity",
		];
		return Object.keys(rule.styles || {})
			.filter((k) => !known.includes(k))
			.map((k) => `${k}: ${rule.styles[k]}${(rule.force || {})[k] ? " !" : ""}`)
			.join("\n");
	},

	_rule_from_dialog(rule, values, this_page_label) {
		const styles = {};
		const force = {};
		const put = (prop, val) => {
			if (val !== undefined && val !== null && String(val).trim() !== "") styles[prop] = String(val).trim();
		};
		put("color", values.color);
		put("background-color", values.background_color);
		put("font-size", values.font_size);
		put("font-weight", values.font_weight);
		if (values.font_family) {
			const stack = origen_desk_kit.FONT_STACKS[values.font_family];
			if (stack) {
				put("font-family", stack);
				origen_desk_kit.ensure_font_loaded(values.font_family);
			}
		}
		put("line-height", values.line_height);
		put("text-align", values.text_align);
		put("border-radius", values.border_radius);
		put("border-color", values.border_color);
		put("border-width", values.border_width);
		put("border-style", values.border_style);
		put("padding", values.padding);
		put("margin", values.margin);
		put("width", values.width);
		put("height", values.height);
		put("opacity", values.opacity);
		if (values.display_none) styles["display"] = "none";

		for (const line of (values.advanced || "").split("\n")) {
			const text = line.trim();
			if (!text) continue;
			const idx = text.indexOf(":");
			if (idx === -1) {
				frappe.msgprint(__("Couldn't read '{0}' — use property: value", [text]));
				return null;
			}
			const prop = text.slice(0, idx).trim();
			let val = text.slice(idx + 1).trim();
			if (val.endsWith("!")) {
				force[prop] = true;
				val = val.slice(0, -1).trim();
			}
			const check = origen_desk_kit.validate_declaration(prop, val);
			if (!check.ok) {
				frappe.msgprint(check.error);
				return null;
			}
			styles[prop] = val;
		}

		rule.selector = (values.selector || "").trim();
		rule.label = (values.label || "").trim();
		rule.scope = values.scope === this_page_label ? { route: origen_desk_kit.get_odk_route_key() } : "global";
		rule.styles = styles;
		rule.force = force;

		const verdict = origen_desk_kit.validate_rule(rule);
		if (!verdict.ok) {
			frappe.msgprint(verdict.error);
			return null;
		}
		const rules = this._rules();
		if (!rules.find((r) => r.id === rule.id)) {
			if (rules.length >= origen_desk_kit.LIMITS.MAX_RULES) {
				frappe.msgprint(__("You've reached the maximum of {0} element styles.", [origen_desk_kit.LIMITS.MAX_RULES]));
				return null;
			}
			rules.push(rule);
		}
		return rule;
	},

	_wire_rule_list(region) {
		region.querySelectorAll("[data-rule-enabled]").forEach((el) => {
			el.addEventListener("change", () => {
				const rule = this._rules().find((r) => r.id === el.getAttribute("data-rule-enabled"));
				if (rule) {
					rule.enabled = el.checked;
					this.apply_preview();
				}
			});
		});
		region.querySelectorAll("[data-rule-delete]").forEach((el) => {
			el.addEventListener("click", () => {
				const id = el.getAttribute("data-rule-delete");
				this.draft.layout_config.element_rules = this._rules().filter((r) => r.id !== id);
				this._refresh_rule_list();
				this.apply_preview();
			});
		});
		region.querySelectorAll("[data-rule-edit]").forEach((el) => {
			el.addEventListener("click", () => {
				const rule = this._rules().find((r) => r.id === el.getAttribute("data-rule-edit"));
				if (rule) this.open_rule_dialog(null, rule);
			});
		});
	},

	_wire_panel_events(panel, resolved, root) {
		root = root || panel;

		root.querySelectorAll("[data-field]").forEach((el) => {
			el.addEventListener("input", () => this._on_field_change(el));
			el.addEventListener("change", () => this._on_field_change(el));
		});
		const pick = root.querySelector('[data-action="pick-element"]');
		if (pick) pick.addEventListener("click", () => this.start_pick());
		const ruleRegion = root.querySelector('[data-region="rule-list"]');
		if (ruleRegion) this._wire_rule_list(ruleRegion);

		root.querySelectorAll("[data-advanced-kind]").forEach((btn) => {
			btn.addEventListener("click", () => {
				this.active_advanced_kind = btn.getAttribute("data-advanced-kind");
				this._rerender_advanced(panel, resolved);
			});
		});
		root.querySelectorAll("[data-advanced-scope]").forEach((btn) => {
			btn.addEventListener("click", () => {
				this.active_advanced_scope = btn.getAttribute("data-advanced-scope");
				this._rerender_advanced(panel, resolved);
			});
		});

		// Save/Cancel/Reset/native-sidebar-link live outside the tab body, so
		// they're only ever present (and only need wiring) on the first, full
		// panel render — a tab-body-only re-render's root never contains them.
		if (root === panel) {
			panel.querySelector('[data-action="save"]').addEventListener("click", () => this.save());
			panel.querySelector('[data-action="cancel"]').addEventListener("click", () => this.cancel());
			panel.querySelector('[data-action="reset"]').addEventListener("click", () => this.reset());
		}
		const nativeLink = root.querySelector('[data-action="open-native-sidebar-editor"]');
		if (nativeLink) {
			// Deliberately not a frappe.set_route() deep link — the exact route for
			// Frappe's own sidebar/workspace editor wasn't confirmed against source
			// (unlike everything else in this file), so this points the user to the
			// real, native control instead of risking a route that silently 404s.
			nativeLink.addEventListener("click", (e) => {
				e.preventDefault();
				frappe.msgprint(
					__("Use the Edit button at the bottom of the left sidebar (visible to users who can customize Desk) to reorder or hide workspace items — that's Frappe's own native editor, ODK doesn't duplicate it.")
				);
			});
		}

		root.querySelectorAll("[data-nav-visible]").forEach((el) => {
			el.addEventListener("change", () => {
				const key = el.getAttribute("data-nav-visible");
				const slot = this.draft.layout_config.slots.navbar_icons;
				const visibleSet = new Set(slot.visible || []);
				if (el.checked) visibleSet.add(key);
				else visibleSet.delete(key);
				slot.visible = Array.from(visibleSet);
				this.apply_preview();
			});
		});

		const sortableEl = root.querySelector("#odk-navbar-sortable");
		if (sortableEl && window.Sortable) {
			Sortable.create(sortableEl, {
				animation: 150,
				onEnd: () => {
					const order = Array.from(sortableEl.children).map((li) => li.getAttribute("data-key"));
					this.draft.layout_config.slots.navbar_icons.order = order;
					this.apply_preview();
				},
			});
		}

		if (resolved.sidebar && !resolved.sidebar.available) {
			// already annotated inline via _availability_note — nothing further to do
		}
	},

	/** Re-renders just the Advanced tab's inner body after switching its
	 * CSS/JS or Global/Page-Specific sub-tab — mirrors the outer tab click
	 * handler (_wire_tab_events) at one level deeper. */
	_rerender_advanced(panel, resolved) {
		const body = panel.querySelector('[data-region="tab-body"]');
		if (!body) return;
		body.innerHTML = this._tab_advanced();
		this._wire_panel_events(panel, resolved, body);
	},

	_on_field_change(el) {
		const field = el.getAttribute("data-field");
		let value = el.type === "checkbox" ? el.checked : el.value;

		if (field === "sidebar_visible") {
			this.draft.layout_config.slots.sidebar.visible = value;
		} else if (field === "sidebar_width") {
			this.draft.layout_config.slots.sidebar.width = parseInt(value, 10) || 240;
		} else if (field === "logo_width") {
			this.draft.layout_config.slots.logo.width = parseInt(value, 10) || 32;
		} else if (field === "page_css" || field === "page_js") {
			if (!this.draft.layout_config.page_styles) this.draft.layout_config.page_styles = {};
			const route = this._current_route();
			const entry = this.draft.layout_config.page_styles[route] || { css: "", js: "" };
			entry[field === "page_css" ? "css" : "js"] = value;
			this.draft.layout_config.page_styles[route] = entry;
		} else {
			this.draft[field] = value;
		}
		this.apply_preview();
	},
};

/*
 * Toggle entrypoint. Shown to the Administrator and to anyone holding a role
 * listed in Origen Desk Kit Settings -> Allowed Roles.
 *
 * NOT frappe.ui.toolbar.add_dropdown_button(): that helper resolves its parent
 * via $("#navbar-" + label.toLowerCase()), and a live check against Frappe
 * 16.18.2 found NO #navbar-* dropdown ULs in the redesigned navbar at all (and
 * no Help dropdown) — so that path would have silently never rendered the
 * button, since jQuery no-ops on an empty selection. Instead ODK injects its
 * own button next to a navbar element it has actually confirmed exists, and
 * falls back through several mount points. If every mount point is missing,
 * this degrades silently and the guaranteed entry point remains the
 * "Open Customize Editor" button on the Origen Desk Kit Settings form.
 */
/*
 * Shared drag behavior for the Customize panel and floating toggle — both are
 * position:fixed, viewport-anchored elements. Reuses the caller's existing
 * click handling rather than introducing a second toggle mechanism: a real
 * drag sets el._odk_dragged briefly so the click handler the caller already
 * has can no-op for the click that naturally follows pointerup, without this
 * helper needing to know what "click" means for either element.
 *
 * el: the element being repositioned. handle: the element that starts the
 * drag (may be === el). storage_key: namespaced localStorage key for
 * persistence. Never touches `right`/`bottom` after a drag — once dragged, an
 * element is positioned purely via left/top so there's no conflicting anchor.
 */
origen_desk_kit.make_draggable = function (el, handle, storage_key) {
	const load_position = () => {
		try {
			const raw = localStorage.getItem(storage_key);
			if (!raw) return null;
			const pos = JSON.parse(raw);
			if (typeof pos.left !== "number" || typeof pos.top !== "number") return null;
			return pos;
		} catch (e) {
			return null;
		}
	};
	const save_position = (pos) => {
		try {
			localStorage.setItem(storage_key, JSON.stringify(pos));
		} catch (e) {
			/* storage unavailable or full — position just won't persist */
		}
	};
	const clamp = (left, top) => {
		const rect = el.getBoundingClientRect();
		const max_left = Math.max(0, window.innerWidth - rect.width);
		const max_top = Math.max(0, window.innerHeight - rect.height);
		return { left: Math.min(Math.max(left, 0), max_left), top: Math.min(Math.max(top, 0), max_top) };
	};
	const apply_position = (pos) => {
		el.style.right = "auto";
		el.style.bottom = "auto";
		el.style.left = `${pos.left}px`;
		el.style.top = `${pos.top}px`;
	};

	const saved = load_position();
	if (saved) apply_position(clamp(saved.left, saved.top));
	// No saved position: leave the element's default CSS-anchored position
	// (right/bottom or top/right, whatever the caller's stylesheet sets) alone.

	window.addEventListener("resize", () => {
		const rect = el.getBoundingClientRect();
		if (!rect.width || !rect.height) return; // not currently visible/mounted
		const clamped = clamp(rect.left, rect.top);
		if (clamped.left !== rect.left || clamped.top !== rect.top) apply_position(clamped);
	});

	let start_x, start_y, start_left, start_top, dragging;
	handle.addEventListener("pointerdown", (e) => {
		dragging = false;
		start_x = e.clientX;
		start_y = e.clientY;
		const rect = el.getBoundingClientRect();
		start_left = rect.left;
		start_top = rect.top;
		handle.setPointerCapture(e.pointerId);
	});
	handle.addEventListener("pointermove", (e) => {
		if (start_x === undefined) return;
		const dx = e.clientX - start_x;
		const dy = e.clientY - start_y;
		if (!dragging && Math.hypot(dx, dy) > 6) {
			dragging = true;
			el.style.userSelect = "none";
		}
		if (dragging) {
			e.preventDefault();
			apply_position(clamp(start_left + dx, start_top + dy));
		}
	});
	const end_drag = () => {
		if (start_x === undefined) return;
		if (dragging) {
			const rect = el.getBoundingClientRect();
			save_position({ left: rect.left, top: rect.top });
			el.style.userSelect = "";
			el._odk_dragged = true;
			setTimeout(() => {
				el._odk_dragged = false;
			}, 0);
		}
		start_x = undefined;
		dragging = false;
	};
	handle.addEventListener("pointerup", end_drag);
	handle.addEventListener("pointercancel", end_drag);
};

/** Whether make_draggable has ever persisted a position under this key — used
 * to decide whether a configured default corner/offset should still apply. */
origen_desk_kit.has_saved_position = function (storage_key) {
	try {
		return !!localStorage.getItem(storage_key);
	} catch (e) {
		return false;
	}
};

/** Places `el` at toolbar_config's configured default corner + offset. Only
 * ever called when no drag has been persisted yet (see has_saved_position) —
 * once dragged, make_draggable's own left/top positioning takes over for good. */
origen_desk_kit.apply_default_corner = function (el, config) {
	const x = config.default_offset_x != null ? config.default_offset_x : 18;
	const y = config.default_offset_y != null ? config.default_offset_y : 18;
	el.style.left = "auto";
	el.style.right = "auto";
	el.style.top = "auto";
	el.style.bottom = "auto";
	switch (config.default_corner) {
		case "Bottom Left":
			el.style.left = `${x}px`;
			el.style.bottom = `${y}px`;
			break;
		case "Top Right":
			el.style.right = `${x}px`;
			el.style.top = `${y}px`;
			break;
		case "Top Left":
			el.style.left = `${x}px`;
			el.style.top = `${y}px`;
			break;
		case "Bottom Right":
		default:
			el.style.right = `${x}px`;
			el.style.bottom = `${y}px`;
			break;
	}
};

/*
 * Resize behavior, parallel to make_draggable above: pointer-events based,
 * clamped to opts.{min,max}{Width,Height}, persisted to storage_key (when
 * truthy — callers pass a falsy key when remember_position is off) as
 * {width, height}. Bounds may have changed since a stored size was saved, so
 * a restored size is re-clamped against the CURRENT opts before applying.
 */
origen_desk_kit.make_resizable = function (el, handle, storage_key, opts) {
	opts = opts || {};
	const clamp_w = (w) => Math.min(Math.max(w, opts.minWidth || 0), opts.maxWidth || Infinity);
	const clamp_h = (h) => Math.min(Math.max(h, opts.minHeight || 0), opts.maxHeight || Infinity);

	const load_size = () => {
		if (!storage_key) return null;
		try {
			const raw = localStorage.getItem(storage_key);
			if (!raw) return null;
			const size = JSON.parse(raw);
			if (typeof size.width !== "number" || typeof size.height !== "number") return null;
			return size;
		} catch (e) {
			return null;
		}
	};
	const save_size = (size) => {
		if (!storage_key) return;
		try {
			localStorage.setItem(storage_key, JSON.stringify(size));
		} catch (e) {
			/* storage unavailable or full — size just won't persist */
		}
	};

	const saved = load_size();
	if (saved) {
		el.style.width = `${clamp_w(saved.width)}px`;
		el.style.height = `${clamp_h(saved.height)}px`;
	}

	let start_x, start_y, start_width, start_height;
	handle.addEventListener("pointerdown", (e) => {
		e.preventDefault();
		const rect = el.getBoundingClientRect();
		start_x = e.clientX;
		start_y = e.clientY;
		start_width = rect.width;
		start_height = rect.height;
		handle.setPointerCapture(e.pointerId);
	});
	handle.addEventListener("pointermove", (e) => {
		if (start_x === undefined) return;
		e.preventDefault();
		const width = clamp_w(start_width + (e.clientX - start_x));
		const height = clamp_h(start_height + (e.clientY - start_y));
		el.style.width = `${width}px`;
		el.style.height = `${height}px`;
	});
	const end_resize = () => {
		if (start_x === undefined) return;
		const rect = el.getBoundingClientRect();
		save_size({ width: rect.width, height: rect.height });
		start_x = undefined;
	};
	handle.addEventListener("pointerup", end_resize);
	handle.addEventListener("pointercancel", end_resize);
};

/*
 * The toggle is an ODK-owned floating button appended to <body>, NOT something
 * injected into Frappe's navbar.
 *
 * Two live findings forced this: (1) Frappe 16 renders the top navbar ONLY on the
 * workspace page — on list and form pages `.navbar` does not exist at all, so a
 * navbar-anchored button simply cannot appear on every page; (2) where the navbar
 * does exist it contains duplicate hidden mobile copies, so an earlier version
 * mounted into an invisible container. Owning the element outright means the
 * control is present and identical on every Desk page regardless of Frappe's
 * per-page layout, and it's trivially removable (Non-negotiable rule 7).
 *
 * A URL parameter was considered and rejected: frappe.router rewrites the URL on
 * every route change, so ?odk=edit would be wiped on the first navigation.
 */
origen_desk_kit.mount_toggle = function () {
	if (document.getElementById("odk-customize-toggle")) return true;
	if (!document.body) return false;

	const btn = document.createElement("button");
	btn.id = "odk-customize-toggle";
	btn.className = "odk-customize-toggle";
	btn.title = __("Customize Desk");
	btn.setAttribute("aria-label", __("Customize Desk"));
	btn.innerHTML = `<svg class="icon icon-md" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="width:16px;height:16px;">
		<path d="M12 3a9 9 0 100 18h1.5a2.5 2.5 0 000-5H13a1 1 0 010-2h3a5 5 0 005-5c0-3.87-4.03-6-9-6z" stroke-linejoin="round"/>
		<circle cx="7.5" cy="10.5" r="1.1" fill="currentColor" stroke="none"/>
		<circle cx="11" cy="6.5" r="1.1" fill="currentColor" stroke="none"/>
		<circle cx="15.5" cy="8" r="1.1" fill="currentColor" stroke="none"/>
	</svg>`;
	btn.addEventListener("click", (e) => {
		e.preventDefault();
		if (btn._odk_dragged) return; // a real drag just ended — not a click
		if (origen_desk_kit.editor.is_open) {
			origen_desk_kit.editor.cancel();
		} else {
			origen_desk_kit.editor.open();
		}
	});
	document.body.appendChild(btn);
	origen_desk_kit.apply_fab_chrome();
	return true;
};

/** Re-skins the FAB from the resolved toolbar config — called on mount and
 * again on every Frappe theme flip (see watch_theme_changes), independent of
 * whether the panel itself is open. */
origen_desk_kit.apply_fab_chrome = function () {
	const btn = document.getElementById("odk-customize-toggle");
	if (!btn) return;
	const c = origen_desk_kit.resolve_toolbar_config();
	const set = (name, value) => {
		if (value !== undefined && value !== null && value !== "") btn.style.setProperty(name, value);
		else btn.style.removeProperty(name);
	};
	set("--odk-fab-bg", c.fab_background);
	set("--odk-fab-icon", c.fab_icon_color);
	set("--odk-fab-size", c.fab_size != null ? `${c.fab_size}px` : null);
	set("--odk-fab-radius", c.fab_radius != null ? `${c.fab_radius}%` : null);

	// Default corner applies whenever nothing has been dragged yet — independent
	// of whether dragging is currently enabled, so disabling Draggable after a
	// custom default_corner was configured doesn't silently revert to the
	// stylesheet's own bottom-right default.
	if (!origen_desk_kit.has_saved_position("odk:customize-toggle-position")) {
		origen_desk_kit.apply_default_corner(btn, c);
	}
	if (c.draggable) {
		origen_desk_kit.make_draggable(btn, btn, "odk:customize-toggle-position");
	}
};
/*
 * Explicit initialization — deliberately NOT a $(document).ready() at import time.
 *
 * ES module imports are evaluated before the importing module's body, so a ready
 * handler registered here would run regardless of the ?odk=off safe-mode check in
 * the bundle entry. Every ODK module is side-effect-free on import and gets
 * initialized explicitly from the entry point, after that check. Standing rule.
 */
origen_desk_kit.init_editor = function () {
	// Capability HINT from boot, not a security boundary — the server re-checks
	// every call. See origen_desk_kit/permissions.py.
	if (!frappe.boot.odk || !frappe.boot.odk.can_customize) return;

	// Restoring an in-progress edit is deliberately INDEPENDENT of mounting the
	// navbar toggle. An earlier version chained them, and restore then failed on
	// heavier pages (e.g. a list view loaded directly) where the navbar mounts
	// later — the panel attaches to <body> and resolves slots defensively, so it
	// has no reason to wait for the navbar.
	const restored = origen_desk_kit.editor.is_open || origen_desk_kit.editor.restore_session();

	// start_open (toolbar chrome) only opens automatically when nothing was
	// already restored from a mid-edit session — a genuine in-progress draft
	// always wins over the configured "open on load" default.
	if (!restored) {
		const toolbar_config = origen_desk_kit.resolve_toolbar_config();
		if (toolbar_config.start_open && frappe.boot.odk.enabled && frappe.boot.odk.theme) {
			origen_desk_kit.editor.open();
		}
	}

	// The navbar renders asynchronously after boot — retry briefly, then give up
	// quietly rather than polling forever.
	if (!origen_desk_kit.mount_toggle()) {
		let attempts = 0;
		const interval = setInterval(() => {
			attempts += 1;
			if (origen_desk_kit.mount_toggle() || attempts > 20) clearInterval(interval);
		}, 300);
	}
	origen_desk_kit.apply_toolbar_custom_css();

	// Slot-dependent parts of the restored preview (navbar icon order/visibility)
	// need the navbar to exist; re-apply once shortly after, cheaply and idempotently.
	if (origen_desk_kit.editor.is_open) {
		setTimeout(() => origen_desk_kit.editor.is_open && origen_desk_kit.editor.apply_preview(), 1500);
	}
};

/*
 * Live preview of unsaved Origen Theme Toolbar chrome. Reuses the real
 * render_panel() (never a second renderer): builds an overrides object from
 * the doctype form's current, possibly-unsaved field values, forces
 * resolve_toolbar_config() to the requested variant regardless of Frappe's
 * actual current theme, and re-renders. Exiting preview (Cancel, still the
 * same button) clears the override and re-renders from the real
 * frappe.boot.odk.toolbar — nothing here ever calls save().
 *
 * Because this calls the real render_panel(), any unsaved custom_js_global/
 * custom_js_page in the draft doc genuinely executes — see the field
 * description and origen_theme_toolbar.js's Preview buttons' intent: a
 * preview that silently skipped the admin's own script would not be a true
 * preview of what users will see.
 */
origen_desk_kit.render_toolbar_preview = function (draft_doc, forced_variant) {
	const odk = frappe.boot.odk;
	if (!odk || !odk.can_customize) {
		frappe.msgprint(__("You don't have permission to customize Desk."));
		return;
	}
	if (!odk.enabled || !odk.theme) {
		frappe.msgprint(
			__("Origen Desk Kit is disabled, or no theme is active. Set an active theme in Origen Desk Kit Settings first.")
		);
		return;
	}
	const overrides = Object.assign({}, draft_doc, {
		sections: (draft_doc.sections || []).map((r) => ({ section_key: r.section_key, label: r.label, visible: !!r.visible })),
		__forced_variant: forced_variant,
	});
	const editor = origen_desk_kit.editor;
	if (!editor.is_open) {
		editor.theme_name = odk.theme.name;
		editor.draft = JSON.parse(JSON.stringify(odk.theme));
		editor.is_open = true;
	}
	editor._preview_overrides = overrides;
	editor.render_panel();
	editor.apply_preview();
};
