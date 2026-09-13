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

origen_desk_kit.editor = {
	is_open: false,
	draft: null,
	theme_name: null,
	panel_el: null,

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
		this.render_panel();
		this.apply_preview();
	},

	cancel() {
		this.is_open = false;
		this.clear_session();
		this.remove_panel();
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
		const resolved = origen_desk_kit.resolve_slots();
		const panel = document.createElement("div");
		panel.className = "odk-panel";
		panel.innerHTML = `
			<h4>${__("Customize Desk")}</h4>
			<div class="odk-panel-section">
				<div style="font-weight:600;margin-bottom:6px;">${__("Colors")}</div>
				${this._color_row("primary_color", __("Primary"))}
				${this._color_row("accent_color", __("Accent"))}
				${this._color_row("navbar_background", __("Navbar Background"))}
				${this._color_row("sidebar_background", __("Sidebar Background"))}
				${this._color_row("page_background", __("Page Background"))}
				${this._color_row("text_color", __("Text"))}
			</div>
			<div class="odk-panel-section">
				<div style="font-weight:600;margin-bottom:6px;">${__("Typography & Density")}</div>
				<div class="odk-panel-row">
					<label>${__("Font")}</label>
					<select class="odk-input" data-field="font_family">
						${Object.keys(origen_desk_kit.FONT_STACKS)
							.map((f) => `<option value="${f}" ${this.draft.font_family === f ? "selected" : ""}>${f}</option>`)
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
			</div>
			<div class="odk-panel-section">
				<div style="font-weight:600;margin-bottom:6px;">${__("Navbar Icons")}</div>
				${this._navbar_icons_html(resolved.navbar_icons)}
			</div>
			<div class="odk-panel-section">
				<div style="font-weight:600;margin-bottom:6px;">${__("Sidebar")}</div>
				${this._availability_note(resolved.sidebar)}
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
			</div>
			<div class="odk-panel-section">
				<div style="font-weight:600;margin-bottom:6px;">${__("Logo")}</div>
				${this._availability_note(resolved.logo)}
				<div class="odk-panel-row">
					<label>${__("Width (px)")}</label>
					<input type="number" class="odk-input" data-field="logo_width" min="16" max="80" value="${this._logo().width || 32}">
				</div>
			</div>
			<div class="odk-panel-section">
				<div style="font-weight:600;margin-bottom:6px;">${__("Element Styles")}</div>
				<button class="btn btn-xs btn-default" data-action="pick-element" style="width:100%;margin-bottom:8px;">
					${__("Pick an element to style")}
				</button>
				<div class="odk-rule-list" data-region="rule-list">${this._rules_html()}</div>
			</div>
			<div class="odk-panel-section">
				<div style="font-weight:600;margin-bottom:6px;">${__("Advanced")}</div>
				<textarea class="odk-input" data-field="custom_css" rows="4" style="width:100%;font-family:monospace;font-size:11px;" placeholder="${__("Custom CSS, scoped with .odk-theme where practical")}">${this.draft.custom_css || ""}</textarea>
			</div>
			<div class="odk-panel-actions">
				<button class="btn btn-sm btn-primary" data-action="save">${__("Save")}</button>
				<button class="btn btn-sm btn-default" data-action="cancel">${__("Cancel")}</button>
				<button class="btn btn-sm btn-danger" data-action="reset" style="margin-left:auto;">${__("Reset")}</button>
			</div>
		`;
		document.body.appendChild(panel);
		this.panel_el = panel;
		// Hides the floating toggle while the panel is open — the panel has its
		// own Cancel/Save, and the two would otherwise overlap on the right edge.
		document.documentElement.classList.add("odk-editing");
		this._wire_panel_events(panel, resolved);
	},

	_sidebar() {
		return (this.draft.layout_config.slots && this.draft.layout_config.slots.sidebar) || { visible: true, width: 240 };
	},
	_logo() {
		return (this.draft.layout_config.slots && this.draft.layout_config.slots.logo) || { position: "left", width: 32 };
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
				{ fieldname: "sec", fieldtype: "Section Break", label: __("Style") },
				{ fieldname: "color", fieldtype: "Color", label: __("Text colour"), default: rule.styles["color"] },
				{ fieldname: "background_color", fieldtype: "Color", label: __("Background"), default: rule.styles["background-color"] },
				{ fieldname: "col", fieldtype: "Column Break" },
				{ fieldname: "font_size", fieldtype: "Data", label: __("Font size"), default: rule.styles["font-size"] },
				{ fieldname: "font_weight", fieldtype: "Select", label: __("Font weight"), options: ["", "400", "500", "600", "700"].join("\n"), default: rule.styles["font-weight"] },
				{ fieldname: "sec2", fieldtype: "Section Break", label: __("Box") },
				{ fieldname: "border_radius", fieldtype: "Data", label: __("Corner radius"), default: rule.styles["border-radius"] },
				{ fieldname: "border_color", fieldtype: "Color", label: __("Border colour"), default: rule.styles["border-color"] },
				{ fieldname: "col2", fieldtype: "Column Break" },
				{ fieldname: "padding", fieldtype: "Data", label: __("Padding"), default: rule.styles["padding"] },
				{ fieldname: "display_none", fieldtype: "Check", label: __("Hide this element"), default: rule.styles["display"] === "none" ? 1 : 0 },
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
		const render_match = () => {
			const sel = d.get_value("selector");
			const check = origen_desk_kit.validate_selector(sel);
			const wrapper = d.fields_dict.match_info.$wrapper;
			if (!check.ok) {
				wrapper.html(`<div class="text-danger" style="font-size:11px;">${frappe.utils.escape_html(check.error)}</div>`);
				return;
			}
			const count = origen_desk_kit.count_matches(sel);
			const warn = count > origen_desk_kit.LIMITS.BROAD_WARN_THRESHOLD;
			const tail = warn ? " — " + __("that's a lot of elements; check this is what you meant") : "";
			wrapper.html(`<div style="font-size:11px;" class="${warn ? "text-warning" : "text-muted"}">${__("Matches")}: <b>${count}</b>${tail}</div>`);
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
		const known = ["color", "background-color", "font-size", "font-weight", "border-radius", "border-color", "padding", "display"];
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
		put("border-radius", values.border_radius);
		put("border-color", values.border_color);
		put("padding", values.padding);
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

	_wire_panel_events(panel, resolved) {
		panel.querySelectorAll("[data-field]").forEach((el) => {
			el.addEventListener("input", () => this._on_field_change(el));
			el.addEventListener("change", () => this._on_field_change(el));
		});
		const pick = panel.querySelector('[data-action="pick-element"]');
		if (pick) pick.addEventListener("click", () => this.start_pick());
		const ruleRegion = panel.querySelector('[data-region="rule-list"]');
		if (ruleRegion) this._wire_rule_list(ruleRegion);

		panel.querySelector('[data-action="save"]').addEventListener("click", () => this.save());
		panel.querySelector('[data-action="cancel"]').addEventListener("click", () => this.cancel());
		panel.querySelector('[data-action="reset"]').addEventListener("click", () => this.reset());
		const nativeLink = panel.querySelector('[data-action="open-native-sidebar-editor"]');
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

		panel.querySelectorAll("[data-nav-visible]").forEach((el) => {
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

		const sortableEl = panel.querySelector("#odk-navbar-sortable");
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

	_on_field_change(el) {
		const field = el.getAttribute("data-field");
		let value = el.type === "checkbox" ? el.checked : el.value;

		if (field === "sidebar_visible") {
			this.draft.layout_config.slots.sidebar.visible = value;
		} else if (field === "sidebar_width") {
			this.draft.layout_config.slots.sidebar.width = parseInt(value, 10) || 240;
		} else if (field === "logo_width") {
			this.draft.layout_config.slots.logo.width = parseInt(value, 10) || 32;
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
		if (origen_desk_kit.editor.is_open) {
			origen_desk_kit.editor.cancel();
		} else {
			origen_desk_kit.editor.open();
		}
	});
	document.body.appendChild(btn);
	return true;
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
	if (!origen_desk_kit.editor.is_open) {
		origen_desk_kit.editor.restore_session();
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

	// Slot-dependent parts of the restored preview (navbar icon order/visibility)
	// need the navbar to exist; re-apply once shortly after, cheaply and idempotently.
	if (origen_desk_kit.editor.is_open) {
		setTimeout(() => origen_desk_kit.editor.is_open && origen_desk_kit.editor.apply_preview(), 1500);
	}
};
