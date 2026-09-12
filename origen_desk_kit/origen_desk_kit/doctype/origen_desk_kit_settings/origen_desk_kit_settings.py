from frappe.model.document import Document

from origen_desk_kit.cache import bump_config_version


class OrigenDeskKitSettings(Document):
	def validate(self):
		import origen_desk_kit

		self.odk_version = getattr(origen_desk_kit, "__version__", "")


def on_update(doc, method=None):
	bump_config_version()
