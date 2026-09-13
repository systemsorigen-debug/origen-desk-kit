frappe.provide("origen_desk_kit");

/*
 * Element rules: route canonicalization, selector generation, validation and
 * stylesheet compilation.
 *
 * SIDE-EFFECT FREE ON IMPORT (see the ?odk=off contract in the bundle entry):
 * this module only defines functions on the origen_desk_kit namespace. It must
 * never touch the DOM, attach a listener or register a route hook at import
 * time — the entry point calls into it explicitly, after the safe-mode check.
 */

// ---------------------------------------------------------------------------
// Limits — one constants block, enforced here and mirrored server-side.
// ---------------------------------------------------------------------------
origen_desk_kit.LIMITS = {
	MAX_RULES: 200,
	MAX_DECLARATIONS_PER_RULE: 40,
	MAX_SELECTOR_LENGTH: 300,
	MAX_LABEL_LENGTH: 120,
	MAX_PROPERTY_LENGTH: 60,
	MAX_VALUE_LENGTH: 400,
	MAX_SERIALIZED_BYTES: 256 * 1024,
	// Two different numbers on purpose: how many matches we're willing to outline,
	// and the point at which breadth is worth warning about.
	HIGHLIGHT_CAP: 50,
	BROAD_WARN_THRESHOLD: 25,
};

