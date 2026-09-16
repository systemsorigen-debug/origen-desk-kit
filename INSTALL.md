# Installing Origen Desk Kit

Origen Desk Kit (ODK) re-skins and re-shapes the Frappe **Desk** — colours, fonts, density, logo, and the
styling of any element on the page — from a sidebar editor, without writing CSS.

## Version support

> Verified against **Frappe 16.18.2**. Frappe 16 is the supported target.
> Other 16.x versions have **not necessarily been validated** — known navbar differences exist on 16.25.0,
> where the logo and notification slots may report "unavailable". Everything else is unaffected.

ODK is self-contained: no ERPNext, CRM or HRMS dependency. It installs on a bare Frappe site.

## Requirements

- A **Frappe 16 bench** — WSL2, Linux, or Docker. Bench does not run on native Windows.
- Access to this repository (it is **private** — see below).

## Install

```bash
cd ~/frappe-bench
bench get-app origen_desk_kit https://github.com/systemsorigen-debug/origen-desk-kit.git --branch main
bench build --app origen_desk_kit
bench --site <site> install-app origen_desk_kit
bench --site <site> clear-cache
```

### Why the app name is spelled out in that command

The repository is named `origen-desk-kit` with **hyphens**, but the Python package is `origen_desk_kit` with
**underscores**. Left to itself, `bench get-app` names the directory after the repository, producing
`apps/origen-desk-kit` — and a hyphen is not valid in a Python module name, so every bench command that imports
the app then fails.

Passing `origen_desk_kit` as the explicit name argument, as above, forces the correct directory. **Do not drop
it.** If you have already cloned it the wrong way, rename `apps/origen-desk-kit` to `apps/origen_desk_kit` and
re-run `bench build` and the install.

### `bench build` is required

Built assets (`dist/`) are deliberately **not** committed, so they are generated at install time rather than
becoming a second source of truth in git. Skipping this step leaves the Desk without ODK's CSS and JS.

### Repository access

This repo is private, so every installer needs to be a collaborator on it.

`bench get-app` over HTTPS will prompt for credentials. On Linux/WSL, GitHub expects a
**Personal Access Token**, not your account password — an ordinary password is simply rejected. This is the step
most likely to trip people up.

## First run

1. Log in as **Administrator**. Out of the box only the Administrator can customize.
2. Create a theme: `/app/origen-desk-theme` → **New**. A name is enough; style it visually later.
3. Open `/app/origen-desk-kit-settings`, tick **Enabled**, set **Active Theme**, and save.
4. Reload Desk. A round **paint-brush button** appears at the bottom-right of every Desk page. That is the editor.

To let other people customize, add their roles under **Allowed Roles** in Settings. Administrator access is
permanent and is never stored in that list, so no configuration change can lock you out.

## If something goes wrong

Add `?odk=off` to any Desk URL:

```
https://<your-site>/app?odk=off
```

That loads Desk with **all** ODK behaviour disabled for that page load, so you can get back into Settings and fix
things. It is a viewing mode — it changes nothing in the database.

## Uninstall — order matters

```bash
# 1. FIRST, in the UI: empty "Allowed Roles" in Origen Desk Kit Settings and save.
#    ODK removes the permission rows it created only at this point.

# 2. THEN:
bench --site <site> uninstall-app origen_desk_kit
bench --site <site> clear-cache
```

Uninstalling first leaves those permission rows orphaned, pointing at doctypes that no longer exist.

Uninstalling removes the app, but theme records and configuration created through it **should be reviewed rather
than assumed to be automatically reverted**.

## Notes

- ODK affects **Desk only** (`/app`, `/desk`). The public website and app SPAs such as Frappe CRM at `/crm` render
  outside Desk and are untouched.
- Nothing is written to the database until you press **Save** in the editor; the live preview is browser-only.
- Two people editing the same theme at once is **last-save-wins**.
