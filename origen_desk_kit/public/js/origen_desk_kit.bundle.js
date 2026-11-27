/*
 * Single esbuild entry point for all ODK-authored JS.
 *
 * These are side-effect imports, not separate hooks.py includes, for a specific
 * reason: frappe's include_script() emits a plain <script src> with NO cache-
 * busting query string, and bundled_asset() only hash-renames files matching
 * *.bundle.js. Plain files under public/js are therefore served at a stable path
 * with Cache-Control: max-age=43200 — so a browser keeps running yesterday's
 * code for up to 12 hours after a deploy. That actually bit a user: a rebuilt
 * editor.js was live on the server while their browser still ran the old one.
 * Everything ODK authors now rides the hashed bundle filename, which changes on
 * every build, so a normal page load always picks up current code.
 *
 * sortable.min.js deliberately stays a separate plain include: it's a UMD build
 * that assigns window.Sortable only when loaded as a classic script (esbuild
 * would treat it as CJS and the global would never be set), and being a pinned
 * third-party file that never changes, a long cache on it is desirable.
 */
import "./layout_schema.js";
import "./slot_registry.js";
import "./element_rules.js";
import "./element_picker.js";
import "./origen_desk_kit_editor.js";

frappe.provide("origen_desk_kit");

/*
 * Always-on runtime theming engine. The database, not the DOM, is always the
 * source of truth: this file is a pure renderer that goes
 * frappe.boot.odk -> DOM, never the other way round (the editor, in
 * origen_desk_kit_editor.js, writes drafts back to the DB explicitly on Save
 * — nothing in this file ever persists anything).
 *
 * Color mapping below targets REAL, confirmed Frappe 16 CSS custom properties
 * read directly from frappe/public/scss/{common,desk}/css_variables.scss —
 * not guessed names. --primary itself turned out to be referenced
 * (var(--primary)) but never actually defined anywhere in core's own SCSS, so
 * it's deliberately NOT relied on; accent/sidebar theming instead goes through
 * ODK's own --odk-* namespace applied via direct rules in
 * origen_desk_kit.bundle.css, which is more honest than pretending an
 * unconfirmed variable exists.
 */

// Every variable this engine ever sets, real Frappe tokens and ODK's own
// namespace alike. Clearing exactly this list before applying a new theme
// (or before disabling) is what prevents residue between themes and makes the
// `enabled` kill-switch's cosmetic revert instant and complete.
origen_desk_kit.ODK_OWNED_VARS = [
	// Real Frappe tokens
	"--bg-color",
	"--fg-color",
	"--card-bg",
	"--navbar-bg",
	"--text-color",
	"--heading-color",
	"--text-muted",
	"--border-color",
	"--control-bg",
	"--btn-primary",
	"--primary-color",
	"--alert-text-success",
	"--alert-bg-success",
	"--alert-text-warning",
	"--alert-bg-warning",
	"--alert-text-danger",
	"--alert-bg-danger",
	// ODK's own namespace (consumed by origen_desk_kit.bundle.css)
	"--odk-accent-color",
	"--odk-sidebar-bg",
	"--odk-page-head-density",
	"--odk-sidebar-width",
	"--odk-logo-width",
	"--odk-font-family",
];

origen_desk_kit.DENSITY_PAGE_HEAD_HEIGHT = {
	Compact: "40px",
	Comfortable: "48px",
	Spacious: "60px",
};

origen_desk_kit.FONT_STACKS = {
	"Default (System Font)": null, // no override — leaves Frappe's own font stack alone
	Inter: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
	Roboto: "'Roboto', -apple-system, BlinkMacSystemFont, sans-serif",
	"Open Sans": "'Open Sans', -apple-system, BlinkMacSystemFont, sans-serif",
	Lato: "'Lato', -apple-system, BlinkMacSystemFont, sans-serif",
	Poppins: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif",
	"Source Sans 3": "'Source Sans 3', -apple-system, BlinkMacSystemFont, sans-serif",
	Nunito: "'Nunito', -apple-system, BlinkMacSystemFont, sans-serif",
	"Work Sans": "'Work Sans', -apple-system, BlinkMacSystemFont, sans-serif",
	"IBM Plex Sans": "'IBM Plex Sans', -apple-system, BlinkMacSystemFont, sans-serif",
};

