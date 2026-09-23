app_name = "origen_desk_kit"
app_title = "Origen Desk Kit"
app_publisher = "Origen Systems"
app_description = "Dynamic Desk theming and layout customization for any Frappe site"
app_email = "systemsorigen@gmail.com"
app_license = "mit"

# No dependency on ERPNext/CRM/HRMS or any other app — must install on a bare Frappe site.
required_apps = []

# Includes in <head> — always-on runtime theming engine, every Desk page, no per-doctype wiring.
# Bare bundle name, NOT a /assets/... path: bundled_asset() only consults the
# hashed-asset manifest when the path does not start with "/assets" (see
# frappe/utils/jinja_globals.py), so a full path silently opts out of
# cache-busting and pins users to a stale stylesheet for up to 12 hours.
app_include_css = [
	"origen_desk_kit.bundle.css",
]
# Only two entries on purpose. Everything ODK authors is imported into
# origen_desk_kit.bundle.js, because only *.bundle.js filenames get hashed by
# frappe's asset pipeline — plain public/js files are served at a stable path
# with a 12h cache and no version string, so they go stale in users' browsers
# after a deploy. sortable.min.js stays plain: it's a UMD that only sets
# window.Sortable when loaded as a classic script, and it never changes.
app_include_js = [
	"/assets/origen_desk_kit/js/sortable.min.js",
	"origen_desk_kit.bundle.js",
]

# Boot
# ------------------
extend_bootinfo = [
	"origen_desk_kit.boot.extend_bootinfo",
]

# Install
# ------------------
# Runs once, at fresh app install only (bench install-app) — never on
# bench migrate for an already-installed site. Seeds a sensible default for
# Origen Desk Kit Settings.allowed_roles so a fresh install isn't
# Administrator-only by default, without ever touching an existing site's
# already-configured (including intentionally-empty) roles.
after_install = "origen_desk_kit.install.after_install"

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
	"Origen Theme Toolbar": {
		"on_update": "origen_desk_kit.origen_desk_kit.doctype.origen_theme_toolbar.origen_theme_toolbar.on_update",
	},
}
