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

origen_desk_kit.editor = {
	is_open: false,
	draft: null,
	theme_name: null,
	panel_el: null,

	open() {
		const odk = frappe.boot.odk;
		if (!odk || !odk.enabled || !odk.theme) {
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
		this.remove_panel();
		// Re-render from the last-saved theme, discarding the draft entirely —
		// no frappe.call happens on Cancel.
		origen_desk_kit.apply_theme(frappe.boot.odk && frappe.boot.odk.theme);
	},

	apply_preview() {
		origen_desk_kit.apply_theme(this.draft);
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
					callback: () => window.location.reload(),
				});
			}
		);
	},

	remove_panel() {
		if (this.panel_el) {
			this.panel_el.remove();
			this.panel_el = null;
		}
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

	_wire_panel_events(panel, resolved) {
		panel.querySelectorAll("[data-field]").forEach((el) => {
			el.addEventListener("input", () => this._on_field_change(el));
			el.addEventListener("change", () => this._on_field_change(el));
		});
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
					__("Use the Edit button at the bottom of the left sidebar (visible to System Managers) to reorder or hide workspace items — that's Frappe's own native editor, ODK doesn't duplicate it.")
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

// Toggle entrypoint, System Manager only — added once Desk's toolbar exists.
$(document).ready(() => {
	if (!frappe.user || !frappe.user.has_role("System Manager")) return;
	frappe.after_ajax &&
		frappe.after_ajax(() => {
			// add_dropdown_button(parent, label, click, icon) — confirmed signature from
			// frappe/public/js/frappe/ui/toolbar/toolbar.js. `parent` must match an
			// existing navbar dropdown's id (#navbar-<parent.toLowerCase()>); "Help" is
			// used because it's present on every Frappe install by default, unlike a
			// "Settings" dropdown which depends on Navbar Settings configuration. If a
			// future Frappe version removes/renames it, this silently fails to render
			// the button (jQuery no-ops on an empty selection) rather than throwing —
			// acceptable per the same graceful-degradation rule the slot registry uses.
			if (frappe.ui.toolbar && frappe.ui.toolbar.add_dropdown_button) {
				frappe.ui.toolbar.add_dropdown_button(
					"Help",
					__("Customize Desk"),
					() => {
						if (origen_desk_kit.editor.is_open) {
							origen_desk_kit.editor.cancel();
						} else {
							origen_desk_kit.editor.open();
						}
					},
					"fa fa-paint-brush"
				);
			}
		});
});
