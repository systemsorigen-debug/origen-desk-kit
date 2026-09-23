import frappe
from frappe import _
from frappe.model.document import Document

from origen_desk_kit.cache import bump_config_version

# Mirrors slot_registry.js's fixed known-slots philosophy: a small, closed set
# of built-in sections rather than a pluggable registry. Also mirrored in
# origen_theme_toolbar.js (ODK_DEFAULT_SECTIONS) for the form-side seeding
# convenience — not imported there to avoid a JS/py coupling this app doesn't
# otherwise have.
KNOWN_SECTION_KEYS = ("colors", "typography", "navbar", "sidebar", "logo", "element_styles", "advanced")


class OrigenThemeToolbar(Document):
	def validate(self):
		self._seed_missing_sections()
		self._reject_duplicate_sections()

	def _seed_missing_sections(self):
		"""Self-healing, same style as layout_schema.migrate_layout_config: append
		any known section not already present, visible by default, at the end.
		Never reorders or removes existing rows.
		"""
		present = {row.section_key for row in (self.get("sections") or [])}
		for key in KNOWN_SECTION_KEYS:
			if key not in present:
				self.append("sections", {"section_key": key, "visible": 1})

	def _reject_duplicate_sections(self):
		seen = set()
		for row in self.get("sections") or []:
			if row.section_key in seen:
				frappe.throw(
					_("Section {0} is listed more than once in Sections.").format(row.section_key)
				)
			seen.add(row.section_key)


def on_update(doc, method=None):
	# Same shared counter Origen Desk Theme already bumps — one version key
	# covers both theme and toolbar payloads inside frappe.boot.odk.
	bump_config_version()
