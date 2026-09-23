"""extend_bootinfo hook — injects only what the runtime renderer and slot
registry need to draw the page. Editor-only data is fetched separately via a
normal frappe.call when Customize mode opens, so it never inflates every
user's boot payload.
"""

import json

import frappe

from origen_desk_kit.api import COLOR_FIELDS
from origen_desk_kit.cache import get_config_version
from origen_desk_kit.layout_schema import migrate_layout_config
from origen_desk_kit.permissions import can_customize

# Built from api.py's COLOR_FIELDS rather than hand-duplicated: this list previously
# drifted out of sync with COLOR_FIELDS (navbar_text_color/sidebar_text_color were
# added there but not here), so fields saved correctly to the DB were silently
# stripped from the boot payload every fresh page load. Deriving from the one
# shared list means a new color field only ever needs to be added in one place.
THEME_FIELDS = (
	"name",
	*COLOR_FIELDS,
	"font_family",
	"font_size",
	"density",
	"logo",
	"logo_dark",
	"favicon",
	"layout_config",
	"custom_css",
	"custom_js",
)


def get_odk_boot_data() -> dict:
	config_version = get_config_version()
	# can_customize is a UI capability HINT only — it tells the client whether to
	# render the editor controls. It is computed at boot, so an already-open
	# session keeps a stale value until its next Desk load. The authoritative
	# boundary is check_customize_permission() on every whitelisted method, which
	# runs regardless of what a stale client believes.
	data = {
		"enabled": False,
		"config_version": config_version,
		"theme": None,
		"can_customize": can_customize(),
	}

	settings = frappe.get_cached_doc("Origen Desk Kit Settings")
	if not settings.enabled or not settings.active_theme:
		return data

	# Defensive: an active_theme Link pointing at a deleted/missing doc must never
	# throw at boot time — render vanilla Desk instead (the on_trash block below
	# should make this unreachable in normal use, but boot must not trust that
	# alone).
	if not frappe.db.exists("Origen Desk Theme", settings.active_theme):
		return data

	theme = frappe.get_cached_doc("Origen Desk Theme", settings.active_theme)
	theme_data = {field: theme.get(field) for field in THEME_FIELDS}
	try:
		raw_layout = json.loads(theme.layout_config or "{}")
	except (TypeError, ValueError):
		raw_layout = {}
	# Migrate on read, not just on save — a theme saved by an older app version
	# must not sit un-migrated in the DB until someone happens to open and
	# re-save it.
	theme_data["layout_config"] = migrate_layout_config(raw_layout)

	data["enabled"] = True
	data["theme"] = theme_data
	return data


# Chrome fields: harmless to ship to every user (matches THEME_FIELDS above,
# which is likewise unconditional) — a non-customizing user's FAB never
# mounts (init_editor() gates on can_customize client-side), so these are inert.
TOOLBAR_CHROME_FIELDS = (
	"draggable",
	"resizable",
	"remember_position",
	"start_open",
	"default_corner",
	"default_offset_x",
	"default_offset_y",
	"panel_width",
	"panel_height",
	"panel_min_width",
	"panel_max_width",
	"panel_min_height",
	"panel_max_height",
	"default_tab",
	"fab_background_light",
	"fab_icon_color_light",
	"panel_background_light",
	"panel_text_color_light",
	"panel_header_background_light",
	"panel_border_color_light",
	"panel_shadow_light",
	"fab_background_dark",
	"fab_icon_color_dark",
	"panel_background_dark",
	"panel_text_color_dark",
	"panel_header_background_dark",
	"panel_border_color_dark",
	"panel_shadow_dark",
	"fab_size",
	"fab_radius",
	"panel_radius",
	"tab_height",
	"tab_radius",
	"header_height",
	"font_family",
)
# Advanced fields carry arbitrary admin-authored HTML/CSS/JS source — unlike
# chrome fields, this is content a non-customizing user has no reason to see
# in their boot payload even though it never executes for them (devtools can
# still read frappe.boot verbatim). Included only for can_customize() users.
TOOLBAR_ADVANCED_FIELDS = (
	"custom_html",
	"page_route_light",
	"custom_css_global_light",
	"custom_css_page_light",
	"custom_js_global_light",
	"custom_js_page_light",
	"page_route_dark",
	"custom_css_global_dark",
	"custom_css_page_dark",
	"custom_js_global_dark",
	"custom_js_page_dark",
)


def get_odk_toolbar_boot_data() -> dict:
	# A missing/uncreated singleton, or any unexpected read failure, must never
	# break boot for the whole Desk session — fall back to an empty dict so the
	# client-side DEFAULT_TOOLBAR_CONFIG takes over entirely.
	try:
		toolbar = frappe.get_cached_doc("Origen Theme Toolbar")
	except Exception:
		frappe.log_error(frappe.get_traceback(), "ODK: Origen Theme Toolbar boot data failed")
		return {}

	data = {field: toolbar.get(field) for field in TOOLBAR_CHROME_FIELDS}
	if can_customize():
		data.update({field: toolbar.get(field) for field in TOOLBAR_ADVANCED_FIELDS})
	data["sections"] = [
		{"section_key": row.section_key, "label": row.label, "visible": bool(row.visible)}
		for row in (toolbar.get("sections") or [])
	]
	return data


def extend_bootinfo(bootinfo):
	bootinfo["odk"] = get_odk_boot_data()
	bootinfo["odk"]["toolbar"] = get_odk_toolbar_boot_data()
