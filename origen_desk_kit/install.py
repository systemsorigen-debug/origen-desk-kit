"""Install-time hooks (hooks.py's `after_install`). Runs exactly once, at
fresh app installation — never on `bench migrate` for an already-installed
site, so this can never clobber an existing site's configuration.
"""

import frappe

DEFAULT_ALLOWED_ROLE = "System Manager"


def after_install():
	"""Seed a sensible default Allowed Role so a fresh install isn't
	Administrator-only by default. Only ever touches a genuinely empty
	`allowed_roles` — an existing site (even one with intentionally-empty
	roles) is never reachable from here, since this hook only fires once, at
	install time. The permission check itself (permissions.py) is untouched:
	empty `allowed_roles` still means Administrator-only.
	"""
	settings = frappe.get_single("Origen Desk Kit Settings")
	if settings.get("allowed_roles"):
		return
	if not frappe.db.exists("Role", DEFAULT_ALLOWED_ROLE):
		return
	settings.append("allowed_roles", {"role": DEFAULT_ALLOWED_ROLE})
	settings.save(ignore_permissions=True)
