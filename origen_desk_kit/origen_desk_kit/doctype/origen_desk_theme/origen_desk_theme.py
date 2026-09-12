import json

import frappe
from frappe import _
from frappe.model.document import Document

from origen_desk_kit.cache import bump_config_version
from origen_desk_kit.layout_schema import migrate_layout_config


class OrigenDeskTheme(Document):
	def validate(self):
		self.layout_config = self._get_migrated_layout_config_json()

	def _get_migrated_layout_config_json(self) -> str:
		raw = self.layout_config
		if isinstance(raw, dict):
			data = raw
		else:
			try:
				data = json.loads(raw) if raw else {}
			except (TypeError, ValueError):
				data = {}
		migrated = migrate_layout_config(data)
		return json.dumps(migrated)


def on_update(doc, method=None):
	# Bumping the ODK config-version cache key is independent of this save —
	# it must never trigger another doc.save() (which would re-fire this same
	# hook and risk a recursive loop).
	bump_config_version()


def on_trash(doc, method=None):
	active_theme = frappe.db.get_single_value("Origen Desk Kit Settings", "active_theme")
	if active_theme == doc.name:
		frappe.throw(
			_("Cannot delete the active theme — switch Origen Desk Kit Settings to a different theme first."),
			title=_("Active Theme"),
		)
