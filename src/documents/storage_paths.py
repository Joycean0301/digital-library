"""
Feature gate for storage paths.

This product does not use storage paths, so the feature is hidden from the UI
and every way of *writing* storage path data through the API is rejected
unless ``settings.STORAGE_PATHS_ENABLED`` is on. The model and table are kept
so existing data survives and upstream merges stay simple; files of documents
without a storage path fall back to ``PAPERLESS_FILENAME_FORMAT``.
"""

from __future__ import annotations

from typing import Any

from django.conf import settings
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

STORAGE_PATHS_DISABLED_MESSAGE = _("Storage paths are disabled.")


def storage_paths_enabled() -> bool:
    return bool(getattr(settings, "STORAGE_PATHS_ENABLED", False))


def reject_storage_path_values(attrs: dict[str, Any], fields: list[str]) -> None:
    """
    Raises a ValidationError if any of ``fields`` carries a value while storage
    paths are disabled. Empty values (None, False, empty lists) are allowed so
    clients that always send the full object keep working.
    """
    if storage_paths_enabled():
        return
    errors = {
        field: [STORAGE_PATHS_DISABLED_MESSAGE] for field in fields if attrs.get(field)
    }
    if errors:
        raise serializers.ValidationError(errors)
