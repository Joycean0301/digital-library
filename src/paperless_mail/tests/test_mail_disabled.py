"""
Mail import is hidden in this fork: with MAIL_ENABLED off every write to mail
data through the API is rejected, mail is never fetched and mail objects are
left out of global search and UI settings, while reads keep working.
"""

from __future__ import annotations

import json
from unittest import mock

from django.contrib.auth.models import User
from django.test import TestCase
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from documents.data_models import DocumentSource
from documents.models import WorkflowTrigger
from documents.tests.utils import DirectoriesMixin
from paperless.settings.custom import MAIL_BEAT_TASK
from paperless.settings.custom import parse_beat_schedule
from paperless_mail import tasks
from paperless_mail.models import MailAccount
from paperless_mail.models import MailRule
from paperless_mail.models import ProcessedMail
from paperless_mail.tests.factories import MailAccountFactory
from paperless_mail.tests.factories import MailRuleFactory
from paperless_mail.tests.factories import ProcessedMailFactory


@override_settings(MAIL_ENABLED=False)
class TestMailApiDisabled(DirectoriesMixin, APITestCase):
    def setUp(self) -> None:
        super().setUp()
        self.user = User.objects.create_superuser(username="admin")
        self.client.force_authenticate(user=self.user)
        self.account = MailAccountFactory(name="bank account")
        self.rule = MailRuleFactory(name="bank rule", account=self.account)

    def test_reads_still_allowed(self) -> None:
        for endpoint in (
            "/api/mail_accounts/",
            "/api/mail_rules/",
            "/api/processed_mail/",
        ):
            response = self.client.get(endpoint)
            self.assertEqual(response.status_code, status.HTTP_200_OK, endpoint)

        response = self.client.get(f"/api/mail_accounts/{self.account.id}/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_mail_account_writes_rejected(self) -> None:
        response = self.client.post(
            "/api/mail_accounts/",
            json.dumps(
                {
                    "name": "new",
                    "imap_server": "imap.example.com",
                    "username": "u",
                    "password": "p",
                },
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        response = self.client.patch(
            f"/api/mail_accounts/{self.account.id}/",
            json.dumps({"name": "renamed"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        response = self.client.delete(f"/api/mail_accounts/{self.account.id}/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        self.assertEqual(MailAccount.objects.count(), 1)
        self.account.refresh_from_db()
        self.assertEqual(self.account.name, "bank account")

    def test_mail_account_test_and_process_rejected(self) -> None:
        response = self.client.post(
            "/api/mail_accounts/test/",
            json.dumps(
                {
                    "imap_server": "imap.example.com",
                    "username": "u",
                    "password": "p",
                },
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        with mock.patch(
            "paperless_mail.views.process_mail_accounts.apply_async",
        ) as apply_async:
            response = self.client.post(
                f"/api/mail_accounts/{self.account.id}/process/",
            )
            self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
            apply_async.assert_not_called()

    def test_mail_rule_writes_rejected(self) -> None:
        response = self.client.post(
            "/api/mail_rules/",
            json.dumps({"name": "new", "account": self.account.id}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        response = self.client.patch(
            f"/api/mail_rules/{self.rule.id}/",
            json.dumps({"name": "renamed"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        response = self.client.delete(f"/api/mail_rules/{self.rule.id}/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(MailRule.objects.count(), 1)

    def test_processed_mail_bulk_delete_rejected(self) -> None:
        mail = ProcessedMailFactory(rule=self.rule)
        response = self.client.post(
            "/api/processed_mail/bulk_delete/",
            json.dumps({"mail_ids": [mail.id]}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(ProcessedMail.objects.filter(pk=mail.pk).exists())

    def test_oauth_callback_rejected(self) -> None:
        response = self.client.get(
            "/api/oauth/callback/?code=test_code&state=test_state",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(MailAccount.objects.count(), 1)

    def test_global_search_excludes_mail(self) -> None:
        response = self.client.get("/api/search/?query=bank")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["mail_accounts"], [])
        self.assertEqual(response.data["mail_rules"], [])
        self.assertEqual(response.data["total"], 0)

    @override_settings(
        OAUTH_CALLBACK_BASE_URL="http://localhost:8000",
        GMAIL_OAUTH_CLIENT_ID="abc123",
        GMAIL_OAUTH_CLIENT_SECRET="def456",
        GMAIL_OAUTH_ENABLED=True,
        OUTLOOK_OAUTH_CLIENT_ID="ghi789",
        OUTLOOK_OAUTH_CLIENT_SECRET="jkl012",
        OUTLOOK_OAUTH_ENABLED=True,
    )
    def test_ui_settings_without_oauth_urls(self) -> None:
        response = self.client.get("/api/ui_settings/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertNotIn("gmail_oauth_url", response.data["settings"])
        self.assertNotIn("outlook_oauth_url", response.data["settings"])

    def test_workflow_trigger_mail_rule_filter_rejected(self) -> None:
        payload = {
            "type": WorkflowTrigger.WorkflowTriggerType.CONSUMPTION,
            "sources": [DocumentSource.ApiUpload],
            "filter_filename": "*",
        }
        response = self.client.post(
            "/api/workflow_triggers/",
            json.dumps({**payload, "filter_mailrule": self.rule.id}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("filter_mailrule", response.data)

        # The UI always sends filter_mailrule, empty
        response = self.client.post(
            "/api/workflow_triggers/",
            json.dumps({**payload, "filter_mailrule": None}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)


@override_settings(MAIL_ENABLED=False)
class TestMailFetchDisabled(TestCase):
    def test_process_mail_accounts_does_nothing(self) -> None:
        MailRuleFactory()
        with mock.patch(
            "paperless_mail.tasks.MailAccountHandler",
        ) as handler:
            result = tasks.process_mail_accounts()
        handler.assert_not_called()
        self.assertEqual(result, "Mail is disabled.")


class TestMailBeatSchedule(TestCase):
    def test_mail_task_not_scheduled_when_disabled(self) -> None:
        schedule = parse_beat_schedule(include_mail=False)
        self.assertNotIn(
            MAIL_BEAT_TASK,
            [entry["task"] for entry in schedule.values()],
        )
        self.assertIn("Train the classifier", schedule)

    def test_mail_task_scheduled_by_default(self) -> None:
        schedule = parse_beat_schedule()
        self.assertIn(
            MAIL_BEAT_TASK,
            [entry["task"] for entry in schedule.values()],
        )
