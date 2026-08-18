"""
Helpers for the document approval workflow.

A document uploaded by a user is held in a pending-approval queue unless that
user is trusted to bypass approval. Trust is expressed purely through Django
permissions, so administrators configure it via groups:

* ``documents.bypass_document_approval`` — the user's uploads skip the queue.
* ``documents.approve_document`` — the user can approve/reject others' uploads
  (and, implicitly, their own uploads skip the queue too).

The whole feature is gated by ``settings.ENABLE_DOCUMENT_APPROVAL`` so existing
deployments are unaffected until they opt in.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from django.conf import settings

if TYPE_CHECKING:
    from django.contrib.auth.models import User

APPROVE_PERM = "documents.approve_document"
BYPASS_PERM = "documents.bypass_document_approval"


def approval_enabled() -> bool:
    return bool(getattr(settings, "ENABLE_DOCUMENT_APPROVAL", False))


def user_can_approve(user: User | None) -> bool:
    if user is None:
        return False
    return bool(user.is_superuser or user.has_perm(APPROVE_PERM))


def user_can_bypass_approval(user: User | None) -> bool:
    if user is None:
        # Non-interactive sources (consume folder, mail) are trusted.
        return True
    return bool(
        user.is_superuser or user.has_perm(BYPASS_PERM) or user.has_perm(APPROVE_PERM),
    )


def document_needs_approval(user: User | None) -> bool:
    """
    Returns True if a document uploaded by ``user`` should be held pending.
    """
    if not approval_enabled():
        return False
    return not user_can_bypass_approval(user)
