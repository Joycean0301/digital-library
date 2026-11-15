"""
Storage paths are hidden in this fork: with STORAGE_PATHS_ENABLED off every
write to storage path data through the API is rejected, while reads keep
working and existing documents are untouched.
"""

from __future__ import annotations

import json
import uuid
from pathlib import Path

import celery
from django.contrib.auth.models import Group
from django.contrib.auth.models import User
from django.core.management import call_command
from django.test import TestCase
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from documents.data_models import DocumentSource
from documents.models import Document
from documents.models import MatchingModel
from documents.models import StoragePath
from documents.models import WorkflowTrigger
from documents.signals.handlers import set_storage_path
from documents.tests.utils import ConsumeTaskMixin
from documents.tests.utils import DirectoriesMixin


@override_settings(STORAGE_PATHS_ENABLED=False)
class TestStoragePathApiDisabled(DirectoriesMixin, ConsumeTaskMixin, APITestCase):
    ENDPOINT = "/api/storage_paths/"

    def setUp(self) -> None:
        super().setUp()
        self.user = User.objects.create_superuser(username="admin")
        self.client.force_authenticate(user=self.user)
        self.sp = StoragePath.objects.create(name="sp", path="{{ title }}")
        self.doc = Document.objects.create(
            title="doc",
            checksum="A",
            mime_type="application/pdf",
        )

    def test_read_still_allowed(self) -> None:
        response = self.client.get(self.ENDPOINT)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["count"], 1)

        response = self.client.get(f"{self.ENDPOINT}{self.sp.id}/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_create_rejected(self) -> None:
        response = self.client.post(
            self.ENDPOINT,
            json.dumps({"name": "new", "path": "{{ title }}"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(StoragePath.objects.count(), 1)

    def test_update_rejected(self) -> None:
        response = self.client.patch(
            f"{self.ENDPOINT}{self.sp.id}/",
            json.dumps({"name": "renamed"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.sp.refresh_from_db()
        self.assertEqual(self.sp.name, "sp")

    def test_delete_rejected(self) -> None:
        response = self.client.delete(f"{self.ENDPOINT}{self.sp.id}/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(StoragePath.objects.filter(pk=self.sp.pk).exists())

    def test_global_search_excludes_storage_paths(self) -> None:
        StoragePath.objects.create(name="bank path", path="{{ title }}")
        response = self.client.get("/api/search/?query=bank")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["storage_paths"], [])
        self.assertEqual(response.data["total"], 0)

    def test_test_endpoint_rejected(self) -> None:
        response = self.client.post(
            f"{self.ENDPOINT}test/",
            json.dumps({"document": self.doc.id, "path": "{{ title }}"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_document_update_with_storage_path_rejected(self) -> None:
        response = self.client.patch(
            f"/api/documents/{self.doc.id}/",
            json.dumps({"storage_path": self.sp.id}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("storage_path", response.data)
        self.doc.refresh_from_db()
        self.assertIsNone(self.doc.storage_path)

    def test_document_update_keeping_current_value_allowed(self) -> None:
        # Clients that send the full document (storage_path unchanged) still work
        response = self.client.patch(
            f"/api/documents/{self.doc.id}/",
            json.dumps({"title": "new title", "storage_path": None}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.doc.refresh_from_db()
        self.assertEqual(self.doc.title, "new title")

    def test_upload_with_storage_path_rejected(self) -> None:
        self.consume_file_mock.return_value = celery.result.AsyncResult(
            id=str(uuid.uuid4()),
        )
        with (Path(__file__).parent / "samples" / "simple.pdf").open("rb") as f:
            response = self.client.post(
                "/api/documents/post_document/",
                {"document": f, "storage_path": self.sp.id},
            )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.consume_file_mock.assert_not_called()

    def test_bulk_edit_set_storage_path_rejected(self) -> None:
        response = self.client.post(
            "/api/documents/bulk_edit/",
            json.dumps(
                {
                    "documents": [self.doc.id],
                    "method": "set_storage_path",
                    "parameters": {"storage_path": self.sp.id},
                },
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.doc.refresh_from_db()
        self.assertIsNone(self.doc.storage_path)

    def test_bulk_edit_objects_rejected(self) -> None:
        response = self.client.post(
            "/api/bulk_edit_objects/",
            json.dumps(
                {
                    "objects": [self.sp.id],
                    "object_type": "storage_paths",
                    "operation": "delete",
                },
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertTrue(StoragePath.objects.filter(pk=self.sp.pk).exists())

    def test_workflow_action_assign_storage_path_rejected(self) -> None:
        for payload in (
            {"assign_storage_path": self.sp.id},
            {"remove_storage_paths": [self.sp.id]},
            {"remove_all_storage_paths": True},
        ):
            response = self.client.post(
                "/api/workflow_actions/",
                json.dumps(payload),
                content_type="application/json",
            )
            self.assertEqual(
                response.status_code,
                status.HTTP_400_BAD_REQUEST,
                payload,
            )

    def test_workflow_action_empty_storage_path_values_allowed(self) -> None:
        # The UI always sends these keys with empty values
        response = self.client.post(
            "/api/workflow_actions/",
            json.dumps(
                {
                    "assign_title": "t",
                    "assign_storage_path": None,
                    "remove_storage_paths": [],
                    "remove_all_storage_paths": False,
                },
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_workflow_trigger_storage_path_filters_rejected(self) -> None:
        base = {
            "type": WorkflowTrigger.WorkflowTriggerType.CONSUMPTION,
            "sources": [DocumentSource.ApiUpload],
            "filter_filename": "*",
        }
        for extra in (
            {"filter_has_storage_path": self.sp.id},
            {"filter_has_any_storage_paths": [self.sp.id]},
            {"filter_has_not_storage_paths": [self.sp.id]},
        ):
            response = self.client.post(
                "/api/workflow_triggers/",
                json.dumps({**base, **extra}),
                content_type="application/json",
            )
            self.assertEqual(
                response.status_code,
                status.HTTP_400_BAD_REQUEST,
                extra,
            )


@override_settings(STORAGE_PATHS_ENABLED=False)
class TestStoragePathAutoAssignDisabled(TestCase):
    def test_signal_does_not_assign(self) -> None:
        StoragePath.objects.create(
            name="sp",
            path="{{ title }}",
            match="invoice",
            matching_algorithm=MatchingModel.MATCH_ANY,
        )
        doc = Document.objects.create(
            title="doc",
            content="this is an invoice",
            checksum="A",
            mime_type="application/pdf",
        )
        self.assertIsNone(set_storage_path(None, doc))
        doc.refresh_from_db()
        self.assertIsNone(doc.storage_path)


class TestDefaultGroupsWithoutStoragePath(TestCase):
    def test_default_groups_do_not_grant_storage_path_permissions(self) -> None:
        call_command("setup_default_groups", stdout=None)
        for group in Group.objects.all():
            self.assertFalse(
                group.permissions.filter(codename__endswith="_storagepath").exists(),
                group.name,
            )
