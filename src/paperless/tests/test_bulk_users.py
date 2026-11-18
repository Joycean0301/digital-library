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
from paperless.bulk_users import check_users_in_bulk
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
        rows = [{"username": "grouped", "groups": "Editors , Viewers"}]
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


class TestBulkUserCheck(TestCase):
    def setUp(self):
        self.superuser = User.objects.create_superuser(username="admin")
        Group.objects.create(name="Phòng A")

    def test_vietnamese_template_headers_are_parsed(self):
        data = _xlsx_bytes(
            [
                ["Tên tài khoản *", "Email", "Tên", "Họ", "Nhóm", "Quản trị viên"],
                ["an", "an@vien69.vn", "An", "Nguyễn", "phòng a", "Có"],
            ],
        )
        rows = parse_user_file("users.xlsx", data)
        self.assertEqual(rows[0]["username"], "an")
        self.assertEqual(rows[0]["last_name"], "Nguyễn")
        report = create_users_in_bulk(rows, request_user=self.superuser)
        self.assertEqual(report["created"], 1)
        user = User.objects.get(username="an")
        self.assertTrue(user.is_staff)
        self.assertEqual(list(user.groups.values_list("name", flat=True)), ["Phòng A"])

    def test_reads_the_users_sheet_of_the_template(self):
        from openpyxl import load_workbook

        from paperless.bulk_users import build_user_template

        workbook = load_workbook(io.BytesIO(build_user_template()))
        sheet = workbook["Người dùng"]
        sheet.cell(row=2, column=1, value="binh")
        buffer = io.BytesIO()
        workbook.save(buffer)
        rows = parse_user_file("template.xlsx", buffer.getvalue())
        self.assertEqual([r["username"] for r in rows], ["binh"])

    def test_check_creates_nothing_and_reports_every_row(self):
        User.objects.create_user(username="taken")
        before = User.objects.count()
        rows = [
            {"username": "ok", "groups": "Phòng A", "password": "Zx9!kLmn2Qpw"},
            {"username": "OK"},
            {"username": "taken", "email": "not-an-email"},
            {"username": "nogroup", "groups": "Phòng A, Không có"},
        ]
        report = check_users_in_bulk(rows, request_user=self.superuser)
        self.assertEqual(report["valid"], 1)
        self.assertEqual(report["invalid"], 3)
        first, repeated, taken, nogroup = report["rows"]
        self.assertEqual(first["status"], "ok")
        self.assertEqual(first["row"], 2)
        self.assertEqual(first["groups"], ["Phòng A"])
        self.assertEqual(first["password"], "provided")
        self.assertNotIn("Zx9!kLmn2Qpw", str(report))
        self.assertIn("row 2", repeated["errors"]["username"][0])
        self.assertEqual(repeated["password"], "generated")
        self.assertIn("username", taken["errors"])
        self.assertIn("email", taken["errors"])
        self.assertEqual(nogroup["groups"], ["Phòng A", "Không có"])
        self.assertIn("groups", nogroup["errors"])
        self.assertEqual(User.objects.count(), before)

    def test_create_skips_rows_repeated_in_the_file(self):
        report = create_users_in_bulk(
            [{"username": "dup"}, {"username": "DUP"}],
            request_user=self.superuser,
        )
        self.assertEqual(report["created"], 1)
        self.assertEqual(report["results"][1]["status"], "error")


