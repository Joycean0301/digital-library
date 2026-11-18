"""
Downloading is restricted in this fork: viewing a document does not allow
taking its file out of the system. Download, bulk download, emailing and
creating share links need ``documents.download_document`` (granted per user or
group by an administrator; superusers always have it). Previews and thumbnails
keep working for anyone who can view the document.
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path

from django.contrib.auth.models import Group
from django.contrib.auth.models import Permission
from django.contrib.auth.models import User
from django.core.management import call_command
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from documents.downloads import user_can_download
from documents.models import Document
from documents.models import ShareLink
from documents.models import ShareLinkBundle
from documents.tests.utils import DirectoriesMixin

SAMPLE = Path(__file__).parent / "samples" / "simple.pdf"


class TestDownloadPermission(DirectoriesMixin, APITestCase):
    def setUp(self) -> None:
        super().setUp()
        self.viewer = User.objects.create_user(username="viewer")
        self.viewer.user_permissions.add(
            *Permission.objects.filter(
                codename__in=["view_document", "add_sharelink", "view_sharelink"],
            ),
        )
        self.doc = Document.objects.create(
            title="sample",
            checksum="A",
            mime_type="application/pdf",
            filename="sample.pdf",
        )
        shutil.copy(SAMPLE, self.doc.source_path)
        self.doc.thumbnail_path.write_bytes(b"thumb")

    def _grant_download(self, user: User) -> None:
        user.user_permissions.add(
            Permission.objects.get(codename="download_document"),
        )
        # Drop Django's cached permission set.
        self.client.force_authenticate(User.objects.get(pk=user.pk))

    def test_download_denied_without_permission(self) -> None:
        self.client.force_authenticate(self.viewer)
        response = self.client.get(f"/api/documents/{self.doc.pk}/download/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_preview_and_thumbnail_still_allowed(self) -> None:
        self.client.force_authenticate(self.viewer)
        response = self.client.get(f"/api/documents/{self.doc.pk}/preview/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        response = self.client.get(f"/api/documents/{self.doc.pk}/thumb/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_download_allowed_with_user_permission(self) -> None:
        self._grant_download(self.viewer)
        response = self.client.get(f"/api/documents/{self.doc.pk}/download/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_download_allowed_with_group_permission(self) -> None:
        group = Group.objects.create(name="downloaders")
        group.permissions.add(Permission.objects.get(codename="download_document"))
        self.viewer.groups.add(group)
        self.client.force_authenticate(User.objects.get(pk=self.viewer.pk))
        response = self.client.get(f"/api/documents/{self.doc.pk}/download/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_superuser_can_always_download(self) -> None:
        admin = User.objects.create_superuser(username="admin")
        self.assertTrue(user_can_download(admin))
        self.client.force_authenticate(admin)
        response = self.client.get(f"/api/documents/{self.doc.pk}/download/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_bulk_download_denied_without_permission(self) -> None:
        self.client.force_authenticate(self.viewer)
        response = self.client.post(
            "/api/documents/bulk_download/",
            json.dumps({"documents": [self.doc.pk]}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        self._grant_download(self.viewer)
        response = self.client.post(
            "/api/documents/bulk_download/",
            json.dumps({"documents": [self.doc.pk]}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    @override_settings(
        EMAIL_ENABLED=True,
        EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    )
    def test_email_denied_without_permission(self) -> None:
        self.client.force_authenticate(self.viewer)
        response = self.client.post(
            "/api/documents/email/",
            json.dumps(
                {
                    "documents": [self.doc.pk],
                    "addresses": "someone@example.com",
                    "subject": "s",
                    "message": "m",
                },
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_share_link_creation_denied_without_permission(self) -> None:
        self.client.force_authenticate(self.viewer)
        response = self.client.post(
            "/api/share_links/",
            {"document": self.doc.pk},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(ShareLink.objects.count(), 0)

        self._grant_download(self.viewer)
        response = self.client.post(
            "/api/share_links/",
            {"document": self.doc.pk},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_share_link_bundle_creation_denied_without_permission(self) -> None:
        self.viewer.user_permissions.add(
            *Permission.objects.filter(codename__contains="sharelinkbundle"),
        )
        self.client.force_authenticate(User.objects.get(pk=self.viewer.pk))
        response = self.client.post(
            "/api/share_link_bundles/",
            {"document_ids": [self.doc.pk]},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(ShareLinkBundle.objects.count(), 0)

    def test_existing_share_links_can_still_be_listed_and_deleted(self) -> None:
        link = ShareLink.objects.create(document=self.doc, owner=self.viewer)
        self.viewer.user_permissions.add(
            Permission.objects.get(codename="delete_sharelink"),
        )
        self.client.force_authenticate(User.objects.get(pk=self.viewer.pk))
        response = self.client.get("/api/share_links/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        response = self.client.delete(f"/api/share_links/{link.pk}/")
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)


class TestDefaultGroupsDownload(APITestCase):
    def test_only_approvers_get_download_permission(self) -> None:
        call_command("setup_default_groups")
        normal = Group.objects.get(name="Người dùng thông thường")
        approver = Group.objects.get(name="Người phê duyệt")
        self.assertFalse(
            normal.permissions.filter(codename="download_document").exists(),
        )
        self.assertTrue(
            approver.permissions.filter(codename="download_document").exists(),
        )
