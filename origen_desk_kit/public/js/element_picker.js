frappe.provide("origen_desk_kit");

/*
 * Element picker: hover to highlight, click to select.
 *
 * SIDE-EFFECT FREE ON IMPORT — defines functions only. Listeners are attached in
 * start() and removed in stop(); nothing runs merely because this file is
 * imported (see the ?odk=off contract in the bundle entry).
 */

// ODK's own UI is never pickable — you must not be able to restyle or hide the
// editor you need in order to undo a change.
const ODK_OWN_UI = ".odk-panel, #odk-customize-toggle, .odk-picker-highlight, .odk-picker-hint";

// Classes that describe transient state rather than identity. A selector built
// on these would match only while the element happens to be in that state.
const STATE_CLASSES = new Set([
	"active", "show", "shown", "open", "opened", "selected", "hover", "focus", "focused",
	"disabled", "collapsed", "expanded", "dragging", "sortable-chosen", "sortable-ghost",
	"highlight", "hidden", "d-none", "in", "fade",
]);

// Presentational leaves: clicking a button's icon should give you the button.
const LEAF_TAGS = new Set(["svg", "path", "use", "g", "circle", "rect", "i", "img", "polyline", "line"]);
const MEANINGFUL_TAGS = new Set(["button", "a", "input", "select", "textarea", "label", "th", "td"]);

function is_state_class(cls) {
	return STATE_CLASSES.has(cls) || cls.startsWith("odk-") || cls.startsWith("sortable-");
}

/*
 * Frappe mints DOM ids per document instance — `new-todo-uldrxtqrqw` is real on
 * this install. A selector built on one of those matches exactly one page load.
 */
function is_generated_id(id) {
	if (!id) return true;
	if (/^new-/.test(id)) return true;
	if (/[a-z0-9]{10,}$/i.test(id) && !/^[a-z-]+$/i.test(id)) return true;
	if (/\d{4,}/.test(id)) return true;
	return false;
}

function meaningful_classes(el) {
	return Array.from(el.classList || []).filter((c) => c && !is_state_class(c));
}

function tag_of(el) {
	return (el.tagName || "").toLowerCase();
}

/** Walk a presentational leaf up to the element a person actually meant. */
origen_desk_kit.normalize_picked_element = function (el) {
	let node = el;
	let hops = 0;
	while (node && node !== document.body && hops < 5) {
		const tag = tag_of(node);
		const is_leaf = LEAF_TAGS.has(tag);
		const is_bare_span = tag === "span" && meaningful_classes(node).length === 0;
		if (!is_leaf && !is_bare_span) break;
		const parent = node.parentElement;
		if (!parent) break;
		node = parent;
		hops += 1;
		if (MEANINGFUL_TAGS.has(tag_of(node)) || meaningful_classes(node).length) break;
	}
	return node || el;
};

/*
 * Stable Frappe-provided attributes survive DOM re-renders (list re-sort, row
 * count changes, class-list churn between sessions) better than generated
 * classes or nth-of-type position — preferred ahead of the classes fallback
 * below, not a separate mechanism.
 */
function stable_attribute_selector(el) {
	const tag = tag_of(el);
	const fieldname = el.getAttribute("data-fieldname");
	if (fieldname) return `${tag}[data-fieldname="${CSS.escape(fieldname)}"]`;
	const name = el.getAttribute("data-name");
	const doctype = el.getAttribute("data-doctype");
	if (name && doctype) return `${tag}[data-doctype="${CSS.escape(doctype)}"][data-name="${CSS.escape(name)}"]`;
	const role = el.getAttribute("role");
	if (role) return `${tag}[role="${CSS.escape(role)}"]`;
	const aria_label = el.getAttribute("aria-label");
	if (aria_label) return `${tag}[aria-label="${CSS.escape(aria_label)}"]`;
	return null;
}

function selector_for_node(el, { with_id = true } = {}) {
	if (with_id && el.id && !is_generated_id(el.id)) {
		return `#${CSS.escape(el.id)}`;
	}
	const stable = stable_attribute_selector(el);
	if (stable) return stable;
	const classes = meaningful_classes(el).slice(0, 3).map((c) => `.${CSS.escape(c)}`).join("");
	if (classes) return `${tag_of(el)}${classes}`;
	const parent = el.parentElement;
	if (parent) {
		const siblings = Array.from(parent.children).filter((c) => tag_of(c) === tag_of(el));
		if (siblings.length > 1) {
			return `${tag_of(el)}:nth-of-type(${siblings.indexOf(el) + 1})`;
		}
	}
	return tag_of(el);
}

/** True self-match check, not just a uniqueness proxy. */
function matches_element(selector, el) {
	try {
		return Array.from(document.querySelectorAll(selector)).includes(el);
	} catch (e) {
		return false;
	}
}

/*
 * Absolute last resort, reached only if every step in the escalation ladder
 * below fails to confirm a self-match (should be rare — selectors are built
 * directly from the element's own attributes). Guaranteed correct: stamps a
 * short id-like marker on the picked element itself and selects by it.
 */
function stamp_pick_id_selector(el) {
	let id = el.getAttribute("data-odk-pick-id");
	if (!id) {
		id = `p${Math.random().toString(36).slice(2, 10)}`;
		el.setAttribute("data-odk-pick-id", id);
	}
	return `[data-odk-pick-id="${id}"]`;
}