class TestBulkUserTemplateApi(DirectoriesMixin, APITestCase):
    def setUp(self):
        super().setUp()
        self.admin = User.objects.create_superuser(username="admin")
        self.client.force_authenticate(self.admin)
        Group.objects.create(name="Phòng B")
        Group.objects.create(name="Phòng A")

    def test_template(self):
        from openpyxl import load_workbook

        resp = self.client.get("/api/users/bulk_template/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertIn("template_nguoi_dung.xlsx", resp["Content-Disposition"])
        workbook = load_workbook(io.BytesIO(resp.content))
        self.assertEqual(
            workbook.sheetnames,
            ["Người dùng", "Hướng dẫn", "Danh mục"],
        )
        data = workbook["Người dùng"]
        headers = [c.value for c in data[1]]
        self.assertEqual(headers[0], "Tên tài khoản *")
        self.assertIn("Quản trị tối cao", headers)
        # two real groups show how several values are typed
        self.assertEqual(data.cell(row=2, column=5).value, "Phòng A, Phòng B")
        lists = workbook["Danh mục"]
        self.assertEqual(
            [lists.cell(row=r, column=1).value for r in (1, 2, 3)],
            ["Nhóm", "Phòng A", "Phòng B"],
        )
        validations = data.data_validations.dataValidation
        self.assertEqual(len(validations), 3)
        guide = workbook["Hướng dẫn"]
        self.assertEqual(guide.cell(row=2, column=1).value, "Tên tài khoản")

    def test_check_endpoint(self):
        data = _csv_bytes(["Tên tài khoản,Email", "moi,moi@vien69.vn", ",x@y"])
        resp = self.client.post(
            "/api/users/bulk_check/",
            {"file": SimpleUploadedFile("u.csv", data, content_type="text/csv")},
            format="multipart",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["valid"], 1)
        self.assertEqual(resp.data["invalid"], 1)
        self.assertFalse(User.objects.filter(username="moi").exists())

    def test_check_errors(self):
        resp = self.client.post("/api/users/bulk_check/", {}, format="multipart")
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        resp = self.client.post(
            "/api/users/bulk_check/",
            {
                "file": SimpleUploadedFile(
                    "u.csv",
                    b"username\n",
                    content_type="text/csv",
                ),
            },
            format="multipart",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_requires_add_permission(self):
        viewer = User.objects.create_user(username="viewer")
        viewer.user_permissions.add(Permission.objects.get(codename="view_user"))
        self.client.force_authenticate(viewer)
        self.assertEqual(
            self.client.get("/api/users/bulk_template/").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        resp = self.client.post(
            "/api/users/bulk_check/",
            {
                "file": SimpleUploadedFile(
                    "u.csv",
                    b"username\nx",
                    content_type="text/csv",
                ),
            },
            format="multipart",
        )
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)


class TestBulkUserMultiValues(TestCase):
    def setUp(self):
        self.superuser = User.objects.create_superuser(username="admin")
        self.a = Group.objects.create(name="Phòng A")
        self.b = Group.objects.create(name="Phòng B")
        self.comma = Group.objects.create(name="Phòng C, D")

    def _groups(self, raw: str) -> dict:
        report = check_users_in_bulk(
            [{"username": "x", "groups": raw}],
            request_user=self.superuser,
        )
        return report["rows"][0]

    def test_groups_are_comma_separated(self):
        row = self._groups("Phòng A, phòng b, Phòng A")
        self.assertEqual(row["status"], "ok")
        self.assertEqual(row["groups"], ["Phòng A", "Phòng B"])

    def test_semicolon_is_not_a_separator(self):
        row = self._groups("Phòng A; Phòng B")
        self.assertEqual(row["status"], "error")
        self.assertIn("Phòng A; Phòng B", row["errors"]["groups"][0])

    def test_group_name_with_a_comma_matches_as_a_whole(self):
        row = self._groups("Phòng C, D")
        self.assertEqual(row["status"], "ok")
        self.assertEqual(row["groups"], ["Phòng C, D"])

    def test_template_marks_single_and_multiple_columns(self):
        from openpyxl import load_workbook
        from openpyxl.utils import get_column_letter

        from paperless.bulk_users import COLUMNS
        from paperless.bulk_users import build_user_template

        workbook = load_workbook(io.BytesIO(build_user_template()))
        data = workbook["Người dùng"]
        prompts = {
            str(v.sqref).split(":")[0].rstrip("0123456789"): v
            for v in data.data_validations.dataValidation
        }

        def letter(key):
            return get_column_letter(
                next(i for i, c in enumerate(COLUMNS, start=1) if c.key == key),
            )

        groups = prompts[letter("groups")]
        self.assertEqual(groups.promptTitle, "Nhiều giá trị")
        self.assertIn("dấu phẩy (,)", groups.prompt)
        self.assertFalse(groups.showErrorMessage)
        for key in ("is_staff", "is_superuser"):
            self.assertEqual(prompts[letter(key)].promptTitle, "Một giá trị")
            self.assertTrue(prompts[letter(key)].showErrorMessage)

        guide = workbook["Hướng dẫn"]
        self.assertEqual(guide.cell(row=1, column=3).value, "Số giá trị")
        values = {
            row[0]: row[2] for row in guide.iter_rows(min_row=2, values_only=True)
        }
        self.assertEqual(values["Nhóm"], "Nhiều (cách nhau bởi dấu ,)")
        self.assertEqual(values["Quản trị viên"], "Một")
        self.assertIsNone(values["Email"])

    def test_template_without_groups_still_explains_the_format(self):
        from openpyxl import load_workbook

        from paperless.bulk_users import build_user_template

        Group.objects.all().delete()
        workbook = load_workbook(io.BytesIO(build_user_template()))
        data = workbook["Người dùng"]
        titles = [v.promptTitle for v in data.data_validations.dataValidation]
        self.assertIn("Nhiều giá trị", titles)
        self.assertIsNone(data.cell(row=2, column=5).value)
