frappe.provide("origen_desk_kit");

// Client-side mirror of layout_schema.py. The server is the real authority —
// it migrates on every read/save (origen_desk_theme.py validate(), boot.py,
// api.py) — this exists only so the editor can safely open a freshly-created
// or empty draft without a round trip.
origen_desk_kit.LAYOUT_SCHEMA_VERSION = 3;

origen_desk_kit.DEFAULT_LAYOUT_CONFIG = {
	schema_version: 3,
	slots: {
		// Keys match slot_registry.js; defaults reflect what actually exists on
		// Frappe 16 (verified live). "help" is deliberately not in the defaults —
		// 16.x's navbar has no Help dropdown.
		navbar_icons: {
			order: ["search", "notifications", "todays_events", "changelog_feed", "avatar"],
			visible: ["search", "notifications", "todays_events", "changelog_feed", "avatar"],
		},
		logo: { position: "left", width: 32 },
		sidebar: { visible: true, width: 240 },
		page_head: { density: "comfortable" },
	},
	// v2: per-element styling rules written by the element picker.
	element_rules: [],
	// v3: per-route "Current Page" CSS/JS, keyed by get_odk_route_key(). At most
	// one {css, js} entry per route.
	page_styles: {},
};

origen_desk_kit.clone_default_layout_config = function () {
	return JSON.parse(JSON.stringify(origen_desk_kit.DEFAULT_LAYOUT_CONFIG));
};

origen_desk_kit.migrate_layout_config = function (data) {
	if (!data || typeof data !== "object" || !data.schema_version) {
		return origen_desk_kit.clone_default_layout_config();
	}
	// Step migrations. The server re-migrates on every read and save; this
	// mirror exists so the editor can open a draft without a round trip.
	if (data.schema_version < 2) {
		data = JSON.parse(JSON.stringify(data));
		if (!Array.isArray(data.element_rules)) data.element_rules = [];
		data.schema_version = 2;
	}
	if (data.schema_version < 3) {
		data = JSON.parse(JSON.stringify(data));
		if (!data.page_styles || typeof data.page_styles !== "object") data.page_styles = {};
		data.schema_version = 3;
	}
	if (!Array.isArray(data.element_rules)) data.element_rules = [];
	if (!data.page_styles || typeof data.page_styles !== "object") data.page_styles = {};
	return data;
};
