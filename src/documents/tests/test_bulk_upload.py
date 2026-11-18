from __future__ import annotations

import datetime
import io

from django.contrib.auth.models import Permission
from django.contrib.auth.models import User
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
from documents.models import DocumentType
from documents.models import Tag
from documents.tests.utils import DirectoriesMixin

TEMPLATE_URL = "/api/bulk_upload/template/"
PARSE_URL = "/api/bulk_upload/parse/"
HEADERS = [c.header for c in COLUMNS]


def _sheet(rows: list[list], headers: list[str] = HEADERS) -> io.BytesIO:
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = DATA_SHEET
    sheet.append(headers)
    for row in rows:
        sheet.append(row)
    buffer = io.BytesIO()
    workbook.save(buffer)
    buffer.seek(0)
    buffer.name = "filled.xlsx"
    return buffer


class TestBulkUpload(DirectoriesMixin, APITestCase):
    def setUp(self) -> None:
        super().setUp()
        self.user = User.objects.create_user(username="uploader")
        self.user.user_permissions.add(
            *Permission.objects.filter(
                codename__in=[
                    "add_document",
                    "view_correspondent",
                    "view_documenttype",
                    "view_tag",
                ],
            ),
        )
        self.client.force_authenticate(self.user)
        self.correspondent = Correspondent.objects.create(name="Công ty ABC")
        self.doc_type = DocumentType.objects.create(name="Hợp đồng")
        self.tag1 = Tag.objects.create(name="Quan trọng")
        self.tag2 = Tag.objects.create(name="2024")
        other = User.objects.create_user(username="other")
        self.private_tag = Tag.objects.create(name="Bí mật", owner=other)

    def _parse(self, rows: list[list], headers: list[str] = HEADERS):
        return self.client.post(
            PARSE_URL,
            {"file": _sheet(rows, headers)},
            format="multipart",
        )

    def test_template_has_all_sheets_and_headers(self) -> None:
        response = self.client.get(TEMPLATE_URL)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("template.xlsx", response["Content-Disposition"])

        workbook = load_workbook(io.BytesIO(response.content))
        self.assertEqual(workbook.sheetnames, [DATA_SHEET, GUIDE_SHEET, LISTS_SHEET])
        header_row = [c.value for c in workbook[DATA_SHEET][1]]
        self.assertEqual(header_row[0], "Đường dẫn *")
        self.assertEqual(header_row[1:], HEADERS[1:])
        guide_fields = [
            row[0] for row in workbook[GUIDE_SHEET].iter_rows(values_only=True)
        ]
        for header in HEADERS:
            self.assertIn(header, guide_fields)
        lists = list(workbook[LISTS_SHEET].iter_rows(values_only=True))
        tag_names = {row[2] for row in lists[1:]}
        self.assertIn("Quan trọng", tag_names)
        # objects the user cannot see are not listed
        self.assertNotIn("Bí mật", tag_names)

    def test_template_example_row_parses(self) -> None:
        template = self.client.get(TEMPLATE_URL).content
        buffer = io.BytesIO(template)
        buffer.name = "template.xlsx"
        response = self.client.post(PARSE_URL, {"file": buffer}, format="multipart")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        row = response.data["rows"][0]
        self.assertEqual(row["path"], "hop-dong/vb001.pdf")
        self.assertEqual(row["errors"], [])

    def test_parse_valid_rows(self) -> None:
        response = self._parse(
            [
                [
                    "hop-dong/vb001.pdf",
                    "Hợp đồng 01",
                    "công ty abc",
                    "HỢP ĐỒNG",
                    "Quan trọng, 2024",
                    "25/03/2024",
                    "17",
                ],
                ["vb002.pdf", None, None, None, None, datetime.datetime(2024, 1, 2)],
            ],
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        first, second = response.data["rows"]
        self.assertEqual(first["row"], 2)
        self.assertEqual(first["errors"], [])
        self.assertEqual(first["title"], "Hợp đồng 01")
        self.assertEqual(first["correspondent"], self.correspondent.pk)
        self.assertEqual(first["document_type"], self.doc_type.pk)
        self.assertEqual(first["tags"], [self.tag1.pk, self.tag2.pk])
        self.assertEqual(first["created"], "2024-03-25")
        self.assertEqual(first["archive_serial_number"], 17)
        self.assertEqual(second["errors"], [])
        self.assertIsNone(second["title"])
        self.assertEqual(second["created"], "2024-01-02")

    def test_parse_reports_row_errors(self) -> None:
        Document.objects.create(
            title="x",
            checksum="x",
            mime_type="application/pdf",
            archive_serial_number=5,
        )
        response = self._parse(
            [
                [None, "no path"],
                ["a.pdf", None, "Không tồn tại"],
                ["b.pdf", None, None, "Loại lạ"],
                ["c.pdf", None, None, None, "Quan trọng, Bí mật"],
                ["d.pdf", None, None, None, None, "31/02/2024"],
                ["e.pdf", None, None, None, None, None, "abc"],
                ["f.pdf", None, None, None, None, None, "5"],
                ["g.pdf", None, None, None, None, None, "9"],
                ["h.pdf", None, None, None, None, None, "9"],
            ],
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        errors = [row["errors"] for row in response.data["rows"]]
        self.assertEqual(len(errors[0]), 1)  # missing path
        self.assertIn("Không tồn tại", errors[1][0])
        self.assertIn("Loại lạ", errors[2][0])
        # a tag the user can't view counts as unknown
        self.assertEqual(len(errors[3]), 1)
        self.assertIn("Bí mật", errors[3][0])
        self.assertEqual(len(errors[4]), 1)  # bad date
        self.assertEqual(len(errors[5]), 1)  # bad ASN
        self.assertEqual(len(errors[6]), 1)  # ASN already used
        self.assertEqual(errors[7], [])
        self.assertEqual(len(errors[8]), 1)  # ASN repeated in the sheet

    def test_parse_rejects_bad_files(self) -> None:
        response = self.client.post(PARSE_URL, {}, format="multipart")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        not_excel = io.BytesIO(b"not an excel file")
        not_excel.name = "x.xlsx"
        response = self.client.post(PARSE_URL, {"file": not_excel}, format="multipart")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        response = self._parse([["a.pdf"]], headers=["Something else"])
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        response = self._parse([])
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_requires_add_document_permission(self) -> None:
        viewer = User.objects.create_user(username="viewer")
        self.client.force_authenticate(viewer)
        self.assertEqual(
            self.client.get(TEMPLATE_URL).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self._parse([["a.pdf"]]).status_code,
            status.HTTP_403_FORBIDDEN,
        )
