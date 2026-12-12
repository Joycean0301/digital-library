"""
Feature gate for correspondents ("Đối tác").

This product does not use correspondents, so the attribute is hidden from the
UI, nothing assigns it automatically and every way of *writing* correspondent
data through the API is rejected unless ``settings.CORRESPONDENTS_ENABLED`` is
on. The model, the table and values already assigned to documents are kept so
the feature can be turned back on and upstream merges stay simple.
"""

from __future__ import annotations

from typing import Any

from django.conf import settings
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

CORRESPONDENTS_DISABLED_MESSAGE = _("Correspondents are disabled.")


def correspondents_enabled() -> bool:
    return bool(getattr(settings, "CORRESPONDENTS_ENABLED", False))


def reject_correspondent_values(attrs: dict[str, Any], fields: list[str]) -> None:
    """
    Raises a ValidationError if any of ``fields`` carries a value while
    correspondents are disabled. Empty values (None, False, empty lists) are
    allowed so clients that always send the full object keep working.
    """
    if correspondents_enabled():
        return
    errors = {
        field: [CORRESPONDENTS_DISABLED_MESSAGE] for field in fields if attrs.get(field)
    }
    if errors:
        raise serializers.ValidationError(errors)
