from __future__ import annotations

from unittest import mock

from django.contrib.auth.models import Group
from django.contrib.auth.models import Permission
from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APITestCase

from documents.models import Document
from documents.models import Notification
from documents.notifications import approvers
from documents.notifications import notify_approval_requested
from documents.notifications import notify_on_consumption
from documents.notifications import notify_review_result
from documents.tests.utils import DirectoriesMixin

APPROVE = "approve_document"


def _perm(codename: str) -> Permission:
    return Permission.objects.get(codename=codename)


def _doc(owner: User | None, *, status=Document.ApprovalStatus.PENDING, **kw):
    title = kw.pop("title", "Hợp đồng")
    return Document.objects.create(
        title=title,
        checksum=f"{title}-{Document.objects.count()}",
        mime_type="application/pdf",
        approval_status=status,
        owner=owner,
        **kw,
    )


class TestNotificationHelpers(DirectoriesMixin, TestCase):
    def setUp(self) -> None:
        super().setUp()
        self.uploader = User.objects.create_user(username="uploader")
        self.direct = User.objects.create_user(username="direct")
        self.direct.user_permissions.add(_perm(APPROVE))
        group = Group.objects.create(name="Người phê duyệt")
        group.permissions.add(_perm(APPROVE))
        self.via_group = User.objects.create_user(username="via_group")
        self.via_group.groups.add(group)
        self.admin = User.objects.create_superuser(username="admin")
        inactive = User.objects.create_user(username="inactive", is_active=False)
        inactive.user_permissions.add(_perm(APPROVE))
        User.objects.create_user(username="nobody")

    def test_approvers(self) -> None:
        self.assertEqual(
            set(approvers().values_list("username", flat=True)),
            {"direct", "via_group", "admin"},
        )

    def test_request_goes_to_every_approver_but_the_uploader(self) -> None:
        document = _doc(self.direct)  # an approver uploading
        created = notify_approval_requested(document)
        self.assertEqual(
            {n.recipient.username for n in created},
            {"via_group", "admin"},
        )
        notification = created[0]
        self.assertEqual(notification.kind, Notification.Kind.APPROVAL_REQUESTED)
        self.assertEqual(notification.document_id, document.pk)
        self.assertEqual(notification.document_title, "Hợp đồng")
        self.assertEqual(notification.actor, self.direct)

    def test_consumption_handler(self) -> None:
        notify_on_consumption(sender=None, document=_doc(self.uploader))
        self.assertEqual(
            Notification.objects.filter(
                kind=Notification.Kind.APPROVAL_REQUESTED,
            ).count(),
            3,
        )
        Notification.objects.all().delete()
        # approved (trusted) uploads and versions create nothing
        notify_on_consumption(
            sender=None,
            document=_doc(self.uploader, status=Document.ApprovalStatus.APPROVED),
        )
        root = _doc(self.uploader, status=Document.ApprovalStatus.APPROVED)
        notify_on_consumption(
            sender=None,
            document=_doc(self.uploader, root_document=root, title="v2"),
        )
        self.assertFalse(Notification.objects.exists())

    def test_review_result(self) -> None:
        document = _doc(self.uploader, status=Document.ApprovalStatus.APPROVED)
        approved = notify_review_result(document, self.admin)
        self.assertEqual(approved.recipient, self.uploader)
        self.assertEqual(approved.kind, Notification.Kind.DOCUMENT_APPROVED)
        self.assertEqual(approved.reason, "")

        document.approval_status = Document.ApprovalStatus.REJECTED
        document.rejection_reason = "Sai định dạng"
        rejected = notify_review_result(document, self.admin)
        self.assertEqual(rejected.kind, Notification.Kind.DOCUMENT_REJECTED)
        self.assertEqual(rejected.reason, "Sai định dạng")

        # no owner, or reviewing your own document: nothing to tell
        self.assertIsNone(notify_review_result(_doc(None), self.admin))
        self.assertIsNone(notify_review_result(_doc(self.admin), self.admin))

    def test_push_runs_on_commit_and_never_raises(self) -> None:
        with (
            mock.patch(
                "documents.plugins.helpers.DocumentsStatusManager.send_notification",
            ) as send,
            self.captureOnCommitCallbacks(execute=True),
        ):
            notify_review_result(
                _doc(self.uploader, status=Document.ApprovalStatus.APPROVED),
                self.admin,
            )
        send.assert_called_once()
        kwargs = send.call_args.kwargs
        self.assertEqual(kwargs["recipient_id"], self.uploader.pk)
        self.assertEqual(kwargs["notification"]["kind"], "document_approved")

        with (
            mock.patch(
                "documents.plugins.helpers.DocumentsStatusManager.send_notification",
                side_effect=RuntimeError("no redis"),
            ),
            self.captureOnCommitCallbacks(execute=True),
        ):
            notify_review_result(
                _doc(self.uploader, status=Document.ApprovalStatus.APPROVED),
                self.admin,
            )


