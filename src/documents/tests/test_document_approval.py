from __future__ import annotations

from unittest import mock

from django.contrib.auth.models import Permission
from django.contrib.auth.models import User
from django.test import TestCase
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from documents.approvals import document_needs_approval
from documents.approvals import user_can_approve
from documents.approvals import user_can_bypass_approval
from documents.models import Document
from documents.tests.utils import DirectoriesMixin


def _add_perm(user: User, codename: str) -> None:
    user.user_permissions.add(Permission.objects.get(codename=codename))
    # Refresh cached perms
    user._perm_cache = {}
    user._user_perm_cache = {}


class TestApprovalHelpers(TestCase):
    def setUp(self):
        self.superuser = User.objects.create_superuser(username="admin")
        self.regular = User.objects.create_user(username="regular")

    @override_settings(ENABLE_DOCUMENT_APPROVAL=False)
    def test_disabled_never_needs_approval(self):
        self.assertFalse(document_needs_approval(self.regular))

    @override_settings(ENABLE_DOCUMENT_APPROVAL=True)
    def test_regular_user_needs_approval(self):
        self.assertTrue(document_needs_approval(self.regular))

    @override_settings(ENABLE_DOCUMENT_APPROVAL=True)
    def test_superuser_bypasses(self):
        self.assertFalse(document_needs_approval(self.superuser))
        self.assertTrue(user_can_approve(self.superuser))

    @override_settings(ENABLE_DOCUMENT_APPROVAL=True)
    def test_bypass_permission(self):
        user = User.objects.get(pk=self.regular.pk)
        _add_perm(user, "bypass_document_approval")
        user = User.objects.get(pk=user.pk)
        self.assertTrue(user_can_bypass_approval(user))
        self.assertFalse(document_needs_approval(user))
        # bypass does not grant approve rights
        self.assertFalse(user_can_approve(user))

    @override_settings(ENABLE_DOCUMENT_APPROVAL=True)
    def test_approve_permission_implies_bypass(self):
        user = User.objects.get(pk=self.regular.pk)
        _add_perm(user, "approve_document")
        user = User.objects.get(pk=user.pk)
        self.assertTrue(user_can_approve(user))
        self.assertFalse(document_needs_approval(user))

    def test_non_interactive_source_bypasses(self):
        # No user (consume folder / mail) is trusted
        self.assertTrue(user_can_bypass_approval(None))

    def test_model_default_is_approved(self):
        doc = Document.objects.create(
            title="x",
            checksum="x",
            mime_type="application/pdf",
        )
        self.assertEqual(doc.approval_status, Document.ApprovalStatus.APPROVED)


