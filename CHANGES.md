# Origen Desk Kit — Customizations Log

This documents the changes made to fix reported theming/sidebar bugs and add
requested theming features. Every change is confined to `origen_desk_kit`
(`apps/origen_desk_kit`) — no Frappe or ERPNext core files were modified.

Full planning history/rationale: `.claude/plans/this-app-is-a-snuggly-peacock.md`
(if still present locally). This file is the short, implementation-facing
summary of what actually changed.

---

## 1. Dark mode fix

**Problem:** ODK pushed theme colors as inline `style.setProperty()` calls on
`<html>`. Inline styles beat any stylesheet rule, including Frappe's own
`[data-theme="dark"]` overrides, so switching to native dark mode couldn't
restore Frappe's dark palette.

**Files:** `origen_desk_kit/public/js/origen_desk_kit.bundle.js`

- Split the single `ODK_OWNED_VARS` list into:
  - `FRAPPE_THEME_VARS` — real Frappe tokens (`--bg-color`, `--fg-color`,
    `--card-bg`, `--navbar-bg`, `--text-color`, `--heading-color`,
    `--control-bg`, `--btn-primary`, `--primary-color`, `--alert-*`,
    `--border-color`) — only set while Frappe is in **light mode**.
  - `ODK_OWNED_VARS` — ODK's own `--odk-*` namespace, applied in both modes
    (Frappe never defines these, so there's no cascade conflict).
  - `FRAPPE_CONFIGURABLE_VARS` — `--text-base` (font size), Frappe-owned but
    not a dark/light concern, applied unconditionally in both modes.
- Added `is_dark_mode()` helper (`document.documentElement.dataset.theme === "dark"`).
- `apply_theme()` now skips setting `FRAPPE_THEME_VARS` while dark mode is
  active, letting Frappe's own `dark.scss` cascade win.
- Added a scoped, singleton-guarded `MutationObserver` watching `<html
  data-theme>` so a live theme toggle (no page reload) re-applies correctly.

## 2. Sidebar fixes

**Problem:** ODK's CSS and slot lookup treated `.desk-sidebar`,
`.body-sidebar`, and `.layout-side-section` as one concept. Frappe reuses
`.layout-side-section` for both the left list/report filter panel **and** the
right-hand Form sidebar (distinguished only by a dynamically-added `.right`
class) — so ODK's background/width rules bled onto the unrelated Form
sidebar, fought Frappe's own responsive `min-width: 0` rule on mobile, and
fought Frappe's own `.expanded`/collapsed toggle state.

**Files:** `origen_desk_kit/public/css/origen_desk_kit.bundle.css`,
`origen_desk_kit/public/js/slot_registry.js`

- Removed `.layout-side-section` entirely from the sidebar background/width
  rules and from the `sidebar` slot's `find()` fallback — left with
  `.desk-sidebar`/`.body-sidebar` only.
- Sidebar width is now scoped to Frappe's own `.expanded` state
  (`html.odk-theme .body-sidebar.expanded { width: ... }`) instead of being
  forced unconditionally, so it no longer fights the native collapse toggle.

## 3. Customize panel dragging (final behavior)

**Files:** `origen_desk_kit/public/js/origen_desk_kit_editor.js`,
`origen_desk_kit/public/css/origen_desk_kit.bundle.css`

- **Floating "Customize" toggle button:** fixed at bottom-right, never
  draggable.
- **Customize panel:** draggable via its existing `.odk-panel-drag-handle`
  header. Implementation: `pointerdown`/`pointermove`/`pointerup` with a 6px
  movement threshold to distinguish click from drag, `clientX`/`clientY`
  positioning, pointer capture, viewport clamping (also re-clamped on
  `window.resize`), position persisted in `localStorage`
  (`odk:customize-panel-position`).
- A `_odk_dragged` flag suppresses the native `click` event that still fires
  after a drag's `pointerup`, so dragging never accidentally re-triggers the
  panel's open/close action.

## 4. Boot-payload regression fix (navbar/sidebar text reverting after refresh)

**Problem:** `boot.py` had its own separate, hand-maintained field whitelist
(`THEME_FIELDS`), independent of `api.py`'s `COLOR_FIELDS`. When new color
fields were added to the doctype and to `api.py`, `boot.py`'s list wasn't
updated — so new fields saved correctly to the database but were silently
stripped from `frappe.boot.odk.theme` on every fresh page load (the editor's
live preview worked because it uses the in-memory draft, not the boot
payload).

**Files:** `origen_desk_kit/boot.py`, `origen_desk_kit/api.py`

- `boot.py` now imports `COLOR_FIELDS` from `api.py` and builds
  `THEME_FIELDS` from it (`("name", *COLOR_FIELDS, "font_family",
  "font_size", "density", "logo", "logo_dark", "favicon", "layout_config",
  "custom_css")`), so a new color field only ever needs to be added in one
  place going forward.

## 5. Navbar / Sidebar text colors + auto-contrast engine

**Problem:** Navbar text resolves through Frappe's shared `--text-color`
(same variable as general page text); sidebar link text resolves through a
completely different variable (`--ink-gray-6`) that ODK never touched at all.
Neither surface had its own controllable, readable text color.

**Files:** `origen_desk_kit/doctype/origen_desk_theme/origen_desk_theme.json`,
`origen_desk_kit/api.py`, `origen_desk_kit/public/js/origen_desk_kit.bundle.js`,
`origen_desk_kit/public/css/origen_desk_kit.bundle.css`,
`origen_desk_kit/public/js/origen_desk_kit_editor.js`

- New doctype fields: `navbar_text_color`, `sidebar_text_color` (both
  `Color`, optional).
- New ODK-owned CSS vars `--odk-navbar-text`/`--odk-sidebar-text`, applied via
  narrowly-scoped rules (`.navbar a`/`.nav-link`, `.body-sidebar
  .standard-sidebar-item .item-anchor`) — never touching the shared
  `--text-color`/`--ink-gray-6` tokens.
- **Auto-contrast engine** (`_hex_to_rgb()`, `get_contrast_text()`,
  `get_contrast_border()` in `bundle.js`, YIQ-brightness heuristic): whenever
  a text-color field is left blank, ODK now auto-picks readable black/white
  text from the paired background color instead of falling through to
  Frappe's untouched default. Applies to:
  - `navbar_text_color` (from `navbar_background`)
  - `sidebar_text_color` (from `sidebar_background`)
  - general `text_color`/`heading-color` (from `page_background`) — behavior
    change for existing themes that left `text_color` blank; previously fell
    back to Frappe's default, now auto-computed from `page_background`.
  - `--border-color` (from `page_background`) — Frappe's default border color
    is a fixed light gray independent of background; without this, a light
    `page_background` choice could make native borders (list rows, cards,
    inputs) nearly invisible. Now auto-nudged for visibility. No new field;
    fully automatic, light-mode only (dark mode keeps Frappe's own borders).
- An explicitly-set color value always wins over the auto-computed fallback.
- New color rows added to the Customize panel for both fields.

## 6. `.page-head` (List/Form/Report top bar) follows Navbar colors

**Problem:** Frappe's single global `.navbar` is a persistent SPA singleton
and already picked up navbar theming correctly. What looked like "the list
view navbar doesn't change" was actually a **different** element,
`.page-head` (the per-page title/breadcrumb/actions bar), which uses
`var(--bg-color)` for its background by Frappe's own design — a totally
different variable from `--navbar-bg`.

**Files:** `origen_desk_kit/public/css/origen_desk_kit.bundle.css`

- `.page-head` background now follows `var(--navbar-bg, var(--bg-color))`.
- `.page-head .navbar-breadcrumbs a` (the title/breadcrumb text — confirmed
  every actual button in `.page-head` is a real `<button>`, never `<a
  class="btn">`, so this is safe) follows `--odk-navbar-text`, with
  `!important` to beat Frappe's own `!important` rule on the active
  breadcrumb item.
- Applies to every page type that uses `.page-head` (List, Form, Report,
  etc.), not just the very top navbar.

## 7. Font size + more fonts

**Files:** `origen_desk_kit/doctype/origen_desk_theme/origen_desk_theme.json`,
`origen_desk_kit/api.py`, `origen_desk_kit/boot.py`,
`origen_desk_kit/public/js/origen_desk_kit.bundle.js`,
`origen_desk_kit/public/js/origen_desk_kit_editor.js`

- New `font_size` doctype field — fixed `Select` list (`Default (14px)`,
  `12px`–`18px`), deliberately not a free integer entry (an arbitrary value
  could break Desk layout).
- Drives Frappe's real `--text-base` CSS variable (confirmed widely consumed
  across core SCSS), applied unconditionally in both light and dark mode.
- Added Montserrat, Raleway, Merriweather, DM Sans to the existing font
  family list/loading mechanism (`FONT_STACKS`, `ensure_font_loaded()` —
  no new loading code needed, existing mechanism is generic).
- New Font Size dropdown added to the Customize panel.

## 8. Custom CSS/JS — All Pages + Current Page

**Files:** `origen_desk_kit/doctype/origen_desk_theme/origen_desk_theme.json`,
`origen_desk_kit/api.py`, `origen_desk_kit/boot.py`,
`origen_desk_kit/layout_schema.py`, `origen_desk_kit/public/js/layout_schema.js`,
`origen_desk_kit/public/js/origen_desk_kit.bundle.js`,
`origen_desk_kit/public/js/origen_desk_kit_editor.js`

- New `custom_js` doctype field ("All Pages" JavaScript), same trust
  level/permission model as the existing `custom_css`.
- New `layout_config.page_styles` map (`{ "<route-key>": { css, js } }`) for
  "Current Page" CSS/JS, keyed by the existing `get_odk_route_key()`
  canonicalization already used by `element_rules`. Schema bumped v2→v3 with
  a migration in both `layout_schema.py` and `layout_schema.js`.
- **CSS** (`apply_page_css()`): a second owned `<style>` element, re-evaluated
  on every SPA route change — reusing `element_rules`' attribute-selector
  trick wasn't possible here since this is free-text CSS that may contain
  several arbitrary selectors, not structured per-selector data.
- **JS** has two deliberately separate, simple lifecycles, **neither ever
  tied to `apply_theme()`** (which re-runs on every dark-mode toggle — tying
  JS to it would re-execute scripts on every toggle, not just page
  boot/navigation):
  - All-pages JS (`run_global_custom_js()`) runs **once**, from
    `$(document).ready`.
  - Page JS (`apply_page_js()`) runs on initial load and every matching route
    activation — re-runs each time the route is revisited by design (no
    mount/unmount framework); documented as needing idempotent scripts.
- Four new textareas in the Customize panel's Advanced section: All Pages
  CSS/JS, This Page (`<route label>`) CSS/JS.

## 9. Customize panel redesign

**Files:** `origen_desk_kit/public/js/origen_desk_kit_editor.js`,
`origen_desk_kit/public/css/origen_desk_kit.bundle.css`

- Regrouped fields: Colors (Primary/Accent/Page Background/Text only),
  Navbar (Background/Text/Icons), Sidebar (Background/Text/Visible/Width),
  Logo, Element Styles, Advanced — Navbar/Sidebar colors moved out of the
  old flat "Colors" list into their own sections.
- Collapsible sections via native `<details>`/`<summary>` (Colors open by
  default, the rest collapsed) — no accordion library/JS added.
- Fixed header (title + subtitle) and fixed footer (Reset on the left,
  Cancel/Save grouped on the right), with only the middle body scrolling —
  actions can no longer scroll out of reach.
- Small "auto-picks black/white when left blank" hint text under
  Navbar/Sidebar/general Text color rows, and a "Default leaves Frappe's own
  font/size untouched" hint under Typography, so it's visible in the UI that
  a blank field means no override, not an oversight.
- Consistent control sizing (`select`/`number` height, compact `color`
  swatch) — previously unstyled/browser-default inputs of varying sizes.
- **Font default double-checked, no bug found**: `apply_theme()` already only
  overrides Frappe's font when `font_family` is explicitly set to something
  other than `"Default (System Font)"` (the doctype's own default) — a theme
  showing e.g. "Lato" selected reflects that theme's actual saved value, not
  a hardcoded fallback.

---

## Not yet implemented (planned, deferred)

- **Per-element auto-contrast engine** — a separate, opt-in (`auto_text_contrast`
  checkbox, default off) system that computes contrast per rendered DOM
  element (buttons, cards, sidebar items) rather than per theme-field, for
  cases like an admin-picked custom background on one specific element.
  Distinct from the always-on, field-level auto-contrast already implemented
  (§5) for Navbar/Sidebar/general Text.
- **Per-field "↻ Reset" controls** and an **Override Preview** (Native /
  Custom / Auto) indicator per field — optional panel polish from the ODK
  Override Principle, not required for correctness; add only if requested.

## Deployment

After any further source changes, rebuild and migrate:

```bash
cd /home/lucky/frappe-bench
PATH="/home/lucky/.nvm/versions/node/v24.19.0/bin:$PATH" bench build --app origen_desk_kit
PATH="/home/lucky/.nvm/versions/node/v24.19.0/bin:$PATH" bench --site all migrate   # only needed after doctype field changes
```