// Load only the one selected font's stylesheet, never the whole catalogue —
// and only once per font, ever, per page.
origen_desk_kit._loaded_fonts = origen_desk_kit._loaded_fonts || {};
origen_desk_kit.ensure_font_loaded = function (font_family) {
	if (!font_family || font_family === "Default (System Font)") return;
	if (origen_desk_kit._loaded_fonts[font_family]) return;
	const handle = font_family.replace(/ /g, "+");
	const link = document.createElement("link");
	link.rel = "stylesheet";
	link.href = `https://fonts.googleapis.com/css2?family=${handle}:wght@400;500;600;700&display=swap`;
	link.onerror = () => {
		// Blocked/offline network: silently keep the system-font fallback
		// already baked into FONT_STACKS — never leaves text invisible.
	};
	document.head.appendChild(link);
	origen_desk_kit._loaded_fonts[font_family] = true;
};

origen_desk_kit.clear_owned_vars = function () {
	const root = document.documentElement;
	for (const name of origen_desk_kit.ODK_OWNED_VARS) {
		root.style.removeProperty(name);
	}
};

origen_desk_kit.apply_theme = function (theme) {
	const root = document.documentElement;
	origen_desk_kit.clear_owned_vars();
	if (!theme) return;

	const set = (name, value) => {
		if (value) root.style.setProperty(name, value);
	};

	// --bg-color is Frappe's page ground; --fg-color/--card-bg are its card/surface
	// tokens. All three follow page_background so surfaces stay consistent with the
	// page. They deliberately do NOT follow navbar_background: an early version did
	// that, and a live screenshot showed every card turning navbar-dark while
	// --text-color stayed dark, i.e. unreadable dark-on-dark. The navbar is its own
	// surface and gets its own token below.
	set("--bg-color", theme.page_background);
	set("--fg-color", theme.page_background);
	set("--card-bg", theme.page_background);
	set("--navbar-bg", theme.navbar_background);
	set("--text-color", theme.text_color);
	set("--heading-color", theme.text_color);
	set("--control-bg", theme.page_background);
	set("--btn-primary", theme.primary_color);
	set("--primary-color", theme.primary_color);
	set("--alert-text-success", theme.success_color);
	set("--alert-text-warning", theme.warning_color);
	set("--alert-text-danger", theme.danger_color);
	set("--odk-accent-color", theme.accent_color);
	set("--odk-sidebar-bg", theme.sidebar_background);

	const density = (theme.layout_config && theme.layout_config.slots && theme.layout_config.slots.page_head
		? theme.layout_config.slots.page_head.density
		: theme.density) || theme.density;
	const densityLabel = density ? density[0].toUpperCase() + density.slice(1) : "Comfortable";
	set("--odk-page-head-density", origen_desk_kit.DENSITY_PAGE_HEAD_HEIGHT[densityLabel] || null);

	const sidebarSlot = theme.layout_config && theme.layout_config.slots && theme.layout_config.slots.sidebar;
	if (sidebarSlot && sidebarSlot.width) {
		set("--odk-sidebar-width", `${sidebarSlot.width}px`);
	}
	const logoSlot = theme.layout_config && theme.layout_config.slots && theme.layout_config.slots.logo;
	if (logoSlot && logoSlot.width) {
		set("--odk-logo-width", `${logoSlot.width}px`);
	}

	if (theme.font_family && theme.font_family !== "Default (System Font)") {
		origen_desk_kit.ensure_font_loaded(theme.font_family);
		const stack = origen_desk_kit.FONT_STACKS[theme.font_family];
		if (stack) set("--odk-font-family", stack);
	}

	root.classList.toggle("odk-theme", true);
	root.classList.toggle(
		"odk-sidebar-hidden",
		!!(sidebarSlot && sidebarSlot.visible === false)
	);

	origen_desk_kit.apply_navbar_visibility(theme.layout_config);
	origen_desk_kit.apply_branding(theme);
	origen_desk_kit.apply_element_rules(theme.layout_config);
	origen_desk_kit.apply_custom_css(theme.custom_css);
};

