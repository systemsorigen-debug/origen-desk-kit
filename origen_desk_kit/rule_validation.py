"""Server-side validation for element rules — the actual security boundary.

The client already runs each selector through document.querySelector, which is
the authoritative CSS *grammar* check (the browser owns the grammar). This module
deliberately does NOT try to reimplement a CSS parser in regex: a pattern strict
enough to be meaningful would reject legitimate selectors the browser accepts,
and a loose one protects nothing. What it does instead is STRUCTURAL safety —
the things that must hold no matter what a client sends, since a client-side-only
check is not a boundary at all.
"""

import json
import re
from urllib.parse import urlparse

import frappe
from frappe import _

# Mirrors origen_desk_kit.LIMITS in public/js/element_rules.js — keep in step.
LIMITS = {
	"MAX_RULES": 200,
	"MAX_DECLARATIONS_PER_RULE": 40,
	"MAX_SELECTOR_LENGTH": 300,
	"MAX_LABEL_LENGTH": 120,
	"MAX_PROPERTY_LENGTH": 60,
	"MAX_VALUE_LENGTH": 400,
	"MAX_SERIALIZED_BYTES": 256 * 1024,
}

FORBIDDEN_SELECTOR_PATTERNS = [
	re.compile(r"^\s*\*\s*$"),
	re.compile(r"(^|[\s>+~(])html(\s|$|[.#:\[])", re.I),
	re.compile(r"(^|[\s>+~(])body(\s|$|[.#:\[])", re.I),
	re.compile(r":root", re.I),
	re.compile(r"\.odk-panel", re.I),
	re.compile(r"#odk-customize-toggle", re.I),
	re.compile(r"\.odk-picker", re.I),
	re.compile(r"\.modal", re.I),
]

URL_RE = re.compile(r"url\(\s*(['\"]?)([^'\")]+)\1\s*\)", re.I)
PROPERTY_RE = re.compile(r"^[a-zA-Z-]+$")


def _reject(message: str):
	frappe.throw(message, frappe.ValidationError, _("Invalid style rule"))


def validate_selector(selector: str):
	value = (selector or "").strip()
	if not value:
		_reject(_("A style rule has an empty selector."))
	if len(value) > LIMITS["MAX_SELECTOR_LENGTH"]:
		_reject(_("Selector is too long (max {0} characters).").format(LIMITS["MAX_SELECTOR_LENGTH"]))
	if re.search(r"[{};]", value) or "@" in value or "/*" in value:
		_reject(_("Selector contains characters that aren't allowed: {0}").format(value))
	if "," in value:
		_reject(_("One selector per rule — '{0}' contains a comma.").format(value))
	if re.search(r":has\(", value, re.I):
		_reject(_(":has() isn't supported in style rules."))
	for pattern in FORBIDDEN_SELECTOR_PATTERNS:
		if pattern.search(value):
			_reject(
				_("Selector '{0}' targets the page itself or the editor's own UI, which would make the change impossible to undo.").format(value)
			)


def validate_declaration(prop: str, value):
	prop = (prop or "").strip()
	value = "" if value is None else str(value).strip()

	if not prop:
		_reject(_("A style rule has an empty property name."))
	if len(prop) > LIMITS["MAX_PROPERTY_LENGTH"]:
		_reject(_("Property name is too long: {0}").format(prop))
	if len(value) > LIMITS["MAX_VALUE_LENGTH"]:
		_reject(_("Value for {0} is too long.").format(prop))

	is_custom_property = prop.startswith("--")
	if not is_custom_property and not PROPERTY_RE.match(prop):
		_reject(_("{0} doesn't look like a CSS property.").format(prop))
	if re.search(r"[{}();]", prop):
		_reject(_("Property name contains invalid characters: {0}").format(prop))

	# Custom properties hold near-arbitrary token sequences by design, so they get
	# the safety rules only — not the narrow value grammar. Ordinary properties
	# get both.
	if re.search(r"[{}]", value) or ";" in value:
		_reject(_("Value for {0} can't contain {{ }} or ;").format(prop))
	if re.search(r"@import", value, re.I) or value.startswith("@"):
		_reject(_("At-rules like @import aren't allowed in values."))

	site_host = (urlparse(frappe.utils.get_url()).netloc or "").lower()
	for match in URL_RE.finditer(value):
		raw = (match.group(2) or "").strip()
		if re.match(r"^(javascript|data):", raw, re.I):
			_reject(_("javascript: and data: URLs aren't allowed."))
		# Scheme-relative //host/x is external even though it doesn't start with
		# http — classify by resolved host, never by string prefix.
		if raw.startswith("//"):
			host = urlparse("https:" + raw).netloc.lower()
		else:
			parsed = urlparse(raw)
			host = (parsed.netloc or "").lower()
		if host and host != site_host:
			_reject(_("Only images from this site are allowed — {0} is external.").format(raw))


def validate_element_rules(rules):
	"""Validate the whole element_rules array. Refuses, never truncates."""
	if rules is None:
		return []
	if not isinstance(rules, list):
		_reject(_("element_rules must be a list."))
	if len(rules) > LIMITS["MAX_RULES"]:
		_reject(_("Too many style rules ({0}); the maximum is {1}.").format(len(rules), LIMITS["MAX_RULES"]))

	serialized = json.dumps(rules)
	if len(serialized.encode("utf-8")) > LIMITS["MAX_SERIALIZED_BYTES"]:
		_reject(_("Style rules are too large ({0} KB); the maximum is {1} KB.").format(
			len(serialized.encode("utf-8")) // 1024, LIMITS["MAX_SERIALIZED_BYTES"] // 1024))

	seen_ids = set()
	for rule in rules:
		if not isinstance(rule, dict):
			_reject(_("Malformed style rule."))
		rule_id = rule.get("id")
		if not rule_id:
			_reject(_("A style rule is missing its id."))
		if rule_id in seen_ids:
			_reject(_("Duplicate style rule id {0}.").format(rule_id))
		seen_ids.add(rule_id)

		if len(str(rule.get("label") or "")) > LIMITS["MAX_LABEL_LENGTH"]:
			_reject(_("Style rule label is too long."))

		validate_selector(rule.get("selector"))

		styles = rule.get("styles") or {}
		if not isinstance(styles, dict):
			_reject(_("Style rule styles must be an object."))
		if len(styles) > LIMITS["MAX_DECLARATIONS_PER_RULE"]:
			_reject(_("Too many properties on one rule (max {0}).").format(LIMITS["MAX_DECLARATIONS_PER_RULE"]))
		for prop, value in styles.items():
			validate_declaration(prop, value)

	return rules
