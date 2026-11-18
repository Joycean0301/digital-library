"""
Download restriction for this fork.

Viewing a document no longer implies being allowed to take its file away.
Getting the file out of the system (download, bulk download, share links)
requires the ``documents.download_document`` permission, which administrators
grant per user or per group. Superusers always have it. Previews and thumbnails
stay available to everyone who can view the document, since the viewer needs
them.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from django.utils.translation import gettext_lazy as _

if TYPE_CHECKING:
    from django.contrib.auth.models import AnonymousUser
    from django.contrib.auth.models import User

DOWNLOAD_PERM = "documents.download_document"

DOWNLOAD_DENIED_MESSAGE = _("You do not have permission to download documents.")


def user_can_download(user: User | AnonymousUser | None) -> bool:
    if user is None:
        return False
    return bool(user.is_superuser or user.has_perm(DOWNLOAD_PERM))
