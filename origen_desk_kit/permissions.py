"""Authorization for Origen Desk Kit — the single choke point.

Administrator is the hardcoded floor: it is never stored in `allowed_roles`
(Settings.validate rejects it), so no configuration can revoke it and the app
can never lock itself out. Everything else is configured in
Origen Desk Kit Settings.

This module also owns the one place ODK mutates *framework* state: the
Custom DocPerm rows that make ODK's own two doctypes writable by the configured
roles. That carries a deliberate ownership contract — see sync_doctype_permissions.
"""

import json

import frappe
from frappe import _

ODK_DOCTYPES = ("Origen Desk Theme", "Origen Desk Kit Settings", "Origen Theme Toolbar")
PTYPES = ("read", "write", "create", "delete")
SETTINGS = "Origen Desk Kit Settings"


# --------------------------------------------------------------------------
# Authorization
# --------------------------------------------------------------------------


def get_allowed_roles() -> list[str]:
	"""Roles configured in Settings. Administrator is deliberately NOT in here."""
	try:
		settings = frappe.get_cached_doc(SETTINGS)
	except Exception:
		# Doctype not migrated yet (fresh install, mid-migrate) — fail closed.
		return []
	return [row.role for row in (settings.get("allowed_roles") or []) if row.role]


def can_customize(user: str | None = None) -> bool:
	"""Capability check. Used server-side, and surfaced into boot as a UI hint.

	Note for anyone reading the boot payload later: `frappe.boot.odk.can_customize`
	is only a hint for showing/hiding controls. The authoritative boundary is
	check_customize_permission() on every whitelisted method.
	"""
	user = user or frappe.session.user
	if user == "Administrator":
		return True
	allowed = get_allowed_roles()
	if not allowed:
		return False
	return bool(set(allowed) & set(frappe.get_roles(user)))


def check_customize_permission():
	"""Raise frappe.PermissionError unless the session user may customize."""
	if frappe.session.user == "Administrator":
		return
	allowed = get_allowed_roles()
	if not allowed:
		# frappe.only_for([]) would raise with an empty, confusing role list.
		frappe.throw(
			_("Only the Administrator can customize Desk right now. Add roles under Allowed Roles in Origen Desk Kit Settings to grant access to others."),
			frappe.PermissionError,
			_("Not Permitted"),
		)
	frappe.only_for(allowed, message=True)


# --------------------------------------------------------------------------
# Custom DocPerm reconciliation
# --------------------------------------------------------------------------
#
# Ownership contract:
#   * ODK records the (doctype, role, permlevel) triples it has granted, in a
#     dedicated ODK-managed field on Settings — NOT inferred from allowed_roles,
#     because once a role is removed from that list the information needed to
#     tell "ODK granted this" from "a human granted this" is exactly what's gone.
#   * ODK may create, update or delete ONLY rows in that ownership set. Rows
#     created by a human or another app are never touched.
#   * ODK-owned rows are fully authoritative: every sync reasserts
#     read/write/create/delete, so hand-stripping a permission is reverted on the
#     next save. Documented, deliberate — the alternative is a role ODK believes
#     is authorized that fails at save time.
#   * reset_perms() is deliberately NOT used: it restores a whole doctype's
#     shipped defaults and would discard unrelated rows, violating the above.
#
# The sync is an idempotent reconciliation: re-running it converges, so a
# half-applied sync self-heals on the next save rather than compounding.


def _load_owned(settings) -> set[tuple]:
	raw = settings.get("odk_managed_perms")
	if not raw:
		return set()
	try:
		data = json.loads(raw)
	except (TypeError, ValueError):
		return set()
	owned = set()
	for entry in data or []:
		try:
			owned.add((entry[0], entry[1], int(entry[2])))
		except (TypeError, ValueError, IndexError, KeyError):
			continue
	return owned


def _find_row(doctype: str, role: str, permlevel: int) -> str | None:
	return frappe.db.get_value(
		"Custom DocPerm",
		{"parent": doctype, "role": role, "permlevel": permlevel, "if_owner": 0},
		"name",
	)


def _assert_row(doctype: str, role: str, permlevel: int = 0):
	"""Create or reassert one ODK-owned permission row."""
	from frappe.permissions import setup_custom_perms

	# Frappe only consults Custom DocPerm for a doctype once any exist for it, so
	# the shipped DocPerms have to be copied across first. This copies rows ODK
	# does NOT own (e.g. the shipped System Manager row) — they are intentionally
	# left out of the ownership set and never touched again.
	setup_custom_perms(doctype)

	name = _find_row(doctype, role, permlevel)
	doc = frappe.get_doc("Custom DocPerm", name) if name else frappe.new_doc("Custom DocPerm")
	if not name:
		doc.parent = doctype
		doc.parenttype = "DocType"
		doc.parentfield = "permissions"
		doc.role = role
		doc.permlevel = permlevel
	for ptype in PTYPES:
		doc.set(ptype, 1)
	doc.save(ignore_permissions=True)


def _remove_row(doctype: str, role: str, permlevel: int = 0):
	name = _find_row(doctype, role, permlevel)
	if name:
		frappe.delete_doc("Custom DocPerm", name, ignore_permissions=True, force=True)


def sync_doctype_permissions(settings) -> list[list]:
	"""Reconcile Custom DocPerm rows for ODK's own two doctypes only.

	Returns the new ownership set so the caller can persist it. Never touches any
	doctype outside ODK_DOCTYPES, and never touches a row it does not own.
	"""
	desired_roles = sorted({row.role for row in (settings.get("allowed_roles") or []) if row.role})
	desired = {(dt, role, 0) for dt in ODK_DOCTYPES for role in desired_roles}
	owned = _load_owned(settings)

	# Revoke what we previously granted and no longer want. Anything not in
	# `owned` is somebody else's row and is left strictly alone.
	for doctype, role, permlevel in sorted(owned - desired):
		if doctype in ODK_DOCTYPES:
			_remove_row(doctype, role, permlevel)

	# Grant/reassert everything desired.
	for doctype, role, permlevel in sorted(desired):
		_assert_row(doctype, role, permlevel)

	for doctype in ODK_DOCTYPES:
		frappe.clear_cache(doctype=doctype)

	return sorted([list(triple) for triple in desired])
