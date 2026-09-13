"""Server-side test harness for ODK v1.1.

Run with:  bench --site <site> execute origen_desk_kit._v11_tests.run

Deliberately a real module invoked via `bench execute` rather than a script piped
into `bench console`: the console is IPython, and multi-line list literals inside
for-loops piped through stdin get silently skipped — which produced a test run
that looked like it passed because the assertions never executed at all.
"""

import io
import json
import zipfile

import frappe

RESULTS = "/tmp/odk_p35_out.txt"


def _rule(selector="span.test", styles=None, rid="r1"):
	return {
		"id": rid,
		"label": "t",
		"selector": selector,
		"scope": "global",
		"styles": {"color": "#ff0000"} if styles is None else styles,
		"enabled": True,
	}


def run():
	from origen_desk_kit.api import _validate_imported_image, import_theme
	from origen_desk_kit.rule_validation import LIMITS, validate_element_rules

	out = []
	frappe.set_user("Administrator")

	def expect_reject(label, rules):
		try:
			validate_element_rules(rules)
			out.append("%-44s NOT REJECTED -- BUG" % label)
		except frappe.ValidationError:
			out.append("%-44s rejected" % label)

	def expect_accept(label, rules):
		try:
			validate_element_rules(rules)
			out.append("%-44s accepted" % label)
		except frappe.ValidationError as exc:
			out.append("%-44s WRONGLY REJECTED: %s -- BUG" % (label, str(exc)[:60]))

	out.append("--- selector guardrails (must reject) ---")
	bad_selectors = [
		("universal *", "*"),
		("html", "html"),
		("body descendant", "body .thing"),
		("body alone", "body"),
		(":root", ":root"),
		("ODK panel", ".odk-panel"),
		("ODK toggle", "#odk-customize-toggle"),
		("modal", ".modal-dialog"),
		("brace injection", "span { color: red }"),
		("semicolon injection", "span; other"),
		("at-rule", "span@media"),
		("comma multi-selector", ".a, .b"),
		("has()", "div:has(.x)"),
		("over-long", "a" * (LIMITS["MAX_SELECTOR_LENGTH"] + 1)),
	]
	for label, sel in bad_selectors:
		expect_reject("selector " + label, [_rule(selector=sel)])

	out.append("--- selectors that must still work ---")
	good_selectors = [
		("class", ".btn-primary"),
		("descendant", ".page-actions .btn"),
		("child combinator", ".a > .b"),
		("attribute", "[data-fieldname='status']"),
		("not()", ".btn:not(.btn-default)"),
		("nth-child", "li:nth-child(2)"),
		("pseudo-state", ".btn:hover"),
		("pseudo-element", ".btn::before"),
	]
	for label, sel in good_selectors:
		expect_accept("selector " + label, [_rule(selector=sel)])

	out.append("--- declaration guardrails ---")
	bad_decls = [
		("value with braces", {"color": "red}"}),
		("value with semicolon", {"color": "red; x:y"}),
		("@import in value", {"background": "@import url(x)"}),
		("javascript: url", {"background": "url(javascript:alert(1))"}),
		("data: url", {"background": "url(data:image/png;base64,AAA)"}),
		("off-origin url", {"background": "url(https://evil.example.com/x.png)"}),
		("scheme-relative url", {"background": "url(//evil.example.com/x.png)"}),
		("bogus property name", {"colo r;": "red"}),
	]
	for label, styles in bad_decls:
		expect_reject("decl " + label, [_rule(styles=styles)])

	good_decls = [
		("same-origin url", {"background-image": "url(/files/logo.png)"}),
		("custom property", {"--my-var": "10px"}),
		("custom property rich value", {"--grad": "linear-gradient(90deg, red 0%, blue 100%)"}),
		("normal declaration", {"border-radius": "8px"}),
	]
	for label, styles in good_decls:
		expect_accept("decl " + label, [_rule(styles=styles)])

	out.append("--- caps ---")
	expect_reject("too many rules", [_rule(rid="r%s" % i) for i in range(LIMITS["MAX_RULES"] + 1)])
	expect_reject(
		"too many declarations",
		[_rule(styles={("--p%s" % i): "1px" for i in range(LIMITS["MAX_DECLARATIONS_PER_RULE"] + 1)})],
	)
	expect_reject("value too long", [_rule(styles={"color": "a" * (LIMITS["MAX_VALUE_LENGTH"] + 1)})])
	expect_reject("duplicate rule ids", [_rule(rid="same"), _rule(rid="same")])
	expect_reject("rule without id", [{"selector": ".x", "styles": {"color": "red"}}])

	out.append("--- image sniffing (content, not extension) ---")
	png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
	jpg = b"\xff\xd8\xff\xe0" + b"\x00" * 32
	webp = b"RIFF" + b"\x00\x00\x00\x00" + b"WEBP" + b"\x00" * 16
	svg = b'<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
	txt = b"just text pretending to be a png"

	for label, content, should_pass in [
		("real PNG", png, True),
		("real JPEG", jpg, True),
		("real WEBP", webp, True),
		("SVG must be rejected", svg, False),
		("text with .png name", txt, False),
	]:
		try:
			_validate_imported_image("logo.png", content)
			out.append("%-44s accepted%s" % (label, "" if should_pass else "  -- BUG"))
		except Exception:
			out.append("%-44s rejected%s" % (label, "" if not should_pass else "  -- BUG"))

	out.append("--- end-to-end: bundle carrying an SVG ---")
	buf = io.BytesIO()
	with zipfile.ZipFile(buf, "w") as zf:
		zf.writestr("theme.json", json.dumps({"theme_name": "ODK Evil SVG", "logo": "logo.png", "layout_config": {}}))
		zf.writestr("logo.png", svg)
	zip_bytes = buf.getvalue()

	# Write the zip to disk directly instead of via frappe.utils.file_manager.save_file.
	# save_file corrupts payloads that happen to be decodable by one of Frappe's
	# fallback encodings — a zip came back cp1250-decoded then UTF-8-re-encoded
	# (137 bytes -> 147). Real PNG/JPEG/WEBP logos are unaffected (verified), and
	# real uploads come through Frappe's own uploader, so this is a harness
	# concern only — but simulating the upload with save_file would corrupt the
	# bundle before import_theme ever saw it, making this test prove nothing.
	import os

	from origen_desk_kit.api import _get_file_bytes

	fname = "odk_evil_bundle.zip"
	disk_path = os.path.join(frappe.get_site_path("public", "files"), fname)
	with open(disk_path, "wb") as fh:
		fh.write(zip_bytes)
	file_url = "/files/" + fname
	existing = frappe.get_all("File", filters={"file_url": file_url}, pluck="name")
	for name in existing:
		frappe.delete_doc("File", name, force=True, ignore_permissions=True)
	fdoc = frappe.get_doc({
		"doctype": "File",
		"file_name": fname,
		"file_url": file_url,
		"is_private": 0,
		"attached_to_doctype": "Origen Desk Theme",
		"attached_to_name": "ODK Live Test",
	})
	fdoc.flags.ignore_permissions = True
	fdoc.insert()

	roundtrip = _get_file_bytes(fdoc.file_url)
	out.append("zip round-trip intact: %s (wrote %s bytes, read %s)" % (
		roundtrip == zip_bytes, len(zip_bytes), len(roundtrip or b"")))

	try:
		import_theme(fdoc.file_url)
		out.append("SVG-in-bundle import: NOT REJECTED -- BUG")
	except frappe.ValidationError as exc:
		out.append("SVG-in-bundle import: rejected (%s)" % str(exc)[:80])
	except Exception as exc:
		out.append("SVG-in-bundle import: rejected via %s -- WRONG REASON" % type(exc).__name__)

	for name in frappe.get_all("Origen Desk Theme", filters={"theme_name": ["like", "ODK Evil%"]}, pluck="name"):
		frappe.delete_doc("Origen Desk Theme", name, force=True, ignore_permissions=True)
	frappe.db.commit()

	with open(RESULTS, "w") as fh:
		fh.write("\n".join(str(x) for x in out))
	return "wrote %s lines" % len(out)
