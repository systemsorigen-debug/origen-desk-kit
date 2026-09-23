"""Versioned layout_config schema for Origen Desk Theme.

layout_config is a JSON blob the visual editor writes. It's versioned so a theme
saved by an older app version keeps working after the schema grows, instead of
breaking silently. Add a new SCHEMA_VERSION + a `_migrate_v<N>_to_v<N+1>` function
when the shape changes; never mutate old migrations in place.

Each migration returns data stamped with *its own* target version, so the runner
steps 0 -> 1 -> 2 rather than jumping to "current" — otherwise adding v3 later
would silently skip whatever v2 was supposed to do to old records.
"""

import copy

SCHEMA_VERSION = 3

# Navbar item keys match slot_registry.js. Defaults reflect what actually exists
# on Frappe 16 (verified against a live Desk session): search, notifications,
# today's events, changelog feed, user menu. "help" is intentionally absent —
# Frappe 16's redesigned navbar has no Help dropdown; the slot registry still
# knows about it for other versions and resolves it as unavailable here.
_SLOT_DEFAULTS = {
	"navbar_icons": {
		"order": ["search", "notifications", "todays_events", "changelog_feed", "avatar"],
		"visible": ["search", "notifications", "todays_events", "changelog_feed", "avatar"],
	},
	"logo": {"position": "left", "width": 32},
	"sidebar": {"visible": True, "width": 240},
	"page_head": {"density": "comfortable"},
}

DEFAULT_LAYOUT_CONFIG = {
	"schema_version": SCHEMA_VERSION,
	"slots": copy.deepcopy(_SLOT_DEFAULTS),
	# v2: per-element styling rules written by the Customize Desk element picker.
	"element_rules": [],
	# v3: per-route "Current Page" CSS/JS, keyed by get_odk_route_key(). At most
	# one {css, js} entry per route — a flat map, not a list-with-ids like
	# element_rules, since "current page" only ever means one block per route.
	"page_styles": {},
}

KNOWN_SLOTS = tuple(_SLOT_DEFAULTS.keys())


def _migrate_v0_to_v1(data: dict) -> dict:
	"""Pre-versioning shape (empty/missing schema_version) -> v1.

	Carries over any of the known slot keys if a caller already had them, otherwise
	falls back to defaults for the rest.
	"""
	migrated = {"schema_version": 1, "slots": copy.deepcopy(_SLOT_DEFAULTS)}
	if isinstance(data, dict):
		for key in KNOWN_SLOTS:
			if key in data:
				migrated["slots"][key] = data[key]
	return migrated


def _migrate_v1_to_v2(data: dict) -> dict:
	"""v1 -> v2: introduce element_rules. Nothing else about a v1 theme changes."""
	migrated = copy.deepcopy(data)
	rules = migrated.get("element_rules")
	migrated["element_rules"] = rules if isinstance(rules, list) else []
	migrated["schema_version"] = 2
	return migrated


def _migrate_v2_to_v3(data: dict) -> dict:
	"""v2 -> v3: introduce page_styles (per-route "Current Page" CSS/JS)."""
	migrated = copy.deepcopy(data)
	styles = migrated.get("page_styles")
	migrated["page_styles"] = styles if isinstance(styles, dict) else {}
	migrated["schema_version"] = 3
	return migrated


# Keyed by the version being migrated FROM.
MIGRATIONS = {
	0: _migrate_v0_to_v1,
	1: _migrate_v1_to_v2,
	2: _migrate_v2_to_v3,
}


def migrate_layout_config(data: dict | None) -> dict:
	"""Return `data` upgraded to SCHEMA_VERSION. Never raises on bad input —
	falls back to defaults rather than guessing at a shape it doesn't recognize.
	"""
	if not data or not isinstance(data, dict):
		return copy.deepcopy(DEFAULT_LAYOUT_CONFIG)

	version = data.get("schema_version") or 0
	seen = set()
	while version < SCHEMA_VERSION:
		if version in seen:
			# migration loop guard — should never happen, but never hang on bad data
			return copy.deepcopy(DEFAULT_LAYOUT_CONFIG)
		seen.add(version)
		migration = MIGRATIONS.get(version)
		if not migration:
			return copy.deepcopy(DEFAULT_LAYOUT_CONFIG)
		data = migration(data)
		version = data.get("schema_version", version + 1)

	data["schema_version"] = SCHEMA_VERSION
	# Defensive: a theme written by a future/altered client could carry a v3 marker
	# without these keys. Never hand the renderer a missing element_rules/page_styles.
	if not isinstance(data.get("element_rules"), list):
		data["element_rules"] = []
	if not isinstance(data.get("page_styles"), dict):
		data["page_styles"] = {}
	return data