@override_settings(ENABLE_DOCUMENT_APPROVAL=True)
class TestApprovalVisibilityApi(DirectoriesMixin, APITestCase):
    def setUp(self):
        super().setUp()
        self.admin = User.objects.create_superuser(username="admin")
        self.uploader = User.objects.create_user(username="uploader")
        _add_perm(self.uploader, "view_document")
        self.uploader = User.objects.get(pk=self.uploader.pk)

    def _doc(self, title, *, status_, owner):
        return Document.objects.create(
            title=title,
            checksum=title,
            mime_type="application/pdf",
            approval_status=status_,
            owner=owner,
        )

    def test_pending_hidden_from_non_reviewer_but_owner_sees_own(self):
        approved = self._doc(
            "approved",
            status_=Document.ApprovalStatus.APPROVED,
            owner=self.uploader,
        )
        own_pending = self._doc(
            "own-pending",
            status_=Document.ApprovalStatus.PENDING,
            owner=self.uploader,
        )
        others_pending = self._doc(
            "others-pending",
            status_=Document.ApprovalStatus.PENDING,
            owner=self.admin,
        )

        self.client.force_authenticate(self.uploader)
        resp = self.client.get("/api/documents/")
        ids = {d["id"] for d in resp.data["results"]}
        # Sees its own (approved + pending), not someone else's pending
        self.assertIn(approved.id, ids)
        self.assertIn(own_pending.id, ids)
        self.assertNotIn(others_pending.id, ids)

    def test_reviewer_sees_all_pending(self):
        p1 = self._doc(
            "p1",
            status_=Document.ApprovalStatus.PENDING,
            owner=self.uploader,
        )
        self.client.force_authenticate(self.admin)
        resp = self.client.get("/api/documents/?approval_status=pending")
        ids = {d["id"] for d in resp.data["results"]}
        self.assertIn(p1.id, ids)

    def test_non_superuser_reviewer_sees_others_pending(self):
        # A reviewer with approve_document (but not superuser, and not the
        # owner) must still see documents awaiting review, otherwise the
        # approval queue is empty for real reviewer accounts.
        reviewer = User.objects.create_user(username="reviewer")
        _add_perm(reviewer, "approve_document")
        _add_perm(reviewer, "view_document")
        reviewer = User.objects.get(pk=reviewer.pk)
        others_pending = self._doc(
            "others-pending",
            status_=Document.ApprovalStatus.PENDING,
            owner=self.uploader,
        )

        self.client.force_authenticate(reviewer)
        resp = self.client.get("/api/documents/?approval_status=pending")
        ids = {d["id"] for d in resp.data["results"]}
        self.assertIn(others_pending.id, ids)

    def test_queue_includes_owner_username(self):
        # Reviewers usually lack auth.view_user, so the queue cannot resolve
        # the owner id itself: the API names the uploader directly.
        reviewer = User.objects.create_user(username="reviewer")
        _add_perm(reviewer, "approve_document")
        _add_perm(reviewer, "view_document")
        reviewer = User.objects.get(pk=reviewer.pk)
        doc = self._doc(
            "pending",
            status_=Document.ApprovalStatus.PENDING,
            owner=self.uploader,
        )
        unowned = self._doc(
            "unowned",
            status_=Document.ApprovalStatus.PENDING,
            owner=None,
        )

        self.client.force_authenticate(reviewer)
        resp = self.client.get("/api/documents/?approval_status=pending")
        by_id = {d["id"]: d for d in resp.data["results"]}
        self.assertEqual(by_id[doc.id]["owner_username"], "uploader")
        self.assertIsNone(by_id[unowned.id]["owner_username"])

    def test_serializer_exposes_status(self):
        doc = self._doc(
            "d",
            status_=Document.ApprovalStatus.PENDING,
            owner=self.uploader,
        )
        self.client.force_authenticate(self.uploader)
        resp = self.client.get(f"/api/documents/{doc.id}/")
        self.assertEqual(resp.data["approval_status"], "pending")


