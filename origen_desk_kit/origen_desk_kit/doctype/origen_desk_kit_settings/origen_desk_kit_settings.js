frappe.ui.form.on("Origen Desk Kit Settings", {
	refresh(frm) {
		const can_customize = !!(frappe.boot.odk && frappe.boot.odk.can_customize);

		if (can_customize) frm.add_custom_button(__("Import Theme"), () => {
			const dialog = new frappe.ui.Dialog({
				title: __("Import Theme"),
				fields: [
					{
						fieldname: "bundle",
						fieldtype: "Attach",
						label: __("Theme Bundle (.zip)"),
						reqd: 1,
					},
				],
				primary_action_label: __("Import"),
				primary_action(values) {
					frappe.call({
						method: "origen_desk_kit.api.import_theme",
						args: { file_url: values.bundle },
						freeze: true,
						callback: (r) => {
							if (r.message) {
								frappe.show_alert({
									message: __("Imported as {0}", [r.message.theme_name]),
									indicator: "green",
								});
								frappe.set_route("Form", "Origen Desk Theme", r.message.theme_name);
							}
						},
					});
					dialog.hide();
				},
			});
			dialog.show();
		});

		if (frm.doc.enabled && frm.doc.active_theme && frappe.boot.odk && frappe.boot.odk.can_customize) {
			frm.add_custom_button(__("Open Customize Editor"), () => {
				frappe.set_route("");
				setTimeout(() => {
					if (window.origen_desk_kit && window.origen_desk_kit.editor) {
						window.origen_desk_kit.editor.open();
					}
				}, 300);
			});
		}
	},
});
