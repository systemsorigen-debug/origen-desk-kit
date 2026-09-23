// Mirrors the 7 KNOWN_SECTION_KEYS in origen_theme_toolbar.py, in the same
// default order layout_schema.py's own _SLOT_DEFAULTS-style constants use.
const ODK_DEFAULT_SECTIONS = ["colors", "typography", "navbar", "sidebar", "logo", "element_styles", "advanced"];

frappe.ui.form.on("Origen Theme Toolbar", {
	refresh(frm) {
		// First-open convenience only, for a single that has never been saved —
		// validate()'s _seed_missing_sections() on the server is the actual
		// guarantee for every other case (API-created records, imports, a row
		// deleted after the fact).
		if (!(frm.doc.sections || []).length) {
			ODK_DEFAULT_SECTIONS.forEach((key) => frm.add_child("sections", { section_key: key, visible: 1 }));
			frm.refresh_field("sections");
		}

		// Enlarge each Code field's CodeMirror instance — Frappe's existing
		// control, no new editor dependency.
		[
			"custom_html",
			"custom_css_global_light", "custom_css_page_light", "custom_js_global_light", "custom_js_page_light",
			"custom_css_global_dark", "custom_css_page_dark", "custom_js_global_dark", "custom_js_page_dark",
		].forEach((f) => {
			const field = frm.fields_dict[f];
			if (field && field.editor) field.editor.setSize(null, 280);
		});

		// The Advanced tab has one collapsible section per theme variant
		// (Light/Dark) — expand whichever one matches Desk's current live
		// theme so "the active variant is the obvious one" without needing a
		// custom nested-tab widget on top of Frappe's own form rendering.
		const dark = document.documentElement.getAttribute("data-theme") === "dark";
		const active_section = frm.fields_dict[dark ? "section_break_advanced_dark" : "section_break_advanced_light"];
		const inactive_section = frm.fields_dict[dark ? "section_break_advanced_light" : "section_break_advanced_dark"];
		if (active_section && active_section.collapse) active_section.collapse(false);
		if (inactive_section && inactive_section.collapse) inactive_section.collapse(true);

		// Capability hint only; api.py re-checks every one of these calls.
		if (!frappe.boot.odk || !frappe.boot.odk.can_customize) {
			return;
		}

		frm.add_custom_button(__("Preview (Light)"), () => {
			origen_desk_kit.render_toolbar_preview(frm.doc, "light");
		});
		frm.add_custom_button(__("Preview (Dark)"), () => {
			origen_desk_kit.render_toolbar_preview(frm.doc, "dark");
		});

		frm.add_custom_button(__("Reset to Defaults"), () => {
			frappe.confirm(
				__("This resets all toolbar behavior, appearance and advanced customization back to defaults. Continue?"),
				() => {
					frappe.call({
						method: "origen_desk_kit.api.reset_toolbar_to_defaults",
						freeze: true,
						callback: () => frm.reload_doc(),
					});
				}
			);
		});
	},
});
