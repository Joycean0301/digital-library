"""
In-app notifications for the approval flow.

* a document that needs approval -> every active approver (except the
  uploader) gets ``approval_requested``;
* a reviewed document -> its owner gets ``document_approved`` or
  ``document_rejected`` (with the reason; rejected documents go to the trash).

Rows are shown under the bell of the web UI. Each new row is also pushed to
the recipient through the websocket once the transaction commits; a failing
channel layer is only logged.
"""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from django.contrib.auth.models import User
from django.db import transaction

from documents.models import Document
from documents.models import Notification

if TYPE_CHECKING:
    from collections.abc import Iterable

    from django.db.models import QuerySet

logger = logging.getLogger("paperless.notifications")


def approvers() -> QuerySet[User]:
    """Active users who can approve documents (directly, via a group, or as
    superusers): the people who see the approval queue."""
    return User.objects.with_perm(
        "documents.approve_document",
        include_superusers=True,
        # global permissions (user + group); guardian's object permissions do
        # not grant approving
        backend="django.contrib.auth.backends.ModelBackend",
    ).filter(is_active=True)


def _push(notifications: Iterable[Notification]) -> None:
    from documents.plugins.helpers import DocumentsStatusManager
    from documents.serialisers import NotificationSerializer

    notifications = list(notifications)
    if not notifications:
        return

    def send() -> None:
        try:
            with DocumentsStatusManager() as manager:
                for notification in notifications:
                    manager.send_notification(
                        recipient_id=notification.recipient_id,
                        notification=dict(
                            NotificationSerializer(notification).data,
                        ),
                    )
        except Exception:
            logger.warning("Could not push notifications", exc_info=True)

    transaction.on_commit(send)


def notify_approval_requested(document: Document) -> list[Notification]:
    recipients = approvers()
    if document.owner_id is not None:
        recipients = recipients.exclude(pk=document.owner_id)
    created = Notification.objects.bulk_create(
        [
            Notification(
                recipient=recipient,
                kind=Notification.Kind.APPROVAL_REQUESTED,
                document_id=document.pk,
                document_title=(document.title or "")[:255],
                actor_id=document.owner_id,
            )
            for recipient in recipients.distinct()
        ],
    )
    _push(created)
    return created


def notify_review_result(document: Document, reviewer: User) -> Notification | None:
    """Tell the owner that their document was approved or rejected."""
    if document.owner_id is None or document.owner_id == reviewer.pk:
        return None
    approved = document.approval_status == Document.ApprovalStatus.APPROVED
    notification = Notification.objects.create(
        recipient_id=document.owner_id,
        kind=(
            Notification.Kind.DOCUMENT_APPROVED
            if approved
            else Notification.Kind.DOCUMENT_REJECTED
        ),
        document_id=document.pk,
        document_title=(document.title or "")[:255],
        actor=reviewer,
        reason="" if approved else (document.rejection_reason or ""),
    )
    _push([notification])
    return notification


def notify_on_consumption(sender, document: Document, **kwargs) -> None:
    """``document_consumption_finished`` handler; never fails the consumption."""
    if (
        document.root_document_id is not None
        or document.approval_status != Document.ApprovalStatus.PENDING
    ):
        return
    try:
        notify_approval_requested(document)
    except Exception:  # pragma: no cover - defensive, logged
        logger.exception("Approval notification failed for document %s", document.pk)
