"""extend_bootinfo hook — injects only what the runtime renderer and slot
registry need to draw the page. Editor-only data is fetched separately via a
normal frappe.call when Customize mode opens, so it never inflates every
user's boot payload.
"""

import json

import frappe

from origen_desk_kit.cache import get_config_version
from origen_desk_kit.layout_schema import migrate_layout_config
from origen_desk_kit.permissions import can_customize

THEME_FIELDS = (
	"name",
	"primary_color",
	"accent_color",
	"navbar_background",
	"sidebar_background",
	"page_background",
	"text_color",
	"success_color",
	"warning_color",
	"danger_color",
	"font_family",
	"density",
	"logo",
	"logo_dark",
	"favicon",
	"layout_config",
	"custom_css",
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


def extend_bootinfo(bootinfo):
	bootinfo["odk"] = get_odk_boot_data()
	from origen_desk_kit.landing import get_landing_path

	bootinfo["odk"]["landing_path"] = get_landing_path()