// Selectors that are never allowed, at any breadth.
origen_desk_kit.FORBIDDEN_SELECTOR_PATTERNS = [
	/^\s*\*\s*$/,
	/(^|[\s>+~(])html(\s|$|[.#:\[])/i,
	/(^|[\s>+~(])body(\s|$|[.#:\[])/i,
	/:root/i,
	/\.odk-panel/i,
	/#odk-customize-toggle/i,
	/\.odk-picker/i,
	/\.modal/i,
];

// ---------------------------------------------------------------------------
// Route canonicalization — THE single implementation.
// ---------------------------------------------------------------------------
/*
 * Used by all four call sites: rule creation, runtime stamping of
 * data-odk-route, rule compilation, and preview. Never reimplement route
 * parsing elsewhere — if creation produced "query-report/Sales Analytics" while
 * runtime stamped "query-report/Sales%20Analytics", page-scoped rules would
 * silently never match, which is close to invisible in testing.
 *
 * Normalization is by route TYPE, not by blindly dropping the last segment:
 *   Form/user/Administrator  -> "form/user"        (all User forms)
 *   List/User/List           -> "list/user"
 *   query-report/Sales X     -> "query-report/sales x"   (report name KEPT —
 *                               dropping it would turn "this report" into
 *                               "every report")
 */
origen_desk_kit.get_odk_route_key = function (route) {
	let parts = route;
	if (!Array.isArray(parts)) {
		try {
			parts = frappe.get_route() || [];
		} catch (e) {
			parts = [];
		}
	}
	parts = parts.filter((p) => p !== undefined && p !== null && p !== "").map((p) => decodeURIComponent(String(p)));
	if (!parts.length) return "home";

	const type = parts[0].toLowerCase();

	if (type === "form") {
		// Form/<doctype>/<docname> -> drop the docname: "this page" means all
		// forms of that doctype, not one record.
		return ["form", (parts[1] || "").toLowerCase()].filter(Boolean).join("/");
	}
	if (type === "list") {
		// List/<doctype>[/<view>] -> keep the doctype, drop the view variant.
		return ["list", (parts[1] || "").toLowerCase()].filter(Boolean).join("/");
	}
	// Everything else (query-report, dashboard, workspace, print, …) keeps its
	// full path, lowercased — the trailing segment is part of the identity.
	return parts.map((p) => p.toLowerCase()).join("/");
};

// CSS.escape with a shim, so a route containing a quote/space/slash can never
// break out of the attribute selector.
origen_desk_kit.css_escape = function (value) {
	const str = String(value);
	if (window.CSS && typeof CSS.escape === "function") return CSS.escape(str);
	return str.replace(/[^a-zA-Z0-9_ -￿-]/g, (ch) => "\\" + ch);
};

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------
origen_desk_kit.validate_selector = function (selector) {
	const L = origen_desk_kit.LIMITS;
	const value = (selector || "").trim();
	if (!value) return { ok: false, error: __("Selector is empty.") };
	if (value.length > L.MAX_SELECTOR_LENGTH) {
		return { ok: false, error: __("Selector is too long (max {0} characters).", [L.MAX_SELECTOR_LENGTH]) };
	}
	// Structural safety: no way to close our rule and start another.
	if (/[{};]/.test(value) || value.includes("@") || value.includes("/*")) {
		return { ok: false, error: __("Selector contains characters that aren't allowed ({ } ; @ or comments).") };
	}
	if (value.includes(",")) {
		return {
			ok: false,
			error: __("One selector per rule — a comma would make this several rules and break the match count. Add a second rule instead."),
		};
	}
	if (/:has\(/i.test(value)) {
		return { ok: false, error: __(":has() isn't supported — it's expensive page-wide and reaches upward in ways that surprise people.") };
	}
	for (const pattern of origen_desk_kit.FORBIDDEN_SELECTOR_PATTERNS) {
		if (pattern.test(value)) {
			return { ok: false, error: __("That selector targets the page itself or the editor's own UI, which would make this change impossible to undo.") };
		}
	}
	// The browser owns CSS grammar — let it be the parser.
	try {
		document.querySelector(value);
	} catch (e) {
		return { ok: false, error: __("That isn't a valid CSS selector.") };
	}
	return { ok: true };
};

origen_desk_kit.count_matches = function (selector) {
	try {
		return document.querySelectorAll(selector).length;
	} catch (e) {
		return 0;
	}
};

/*
 * Briefly outline what a selector matches, so breadth is visible rather than
 * abstract. Capped independently of the warning threshold: outlining thousands
 * of nodes would repaint the whole page and tell the user nothing.
 */
origen_desk_kit.flash_matches = function (selector) {
	document.querySelectorAll(".odk-match-flash").forEach((el) => el.classList.remove("odk-match-flash"));
	let nodes;
	try {
		nodes = document.querySelectorAll(selector);
	} catch (e) {
		return;
	}
	if (!nodes.length || nodes.length > origen_desk_kit.LIMITS.HIGHLIGHT_CAP) return;
	nodes.forEach((el) => {
		if (el.closest(".odk-panel, #odk-customize-toggle")) return;
		el.classList.add("odk-match-flash");
	});
	setTimeout(() => {
		document.querySelectorAll(".odk-match-flash").forEach((el) => el.classList.remove("odk-match-flash"));
	}, 1200);
};

const URL_RE = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;

origen_desk_kit.validate_declaration = function (property, value) {
	const L = origen_desk_kit.LIMITS;
	const prop = (property || "").trim();
	const val = (value || "").trim();
	if (!prop) return { ok: false, error: __("Property is empty.") };
	if (prop.length > L.MAX_PROPERTY_LENGTH) return { ok: false, error: __("Property name is too long.") };
	if (val.length > L.MAX_VALUE_LENGTH) return { ok: false, error: __("Value is too long.") };

	const is_custom_property = prop.startsWith("--");
	if (!is_custom_property && !/^[a-z-]+$/i.test(prop)) {
		return { ok: false, error: __("{0} doesn't look like a CSS property.", [prop]) };
	}
	if (/[{}();]/.test(prop)) return { ok: false, error: __("Property contains invalid characters.") };

	// Values: custom properties legitimately hold almost any token sequence, so
	// they get the SAFETY rules only, not the narrow value grammar — otherwise
	// "advanced" couldn't do the one thing advanced users want.
	if (/[{}]/.test(val) || val.includes(";")) {
		return { ok: false, error: __("Value can't contain { } or ;") };
	}
	if (/@import/i.test(val) || /^\s*@/.test(val)) {
		return { ok: false, error: __("At-rules like @import aren't allowed.") };
	}

	// url() is classified by RESOLVED ORIGIN, not string prefix — that's what
	// catches scheme-relative //evil.com/x, which a "starts with http" check misses.
	let match;
	URL_RE.lastIndex = 0;
	while ((match = URL_RE.exec(val)) !== null) {
		const raw = (match[2] || "").trim();
		if (/^(javascript|data):/i.test(raw)) {
			return { ok: false, error: __("javascript: and data: URLs aren't allowed.") };
		}
		let resolved;
		try {
			resolved = new URL(raw, window.location.origin);
		} catch (e) {
			return { ok: false, error: __("Couldn't understand the URL in that value.") };
		}
		if (resolved.origin !== window.location.origin) {
			return { ok: false, error: __("Only images from this site are allowed ({0} is external).", [resolved.origin]) };
		}
	}
	return { ok: true };
};

origen_desk_kit.validate_rule = function (rule) {
	const L = origen_desk_kit.LIMITS;
	if (!rule || typeof rule !== "object") return { ok: false, error: __("Malformed rule.") };
	if ((rule.label || "").length > L.MAX_LABEL_LENGTH) return { ok: false, error: __("Label is too long.") };

	const sel = origen_desk_kit.validate_selector(rule.selector);
	if (!sel.ok) return sel;

	const styles = rule.styles || {};
	const keys = Object.keys(styles);
	if (keys.length > L.MAX_DECLARATIONS_PER_RULE) {
		return { ok: false, error: __("Too many properties on one rule (max {0}).", [L.MAX_DECLARATIONS_PER_RULE]) };
	}
	for (const prop of keys) {
		const check = origen_desk_kit.validate_declaration(prop, styles[prop]);
		if (!check.ok) return check;
	}
	return { ok: true };
};

// ---------------------------------------------------------------------------
// Compilation
// ---------------------------------------------------------------------------
/*
 * Rules compile in ARRAY ORDER, so a later rule beats an earlier one at equal
 * specificity — the ordinary cascade, with the array as its visible
 * representation. Specificity comes from the html.odk-theme prefix (doubled when
 * a rule asks to win harder); !important is opt-in per declaration via
 * `force`, never blanket, because blanket !important breaks :hover/:focus and
 * makes rules impossible to override later.
 */
origen_desk_kit.compile_rules = function (rules, options) {
	const opts = options || {};
	const out = [];
	for (const rule of rules || []) {
		if (!rule || rule.enabled === false) continue;
		if (!origen_desk_kit.validate_rule(rule).ok) continue;

		const styles = rule.styles || {};
		const forced = rule.force || {};
		const decls = Object.keys(styles)
			.map((prop) => {
				const value = styles[prop];
				if (value === undefined || value === null || value === "") return null;
				return `\t${prop}: ${value}${forced[prop] ? " !important" : ""};`;
			})
			.filter(Boolean);
		if (!decls.length) continue;

		let prefix = rule.strong ? "html.odk-theme.odk-theme" : "html.odk-theme";
		const route = rule.scope && rule.scope !== "global" ? rule.scope.route : null;
		if (route) {
			prefix += `[data-odk-route="${origen_desk_kit.css_escape(route)}"]`;
		}
		out.push(`${prefix} ${rule.selector} {\n${decls.join("\n")}\n}`);
	}
	if (opts.comment) out.unshift(`/* ${opts.comment} */`);
	return out.join("\n");
};
