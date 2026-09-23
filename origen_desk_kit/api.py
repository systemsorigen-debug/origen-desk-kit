"""Whitelisted entrypoints for the Customize Desk editor and Settings form.

Every mutation here calls check_customize_permission() server-side — the single
authorization choke point (origen_desk_kit/permissions.py), which allows the
Administrator always and any role configured in Origen Desk Kit Settings. The UI
hiding a button is never the security boundary. Every write still goes through
Document.save()/insert(), so doctype-level permission checks and validate()
(which re-runs layout_config migration) apply uniformly.
"""

import io
import json
import zipfile

import frappe
from frappe import _
from frappe.utils.file_manager import save_file

from origen_desk_kit.cache import get_config_version
from origen_desk_kit.permissions import check_customize_permission
from origen_desk_kit.rule_validation import validate_element_rules
from origen_desk_kit.layout_schema import DEFAULT_LAYOUT_CONFIG, migrate_layout_config

COLOR_FIELDS = (
	"primary_color",
	"accent_color",
	"navbar_background",
	"navbar_text_color",
	"sidebar_background",
	"sidebar_text_color",
	"page_background",
	"text_color",
	"success_color",
	"warning_color",
	"danger_color",
)
EDITABLE_FIELDS = (*COLOR_FIELDS, "font_family", "font_size", "density", "custom_css", "custom_js")
EXPORT_FIELDS = (*COLOR_FIELDS, "font_family", "font_size", "density", "custom_css", "custom_js")
IMAGE_FIELDS = ("logo", "logo_dark", "favicon")


@frappe.whitelist()
def set_active_theme(theme: str):
	check_customize_permission()
	if not frappe.db.exists("Origen Desk Theme", theme):
		frappe.throw(_("Theme {0} not found").format(theme))
	settings = frappe.get_single("Origen Desk Kit Settings")
	settings.active_theme = theme
	settings.save()


@frappe.whitelist()
def reset_theme_to_defaults(theme: str):
	check_customize_permission()
	doc = frappe.get_doc("Origen Desk Theme", theme)
	for field in COLOR_FIELDS:
		doc.set(field, None)
	doc.font_family = "Default (System Font)"
	doc.font_size = "Default (14px)"
	doc.density = "Comfortable"
	doc.custom_css = None
	doc.custom_js = None
	doc.layout_config = json.dumps(DEFAULT_LAYOUT_CONFIG)
	doc.save()
	return {"config_version": get_config_version()}


@frappe.whitelist()
def reset_toolbar_to_defaults():
	"""Restores Origen Theme Toolbar to its shipped defaults. Reuses field
	metadata defaults rather than a hand-written dict, so it can never drift
	out of sync with the DocType JSON as fields are added later.
	"""
	check_customize_permission()
	doc = frappe.get_single("Origen Theme Toolbar")
	meta = frappe.get_meta("Origen Theme Toolbar")
	skip_fieldtypes = ("Section Break", "Column Break", "Tab Break")
	for df in meta.fields:
		if df.fieldname == "sections" or df.fieldtype in skip_fieldtypes:
			continue
		doc.set(df.fieldname, df.default)
	# Cleared, then re-seeded by validate()'s self-heal (_seed_missing_sections).
	doc.set("sections", [])
	doc.save()
	return {"config_version": get_config_version()}


@frappe.whitelist()
def save_theme_draft(theme: str, data):
	"""The editor's Save action. `data` is the in-memory draft — the DB is only
	ever written here, never by the editor patching the DOM and reading it back.
	"""
	check_customize_permission()
	if isinstance(data, str):
		data = json.loads(data)
	doc = frappe.get_doc("Origen Desk Theme", theme)
	for field in EDITABLE_FIELDS:
		if field in data:
			doc.set(field, data[field])
	if "layout_config" in data:
		layout = data["layout_config"] or {}
		# Server-side re-validation: the client checks too, but a client-side
		# check is not a boundary.
		validate_element_rules(layout.get("element_rules"))
		doc.layout_config = json.dumps(layout)
	doc.save()
	return {"config_version": get_config_version()}


def _get_file_bytes(file_url: str) -> bytes | None:
	"""Read a File's raw bytes.

	`encodings=[]` is load-bearing: File.get_content() otherwise walks
	FILE_ENCODING_OPTIONS and *decodes* the content, returning a str whenever one
	of those encodings happens to succeed. Re-encoding that str to UTF-8 silently
	changes every byte above 127 — a 373-byte zip came back as 386 bytes, and an
	imported PNG logo would have been quietly corrupted the same way. An empty
	list skips the decode loop and returns the bytes as they are on disk.
	"""
	if not file_url:
		return None
	file_doc = frappe.get_last_doc("File", {"file_url": file_url})
	content = file_doc.get_content(encodings=[])
	return content if isinstance(content, bytes) else content.encode("utf-8")


