frappe.provide("origen_desk_kit");

// Client-side mirror of layout_schema.py. The server is the real authority —
// it migrates on every read/save (origen_desk_theme.py validate(), boot.py,
// api.py) — this exists only so the editor can safely open a freshly-created
// or empty draft without a round trip.
origen_desk_kit.LAYOUT_SCHEMA_VERSION = 1;

origen_desk_kit.DEFAULT_LAYOUT_CONFIG = {
	schema_version: 1,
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
};

origen_desk_kit.clone_default_layout_config = function () {
	return JSON.parse(JSON.stringify(origen_desk_kit.DEFAULT_LAYOUT_CONFIG));
};

origen_desk_kit.migrate_layout_config = function (data) {
	if (!data || typeof data !== "object" || !data.schema_version) {
		return origen_desk_kit.clone_default_layout_config();
	}
	// Only one schema version exists so far — nothing to upgrade yet. When a v2
	// shape is introduced, add the same kind of step-migration this mirrors
	// from layout_schema.py, not a rewrite of this whole function.
	return data;
};
