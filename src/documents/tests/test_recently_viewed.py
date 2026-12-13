"""
"Recently viewed": opening a document records a private DocumentView row for
the requesting user, and the documents list can be sorted by it
(``ordering=-last_viewed``), never-viewed documents last.
"""

from __future__ import annotations

from datetime import timedelta

from django.contrib.auth.models import Permission
from django.contrib.auth.models import User
from django.test import override_settings
from django.utils import timezone
from guardian.shortcuts import assign_perm
from rest_framework import status
from rest_framework.test import APITestCase

from documents.models import Document
from documents.models import DocumentView
from documents.search import get_backend
from documents.search import reset_backend
from documents.tests.utils import DirectoriesMixin


class TestRecentlyViewed(DirectoriesMixin, APITestCase):
    def setUp(self) -> None:
        super().setUp()
        reset_backend()
        self.user = User.objects.create_user(username="reader")
        self.user.user_permissions.add(
            Permission.objects.get(codename="view_document"),
        )
        self.other = User.objects.create_user(username="other")
        self.other.user_permissions.add(
            Permission.objects.get(codename="view_document"),
        )
        now = timezone.now()
        # created: d1 oldest ... d4 newest
        self.docs = []
        for index in range(4):
            document = Document.objects.create(
                title=f"bank report {index + 1}",
                content=f"bank report number {index + 1}",
                checksum=f"C{index}",
                mime_type="application/pdf",
                created=now - timedelta(days=10 - index),
            )
            for user in (self.user, self.other):
                assign_perm("view_document", user, document)
            self.docs.append(document)
        self.client.force_authenticate(self.user)

    def tearDown(self) -> None:
        reset_backend()
        super().tearDown()

    def _view(self, document: Document, *, user: User | None = None):
        if user is not None:
            self.client.force_authenticate(user)
        response = self.client.post(f"/api/documents/{document.pk}/viewed/")
        if user is not None:
            self.client.force_authenticate(self.user)
        return response

    def _ids(self, url: str) -> list[int]:
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return [row["id"] for row in response.data["results"]]

    def test_view_creates_then_updates_row(self) -> None:
        response = self._view(self.docs[0])
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        row = DocumentView.objects.get(user=self.user, document=self.docs[0])
        self.assertEqual(row.view_count, 1)
        first = row.last_viewed

        DocumentView.objects.filter(pk=row.pk).update(
            last_viewed=first - timedelta(hours=1),
        )
        self._view(self.docs[0])
        row.refresh_from_db()
        self.assertEqual(row.view_count, 2)
        self.assertGreater(row.last_viewed, first - timedelta(hours=1))
        self.assertEqual(DocumentView.objects.count(), 1)

    def test_cannot_record_invisible_document(self) -> None:
        hidden = Document.objects.create(
            title="secret",
            checksum="S",
            mime_type="application/pdf",
            owner=self.other,
        )
        response = self._view(hidden)
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

        response = self.client.post("/api/documents/999999/viewed/")
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.assertFalse(DocumentView.objects.exists())

    def test_cannot_record_trashed_document(self) -> None:
        self.docs[0].delete()
        response = self._view(self.docs[0])
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    @override_settings(ENABLE_DOCUMENT_APPROVAL=True)
    def test_cannot_record_pending_document_of_someone_else(self) -> None:
        pending = Document.objects.create(
            title="pending",
            checksum="P",
            mime_type="application/pdf",
            owner=self.other,
            approval_status=Document.ApprovalStatus.PENDING,
        )
        assign_perm("view_document", self.user, pending)
        response = self._view(pending)
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_version_counts_as_root(self) -> None:
        root = self.docs[0]
        version = Document.objects.create(
            title="v2",
            checksum="V2",
            mime_type="application/pdf",
            root_document=root,
        )
        response = self._view(version)
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.assertTrue(
            DocumentView.objects.filter(user=self.user, document=root).exists(),
        )
        self.assertFalse(DocumentView.objects.filter(document=version).exists())

    def test_sort_by_recently_viewed(self) -> None:
        d1, d2, d3, d4 = self.docs
        now = timezone.now()
        DocumentView.objects.create(
            user=self.user,
            document=d1,
            last_viewed=now - timedelta(hours=2),
        )
        DocumentView.objects.create(
            user=self.user,
            document=d3,
            last_viewed=now - timedelta(hours=1),
        )
        # viewed most recent first, then never viewed by newest created
        self.assertEqual(
            self._ids("/api/documents/?ordering=-last_viewed"),
            [d3.pk, d1.pk, d4.pk, d2.pk],
        )
        # ascending: oldest view first, never viewed still last
        self.assertEqual(
            self._ids("/api/documents/?ordering=last_viewed"),
            [d1.pk, d3.pk, d4.pk, d2.pk],
        )

    def test_last_viewed_in_results(self) -> None:
        self._view(self.docs[1])
        response = self.client.get("/api/documents/?ordering=-last_viewed")
        rows = {row["id"]: row for row in response.data["results"]}
        self.assertIsNotNone(rows[self.docs[1].pk]["last_viewed"])
        self.assertIsNone(rows[self.docs[0].pk]["last_viewed"])

        response = self.client.get(f"/api/documents/{self.docs[1].pk}/")
        self.assertIsNotNone(response.data["last_viewed"])

    def test_history_is_private(self) -> None:
        d1, d2, d3, d4 = self.docs
        self._view(d1, user=self.other)

        # the other user's view changes nothing for this user
        self.assertEqual(
            self._ids("/api/documents/?ordering=-last_viewed"),
            [d4.pk, d3.pk, d2.pk, d1.pk],
        )
        response = self.client.get(f"/api/documents/{d1.pk}/")
        self.assertIsNone(response.data["last_viewed"])

    def test_full_text_search_sorted_by_recently_viewed(self) -> None:
        d1, d2, d3, d4 = self.docs
        backend = get_backend()
        for document in self.docs:
            backend.add_or_update(document)
        DocumentView.objects.create(user=self.user, document=d2)

        ids = self._ids("/api/documents/?query=bank&ordering=-last_viewed")
        self.assertEqual(ids, [d2.pk, d4.pk, d3.pk, d1.pk])

    def test_clear_history_only_own_rows(self) -> None:
        self._view(self.docs[0])
        self._view(self.docs[1])
        self._view(self.docs[0], user=self.other)

        response = self.client.post("/api/documents/viewed/clear/")
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(DocumentView.objects.filter(user=self.user).exists())
        self.assertEqual(DocumentView.objects.filter(user=self.other).count(), 1)

    def test_rows_removed_with_document(self) -> None:
        self._view(self.docs[0])
        self.docs[0].hard_delete()
        self.assertFalse(DocumentView.objects.exists())

    def test_requires_authentication(self) -> None:
        self.client.force_authenticate(None)
        response = self.client.post(f"/api/documents/{self.docs[0].pk}/viewed/")
        self.assertIn(
            response.status_code,
            (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN),
        )
