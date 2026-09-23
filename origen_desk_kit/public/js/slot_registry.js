frappe.provide("origen_desk_kit");

/*
 * Slot discovery.
 *
 * Frappe's raw navbar/sidebar DOM carries no version-stability contract, so
 * slots are resolved through this one small, explicitly-versioned table rather
 * than having selectors scattered through the app. Everything below was
 * VERIFIED against a live, logged-in Frappe 16.18.2 Desk session
 * (vedica3.origensystems.com, /desk) — the first draft of this file guessed
 * several of these wrong (e.g. #icon-notification, .app-logo), and the live
 * pass corrected them:
 *
 *   - notifications icon is #icon-bell, not #icon-notification
 *   - logo is #brand-logo (an <img> inside .navbar-home), there is no .app-logo
 *   - the user menu is .dropdown-navbar-user (matching bare .avatar was a false
 *     positive — it hit an avatar inside a notification list item)
 *   - the sidebar is .body-sidebar on 16.x
 *   - there is NO Help dropdown in Frappe 16's navbar, and no #navbar-* ULs at
 *     all (the classic toolbar dropdown structure is gone) — "help" is kept in
 *     the registry for older/other versions but is expected to resolve
 *     unavailable on 16.x, which is exactly the graceful path.
 *
 * Icon-name matching is preferred over class matching where possible, since
 * Frappe's SVG sprite names (the same system the app_include_icons hook feeds)
 * are a more stable contract than layout class names.
 */

function _find_by_icon(names) {
	const useEls = Array.from(document.querySelectorAll(".navbar use"));
	for (const name of names) {
		const match = useEls.find((el) => {
			const href = el.getAttribute("href") || el.getAttribute("xlink:href") || "";
			return href === `#icon-${name}` || href.endsWith(`#icon-${name}`);
		});
		if (match) {
			return match.closest("li, a, button, .dropdown") || match.parentElement;
		}
	}
	return null;
}

function _first(selectors) {
	for (const sel of selectors) {
		const el = document.querySelector(sel);
		if (el) return el;
	}
	return null;
}

origen_desk_kit.NAVBAR_ICON_ITEMS = {
	search: {
		label: "Search",
		find: () => _first(["#desktop-navbar-modal-search", ".desktop-search-wrapper"]) || _find_by_icon(["search"]),
	},
	notifications: {
		label: "Notifications",
		find: () => _first([".dropdown-notifications", "#notifications"]) || _find_by_icon(["bell", "notification"]),
	},
	todays_events: {
		label: "Today's Events",
		find: () => _first(["#todays_events"]),
	},
	changelog_feed: {
		label: "What's New",
		find: () => _first(["#changelog_feed"]),
	},
	avatar: {
		label: "User Menu",
		find: () => _first([".dropdown-navbar-user", ".navbar .sidebar-user-button"]),
	},
	// Not present on Frappe 16 (no Help dropdown in the redesigned navbar) —
	// retained for older versions; resolves unavailable on 16.x by design.
	help: {
		label: "Help",
		find: () => _first([".dropdown-help", "#navbar-help"]) || _find_by_icon(["help", "question"]),
	},
};

origen_desk_kit.SLOT_REGISTRY = {
	navbar_icons: {
		label: "Navbar Icons",
		supports: ["order", "visibility"],
		kind: "group",
		items: origen_desk_kit.NAVBAR_ICON_ITEMS,
	},
	logo: {
		label: "Logo",
		supports: ["width", "position"],
		kind: "single",
		find: () => _first(["#brand-logo", ".navbar-home img", ".navbar-brand img"]),
	},
	sidebar: {
		label: "Sidebar",
		supports: ["visibility", "width"],
		kind: "single",
		// .layout-side-section is deliberately excluded: Frappe reuses that class
		// for the left list/report filter panel and the right-hand Form sidebar
		// (see origen_desk_kit.bundle.css's Sidebar comment), so it's never a safe
		// fallback for "the workspace sidebar."
		find: () => _first([".body-sidebar", ".desk-sidebar"]),
	},
};

/**
 * Resolves every slot against the current DOM. Never throws — a slot that
 * can't be found comes back available:false, and callers decide what to do:
 * the runtime engine skips it silently, the editor shows a visible
 * "unavailable on this Frappe version" note so the person configuring it isn't left
 * wondering why a control does nothing.
 */
origen_desk_kit.resolve_slots = function () {
	const resolved = {};
	for (const [key, slot] of Object.entries(origen_desk_kit.SLOT_REGISTRY)) {
		if (slot.kind === "group") {
			const items = {};
			for (const [itemKey, item] of Object.entries(slot.items)) {
				let el = null;
				try {
					el = item.find();
				} catch (e) {
					el = null;
				}
				items[itemKey] = { label: item.label, el, available: !!el };
			}
			resolved[key] = { ...slot, items, available: Object.values(items).some((i) => i.available) };
		} else {
			let el = null;
			try {
				el = slot.find();
			} catch (e) {
				el = null;
			}
			resolved[key] = { ...slot, el, available: !!el };
		}
	}
	return resolved;
};
