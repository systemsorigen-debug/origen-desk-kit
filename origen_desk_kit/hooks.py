app_name = "origen_desk_kit"
app_title = "Origen Desk Kit"
app_publisher = "Origen Systems"
app_description = "Dynamic Desk theming and layout customization for any Frappe site"
app_email = "systemsorigen@gmail.com"
app_license = "mit"

# No dependency on ERPNext/CRM/HRMS or any other app — must install on a bare Frappe site.
required_apps = []

# Includes in <head> — always-on runtime theming engine, every Desk page, no per-doctype wiring.
app_include_css = [
	"/assets/origen_desk_kit/css/origen_desk_kit.bundle.css",
]
app_include_js = [
	"/assets/origen_desk_kit/js/sortable.min.js",
	"/assets/origen_desk_kit/js/layout_schema.js",
	"/assets/origen_desk_kit/js/slot_registry.js",
	"/assets/origen_desk_kit/js/origen_desk_kit.bundle.js",
	"/assets/origen_desk_kit/js/origen_desk_kit_editor.js",
]

# Boot
# ------------------
extend_bootinfo = [
	"origen_desk_kit.boot.extend_bootinfo",
]

# Document Events
# ---------------
doc_events = {
	"Origen Desk Theme": {
		"on_update": "origen_desk_kit.origen_desk_kit.doctype.origen_desk_theme.origen_desk_theme.on_update",
		"on_trash": "origen_desk_kit.origen_desk_kit.doctype.origen_desk_theme.origen_desk_theme.on_trash",
	},
	"Origen Desk Kit Settings": {
		"on_update": "origen_desk_kit.origen_desk_kit.doctype.origen_desk_kit_settings.origen_desk_kit_settings.on_update",
	},
}