class TestReviewNotifications(DirectoriesMixin, APITestCase):
    def setUp(self) -> None:
        super().setUp()
        self.reviewer = User.objects.create_user(username="reviewer")
        self.reviewer.user_permissions.add(_perm(APPROVE), _perm("view_document"))
        self.uploader = User.objects.create_user(username="uploader")
        self.client.force_authenticate(self.reviewer)

    @mock.patch("documents.signals.handlers.add_to_index")
    def test_approve_notifies_the_uploader(self, _index) -> None:
        document = _doc(self.uploader)
        response = self.client.post(
            "/api/documents/bulk_approve/",
            {"documents": [document.pk]},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["trashed"], [])
        notification = Notification.objects.get(recipient=self.uploader)
        self.assertEqual(notification.kind, Notification.Kind.DOCUMENT_APPROVED)
        self.assertEqual(notification.actor, self.reviewer)
        self.assertTrue(Document.objects.filter(pk=document.pk).exists())

    def test_reject_notifies_and_moves_to_the_trash(self) -> None:
        document = _doc(self.uploader)
        response = self.client.post(
            "/api/documents/bulk_reject/",
            {"documents": [document.pk], "reason": "Thiếu chữ ký"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["trashed"], [document.pk])
        self.assertTrue(Document.deleted_objects.filter(pk=document.pk).exists())

        notification = Notification.objects.get(recipient=self.uploader)
        self.assertEqual(notification.kind, Notification.Kind.DOCUMENT_REJECTED)
        self.assertEqual(notification.reason, "Thiếu chữ ký")
        # the uploader reads it, with the document shown as in the trash
        self.client.force_authenticate(self.uploader)
        row = self.client.get("/api/notifications/").data["results"][0]
        self.assertTrue(row["document_in_trash"])
        self.assertEqual(row["document_id"], document.pk)
        self.assertEqual(row["actor_name"], "reviewer")


class TestNotificationApi(DirectoriesMixin, APITestCase):
    def setUp(self) -> None:
        super().setUp()
        self.user = User.objects.create_user(username="me", first_name="An")
        self.other = User.objects.create_user(username="other")
        self.client.force_authenticate(self.user)
        self.first = Notification.objects.create(
            recipient=self.user,
            kind=Notification.Kind.APPROVAL_REQUESTED,
            document_id=1,
            document_title="A",
            actor=self.user,
        )
        self.second = Notification.objects.create(
            recipient=self.user,
            kind=Notification.Kind.DOCUMENT_APPROVED,
            document_id=2,
            document_title="B",
        )
        self.foreign = Notification.objects.create(
            recipient=self.other,
            kind=Notification.Kind.DOCUMENT_APPROVED,
            document_title="C",
        )

    def test_list_only_own_newest_first(self) -> None:
        response = self.client.get("/api/notifications/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            [r["id"] for r in response.data["results"]],
            [self.second.pk, self.first.pk],
        )
        self.assertEqual(response.data["results"][1]["actor_name"], "An")
        self.assertFalse(response.data["results"][0]["document_in_trash"])

    def test_read_and_unread_count(self) -> None:
        url = "/api/notifications/unread_count/"
        self.assertEqual(self.client.get(url).data, {"count": 2})
        response = self.client.post(f"/api/notifications/{self.first.pk}/read/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIsNotNone(response.data["read_at"])
        self.assertEqual(self.client.get(url).data, {"count": 1})
        self.assertEqual(
            [
                r["id"]
                for r in self.client.get("/api/notifications/?unread=1").data["results"]
            ],
            [self.second.pk],
        )
        self.assertEqual(
            self.client.post("/api/notifications/read_all/").data,
            {"updated": 1},
        )
        self.assertEqual(self.client.get(url).data, {"count": 0})
        self.foreign.refresh_from_db()
        self.assertIsNone(self.foreign.read_at)

    def test_delete_and_foreign_ids(self) -> None:
        self.assertEqual(
            self.client.delete(f"/api/notifications/{self.first.pk}/").status_code,
            status.HTTP_204_NO_CONTENT,
        )
        self.assertFalse(Notification.objects.filter(pk=self.first.pk).exists())
        for response in (
            self.client.post(f"/api/notifications/{self.foreign.pk}/read/"),
            self.client.delete(f"/api/notifications/{self.foreign.pk}/"),
        ):
            self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_requires_login(self) -> None:
        self.client.force_authenticate(None)
        self.assertIn(
            self.client.get("/api/notifications/").status_code,
            {status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN},
        )
