# Origen Desk Kit

Dynamic Desk (not website) theming and layout customization for any Frappe site. Colors, fonts, density,
logo, and a bounded set of layout controls (navbar icon order/visibility, sidebar width/visibility, page-head
density) — configurable from a visual "Customize Desk" editor, System Manager only, with no per-site code
changes required.

No dependency on ERPNext, CRM, HRMS, or any other Frappe app.

## Compatibility

- **Supported:** Frappe 16.x
- **Tested:** Frappe 16.18.2, Frappe 16.25.0
- **Untested:** Frappe 15.x and below (no claim made either way until actually verified)

The `pyproject.toml` compatibility range is intentionally broader (it's only a `bench` advisory hint, not an
enforced pin) — this README is the real, honest claim.

## Install

```
bench get-app <repo-url-or-local-path> --branch main
bench --site <site> install-app origen_desk_kit
```

## How it works

- **Theming** is entirely CSS-custom-property driven, targeting real Frappe tokens (`--bg-color`,
  `--navbar-bg`, `--text-color`, `--card-bg`, `--border-color`, `--btn-primary`, `--alert-*`) confirmed against
  Frappe's own `desk/css_variables.scss` and `common/css_variables.scss`, plus ODK's own `--odk-*` namespace
  for things Frappe doesn't expose a token for (sidebar background, accent color, density, logo size).
- **Layout controls** (navbar icon order/visibility, sidebar, logo) are located at runtime via a small,
  explicitly-versioned **slot registry** (`public/js/slot_registry.js`) rather than assumed to exist — a slot
  that can't be found degrades to "that one control is unavailable," never a broken page.
- **The database is always the source of truth.** The visual editor is draft-based: opening it snapshots the
  active theme into an in-memory draft, every change previews live, and nothing is written until *Save*.
  *Cancel* discards the draft with no server call at all.
- One active theme per site (`Origen Desk Kit Settings.active_theme`), with a global `enabled` kill-switch
  that reverts Desk to vanilla styling instantly for cosmetic changes (CSS variables), and prompts a reload
  for structural ones (DOM slot changes) — see `origen_desk_kit.bundle.js`.

## Verification status

Verified end to end against a live, logged-in **Frappe 16.18.2** Desk session:

- Colors, font (incl. Google Fonts loading), and density apply to real computed styles
- All navbar slots resolve (`search`, `notifications`, `todays_events`, `changelog_feed`, `avatar`); `help`
  correctly reports *unavailable* on 16.x, which is the intended graceful path — Frappe 16's navbar has no
  Help dropdown
- Editor opens, previews live, and — confirmed by reading the document back from the server mid-edit — **does
  not touch the database until Save**; Cancel discards cleanly; saved changes survive a full reload
- Export → import round-trip restores fields *and* image assets; re-importing the same bundle creates a
  suffixed copy rather than overwriting
- A non-System-Manager user is rejected server-side, not merely hidden from the UI

Not yet verified: **Frappe 16.25.0** (the other version in use on the sibling stack) — the slot registry is
expected to hold, but run the same checks before relying on it there.
