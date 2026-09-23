"""Origen Theme Toolbar was added to permissions.ODK_DOCTYPES in code, but the
Custom DocPerm rows that grant Allowed Roles access to it are only created by
sync_doctype_permissions(), which normally runs from Origen Desk Kit
Settings.on_update — i.e. only when someone next saves Settings.

Without this patch, every site that already had Origen Desk Kit installed
before this doctype existed would migrate in the new doctype with zero
DocPerm rows on it: the Administrator would keep working (permissions don't
apply to it), but every Allowed Role would see it in the DocType list yet be
unable to open or save it, with no error message pointing at why.

Runs post_model_sync (after the doctype itself exists) and is idempotent —
sync_doctype_permissions() is a pure reconciliation, safe to call again on a
site that already ran this patch or already saved Settings since upgrading.
"""

import json

import frappe

from origen_desk_kit.permissions import sync_doctype_permissions


def execute():
	if not frappe.db.exists("DocType", "Origen Theme Toolbar"):
		return

	settings = frappe.get_single("Origen Desk Kit Settings")
	owned = sync_doctype_permissions(settings)
	frappe.db.set_value(
		"Origen Desk Kit Settings",
		"Origen Desk Kit Settings",
		"odk_managed_perms",
		json.dumps(owned),
		update_modified=False,
	)
