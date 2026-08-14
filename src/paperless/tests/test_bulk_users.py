from __future__ import annotations

import io

from django.contrib.auth.models import Group
from django.contrib.auth.models import Permission
from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from openpyxl import Workbook
from rest_framework import status
from rest_framework.test import APITestCase

from documents.tests.utils import DirectoriesMixin
from paperless.bulk_users import create_users_in_bulk
from paperless.bulk_users import parse_user_file


def _csv_bytes(rows: list[str]) -> bytes:
    return "\n".join(rows).encode("utf-8")


def _xlsx_bytes(rows: list[list]) -> bytes:
    wb = Workbook()
    ws = wb.active
    for row in rows:
        ws.append(row)
    buffer = io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


class TestBulkUserParsing(TestCase):
    def test_parse_csv_normalises_headers_and_strips(self):
        data = _csv_bytes(
            [
                "Username,Email, First_Name ",
                " alice , alice@example.com ,Alice",
            ],
        )
        rows = parse_user_file("users.csv", data)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["username"], "alice")
        self.assertEqual(rows[0]["email"], "alice@example.com")
        self.assertEqual(rows[0]["first_name"], "Alice")

    def test_parse_csv_skips_blank_rows(self):
        data = _csv_bytes(["username,email", "bob,bob@example.com", ",", ""])
        rows = parse_user_file("users.csv", data)
        self.assertEqual([r["username"] for r in rows], ["bob"])

    def test_parse_xlsx(self):
        data = _xlsx_bytes(
            [
                ["username", "email", "first_name"],
                ["carol", "carol@example.com", "Carol"],
                [None, None, None],
            ],
        )
        rows = parse_user_file("users.xlsx", data)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["username"], "carol")

    def test_unsupported_extension(self):
        with self.assertRaises(ValueError):
            parse_user_file("users.txt", b"whatever")


class TestBulkUserCreation(TestCase):
    def setUp(self):
        self.superuser = User.objects.create_superuser(username="admin")
        self.regular = User.objects.create_user(username="regular")

    def test_generates_password_when_absent(self):
        rows = [{"username": "alice", "email": "alice@example.com"}]
        report = create_users_in_bulk(rows, request_user=self.superuser)
        self.assertEqual(report["created"], 1)
        self.assertEqual(report["failed"], 0)
        entry = report["results"][0]
        self.assertEqual(entry["status"], "created")
        self.assertTrue(entry["generated_password"])
        user = User.objects.get(username="alice")
        self.assertTrue(user.check_password(entry["generated_password"]))

    def test_uses_provided_password_and_does_not_echo_it(self):
        rows = [{"username": "bob", "password": "Zx9!kLmn2Qpw"}]
        report = create_users_in_bulk(rows, request_user=self.superuser)
        entry = report["results"][0]
        self.assertEqual(entry["status"], "created")
        self.assertIsNone(entry["generated_password"])
        self.assertTrue(User.objects.get(username="bob").check_password("Zx9!kLmn2Qpw"))

    def test_weak_provided_password_is_rejected(self):
        rows = [{"username": "weak", "password": "123"}]
        report = create_users_in_bulk(rows, request_user=self.superuser)
        self.assertEqual(report["created"], 0)
        self.assertIn("password", report["results"][0]["errors"])
        self.assertFalse(User.objects.filter(username="weak").exists())

    def test_duplicate_username_is_isolated(self):
        User.objects.create_user(username="dupe")
        rows = [
            {"username": "dupe"},
            {"username": "fresh"},
        ]
        report = create_users_in_bulk(rows, request_user=self.superuser)
        self.assertEqual(report["created"], 1)
        self.assertEqual(report["failed"], 1)
        statuses = {r["username"]: r["status"] for r in report["results"]}
        self.assertEqual(statuses["dupe"], "error")
        self.assertEqual(statuses["fresh"], "created")
        self.assertTrue(User.objects.filter(username="fresh").exists())

    def test_missing_username_is_error(self):
        report = create_users_in_bulk([{"email": "x@y.z"}], request_user=self.superuser)
        self.assertEqual(report["failed"], 1)
        self.assertIn("username", report["results"][0]["errors"])

    def test_assigns_existing_groups_by_name(self):
        editors = Group.objects.create(name="Editors")
        Group.objects.create(name="Viewers")
        rows = [{"username": "grouped", "groups": "Editors ; Viewers"}]
        report = create_users_in_bulk(rows, request_user=self.superuser)
        self.assertEqual(report["created"], 1)
        user = User.objects.get(username="grouped")
        self.assertEqual(
            set(user.groups.values_list("name", flat=True)),
            {"Editors", "Viewers"},
        )
        self.assertIn(editors, user.groups.all())

    def test_unknown_group_is_error(self):
        rows = [{"username": "nogroup", "groups": "DoesNotExist"}]
        report = create_users_in_bulk(rows, request_user=self.superuser)
        self.assertEqual(report["created"], 0)
        self.assertIn("groups", report["results"][0]["errors"])

    def test_non_superuser_cannot_create_privileged_accounts(self):
        rows = [{"username": "wannabe", "is_superuser": "yes"}]
        report = create_users_in_bulk(rows, request_user=self.regular)
        self.assertEqual(report["created"], 0)
        self.assertIn("permissions", report["results"][0]["errors"])
        self.assertFalse(User.objects.filter(username="wannabe").exists())

    def test_superuser_can_create_privileged_accounts(self):
        rows = [{"username": "boss", "is_staff": "1", "is_superuser": "true"}]
        report = create_users_in_bulk(rows, request_user=self.superuser)
        self.assertEqual(report["created"], 1)
        user = User.objects.get(username="boss")
        self.assertTrue(user.is_staff)
        self.assertTrue(user.is_superuser)