def _extension_for(file_url: str) -> str:
	import os

	return os.path.splitext(file_url)[1] or ".png"


@frappe.whitelist()
def export_theme(theme: str):
	"""Streams a .zip bundle: theme.json (fields, layout_config incl. its own
	schema_version) plus the actual logo/logo_dark/favicon image files — not a
	bare JSON referencing /files/... paths that break on a different install.
	"""
	check_customize_permission()
	doc = frappe.get_doc("Origen Desk Theme", theme)

	exported = {field: doc.get(field) for field in EXPORT_FIELDS}
	exported["theme_name"] = doc.theme_name
	try:
		raw_layout = json.loads(doc.layout_config or "{}")
	except (TypeError, ValueError):
		raw_layout = {}
	exported["layout_config"] = migrate_layout_config(raw_layout)

	buffer = io.BytesIO()
	with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
		for field in IMAGE_FIELDS:
			file_url = doc.get(field)
			if not file_url:
				continue
			content = _get_file_bytes(file_url)
			if not content:
				continue
			filename = f"{field}{_extension_for(file_url)}"
			exported[field] = filename
			zf.writestr(filename, content)
		zf.writestr("theme.json", frappe.as_json(exported))

	frappe.local.response.filename = f"{frappe.scrub(doc.theme_name)}.odktheme.zip"
	frappe.local.response.filecontent = buffer.getvalue()
	frappe.local.response.type = "download"


# Magic-byte signatures. Extensions are attacker-controlled in a zip, so the
# file's actual content decides — and SVG is rejected outright rather than
# pretend-sanitized: it is a document that can carry script and external
# references, not an ordinary image.
IMAGE_SIGNATURES = (
	(b"\x89PNG\r\n\x1a\n", "png"),
	(b"\xff\xd8\xff", "jpg"),
)


def _sniff_image_type(content: bytes) -> str | None:
	for signature, kind in IMAGE_SIGNATURES:
		if content.startswith(signature):
			return kind
	# WEBP is RIFF....WEBP
	if content[:4] == b"RIFF" and content[8:12] == b"WEBP":
		return "webp"
	return None


def _validate_imported_image(filename: str, content: bytes):
	if not content:
		frappe.throw(_("Image {0} in the bundle is empty.").format(filename))
	head = content[:512].lstrip()
	if head[:5].lower() == b"<?xml" or b"<svg" in head[:200].lower():
		frappe.throw(
			_("{0} is an SVG. SVG images aren't accepted in theme bundles — an SVG is a document that can carry scripts, not a plain image. Use PNG, JPEG or WEBP.").format(filename)
		)
	if not _sniff_image_type(content):
		frappe.throw(
			_("{0} isn't a PNG, JPEG or WEBP image (checked by file content, not by its name).").format(filename)
		)


def _unique_theme_name(base: str) -> str:
	name = base
	suffix = 1
	while frappe.db.exists("Origen Desk Theme", name):
		suffix += 1
		name = f"{base} ({suffix})"
	return name


@frappe.whitelist()
def import_theme(file_url: str):
	"""Never overwrites an existing theme of the same name — always creates a
	new one, suffixed on collision.
	"""
	check_customize_permission()
	bundle_bytes = _get_file_bytes(file_url)
	if not bundle_bytes:
		frappe.throw(_("Could not read the uploaded file."))

	with zipfile.ZipFile(io.BytesIO(bundle_bytes)) as zf:
		try:
			theme_json = json.loads(zf.read("theme.json"))
		except KeyError:
			frappe.throw(_("This doesn't look like an Origen Desk Kit theme bundle (missing theme.json)."))

		new_doc = frappe.new_doc("Origen Desk Theme")
		new_doc.theme_name = _unique_theme_name(theme_json.get("theme_name") or "Imported Theme")
		for field in EXPORT_FIELDS:
			if field in theme_json:
				new_doc.set(field, theme_json[field])
		imported_layout = migrate_layout_config(theme_json.get("layout_config") or {})
		validate_element_rules(imported_layout.get("element_rules"))
		new_doc.layout_config = json.dumps(imported_layout)
		new_doc.insert()

		for field in IMAGE_FIELDS:
			filename = theme_json.get(field)
			if not filename:
				continue
			try:
				file_bytes = zf.read(filename)
			except KeyError:
				continue
			_validate_imported_image(filename, file_bytes)
			saved = save_file(filename, file_bytes, "Origen Desk Theme", new_doc.name, is_private=0)
			new_doc.set(field, saved.file_url)

		if any(theme_json.get(f) for f in IMAGE_FIELDS):
			new_doc.save()

	return {"theme_name": new_doc.name}