@override_settings(ENABLE_DOCUMENT_APPROVAL=True)
class TestApprovalActionsApi(DirectoriesMixin, APITestCase):
    def setUp(self):
        super().setUp()
        self.admin = User.objects.create_superuser(username="admin")
        self.reviewer = User.objects.create_user(username="reviewer")
        _add_perm(self.reviewer, "approve_document")
        _add_perm(self.reviewer, "view_document")
        self.reviewer = User.objects.get(pk=self.reviewer.pk)
        self.uploader = User.objects.create_user(username="uploader")

    def _pending(self, title="p"):
        return Document.objects.create(
            title=title,
            checksum=title,
            mime_type="application/pdf",
            approval_status=Document.ApprovalStatus.PENDING,
            owner=self.uploader,
        )

    @mock.patch("documents.signals.handlers.add_to_index")
    def test_bulk_approve(self, mock_index):
        doc = self._pending()
        self.client.force_authenticate(self.reviewer)
        resp = self.client.post(
            "/api/documents/bulk_approve/",
            {"documents": [doc.id]},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        doc.refresh_from_db()
        self.assertEqual(doc.approval_status, Document.ApprovalStatus.APPROVED)
        self.assertEqual(doc.approval_by, self.reviewer)
        self.assertIsNotNone(doc.approval_at)
        # Approved doc gets (re)indexed
        mock_index.assert_called()

    def test_bulk_reject_requires_reason(self):
        doc = self._pending()
        self.client.force_authenticate(self.reviewer)
        resp = self.client.post(
            "/api/documents/bulk_reject/",
            {"documents": [doc.id]},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        doc.refresh_from_db()
        self.assertEqual(doc.approval_status, Document.ApprovalStatus.PENDING)

    def test_bulk_reject_with_reason(self):
        doc = self._pending()
        self.client.force_authenticate(self.reviewer)
        resp = self.client.post(
            "/api/documents/bulk_reject/",
            {"documents": [doc.id], "reason": "Not allowed"},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        doc.refresh_from_db()
        self.assertEqual(doc.approval_status, Document.ApprovalStatus.REJECTED)
        self.assertEqual(doc.rejection_reason, "Not allowed")
        # rejected documents go to the trash
        self.assertEqual(resp.data["trashed"], [doc.id])
        self.assertFalse(Document.objects.filter(pk=doc.pk).exists())
        self.assertTrue(Document.deleted_objects.filter(pk=doc.pk).exists())

    def test_uploader_can_restore_rejected_document_from_trash(self):
        """
        GIVEN:
            - A normal user (view_document only, no delete_document) whose
              upload was rejected and moved to the trash
        WHEN:
            - The uploader lists the trash, restores the document and tries
              to delete it permanently
        THEN:
            - The document is listed and restored; permanent delete is refused
        """
        _add_perm(self.uploader, "view_document")
        uploader = User.objects.get(pk=self.uploader.pk)
        doc = self._pending()
        self.client.force_authenticate(self.reviewer)
        self.client.post(
            "/api/documents/bulk_reject/",
            {"documents": [doc.id], "reason": "Sai mẫu"},
            format="json",
        )

        self.client.force_authenticate(uploader)
        resp = self.client.get("/api/trash/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual([d["id"] for d in resp.data["results"]], [doc.id])

        resp = self.client.post(
            "/api/trash/",
            {"action": "empty", "documents": [doc.id]},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(Document.deleted_objects.filter(pk=doc.pk).exists())

        resp = self.client.post(
            "/api/trash/",
            {"action": "restore", "documents": [doc.id]},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertTrue(Document.objects.filter(pk=doc.pk).exists())

    def test_non_reviewer_cannot_approve(self):
        doc = self._pending()
        self.client.force_authenticate(self.uploader)
        resp = self.client.post(
            "/api/documents/bulk_approve/",
            {"documents": [doc.id]},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)
        doc.refresh_from_db()
        self.assertEqual(doc.approval_status, Document.ApprovalStatus.PENDING)


class TestApprovalSearchIndexGate(TestCase):
    @override_settings(ENABLE_DOCUMENT_APPROVAL=True)
    @mock.patch("documents.search.get_backend")
    def test_pending_not_indexed(self, mock_backend):
        from documents.signals.handlers import add_to_index

        doc = Document.objects.create(
            title="p",
            checksum="p",
            mime_type="application/pdf",
            approval_status=Document.ApprovalStatus.PENDING,
        )
        add_to_index(sender=Document, document=doc)
        mock_backend.assert_not_called()

    @override_settings(ENABLE_DOCUMENT_APPROVAL=True)
    @mock.patch("documents.search.get_backend")
    def test_approved_is_indexed(self, mock_backend):
        from documents.signals.handlers import add_to_index

        doc = Document.objects.create(
            title="a",
            checksum="a",
            mime_type="application/pdf",
            approval_status=Document.ApprovalStatus.APPROVED,
        )
        add_to_index(sender=Document, document=doc)
        mock_backend.assert_called()
