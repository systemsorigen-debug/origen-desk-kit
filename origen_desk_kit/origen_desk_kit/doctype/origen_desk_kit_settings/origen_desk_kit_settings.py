import json

import frappe
from frappe import _
from frappe.model.document import Document

from origen_desk_kit.cache import bump_config_version
from origen_desk_kit.permissions import sync_doctype_permissions


class OrigenDeskKitSettings(Document):
	def validate(self):
		import origen_desk_kit

		self.odk_version = getattr(origen_desk_kit, "__version__", "")
		self._validate_allowed_roles()

	def _validate_allowed_roles(self):
		"""Reject bad input rather than silently normalizing it.

		The grid isn't the only way rows arrive here — API calls, fixtures and
		imports all reach this doctype — so every rule is enforced server-side.
		"""
		seen = set()
		for row in self.get("allowed_roles") or []:
			role = (row.role or "").strip()
			if not role:
				frappe.throw(_("Allowed Roles contains a blank row. Remove it or pick a role."))
			if role == "Administrator":
				frappe.throw(
					_("The Administrator always has access and must not be added to Allowed Roles. Remove the row — access cannot be revoked from the Administrator, so listing it would imply otherwise.")
				)
			if role in seen:
				frappe.throw(_("Role {0} is listed more than once in Allowed Roles.").format(role))
			if not frappe.db.exists("Role", role):
				frappe.throw(_("Role {0} does not exist.").format(role))
			seen.add(role)


def on_update(doc, method=None):
	"""Reconcile permissions only after the document has fully validated.

	Order matters: validate (above, during save) -> reconcile Custom DocPerm ->
	persist the resulting ownership set. Running the sync here rather than in
	validate() means a rejected save can never leave framework permissions
	changed behind it.
	"""
	owned = sync_doctype_permissions(doc)

	# Persist the ownership set without re-triggering this hook.
	frappe.db.set_value(
		doc.doctype, doc.name, "odk_managed_perms", json.dumps(owned), update_modified=False
	)
	doc.odk_managed_perms = json.dumps(owned)

	# Role changes alter can_customize, which is baked into boot — bump the
	# ODK-scoped counter so the next Desk load sees it. Server-side checks are
	# authoritative meanwhile; boot.can_customize is only a UI hint.
	bump_config_version()
