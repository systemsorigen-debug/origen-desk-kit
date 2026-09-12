frappe.provide("origen_desk_kit");

/*
 * Slot discovery strategy — and an honest note on its verification status.
 *
 * Frappe's raw navbar/sidebar DOM (exact class names, element nesting) has no
 * version-stability contract — confirmed by reading the Frappe 16.25.0 source
 * during planning (frappe/public/js/frappe/ui/toolbar/, sidebar.js). What IS a
 * stable, intentional contract is Frappe's own SVG icon-sprite system (the
 * same one the app_include_icons hook targets): built-in navbar controls
 * render their icon as `<use href="#icon-<name>">`. Icon names ("search",
 * "notification"/"notifications", "help"/"question") change far less than
 * surrounding markup, so navbar slots are located by icon name first, walking
 * up to the nearest interactive ancestor — with a CSS-selector fallback only
 * for the handful of things that aren't icon-driven (sidebar container, logo
 * image).
 *
 * KNOWN GAP: this has not yet been confirmed against a live, logged-in Desk
 * session in this environment — the live-browser verification pass was
 * blocked mid-build (resetting the sandbox's admin password to log in was
 * denied by this environment's own safety classifier; needs the real vedica3
 * Administrator password from the user, or an already-authenticated session,
 * to complete). Treat every selector/icon name below as first-pass until a
 * real Customize-mode session confirms or corrects it — this is exactly the
 * scenario the "slot unavailable" warning exists for: a wrong guess here
 * degrades to "one control is missing," never a broken page (Non-negotiable
 * rule 5). Confirming/fixing this table is the first thing to do in the
 * Verification pass.
 */

function _find_by_icon(names) {
	const useEls = Array.from(document.querySelectorAll(".navbar use"));
	for (const name of names) {
		const match = useEls.find((el) => {
			const href = el.getAttribute("href") || el.getAttribute("xlink:href") || "";
			return href.includes(`icon-${name}`);
		});
		if (match) {
			return match.closest("li, a, button") || match.parentElement;
		}
	}
	return null;
}

// One composite slot for the navbar icon group — matches layout_config.slots.navbar_icons'
// {order, visible} shape (see layout_schema.py / layout_schema.js).
origen_desk_kit.NAVBAR_ICON_ITEMS = {
	search: { label: "Search", find: () => _find_by_icon(["search"]) },
	notifications: { label: "Notifications", find: () => _find_by_icon(["notification", "notifications", "alert"]) },
	help: { label: "Help", find: () => _find_by_icon(["help", "question"]) },
	avatar: {
		label: "User Menu",
		find: () =>
			document.querySelector(".navbar .dropdown-avatar-user, .navbar .avatar, .navbar [data-label='avatar']"),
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
		find: () =>
			document.querySelector(".navbar-home .app-logo, .navbar-brand img, #navbar-brand img, .navbar img.app-logo"),
	},
	sidebar: {
		label: "Sidebar",
		supports: ["visibility", "width"],
		kind: "single",
		find: () => document.querySelector(".desk-sidebar, .layout-side-section, .body-sidebar"),
	},
};

/**
 * Resolves every slot against the current DOM. Never throws — a slot that
 * can't be found comes back with available:false, and callers (runtime engine,
 * editor panel) decide what to do with that per Non-negotiable rule 5.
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
