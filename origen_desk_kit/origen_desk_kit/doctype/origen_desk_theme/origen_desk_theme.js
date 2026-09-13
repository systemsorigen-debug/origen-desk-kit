frappe.ui.form.on("Origen Desk Theme", {
	refresh(frm) {
		if (frm.is_new()) {
			return;
		}
		// Capability hint only; api.py re-checks every one of these calls.
		if (!frappe.boot.odk || !frappe.boot.odk.can_customize) {
			return;
		}

		frm.add_custom_button(__("Set as Active Theme"), () => {
			frappe.call({
				method: "origen_desk_kit.api.set_active_theme",
				args: { theme: frm.doc.name },
				freeze: true,
				callback: () => {
					frappe.show_alert({
						message: __("{0} is now the active Desk theme. Reload Desk to see it applied.", [frm.doc.theme_name]),
						indicator: "green",
					});
				},
			});
		});

		frm.add_custom_button(__("Export"), () => {
			window.open(
				`/api/method/origen_desk_kit.api.export_theme?theme=${encodeURIComponent(frm.doc.name)}`,
				"_blank"
			);
		});

		frm.add_custom_button(__("Reset to Defaults"), () => {
			frappe.confirm(
				__("This clears {0}'s colors, font, density and layout back to Frappe's own defaults. The theme record itself is kept. Continue?", [frm.doc.theme_name]),
				() => {
					frappe.call({
						method: "origen_desk_kit.api.reset_theme_to_defaults",
						args: { theme: frm.doc.name },
						freeze: true,
						callback: () => frm.reload_doc(),
					});
				}
			);
		});
	},
});
