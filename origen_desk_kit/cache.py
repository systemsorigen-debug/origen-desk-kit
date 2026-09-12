"""ODK's own, narrowly-scoped cache invalidation.

Deliberately NOT frappe.clear_cache() on every theme save — that's a global,
doctype-wide cache bust meant for metadata changes (Property Setter's pattern),
and is needlessly heavy for a cosmetic settings change. Instead: one small
version counter, bumped on save, read alongside the active theme in boot info.
Confirmed against Frappe 16.18.2 source (frappe/utils/redis_wrapper.py) that
frappe.cache.get_value/set_value is the right primitive for this.
"""

import frappe

CONFIG_VERSION_CACHE_KEY = "origen_desk_kit:config_version"


def get_config_version() -> int:
	version = frappe.cache.get_value(CONFIG_VERSION_CACHE_KEY)
	if version is None:
		version = 1
		frappe.cache.set_value(CONFIG_VERSION_CACHE_KEY, version)
	return int(version)


def bump_config_version() -> int:
	version = get_config_version() + 1
	frappe.cache.set_value(CONFIG_VERSION_CACHE_KEY, version)
	return version
