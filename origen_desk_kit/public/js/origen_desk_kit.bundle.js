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

// Real Frappe tokens. Frappe's own [data-theme="dark"] stylesheet (dark.scss)
// defines dark values for exactly these — an ODK inline style on <html> beats
// any stylesheet rule, dark.scss included, so these are only ever set while
// Frappe is in light mode. In dark mode they're cleared and left alone so
// Frappe's own dark cascade is free to apply.
origen_desk_kit.FRAPPE_THEME_VARS = [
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
];

// ODK's own namespace (consumed by origen_desk_kit.bundle.css). Frappe never
// defines these, so there's no dark-mode cascade to defer to — they apply the
// same way in both themes.
origen_desk_kit.ODK_OWNED_VARS = [
	"--odk-accent-color",
	"--odk-sidebar-bg",
	"--odk-navbar-text",
	"--odk-sidebar-text",
	"--odk-page-head-density",
	"--odk-sidebar-width",
	"--odk-logo-width",
	"--odk-font-family",
];

// Frappe-owned, but not theme-mode-dependent (font size has nothing to do
// with dark/light) — a third category distinct from both lists above. Frappe
// defines the default; ODK intentionally overrides it when configured,
// unconditionally in both themes.
origen_desk_kit.FRAPPE_CONFIGURABLE_VARS = ["--text-base"];

// Every variable this engine ever sets, all groups combined. Clearing this
// full list before applying a new theme (or before disabling) is what
// prevents residue between themes and makes the `enabled` kill-switch's
// cosmetic revert instant and complete.
origen_desk_kit.ALL_OWNED_VARS = origen_desk_kit.FRAPPE_THEME_VARS.concat(
	origen_desk_kit.ODK_OWNED_VARS,
	origen_desk_kit.FRAPPE_CONFIGURABLE_VARS
);

origen_desk_kit.is_dark_mode = function () {
	return document.documentElement.getAttribute("data-theme") === "dark";
};

/*
 * Origen Theme Toolbar — chrome for the Customize Desk FAB + panel itself
 * (NOT the content theme). Kept in this file, alongside the rest of the
 * always-on runtime, rather than origen_desk_kit_editor.js: resolve_toolbar_
 * config() and its CSS/JS injection are needed as soon as the FAB mounts,
 * for every can_customize() user, independent of whether the panel is ever
 * opened — the same reasoning that keeps apply_theme() here instead of the
 * editor file.
 */

// Mirrors every field's DocType default (origen_theme_toolbar.json) — used
// as the base object resolve_toolbar_config() merges boot data over, so a
// fresh install (no singleton reachable yet), a stale cached boot payload
// missing a newer field, or any other partial/missing toolbar data all fall
// back to rendering exactly like today's hard-coded chrome.
origen_desk_kit.DEFAULT_TOOLBAR_CONFIG = {
	draggable: 1,
	resizable: 0,
	remember_position: 1,
	start_open: 0,
	default_corner: "Bottom Right",
	default_offset_x: 18,
	default_offset_y: 18,
	panel_width: 320,
	panel_height: 0,
	panel_min_width: 260,
	panel_max_width: 560,
	panel_min_height: 320,
	panel_max_height: 0,
	default_tab: "colors",
	sections: [
		{ section_key: "colors", label: "", visible: true },
		{ section_key: "typography", label: "", visible: true },
		{ section_key: "navbar", label: "", visible: true },
		{ section_key: "sidebar", label: "", visible: true },
		{ section_key: "logo", label: "", visible: true },
		{ section_key: "element_styles", label: "", visible: true },
		{ section_key: "advanced", label: "", visible: true },
	],
	fab_background_light: "#171717",
	fab_icon_color_light: "#ffffff",
	panel_background_light: "#ffffff",
	panel_text_color_light: "#171717",
	panel_header_background_light: "",
	panel_border_color_light: "#e2e2e2",
	panel_shadow_light: "Medium",
	fab_background_dark: "#2b2b2b",
	fab_icon_color_dark: "#ffffff",
	panel_background_dark: "#1e1e1e",
	panel_text_color_dark: "#f5f5f5",
	panel_header_background_dark: "",
	panel_border_color_dark: "#3a3a3a",
	panel_shadow_dark: "Medium",
	fab_size: 40,
	fab_radius: 50,
	panel_radius: 10,
	tab_height: 36,
	tab_radius: 6,
	header_height: 48,
	font_family: "Default (System Font)",
	custom_html: "",
	page_route_light: "",
	custom_css_global_light: "",
	custom_css_page_light: "",
	custom_js_global_light: "",
	custom_js_page_light: "",
	page_route_dark: "",
	custom_css_global_dark: "",
	custom_css_page_dark: "",
	custom_js_global_dark: "",
	custom_js_page_dark: "",
};