/*
 * Branding: swap the navbar logo image and the favicon.
 *
 * Kept reversible like everything else ODK touches — the original src is stashed
 * on the element the first time it's replaced (data-odk-original-src) so disable()
 * and theme-switching can put it back rather than leaving the previous theme's
 * logo behind. Selectors verified live on Frappe 16: <img id="brand-logo"> inside
 * .navbar-home.
 */
origen_desk_kit.apply_branding = function (theme) {
	const apply = () => {
		const logoEl = document.querySelector("#brand-logo, .navbar-home img, .navbar-brand img");
		if (!logoEl) return false;

		if (logoEl.dataset.odkOriginalSrc === undefined) {
			logoEl.dataset.odkOriginalSrc = logoEl.getAttribute("src") || "";
		}
		// Respect Frappe's own light/dark state when a dark-mode logo is provided.
		const isDark = document.documentElement.getAttribute("data-theme") === "dark";
		const wanted = (isDark && theme.logo_dark) || theme.logo;
		logoEl.setAttribute("src", wanted || logoEl.dataset.odkOriginalSrc);
		return true;
	};

	if (!apply()) {
		let attempts = 0;
		const interval = setInterval(() => {
			attempts += 1;
			if (apply() || attempts > 20) clearInterval(interval);
		}, 250);
	}

	if (theme.favicon) {
		let link = document.getElementById("odk-favicon");
		if (!link) {
			link = document.createElement("link");
			link.id = "odk-favicon";
			link.rel = "shortcut icon";
			document.head.appendChild(link);
		}
		link.href = theme.favicon;
	} else {
		const existing = document.getElementById("odk-favicon");
		if (existing) existing.remove();
	}
};

origen_desk_kit.reset_branding = function () {
	const logoEl = document.querySelector("#brand-logo, .navbar-home img, .navbar-brand img");
	if (logoEl && logoEl.dataset.odkOriginalSrc !== undefined) {
		logoEl.setAttribute("src", logoEl.dataset.odkOriginalSrc);
	}
	const favicon = document.getElementById("odk-favicon");
	if (favicon) favicon.remove();
};

/*
 * Element rules are applied as ONE owned <style> element, replaced wholesale —
 * same discipline as apply_custom_css(). Because it's a stylesheet rather than
 * inline styles, rules survive SPA re-renders for free: nothing needs
 * re-applying on route change, only the data-odk-route attribute updates.
 */
origen_desk_kit._rules_style_el = null;
origen_desk_kit.apply_element_rules = function (layout_config) {
	if (origen_desk_kit._rules_style_el) {
		origen_desk_kit._rules_style_el.remove();
		origen_desk_kit._rules_style_el = null;
	}
	const rules = (layout_config && layout_config.element_rules) || [];
	if (!rules.length) return;
	const css = origen_desk_kit.compile_rules(rules);
	if (!css) return;
	const style = document.createElement("style");
	style.id = "odk-element-rules";
	style.textContent = css;
	document.head.appendChild(style);
	origen_desk_kit._rules_style_el = style;
};

/** Stamp the canonical route key so page-scoped rules can match it. */
origen_desk_kit.stamp_route = function () {
	try {
		document.documentElement.setAttribute("data-odk-route", origen_desk_kit.get_odk_route_key());
	} catch (e) {
		/* never let route stamping break a page */
	}
};

origen_desk_kit._custom_style_el = null;
origen_desk_kit.apply_custom_css = function (css) {
	if (origen_desk_kit._custom_style_el) {
		origen_desk_kit._custom_style_el.remove();
		origen_desk_kit._custom_style_el = null;
	}
	if (!css) return;
	const style = document.createElement("style");
	style.id = "odk-custom-css";
	style.textContent = css;
	document.head.appendChild(style);
	origen_desk_kit._custom_style_el = style;
};

