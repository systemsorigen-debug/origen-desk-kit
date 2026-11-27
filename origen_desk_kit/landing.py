"""Send dashboard-only roles straight to their dashboard after login.

Frappe resolves a role's home page by walking the user's roles, and the
Administrator account holds every role, so setting Role.home_page for a
dashboard role would also redirect admins. This hook only redirects users who
do NOT hold an admin role.
"""

import frappe

# First match wins, so list the most specific role first.
ROLE_LANDING = (
	("Interviewer", "/desk/interviewer-dashboard"),
	("Counsellor", "/desk/counsellor-dashboard"),
)

ADMIN_ROLES = {"System Manager", "Administrator", "Admin", "Super Admin"}


def get_landing_path(user: str | None = None) -> str | None:
	user = user or frappe.session.user
	if user in ("Administrator", "Guest"):
		return None

	roles = set(frappe.get_roles(user))
	if roles & ADMIN_ROLES:
		return None

	for role, path in ROLE_LANDING:
		if role in roles:
			return path
	return None


def on_session_creation(login_manager):
	"""Hook: on_session_creation. Sets the post-login redirect."""
	path = get_landing_path(login_manager.user)
	if path:
		frappe.local.response["home_page"] = path