/*
 * The one seam where light/dark resolution happens. Every caller downstream
 * (FAB mount, panel render, custom CSS injection) reads the flat object this
 * returns and never re-checks is_dark_mode() itself — see the plan's "no
 * leakage of the inactive variant" requirement: the object below always
 * contains exactly one variant's values, never a merge of both.
 *
 * `overrides` (from render_toolbar_preview) may set __forced_variant to
 * "light"/"dark" to short-circuit variant selection regardless of Frappe's
 * actual current data-theme — used by the doctype form's Preview buttons.
 */
origen_desk_kit.resolve_toolbar_config = function (overrides) {
	const raw = Object.assign({}, origen_desk_kit.DEFAULT_TOOLBAR_CONFIG, frappe.boot.odk && frappe.boot.odk.toolbar, overrides || {});
	const dark = raw.__forced_variant ? raw.__forced_variant === "dark" : origen_desk_kit.is_dark_mode();
	const pick = (base) => raw[`${base}_${dark ? "dark" : "light"}`];
	return Object.assign({}, raw, {
		fab_background: pick("fab_background"),
		fab_icon_color: pick("fab_icon_color"),
		panel_background: pick("panel_background"),
		panel_text_color: pick("panel_text_color"),
		panel_header_background: pick("panel_header_background") || pick("panel_background"),
		panel_border_color: pick("panel_border_color"),
		panel_shadow: pick("panel_shadow"),
		// Advanced CSS/JS is ALSO Light/Dark-variant-specific (not shared) — the
		// same `pick()` helper resolves e.g. custom_css_global_light/_dark into
		// the one flat `custom_css_global` key every downstream consumer
		// (apply_toolbar_custom_css, run_toolbar_custom_js, toolbar_route_matches)
		// already reads, so none of those functions need to know variants exist.
		custom_css_global: pick("custom_css_global"),
		custom_css_page: pick("custom_css_page"),
		custom_js_global: pick("custom_js_global"),
		custom_js_page: pick("custom_js_page"),
		page_route: pick("page_route"),
	});
};

/*
 * Route matching for the toolbar chrome's own Page Specific CSS/JS.
 * Deliberately a single route (not a per-route map like the content theme's
 * layout_config.page_styles) — see the plan's §9 for why: the toolbar's own
 * settings form has no "current page" to implicitly key off, unlike the
 * live panel's "This Page" section. Reuses get_odk_route_key() unchanged.
 */
origen_desk_kit.toolbar_route_matches = function (page_route) {
	if (!page_route) return false;
	const current = origen_desk_kit.get_odk_route_key();
	if (page_route.endsWith("*")) {
		return current.startsWith(page_route.slice(0, -1).toLowerCase());
	}
	return current === page_route.toLowerCase();
};

/*
 * Toolbar chrome's own Global/Page CSS — a separate owned <style> element
 * from apply_custom_css() (the content theme's own custom_css), parallel
 * discipline: convention-scoped, not sandboxed (see field descriptions in
 * origen_theme_toolbar.json — an unscoped rule can affect any page of Desk,
 * same as the theme's custom_css already can).
 */
