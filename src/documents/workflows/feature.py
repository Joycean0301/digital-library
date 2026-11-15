"""
Feature gate for workflows.

This product does not use workflows, so the feature is hidden from the UI and,
unless ``settings.WORKFLOWS_ENABLED`` is on, every write to workflow data
through the API is rejected and no workflow is ever run (not even ones that
already exist in the database, since users can no longer see or edit them).
The models and tables are kept so existing data survives and upstream merges
stay simple.
"""

from __future__ import annotations

from django.conf import settings
from django.utils.translation import gettext_lazy as _
from rest_framework.exceptions import PermissionDenied

WORKFLOWS_DISABLED_MESSAGE = _("Workflows are disabled.")


def workflows_enabled() -> bool:
    return bool(getattr(settings, "WORKFLOWS_ENABLED", False))


class WorkflowsReadOnlyWhenDisabledMixin:
    """
    While workflows are disabled, only list/retrieve are allowed; every other
    action (create, update, delete) is denied.
    """

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)  # type: ignore[misc]
        if not workflows_enabled() and self.action not in (  # type: ignore[attr-defined]
            "list",
            "retrieve",
        ):
            raise PermissionDenied(WORKFLOWS_DISABLED_MESSAGE)
