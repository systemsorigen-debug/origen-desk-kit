"""Origen Theme Toolbar's Advanced fields (custom_css_global, custom_css_page,
custom_js_global, custom_js_page, page_route) were a single shared
configuration. They are now Light/Dark-variant-specific
(custom_css_global_light/_dark, etc.) — see origen_theme_toolbar.json.

Origen Theme Toolbar is a Single, so its values live in `tabSingles` as
(doctype, field, value) rows, not a real table with columns to ALTER. That
means there is no schema race to avoid here (unlike a normal doctype): the
old rows simply stay in `tabSingles`, orphaned, once the DocType JSON no
longer lists those fieldnames. This patch reads them directly (raw SQL,
since the current meta no longer knows these fieldnames) and carries any
non-blank value into the new `_light` field of the same name — treating
"was applying regardless of theme" as "closest single continuation is
Light" — leaving the new `_dark` fields blank. Idempotent: once the old
rows are gone (a fresh install, or having already run once), this is a
no-op.
"""

import frappe

OLD_TO_NEW_LIGHT = {
	"custom_css_global": "custom_css_global_light",
	"custom_css_page": "custom_css_page_light",
	"custom_js_global": "custom_js_global_light",
	"custom_js_page": "custom_js_page_light",
	"page_route": "page_route_light",
}


def execute():
	if not frappe.db.exists("DocType", "Origen Theme Toolbar"):
		return

	old_fields = list(OLD_TO_NEW_LIGHT.keys())
	placeholders = ", ".join(["%s"] * len(old_fields))
	rows = frappe.db.sql(
		f"""
		SELECT field, value FROM `tabSingles`
		WHERE doctype = 'Origen Theme Toolbar' AND field IN ({placeholders})
		""",
		old_fields,
		as_dict=True,
	)
	old_values = {row.field: row.value for row in rows if row.value}
	if not old_values:
		return

	doc = frappe.get_single("Origen Theme Toolbar")
	changed = False
	for old_field, new_field in OLD_TO_NEW_LIGHT.items():
		value = old_values.get(old_field)
		if value and not doc.get(new_field):
			doc.set(new_field, value)
			changed = True
	if changed:
		doc.save(ignore_permissions=True)

	# Clean up the orphaned old rows now that their content has been carried
	# over — leaving them behind is harmless (nothing reads them) but they'd
	# otherwise linger in tabSingles forever.
	frappe.db.sql(
		f"""
		DELETE FROM `tabSingles`
		WHERE doctype = 'Origen Theme Toolbar' AND field IN ({placeholders})
		""",
		old_fields,
	)