origen_desk_kit._toolbar_style_el = null;
origen_desk_kit.apply_toolbar_custom_css = function () {
	if (origen_desk_kit._toolbar_style_el) {
		origen_desk_kit._toolbar_style_el.remove();
		origen_desk_kit._toolbar_style_el = null;
	}
	const config = origen_desk_kit.resolve_toolbar_config();
	let css = config.custom_css_global || "";
	if (config.custom_css_page && origen_desk_kit.toolbar_route_matches(config.page_route)) {
		css += "\n" + config.custom_css_page;
	}
	if (!css.trim()) return;
	const style = document.createElement("style");
	style.id = "odk-toolbar-custom-css";
	style.textContent = css;
	document.head.appendChild(style);
	origen_desk_kit._toolbar_style_el = style;
};

/*
 * Toolbar chrome's own Global/Page JS. Same trusted new Function() + try/
 * catch discipline as run_global_custom_js below, so one throwing script
 * logs to console and never breaks the panel. Called from render_panel(),
 * once per real render (open/Save/Reset/Preview) — never on a tab click.
 */
origen_desk_kit.run_toolbar_custom_js = function (js, panel_el) {
	if (!js || !js.trim()) return;
	try {
		new Function("panel", js)(panel_el);
	} catch (e) {
		console.error("[Origen Desk Kit] Toolbar custom JavaScript threw:", e);
	}
};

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
	Montserrat: "'Montserrat', -apple-system, BlinkMacSystemFont, sans-serif",
	Raleway: "'Raleway', -apple-system, BlinkMacSystemFont, sans-serif",
	Merriweather: "'Merriweather', Georgia, serif",
	"DM Sans": "'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif",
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

// Shared by get_contrast_text/get_contrast_border. Returns null for anything
// not a plain 3- or 6-digit hex color (blank, a CSS name, rgb(), etc.) so
// callers can no-op cleanly rather than compute garbage.
origen_desk_kit._hex_to_rgb = function (hex) {
	if (!hex) return null;
	const clean = hex.replace("#", "");
	const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
	if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
	return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
};

