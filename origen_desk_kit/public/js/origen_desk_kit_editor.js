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

$(document).ready(() => {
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
});