// Slot-based visibility for navbar icons. Applied once the target DOM exists
// (Desk's navbar renders async on first load), and safely skipped — never
// thrown — for any icon the slot registry can't currently locate.
origen_desk_kit.apply_navbar_visibility = function (layout_config) {
	const navbarSlot = layout_config && layout_config.slots && layout_config.slots.navbar_icons;
	if (!navbarSlot) return;

	const tryApply = () => {
		if (!window.origen_desk_kit || !origen_desk_kit.resolve_slots) return false;
		const resolved = origen_desk_kit.resolve_slots();
		const group = resolved.navbar_icons;
		if (!group || !group.available) return false;

		const visible = new Set(navbarSlot.visible || Object.keys(group.items));
		for (const [key, item] of Object.entries(group.items)) {
			if (!item.available) continue;
			item.el.classList.toggle("odk-hidden", !visible.has(key));
		}

		if (Array.isArray(navbarSlot.order)) {
			const parent = Object.values(group.items).find((i) => i.available)?.el?.parentElement;
			if (parent) {
				navbarSlot.order.forEach((key) => {
					const item = group.items[key];
					if (item && item.available && item.el.parentElement === parent) {
						parent.appendChild(item.el);
					}
				});
			}
		}
		return true;
	};

	if (!tryApply()) {
		// Navbar not in the DOM yet on first paint — retry shortly rather than
		// polling forever.
		let attempts = 0;
		const interval = setInterval(() => {
			attempts += 1;
			if (tryApply() || attempts > 20) clearInterval(interval);
		}, 250);
	}
};

origen_desk_kit.disable = function () {
	origen_desk_kit.clear_owned_vars();
	origen_desk_kit.reset_branding();
	origen_desk_kit.apply_element_rules(null);
	origen_desk_kit.apply_custom_css(null);
	document.documentElement.classList.remove("odk-theme", "odk-sidebar-hidden");
	document.querySelectorAll(".odk-hidden").forEach((el) => el.classList.remove("odk-hidden"));
};

origen_desk_kit.boot_and_apply = function () {
	// If the editor restored an in-progress draft on this load, that draft owns
	// the page — re-applying the saved theme here would wipe the preview the user
	// is mid-way through. (Bundling made both $(document).ready handlers run in
	// one file, so this ordering now matters.)
	if (origen_desk_kit.editor && origen_desk_kit.editor.is_open) return;

	const odk = frappe.boot && frappe.boot.odk;
	if (!odk || !odk.enabled || !odk.theme) {
		origen_desk_kit.disable();
		return;
	}
	origen_desk_kit.apply_theme(odk.theme);
};

/*
 * Safe mode. Checked before ANY ODK initialization so a theme bad enough to
 * break the page still can't stop you recovering: ?odk=off disables every
 * runtime behaviour — CSS variables, element rules, slot manipulation, editor
 * mount, route listeners, the floating toggle — and never writes to the
 * database. It's a viewing mode, not a state change.
 *
 * This works only because every ODK module is side-effect-free on import
 * (they define functions and nothing else); all initialization happens here,
 * after this check.
 */
origen_desk_kit.is_safe_mode = function () {
	try {
		return new URLSearchParams(window.location.search).get("odk") === "off";
	} catch (e) {
		return false;
	}
};

$(document).ready(() => {
	if (origen_desk_kit.is_safe_mode()) {
		console.info("[Origen Desk Kit] safe mode (?odk=off) — all customization disabled for this page load.");
		return;
	}
	origen_desk_kit.stamp_route();
	origen_desk_kit.boot_and_apply();
	origen_desk_kit.init_editor();

	// Page-scoped rules need the route attribute to track SPA navigation.
	if (frappe.router && frappe.router.on) {
		frappe.router.on("change", () => origen_desk_kit.stamp_route());
	}
});

/*
 * Dashboard-only roles land on their dashboard even when the login URL carried
 * redirect-to=/desk (Frappe prefers that param over the server's home_page).
 * Only fires when the user is on the bare desk/home route.
 */
$(document).on("startup", () => {
	const path = frappe.boot && frappe.boot.odk && frappe.boot.odk.landing_path;
	if (!path) return;
	const here = window.location.pathname.replace(/\/+$/, "");
	if (here === "/desk" || here === "/app" || here === "/desk/desktop" || here === "/app/home") {
		window.location.replace(path);
	}
});