// YIQ brightness heuristic — good enough for "pick readable text," not a WCAG
// contrast-ratio tool. #171717/#ffffff match ODK's own existing UI palette
// (see .odk-customize-toggle) rather than pure black for a softer look.
origen_desk_kit.get_contrast_text = function (hexColor) {
	const rgb = origen_desk_kit._hex_to_rgb(hexColor);
	if (!rgb) return null;
	const brightness = (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000;
	return brightness >= 128 ? "#171717" : "#ffffff";
};

// Border visibility: Frappe's --border-color defaults to a fixed light gray
// independent of --bg-color/--fg-color/--card-bg, so a light page_background
// can put the two so close in tone that native borders read as faint. Nudge
// the border away from the background instead of leaving it fixed. Retuned
// from an initial 0.12/0.18 to 0.2/0.26 after visual review against light,
// mid-gray, and dark page_background choices — no bug was found (nothing in
// this app removes native borders; see CHANGES.md), this purely strengthens
// an already-present, previously-subtle auto-computed border.
// `amount` is optional: defaults to the border-strength lift (0.2/0.26) both
// existing call sites already rely on. apply_theme() also calls this with a
// smaller amount for --control-bg — deliberately a DIFFERENT number from the
// border's, so a field's fill and its border read as two distinct tones from
// each other, not just both different from the page (reusing the exact same
// lift for both would make the border invisible again, just against the
// fill instead of against the page).
origen_desk_kit.get_contrast_border = function (hexColor, amount) {
	const rgb = origen_desk_kit._hex_to_rgb(hexColor);
	if (!rgb) return null;
	const brightness = (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000;
	const light = brightness >= 128;
	if (amount === undefined) amount = light ? 0.2 : 0.26; // dark surfaces need a bit more lift to stay visible
	const target = light ? 0 : 255;
	const mixed = rgb.map((c) => Math.round(c + (target - c) * amount));
	return `rgb(${mixed.join(",")})`;
};

origen_desk_kit.clear_owned_vars = function () {
	const root = document.documentElement;
	for (const name of origen_desk_kit.ALL_OWNED_VARS) {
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

	// Frappe owns these in dark mode (frappe/public/scss/desk/dark.scss defines
	// [data-theme="dark"] values for every one of them) — an ODK inline style
	// beats any stylesheet rule, dark.scss included, so setting these while dark
	// mode is active would permanently lock out Frappe's own dark palette.
	// Skipping them here (they were already cleared above by clear_owned_vars)
	// leaves Frappe's dark cascade free to apply.
	if (!origen_desk_kit.is_dark_mode()) {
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
		// Auto-contrast fallback: an explicit text_color always wins; when left
		// blank and page_background IS set, compute a readable value from it
		// instead of falling through to Frappe's own tuned default. Behavior
		// change for already-saved themes relying on the old blank-means-default
		// path — see Part III §2's note.
		set("--text-color", theme.text_color || origen_desk_kit.get_contrast_text(theme.page_background));
		set("--heading-color", theme.text_color || origen_desk_kit.get_contrast_text(theme.page_background));
		// Frappe 16's .form-control has NO border by default (confirmed against
		// frappe/public/scss/common/form.scss) — the native "field box" look comes
		// entirely from --control-bg contrasting against --bg-color/--card-bg
		// (confirmed against common/css_variables.scss: --control-bg defaults to
		// --gray-100, distinctly different from --bg-color's white). Setting
		// --control-bg to the SAME value as --bg-color/--card-bg above collapses
		// that contrast and every native input/select/textarea/checkbox blends
		// into the page. A smaller, distinct lift (not the same amount as
		// --border-color below) keeps fields tinted like the theme while staying
		// visibly distinct from both the page AND from their own border.
		set("--control-bg", origen_desk_kit.get_contrast_border(theme.page_background, 0.07));
		set("--btn-primary", theme.primary_color);
		set("--primary-color", theme.primary_color);
		set("--alert-text-success", theme.success_color);
		set("--alert-text-warning", theme.warning_color);
		set("--alert-text-danger", theme.danger_color);
		set("--border-color", origen_desk_kit.get_contrast_border(theme.page_background));
	}
	// ODK's own namespace: Frappe never defines these, so there's no dark-mode
	// cascade to defer to — apply unconditionally in both themes.
	set("--odk-accent-color", theme.accent_color);
	set("--odk-sidebar-bg", theme.sidebar_background);
	// Text-on-surface: deliberately separate from --text-color. Navbar text and
	// sidebar-link text each resolve through their own Frappe variable
	// (--text-color and --ink-gray-6 respectively, confirmed against core SCSS)
	// — neither is a safe global override target, so these are optional,
	// narrowly-scoped ODK-owned vars instead (see bundle.css's Sidebar/Navbar
	// text rules). Explicit value always wins; otherwise auto-computed from the
	// paired background; falls back to Frappe's normal cascade only when
	// neither is set.
	set("--odk-navbar-text", theme.navbar_text_color || origen_desk_kit.get_contrast_text(theme.navbar_background));
	set("--odk-sidebar-text", theme.sidebar_text_color || origen_desk_kit.get_contrast_text(theme.sidebar_background));

	// Frappe-owned + ODK-configurable (not theme-mode-dependent, unlike the
	// vars above) — applies in both light and dark mode alike.
	if (theme.font_size && theme.font_size !== "Default (14px)") {
		set("--text-base", theme.font_size);
	}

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
	// CSS only — declarative, safe to re-run freely. JS (run_global_custom_js /
	// apply_page_js) is deliberately NOT called here: apply_theme() re-runs on
	// every dark-mode toggle (see watch_theme_changes()), and imperative script
	// execution tied to that would duplicate DOM nodes/listeners on every toggle,
	// not just on page boot/navigation. JS has its own lifecycle — see
	// $(document).ready and the frappe.router "change" handler below.
	origen_desk_kit.apply_page_css(theme.layout_config);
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

// Rewrites every declaration in the Advance-tab CSS to append !important
// before injecting it, giving it strong practical priority over other
// author stylesheets' normal declarations. Skips declarations that already
// carry !important; only touches text between "prop:value" and the
// following ";" or "}", so @media/@font-face block structure is left
// intact. @keyframes blocks are located and copied through completely
// untouched first — !important is invalid inside a @keyframes rule and
// browsers silently drop any declaration that has it there, so promoting
// declarations inside one would break the animation, not just fail to help.
origen_desk_kit.force_important = function (css) {
	if (!css) return css;
	const promote = (segment) =>
		segment.replace(/([^;{}]+?):\s*([^;{}!]+?)\s*(;|(?=\}))/g, (m, prop, value, end) => {
			if (!value.trim()) return m; // skip empty/at-rule-ish matches
			return `${prop.trim()}: ${value.trim()} !important${end}`;
		});
	const KEYFRAMES_RE = /@(?:-\w+-)?keyframes\s+[^{]+\{/gi;
	let result = "";
	let lastIndex = 0;
	let match;
	while ((match = KEYFRAMES_RE.exec(css))) {
		const blockStart = match.index;
		let depth = 1;
		let i = match.index + match[0].length;
		while (i < css.length && depth > 0) {
			if (css[i] === "{") depth++;
			else if (css[i] === "}") depth--;
			i++;
		}
		result += promote(css.slice(lastIndex, blockStart));
		result += css.slice(blockStart, i); // @keyframes block copied verbatim, untouched
		lastIndex = i;
		KEYFRAMES_RE.lastIndex = i;
	}
	result += promote(css.slice(lastIndex));
	return result;
};

// Wraps Advance-tab CSS (already !important-promoted) in a named cascade
// layer. Per the CSS Cascade spec, layer precedence is REVERSED for
// !important declarations: unlayered author styles are treated as sitting
// before all named layers for !important purposes, so a declaration inside
// any named @layer beats an unlayered !important declaration regardless of
// specificity. This is what lets Advance CSS win against base ODK/theme
// rules like `html.odk-theme .page-head .navbar-breadcrumbs a { ... !important; }`
// (higher specificity, but unlayered) without needing to rewrite selectors.
// Not an absolute "always wins": if some other stylesheet ever wraps its own
// rules in a later-declared named layer, ordinary layer-order rules between
// two layered !important blocks would apply.
origen_desk_kit.wrap_in_advance_layer = function (css) {
	if (!css) return css;
	return `@layer odk-advance-override {\n${origen_desk_kit.force_important(css)}\n}`;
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
	style.textContent = origen_desk_kit.wrap_in_advance_layer(css);
	document.head.appendChild(style);
	origen_desk_kit._custom_style_el = style;
};

/*
 * "Current Page" CSS — a free-text block that may contain several arbitrary
 * selectors, so unlike apply_element_rules() it can't be wrapped once behind
 * a [data-odk-route="..."] attribute selector (that trick only works for
 * structured, one-selector-at-a-time rule data; safely rewriting every
 * selector in an admin-authored block would need a real CSS parser). Instead
 * this swaps a second owned <style> element, re-evaluated per route: once
 * from apply_theme() and again on every SPA route change.
 */
origen_desk_kit._page_style_el = null;
origen_desk_kit.apply_page_css = function (layout_config) {
	if (origen_desk_kit._page_style_el) {
		origen_desk_kit._page_style_el.remove();
		origen_desk_kit._page_style_el = null;
	}
	const route = origen_desk_kit.get_odk_route_key();
	const entry = layout_config && layout_config.page_styles && layout_config.page_styles[route];
	const css = entry && entry.css;
	if (!css) return;
	const style = document.createElement("style");
	style.id = "odk-page-css";
	style.textContent = origen_desk_kit.wrap_in_advance_layer(css);
	document.head.appendChild(style);
	origen_desk_kit._page_style_el = style;
};

/*
 * Custom JS. Deliberately trusted, unsandboxed execution (new Function) —
 * same trust level as a Frappe Client Script, restricted server-side to
 * Administrator + Allowed Roles. Two separate, deliberately simple lifecycles:
 *
 *   - All-pages JS runs exactly ONCE, from $(document).ready — never from
 *     apply_theme(), which re-runs on every dark-mode toggle.
 *   - Page JS runs whenever its route activates (initial load + each
 *     matching route change) — re-running every time is the accepted,
 *     documented behavior (no mount/unmount framework); admins are told to
 *     write idempotent scripts, the same responsibility Client Scripts
 *     already place on them.
 */
origen_desk_kit.run_global_custom_js = function (js) {
	if (!js || !js.trim()) return;
	try {
		new Function(js)();
	} catch (e) {
		console.error("[Origen Desk Kit] Custom JavaScript (All Pages) threw:", e);
	}
};

// Single-activation guard: apply_page_js is called from both the initial
// $(document).ready boot AND the frappe.router "change" handler — rather than
// assume whether Frappe's router does or doesn't also fire "change" once for
// the very first route on boot, track the last route actually run and skip a
// re-run for the same route, so a scripted route's JS never executes twice
// for one activation regardless of that timing.
origen_desk_kit._last_page_js_route = null;
origen_desk_kit.apply_page_js = function (layout_config) {
	const route = origen_desk_kit.get_odk_route_key();
	if (route === origen_desk_kit._last_page_js_route) return;
	origen_desk_kit._last_page_js_route = route;
	const entry = layout_config && layout_config.page_styles && layout_config.page_styles[route];
	const js = entry && entry.js;
	if (!js || !js.trim()) return;
	try {
		new Function(js)();
	} catch (e) {
		console.error(`[Origen Desk Kit] Current Page JavaScript ("${route}") threw:`, e);
	}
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

// Frappe can switch data-theme on <html> without a page reload (theme_switcher.js).
// Re-run apply_theme when that happens so ODK's dark-mode deferral (above) takes
// effect immediately instead of only resolving correctly on next load.
// attributeFilter keeps this from firing on unrelated <html> attribute churn, and
// the singleton guard prevents duplicate observers if init runs more than once.
origen_desk_kit.watch_theme_changes = function () {
	if (origen_desk_kit._theme_observer) return;
	origen_desk_kit._theme_observer = new MutationObserver(() => {
		const odk = frappe.boot && frappe.boot.odk;
		if (odk && odk.enabled && odk.theme) origen_desk_kit.apply_theme(odk.theme);

		// Toolbar chrome reacts the same way, independent of the content theme's
		// enabled/theme state — re-resolves light/dark and re-applies CSS custom
		// properties only, never rebuilding the FAB or the panel's tab DOM, so an
		// open panel keeps its active tab/scroll position (and any unsaved draft
		// field values) across a theme flip.
		origen_desk_kit.apply_fab_chrome();
		if (origen_desk_kit.editor && origen_desk_kit.editor.is_open) {
			origen_desk_kit.editor.apply_toolbar_chrome();
		}
		origen_desk_kit.apply_toolbar_custom_css();
	});
	origen_desk_kit._theme_observer.observe(document.documentElement, {
		attributes: true,
		attributeFilter: ["data-theme"],
	});
};

origen_desk_kit.disable = function () {
	origen_desk_kit.clear_owned_vars();
	origen_desk_kit.reset_branding();
	origen_desk_kit.apply_element_rules(null);
	origen_desk_kit.apply_custom_css(null);
	origen_desk_kit.apply_page_css(null);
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
	origen_desk_kit.watch_theme_changes();
	origen_desk_kit.init_editor();

	// All-pages JS: once per boot, deliberately not from apply_theme()/boot_and_apply().
	const odk = frappe.boot && frappe.boot.odk;
	if (odk && odk.enabled && odk.theme) {
		origen_desk_kit.run_global_custom_js(odk.theme.custom_js);
		origen_desk_kit.apply_page_js(odk.theme.layout_config);
	}

	// Page-scoped rules/CSS/JS need the route attribute to track SPA navigation.
	if (frappe.router && frappe.router.on) {
		frappe.router.on("change", () => {
			origen_desk_kit.stamp_route();
			const current = frappe.boot && frappe.boot.odk;
			if (current && current.enabled && current.theme) {
				origen_desk_kit.apply_page_css(current.theme.layout_config);
				origen_desk_kit.apply_page_js(current.theme.layout_config);
			}
			// Toolbar chrome's own Page Specific CSS activates/deactivates on SPA
			// navigation the same way — independent of the content theme's enabled
			// state, since the toolbar can be configured even if content theming
			// is off.
			origen_desk_kit.apply_toolbar_custom_css();
		});
	}
});