/**
 * "This element" — the narrowest selector that uniquely identifies this node.
 * Adds ancestor context only until the selector is unique, capped in depth so a
 * rule never becomes an unreadable chain.
 */
origen_desk_kit.generate_narrow_selector = function (el) {
	let selector = selector_for_node(el);
	if (document.querySelectorAll(selector).length === 1 && matches_element(selector, el)) return selector;

	let node = el.parentElement;
	let depth = 0;
	while (node && node !== document.body && depth < 3) {
		const prefix = selector_for_node(node);
		if (prefix && prefix !== "div") {
			selector = `${prefix} ${selector}`;
			if (document.querySelectorAll(selector).length === 1 && matches_element(selector, el)) return selector;
		}
		node = node.parentElement;
		depth += 1;
	}
	// Escalation ladder exhausted without a confirmed self-match — uniqueness
	// alone was trusted as a correctness proxy before; now it's actually verified,
	// with a guaranteed-correct fallback rather than returning an unconfirmed guess.
	return matches_element(selector, el) ? selector : stamp_pick_id_selector(el);
};

/**
 * "All elements like this" — the node's own class/group selector, ancestor
 * context dropped. Deliberately the most specific *own* class, not every class,
 * so `.btn.btn-primary` becomes `.btn-primary` rather than matching every button.
 */
origen_desk_kit.generate_group_selector = function (el) {
	const classes = meaningful_classes(el);
	if (!classes.length) {
		const tag_selector = tag_of(el);
		return matches_element(tag_selector, el) ? tag_selector : stamp_pick_id_selector(el);
	}
	let best = classes[0];
	let best_count = Infinity;
	for (const cls of classes) {
		try {
			const count = document.querySelectorAll(`.${CSS.escape(cls)}`).length;
			if (count > 0 && count < best_count) {
				best = cls;
				best_count = count;
			}
		} catch (e) {
			/* skip unusable class */
		}
	}
	const selector = `.${CSS.escape(best)}`;
	return matches_element(selector, el) ? selector : stamp_pick_id_selector(el);
};

/** iframe / shadow-DOM contents can't be reached or styled — say so plainly. */
origen_desk_kit.describe_unpickable = function (el) {
	if (!el) return null;
	if (tag_of(el) === "iframe") {
		return __("That's an embedded frame. Elements inside frames can't be styled yet — only the frame itself.");
	}
	if (el.shadowRoot) {
		return __("That's a web component. Elements inside its shadow DOM can't be styled yet.");
	}
	return null;
};

origen_desk_kit.picker = {
	active: false,
	_highlight: null,
	_hint: null,
	_onMove: null,
	_onClick: null,
	_onKey: null,

	start(on_pick) {
		if (this.active) return;
		this.active = true;

		// pointer-events:none is load-bearing, not cosmetic: elementFromPoint
		// returns the TOPMOST element, so a highlight drawn under the cursor would
		// return itself and the picker would only ever pick its own overlay.
		this._highlight = document.createElement("div");
		this._highlight.className = "odk-picker-highlight";
		document.body.appendChild(this._highlight);

		this._hint = document.createElement("div");
		this._hint.className = "odk-picker-hint";
		this._hint.textContent = __("Click an element to style it · Esc to cancel");
		document.body.appendChild(this._hint);

		document.documentElement.classList.add("odk-picking");

		const target_at = (event) => {
			const raw = document.elementFromPoint(event.clientX, event.clientY);
			if (!raw || raw.closest(ODK_OWN_UI)) return null;
			return raw;
		};

		this._onMove = (event) => {
			const raw = target_at(event);
			if (!raw) {
				this._highlight.style.display = "none";
				return;
			}
			const el = origen_desk_kit.normalize_picked_element(raw);
			const rect = el.getBoundingClientRect();
			Object.assign(this._highlight.style, {
				display: "block",
				top: `${rect.top}px`,
				left: `${rect.left}px`,
				width: `${rect.width}px`,
				height: `${rect.height}px`,
			});
		};

		this._onClick = (event) => {
			const raw = target_at(event);
			if (!raw) return;
			event.preventDefault();
			event.stopPropagation();

			const unpickable = origen_desk_kit.describe_unpickable(raw);
			if (unpickable) {
				frappe.msgprint(unpickable);
				this.stop();
				return;
			}
			const el = origen_desk_kit.normalize_picked_element(raw);
			this.stop();
			on_pick(el);
		};

		this._onKey = (event) => {
			if (event.key === "Escape") this.stop();
		};

		document.addEventListener("mousemove", this._onMove, true);
		document.addEventListener("click", this._onClick, true);
		document.addEventListener("keydown", this._onKey, true);
	},

	stop() {
		this.active = false;
		document.documentElement.classList.remove("odk-picking");
		document.removeEventListener("mousemove", this._onMove, true);
		document.removeEventListener("click", this._onClick, true);
		document.removeEventListener("keydown", this._onKey, true);
		if (this._highlight) this._highlight.remove();
		if (this._hint) this._hint.remove();
		this._highlight = null;
		this._hint = null;
	},
};