class TestBulkUserApi(DirectoriesMixin, APITestCase):
    ENDPOINT = "/api/users/bulk_create/"

    def setUp(self):
        super().setUp()
        self.admin = User.objects.create_superuser(username="admin")
        self.client.force_authenticate(self.admin)

    def _upload(self, name: str, data: bytes, content_type: str):
        return self.client.post(
            self.ENDPOINT,
            {"file": SimpleUploadedFile(name, data, content_type=content_type)},
            format="multipart",
        )

    def test_bulk_create_via_csv(self):
        data = _csv_bytes(
            [
                "username,email,first_name",
                "alice,alice@example.com,Alice",
                "bob,bob@example.com,Bob",
            ],
        )
        resp = self._upload("users.csv", data, "text/csv")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["created"], 2)
        self.assertTrue(User.objects.filter(username="alice").exists())
        self.assertTrue(User.objects.filter(username="bob").exists())

    def test_bulk_create_via_xlsx(self):
        data = _xlsx_bytes(
            [
                ["username", "email"],
                ["carol", "carol@example.com"],
            ],
        )
        resp = self._upload(
            "users.xlsx",
            data,
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["created"], 1)
        self.assertTrue(User.objects.filter(username="carol").exists())

    def test_missing_file_is_400(self):
        resp = self.client.post(self.ENDPOINT, {}, format="multipart")
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_unsupported_file_is_400(self):
        resp = self._upload("users.txt", b"nope", "text/plain")
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_requires_add_permission(self):
        regular = User.objects.create_user(username="regular")
        self.client.force_authenticate(regular)
        data = _csv_bytes(["username", "sneaky"])
        resp = self._upload("users.csv", data, "text/csv")
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(User.objects.filter(username="sneaky").exists())

    def test_user_with_add_permission_can_bulk_create(self):
        staffer = User.objects.create_user(username="staffer")
        staffer.user_permissions.add(Permission.objects.get(codename="add_user"))
        self.client.force_authenticate(staffer)
        data = _csv_bytes(["username", "newbie"])
        resp = self._upload("users.csv", data, "text/csv")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertTrue(User.objects.filter(username="newbie").exists())
