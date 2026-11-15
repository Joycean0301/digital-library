"""
Workflows are hidden in this fork: with WORKFLOWS_ENABLED off every write to
workflow data through the API is rejected, no workflow is ever run (including
ones already in the database) and workflows are left out of global search,
while reads keep working.
"""

from __future__ import annotations

import json
from pathlib import Path
from unittest import mock

from django.contrib.auth.models import User
from django.test import TestCase
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from documents import tasks
from documents.data_models import ConsumableDocument
from documents.data_models import DocumentMetadataOverrides
from documents.data_models import DocumentSource
from documents.models import Document
from documents.models import Workflow
from documents.models import WorkflowAction
from documents.models import WorkflowRun
from documents.models import WorkflowTrigger
from documents.signals.handlers import run_workflows
from documents.tests.utils import DirectoriesMixin
from paperless.settings.custom import WORKFLOWS_BEAT_TASK
from paperless.settings.custom import parse_beat_schedule


def _create_workflow(trigger_type: WorkflowTrigger.WorkflowTriggerType) -> Workflow:
    trigger = WorkflowTrigger.objects.create(
        type=trigger_type,
        sources=f"{DocumentSource.ApiUpload}",
        filter_filename="*",
    )
    action = WorkflowAction.objects.create(assign_title="changed by workflow")
    workflow = Workflow.objects.create(name="bank workflow", order=0)
    workflow.triggers.add(trigger)
    workflow.actions.add(action)
    return workflow


@override_settings(WORKFLOWS_ENABLED=False)
class TestWorkflowApiDisabled(DirectoriesMixin, APITestCase):
    def setUp(self) -> None:
        super().setUp()
        self.user = User.objects.create_superuser(username="admin")
        self.client.force_authenticate(user=self.user)
        self.workflow = _create_workflow(
            WorkflowTrigger.WorkflowTriggerType.DOCUMENT_UPDATED,
        )
        self.trigger = self.workflow.triggers.first()
        self.action = self.workflow.actions.first()

    def test_reads_still_allowed(self) -> None:
        for endpoint in (
            "/api/workflows/",
            "/api/workflow_triggers/",
            "/api/workflow_actions/",
            f"/api/workflows/{self.workflow.id}/",
        ):
            response = self.client.get(endpoint)
            self.assertEqual(response.status_code, status.HTTP_200_OK, endpoint)

    def test_workflow_writes_rejected(self) -> None:
        response = self.client.post(
            "/api/workflows/",
            json.dumps({"name": "new", "order": 1, "triggers": [], "actions": []}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        response = self.client.patch(
            f"/api/workflows/{self.workflow.id}/",
            json.dumps({"name": "renamed"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        response = self.client.delete(f"/api/workflows/{self.workflow.id}/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        self.assertEqual(Workflow.objects.count(), 1)
        self.workflow.refresh_from_db()
        self.assertEqual(self.workflow.name, "bank workflow")

    def test_trigger_and_action_writes_rejected(self) -> None:
        for endpoint, obj, payload in (
            (
                "/api/workflow_triggers/",
                self.trigger,
                {"type": WorkflowTrigger.WorkflowTriggerType.DOCUMENT_UPDATED},
            ),
            (
                "/api/workflow_actions/",
                self.action,
                {"assign_title": "x"},
            ),
        ):
            response = self.client.post(
                endpoint,
                json.dumps(payload),
                content_type="application/json",
            )
            self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN, endpoint)

            response = self.client.patch(
                f"{endpoint}{obj.id}/",
                json.dumps(payload),
                content_type="application/json",
            )
            self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN, endpoint)

            response = self.client.delete(f"{endpoint}{obj.id}/")
            self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN, endpoint)

        self.assertEqual(WorkflowTrigger.objects.count(), 1)
        self.assertEqual(WorkflowAction.objects.count(), 1)

    def test_global_search_excludes_workflows(self) -> None:
        response = self.client.get("/api/search/?query=bank")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["workflows"], [])
        self.assertEqual(response.data["total"], 0)

    def test_existing_workflow_not_run_on_document_update(self) -> None:
        doc = Document.objects.create(
            title="sample",
            checksum="A",
            mime_type="application/pdf",
        )
        response = self.client.patch(
            f"/api/documents/{doc.id}/",
            json.dumps({"title": "edited by user"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        doc.refresh_from_db()
        self.assertEqual(doc.title, "edited by user")
        self.assertEqual(WorkflowRun.objects.count(), 0)


@override_settings(WORKFLOWS_ENABLED=False)
class TestWorkflowExecutionDisabled(DirectoriesMixin, TestCase):
    def test_run_workflows_on_document_does_nothing(self) -> None:
        _create_workflow(WorkflowTrigger.WorkflowTriggerType.DOCUMENT_ADDED)
        doc = Document.objects.create(
            title="sample",
            checksum="A",
            mime_type="application/pdf",
            original_filename="sample.pdf",
        )
        result = run_workflows(
            WorkflowTrigger.WorkflowTriggerType.DOCUMENT_ADDED,
            doc,
        )
        self.assertIsNone(result)
        doc.refresh_from_db()
        self.assertEqual(doc.title, "sample")
        self.assertEqual(WorkflowRun.objects.count(), 0)

    def test_run_workflows_consumption_returns_untouched_overrides(self) -> None:
        _create_workflow(WorkflowTrigger.WorkflowTriggerType.CONSUMPTION)
        overrides = DocumentMetadataOverrides()
        result = run_workflows(
            WorkflowTrigger.WorkflowTriggerType.CONSUMPTION,
            ConsumableDocument(
                source=DocumentSource.ApiUpload,
                original_file=Path(__file__).parent / "samples" / "simple.pdf",
            ),
            overrides=overrides,
        )
        self.assertEqual(result, (overrides, ""))
        self.assertIsNone(overrides.title)
        self.assertEqual(WorkflowRun.objects.count(), 0)

    def test_check_scheduled_workflows_does_nothing(self) -> None:
        with mock.patch("documents.tasks.get_workflows_for_trigger") as get_wfs:
            tasks.check_scheduled_workflows()
        get_wfs.assert_not_called()


class TestWorkflowBeatSchedule(TestCase):
    def test_workflow_task_not_scheduled_when_disabled(self) -> None:
        schedule = parse_beat_schedule(include_workflows=False)
        self.assertNotIn(
            WORKFLOWS_BEAT_TASK,
            [entry["task"] for entry in schedule.values()],
        )
        self.assertIn("Train the classifier", schedule)

    def test_workflow_task_scheduled_by_default(self) -> None:
        schedule = parse_beat_schedule()
        self.assertIn(
            WORKFLOWS_BEAT_TASK,
            [entry["task"] for entry in schedule.values()],
        )
