"""
Correspondents ("Đối tác") are hidden in this fork: with CORRESPONDENTS_ENABLED
off every write of correspondent data through the API is rejected, nothing
assigns one automatically and the read endpoints that drive the UI leave them
out. Existing values stay in the database.
"""

from __future__ import annotations

import io
import json
import uuid
from pathlib import Path

import celery
from django.contrib.auth.models import User
from django.test import TestCase
from django.test import override_settings
from openpyxl import Workbook
from openpyxl import load_workbook
from rest_framework import status
from rest_framework.test import APITestCase

from documents.bulk_upload import COLUMNS
from documents.bulk_upload import DATA_SHEET
from documents.bulk_upload import GUIDE_SHEET
from documents.bulk_upload import LISTS_SHEET
from documents.models import Correspondent
from documents.models import Document
from documents.models import MatchingModel
from documents.signals.handlers import set_correspondent
from documents.tests.utils import ConsumeTaskMixin
from documents.tests.utils import DirectoriesMixin


@override_settings(CORRESPONDENTS_ENABLED=False)
class TestCorrespondentApiDisabled(DirectoriesMixin, ConsumeTaskMixin, APITestCase):
    ENDPOINT = "/api/correspondents/"

    def setUp(self) -> None:
        super().setUp()
        self.user = User.objects.create_superuser(username="admin")
        self.client.force_authenticate(user=self.user)
        self.correspondent = Correspondent.objects.create(name="Công ty ABC")
        self.other = Correspondent.objects.create(name="Công ty XYZ")
        self.doc = Document.objects.create(
            title="doc",
            checksum="A",
            mime_type="application/pdf",
            correspondent=self.correspondent,
        )

    def test_read_still_allowed(self) -> None:
        response = self.client.get(self.ENDPOINT)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["count"], 2)

        response = self.client.get(f"{self.ENDPOINT}{self.correspondent.id}/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_create_update_delete_rejected(self) -> None:
        response = self.client.post(
            self.ENDPOINT,
            json.dumps({"name": "new"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        response = self.client.patch(
            f"{self.ENDPOINT}{self.correspondent.id}/",
            json.dumps({"name": "renamed"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        response = self.client.delete(f"{self.ENDPOINT}{self.correspondent.id}/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        self.assertEqual(Correspondent.objects.count(), 2)
        self.correspondent.refresh_from_db()
        self.assertEqual(self.correspondent.name, "Công ty ABC")

    def test_document_update_with_other_correspondent_rejected(self) -> None:
        response = self.client.patch(
            f"/api/documents/{self.doc.id}/",
            json.dumps({"correspondent": self.other.id}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("correspondent", response.data)
        self.doc.refresh_from_db()
        self.assertEqual(self.doc.correspondent, self.correspondent)

    def test_document_update_keeping_current_value_allowed(self) -> None:
        # Clients that send the full document (value unchanged) still work and
        # the hidden value is kept
        response = self.client.patch(
            f"/api/documents/{self.doc.id}/",
            json.dumps({"title": "new title", "correspondent": self.correspondent.id}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.doc.refresh_from_db()
        self.assertEqual(self.doc.title, "new title")
        self.assertEqual(self.doc.correspondent, self.correspondent)

    def test_document_update_clearing_allowed(self) -> None:
        response = self.client.patch(
            f"/api/documents/{self.doc.id}/",
            json.dumps({"correspondent": None}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.doc.refresh_from_db()
        self.assertIsNone(self.doc.correspondent)

    def test_upload_with_correspondent_rejected(self) -> None:
        self.consume_file_mock.return_value = celery.result.AsyncResult(
            id=str(uuid.uuid4()),
        )
        with (Path(__file__).parent / "samples" / "simple.pdf").open("rb") as f:
            response = self.client.post(
                "/api/documents/post_document/",
                {"document": f, "correspondent": self.correspondent.id},
            )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.consume_file_mock.assert_not_called()

    def test_bulk_edit_set_correspondent_rejected(self) -> None:
        response = self.client.post(
            "/api/documents/bulk_edit/",
            json.dumps(
                {
                    "documents": [self.doc.id],
                    "method": "set_correspondent",
                    "parameters": {"correspondent": self.other.id},
                },
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.doc.refresh_from_db()
        self.assertEqual(self.doc.correspondent, self.correspondent)

    def test_bulk_edit_objects_rejected(self) -> None:
        response = self.client.post(
            "/api/bulk_edit_objects/",
            json.dumps(
                {
                    "objects": [self.other.id],
                    "object_type": "correspondents",
                    "operation": "delete",
                },
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertTrue(Correspondent.objects.filter(pk=self.other.pk).exists())

    def test_global_search_excludes_correspondents(self) -> None:
        response = self.client.get("/api/search/?query=Công ty")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["correspondents"], [])

    def test_statistics_count_is_zero(self) -> None:
        response = self.client.get("/api/statistics/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["correspondent_count"], 0)

    def test_suggestions_have_no_correspondents(self) -> None:
        self.other.match = "doc"
        self.other.matching_algorithm = MatchingModel.MATCH_ANY
        self.other.save()
        self.doc.content = "this doc text"
        self.doc.save()
        response = self.client.get(f"/api/documents/{self.doc.id}/suggestions/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["correspondents"], [])

    def test_analytics_has_no_correspondents(self) -> None:
        response = self.client.get("/api/analytics/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["summary"]["documents_total"], 1)
        self.assertEqual(response.data["summary"]["correspondent_count"], 0)
        self.assertEqual(response.data["breakdowns"]["correspondents"], [])
        distribution = response.data["distributions"]["correspondents"]
        self.assertEqual(distribution["items"], [])
        self.assertEqual(distribution["total_count"], 0)

        # The correspondent filter is ignored instead of hiding documents
        response = self.client.get(
            f"/api/analytics/?correspondent__id__in={self.other.id}",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["summary"]["documents_total"], 1)


@override_settings(CORRESPONDENTS_ENABLED=False)
class TestCorrespondentAutoAssignDisabled(TestCase):
    def test_signal_does_not_assign(self) -> None:
        Correspondent.objects.create(
            name="ABC",
            match="invoice",
            matching_algorithm=MatchingModel.MATCH_ANY,
        )
        doc = Document.objects.create(
            title="doc",
            content="this is an invoice",
            checksum="A",
            mime_type="application/pdf",
        )
        self.assertIsNone(set_correspondent(None, doc))
        doc.refresh_from_db()
        self.assertIsNone(doc.correspondent)


@override_settings(CORRESPONDENTS_ENABLED=False)
class TestBulkUploadWithoutCorrespondents(DirectoriesMixin, APITestCase):
    def setUp(self) -> None:
        super().setUp()
        self.user = User.objects.create_superuser(username="admin")
        self.client.force_authenticate(user=self.user)
        Correspondent.objects.create(name="Công ty ABC")

    def test_template_has_no_correspondent_column(self) -> None:
        response = self.client.get("/api/bulk_upload/template/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        workbook = load_workbook(io.BytesIO(response.content))
        headers = [c.value for c in workbook[DATA_SHEET][1]]
        self.assertNotIn("Đối tác", headers)
        self.assertIn("Loại tài liệu", headers)
        guide = [row[0] for row in workbook[GUIDE_SHEET].iter_rows(values_only=True)]
        self.assertNotIn("Đối tác", guide)
        lists = [c.value for c in workbook[LISTS_SHEET][1]]
        self.assertNotIn("Đối tác", lists)
        self.assertNotIn(
            "Công ty ABC",
            [
                v
                for row in workbook[DATA_SHEET].iter_rows(values_only=True)
                for v in row
            ],
        )

    def test_parse_ignores_correspondent_column(self) -> None:
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = DATA_SHEET
        sheet.append([c.header for c in COLUMNS])
        row = {c.key: None for c in COLUMNS}
        row["path"] = "a.pdf"
        row["correspondent"] = "Không tồn tại"
        sheet.append([row[c.key] for c in COLUMNS])
        buffer = io.BytesIO()
        workbook.save(buffer)
        buffer.seek(0)
        buffer.name = "filled.xlsx"

        response = self.client.post("/api/bulk_upload/parse/", {"file": buffer})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        parsed = response.data["rows"][0]
        self.assertEqual(parsed["errors"], [])
        self.assertIsNone(parsed["correspondent"])
