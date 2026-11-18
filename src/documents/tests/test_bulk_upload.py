from __future__ import annotations

import datetime
import io

from django.contrib.auth.models import Group
from django.contrib.auth.models import Permission
from django.contrib.auth.models import User
from openpyxl import Workbook
from openpyxl import load_workbook
from rest_framework import status
from rest_framework.test import APITestCase

from documents.bulk_upload import COLUMNS
from documents.bulk_upload import DATA_SHEET
from documents.bulk_upload import GROUP_COLORS
from documents.bulk_upload import GUIDE_SHEET
from documents.bulk_upload import LISTS_SHEET
from documents.models import Correspondent
from documents.models import CustomField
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
        self.assertEqual(row["path"], "vb001.pdf")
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

    def _col(self, header: str) -> int:
        return HEADERS.index(header)

    def _row(self, **cells) -> list:
        row = [None] * len(HEADERS)
        for header, value in cells.items():
            row[self._col(header)] = value
        return row

    def test_template_example_uses_real_values_only(self) -> None:
        workbook = load_workbook(io.BytesIO(self.client.get(TEMPLATE_URL).content))
        example = [c.value for c in workbook[DATA_SHEET][2]]
        self.assertEqual(example[0], "vb001.pdf")
        # first value of the real (sorted) lists, never an invented name
        self.assertEqual(example[self._col("Đối tác")], "Công ty ABC")
        self.assertEqual(example[self._col("Loại tài liệu")], "Hợp đồng")
        # two real tags show how several values are typed
        self.assertEqual(example[self._col("Nhãn")], "2024, Quan trọng")
        for header in ("Ghi chú", "Tài liệu cha", "Loại trích dẫn", "Tác giả"):
            self.assertIsNone(example[self._col(header)])

    def test_template_example_is_empty_without_lists(self) -> None:
        Correspondent.objects.all().delete()
        DocumentType.objects.all().delete()
        Tag.objects.all().delete()
        workbook = load_workbook(io.BytesIO(self.client.get(TEMPLATE_URL).content))
        example = [c.value for c in workbook[DATA_SHEET][2]]
        self.assertIsNone(example[self._col("Đối tác")])
        self.assertIsNone(example[self._col("Loại tài liệu")])
        self.assertIsNone(example[self._col("Nhãn")])

    def test_template_is_dynamic(self) -> None:
        self.user.user_permissions.add(
            *Permission.objects.filter(
                codename__in=["view_customfield", "view_document"],
            ),
        )
        CustomField.objects.create(
            name="Số hiệu",
            data_type=CustomField.FieldDataType.STRING,
        )
        CustomField.objects.create(
            name="Mức độ",
            data_type=CustomField.FieldDataType.SELECT,
            extra_data={
                "select_options": [
                    {"id": "a1", "label": "Thường"},
                    {"id": "b2", "label": "Mật"},
                ],
            },
        )
        CustomField.objects.create(
            name="Đã ký",
            data_type=CustomField.FieldDataType.BOOL,
        )
        parent = Document.objects.create(
            title="Văn bản gốc",
            checksum="p",
            mime_type="application/pdf",
        )
        new_tag = Tag.objects.create(name="Mới thêm")
        self.user = User.objects.get(pk=self.user.pk)
        self.client.force_authenticate(self.user)

        workbook = load_workbook(io.BytesIO(self.client.get(TEMPLATE_URL).content))
        headers = [c.value for c in workbook[DATA_SHEET][1]]
        for name in ("Số hiệu", "Mức độ", "Đã ký"):
            self.assertIn(name, headers)
        for header in ("Ghi chú", "Tài liệu cha", "Loại trích dẫn", "Nhà xuất bản"):
            self.assertIn(header, headers)

        lists = workbook[LISTS_SHEET]
        list_headers = [c.value for c in lists[1]]
        columns = {
            header: [
                row[index]
                for row in lists.iter_rows(min_row=2, values_only=True)
                if row[index] is not None
            ]
            for index, header in enumerate(list_headers)
            if header
        }
        self.assertIn(new_tag.name, columns["Nhãn"])
        self.assertIn(
            f"{parent.pk} - Văn bản gốc",
            columns["Tài liệu cha (ID - Tiêu đề)"],
        )
        self.assertEqual(columns["Mức độ"], ["Thường", "Mật"])
        self.assertIn("Số hiệu", columns["Trường tùy chỉnh"])

        validations = {
            str(v.sqref): (v.formula1, v.showErrorMessage)
            for v in workbook[DATA_SHEET].data_validations.dataValidation
        }

        def column_letter(header: str) -> str:
            from openpyxl.utils import get_column_letter

            return get_column_letter(headers.index(header) + 1)

        corr = validations[
            f"{column_letter('Đối tác')}2:{column_letter('Đối tác')}1000"
        ]
        self.assertIn(LISTS_SHEET, corr[0])
        self.assertTrue(corr[1])
        tag_validation = validations[
            f"{column_letter('Nhãn')}2:{column_letter('Nhãn')}1000"
        ]
        self.assertFalse(tag_validation[1])
        self.assertIn(
            f"{column_letter('Mức độ')}2:{column_letter('Mức độ')}1000",
            validations,
        )
        self.assertIn(
            f"{column_letter('Đã ký')}2:{column_letter('Đã ký')}1000",
            validations,
        )

    def test_custom_fields_hidden_without_permission(self) -> None:
        CustomField.objects.create(
            name="Số hiệu",
            data_type=CustomField.FieldDataType.STRING,
        )
        workbook = load_workbook(io.BytesIO(self.client.get(TEMPLATE_URL).content))
        self.assertNotIn("Số hiệu", [c.value for c in workbook[DATA_SHEET][1]])

    def test_parse_note_and_parent(self) -> None:
        other = User.objects.create_user(username="someone")
        parent = Document.objects.create(
            title="Văn bản gốc",
            checksum="p",
            mime_type="application/pdf",
        )
        hidden = Document.objects.create(
            title="Ẩn",
            checksum="h",
            mime_type="application/pdf",
            owner=other,
        )
        response = self._parse(
            [
                self._row(
                    **{
                        "Đường dẫn": "a.pdf",
                        "Ghi chú": "Ghi chú 1",
                        "Tài liệu cha": parent.pk,
                    },
                ),
                self._row(
                    **{
                        "Đường dẫn": "b.pdf",
                        "Tài liệu cha": f"{parent.pk} - Văn bản gốc",
                    },
                ),
                self._row(**{"Đường dẫn": "c.pdf", "Tài liệu cha": "văn bản gốc"}),
                self._row(**{"Đường dẫn": "d.pdf", "Tài liệu cha": hidden.pk}),
                self._row(**{"Đường dẫn": "e.pdf", "Tài liệu cha": "Không có"}),
            ],
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        rows = response.data["rows"]
        self.assertEqual(rows[0]["note"], "Ghi chú 1")
        for row in rows[:3]:
            self.assertEqual(row["errors"], [])
            self.assertEqual(row["parent"], parent.pk)
            self.assertEqual(row["parent_title"], "Văn bản gốc")
        self.assertEqual(len(rows[3]["errors"]), 1)
        self.assertEqual(len(rows[4]["errors"]), 1)

    def test_parse_citation(self) -> None:
        response = self._parse(
            [
                self._row(
                    **{
                        "Đường dẫn": "sach.pdf",
                        "Loại trích dẫn": "Sách",
                        "Tác giả": "Nguyễn, Văn A; Trần, Thị B",
                        "Năm xuất bản": 2024,
                        "Nhà xuất bản": "NXB Giáo dục",
                        "Lần xuất bản": 2,
                    },
                ),
                self._row(
                    **{
                        "Đường dẫn": "bai.pdf",
                        "Tiêu đề": "Bài báo khoa học",
                        "Loại trích dẫn": "Bài báo",
                        "Tên tạp chí": "Tạp chí KH",
                        "Tập": 3,
                        "Trang": "12-25",
                        "DOI": "10.1000/xyz123",
                    },
                ),
                self._row(**{"Đường dẫn": "x.pdf", "Tác giả": "Nguyễn, A"}),
                self._row(
                    **{
                        "Đường dẫn": "y.pdf",
                        "Loại trích dẫn": "Sách",
                        "Tên tạp chí": "Sai chỗ",
                    },
                ),
                self._row(
                    **{
                        "Đường dẫn": "z.pdf",
                        "Loại trích dẫn": "Sách",
                        "Năm xuất bản": "năm ngoái",
                    },
                ),
            ],
        )
        rows = response.data["rows"]
        self.assertEqual(rows[0]["errors"], [])
        self.assertEqual(
            rows[0]["citation"],
            {
                "type": "book",
                "title": "sach",
                "author": [
                    {"family": "Nguyễn", "given": "Văn A"},
                    {"family": "Trần", "given": "Thị B"},
                ],
                "issued": {"date-parts": [[2024]]},
                "publisher": "NXB Giáo dục",
                "edition": "2",
            },
        )
        self.assertEqual(rows[1]["errors"], [])
        self.assertEqual(rows[1]["citation"]["type"], "article-journal")
        self.assertEqual(rows[1]["citation"]["title"], "Bài báo khoa học")
        self.assertEqual(rows[1]["citation"]["volume"], "3")
        self.assertEqual(rows[1]["citation"]["DOI"], "10.1000/xyz123")
        for row in rows[2:]:
            self.assertEqual(len(row["errors"]), 1, row)
            self.assertIsNone(row["citation"])

    def test_parse_custom_fields(self) -> None:
        self.user.user_permissions.add(
            *Permission.objects.filter(
                codename__in=["view_customfield", "view_document"],
            ),
        )
        self.user = User.objects.get(pk=self.user.pk)
        self.client.force_authenticate(self.user)
        linked = Document.objects.create(
            title="Liên kết",
            checksum="l",
            mime_type="application/pdf",
        )
        types = CustomField.FieldDataType
        fields = {
            "Văn bản": CustomField.objects.create(
                name="Văn bản",
                data_type=types.STRING,
            ),
            "Ngày ký": CustomField.objects.create(name="Ngày ký", data_type=types.DATE),
            "Đã ký": CustomField.objects.create(name="Đã ký", data_type=types.BOOL),
            "Số trang": CustomField.objects.create(
                name="Số trang",
                data_type=types.INT,
            ),
            "Tỉ lệ": CustomField.objects.create(name="Tỉ lệ", data_type=types.FLOAT),
            "Giá trị": CustomField.objects.create(
                name="Giá trị",
                data_type=types.MONETARY,
            ),
            "Website": CustomField.objects.create(name="Website", data_type=types.URL),
            "Mức độ": CustomField.objects.create(
                name="Mức độ",
                data_type=types.SELECT,
                extra_data={"select_options": [{"id": "s1", "label": "Mật"}]},
            ),
            "Liên quan": CustomField.objects.create(
                name="Liên quan",
                data_type=types.DOCUMENTLINK,
            ),
        }
        headers = [*HEADERS, *fields.keys()]
        good = (
            ["a.pdf"]
            + [None] * (len(HEADERS) - 1)
            + [
                "abc",
                "25/03/2024",
                "Có",
                12,
                "1,5",
                "VND1500000",
                "https://example.com",
                "mật",
                f"{linked.pk}",
            ]
        )
        bad = (
            ["b.pdf"]
            + [None] * (len(HEADERS) - 1)
            + [
                "x" * 200,
                "hôm qua",
                "có lẽ",
                "mười",
                "nhiều",
                "rất nhiều",
                "không phải url",
                "Không có",
                "999999",
            ]
        )
        response = self._parse([good, bad], headers=headers)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ok, wrong = response.data["rows"]
        self.assertEqual(ok["errors"], [])
        values = {
            name: ok["custom_fields"][str(field.pk)] for name, field in fields.items()
        }
        self.assertEqual(
            values,
            {
                "Văn bản": "abc",
                "Ngày ký": "2024-03-25",
                "Đã ký": True,
                "Số trang": 12,
                "Tỉ lệ": 1.5,
                "Giá trị": "VND1500000.00",
                "Website": "https://example.com",
                "Mức độ": "s1",
                "Liên quan": [linked.pk],
            },
        )
        self.assertEqual(set(ok["custom_field_names"]), set(fields))
        self.assertEqual(len(wrong["errors"]), len(fields))
        self.assertEqual(wrong["custom_fields"], {})

    def _lists(self, workbook) -> dict[str, list]:
        sheet = workbook[LISTS_SHEET]
        headers = [c.value for c in sheet[1]]
        return {
            header: [
                row[index]
                for row in sheet.iter_rows(min_row=2, values_only=True)
                if row[index] is not None
            ]
            for index, header in enumerate(headers)
            if header
        }

    def test_template_permission_columns_and_colors(self) -> None:
        nhom1 = Group.objects.create(name="nhom1")
        Group.objects.create(name="nhom2")
        self.user.groups.add(nhom1)
        User.objects.create_user(username="user2")
        workbook = load_workbook(io.BytesIO(self.client.get(TEMPLATE_URL).content))

        data = workbook[DATA_SHEET]
        headers = [c.value for c in data[1]]
        for header in ("Người xem", "Nhóm xem", "Người sửa", "Nhóm sửa"):
            self.assertIn(header, headers)
        color = lambda cell: cell.fill.fgColor.rgb[-6:]  # noqa: E731
        header_colors = {c.value.replace(" *", ""): color(c) for c in data[1]}
        self.assertEqual(header_colors["Nhóm xem"], GROUP_COLORS["permission"])
        self.assertEqual(header_colors["Tác giả"], GROUP_COLORS["citation"])
        self.assertEqual(header_colors["Đường dẫn"], GROUP_COLORS[""])

        # every guide row has the same color as its column header
        guide = workbook[GUIDE_SHEET]
        for row in guide.iter_rows(min_row=2):
            name = row[0].value
            if name in header_colors:
                self.assertEqual(color(row[0]), header_colors[name], name)
                self.assertEqual(color(row[2]), header_colors[name], name)

        lists_sheet = workbook[LISTS_SHEET]
        list_colors = {c.value: color(c) for c in lists_sheet[1] if c.value}
        self.assertEqual(list_colors["Người dùng"], GROUP_COLORS["permission"])
        self.assertEqual(list_colors["Nhóm"], GROUP_COLORS["permission"])
        self.assertEqual(list_colors["Loại trích dẫn"], GROUP_COLORS["citation"])
        self.assertEqual(list_colors["Đối tác"], GROUP_COLORS[""])

        # without view_user / view_group only yourself and your own groups
        lists = self._lists(workbook)
        self.assertEqual(lists["Người dùng"], ["uploader"])
        self.assertEqual(lists["Nhóm"], ["nhom1"])

        validated = {str(v.sqref) for v in data.data_validations.dataValidation}
        from openpyxl.utils import get_column_letter

        letter = get_column_letter(headers.index("Nhóm xem") + 1)
        self.assertIn(f"{letter}2:{letter}1000", validated)

    def test_template_lists_all_users_and_groups_with_permission(self) -> None:
        self.user.user_permissions.add(
            *Permission.objects.filter(codename__in=["view_user", "view_group"]),
        )
        Group.objects.create(name="nhom2")
        User.objects.create_user(username="user2")
        self.client.force_authenticate(User.objects.get(pk=self.user.pk))
        lists = self._lists(
            load_workbook(io.BytesIO(self.client.get(TEMPLATE_URL).content)),
        )
        self.assertIn("user2", lists["Người dùng"])
        self.assertIn("other", lists["Người dùng"])
        self.assertNotIn("AnonymousUser", lists["Người dùng"])
        self.assertIn("nhom2", lists["Nhóm"])

    def test_parse_permissions(self) -> None:
        nhom1 = Group.objects.create(name="nhom1")
        nhom2 = Group.objects.create(name="nhom2")
        self.user.groups.add(nhom1)
        response = self._parse(
            [
                self._row(
                    **{
                        "Đường dẫn": "a.pdf",
                        "Nhóm xem": "NHOM1",
                        "Người sửa": "uploader",
                    },
                ),
                self._row(**{"Đường dẫn": "b.pdf"}),
                self._row(**{"Đường dẫn": "c.pdf", "Nhóm xem": nhom2.name}),
                self._row(**{"Đường dẫn": "d.pdf", "Người xem": "khong-co"}),
            ],
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ok, empty, forbidden, unknown = response.data["rows"]
        self.assertEqual(ok["errors"], [])
        self.assertEqual(ok["view_groups"], [nhom1.pk])
        self.assertEqual(ok["change_users"], [self.user.pk])
        self.assertIsNone(ok["view_users"])
        self.assertIsNone(ok["change_groups"])
        self.assertEqual(
            ok["permission_names"],
            ["Nhóm xem: nhom1", "Người sửa: uploader"],
        )
        # nothing filled in: owner only
        for key in ("view_users", "view_groups", "change_users", "change_groups"):
            self.assertIsNone(empty[key])
        self.assertEqual(empty["permission_names"], [])
        # a group the uploader may not grant
        self.assertEqual(len(forbidden["errors"]), 1)
        self.assertIsNone(forbidden["view_groups"])
        self.assertEqual(len(unknown["errors"]), 1)

    def test_multi_value_cells_use_commas_only(self) -> None:
        nhom1 = Group.objects.create(name="nhom1")
        nhom2 = Group.objects.create(name="nhom2")
        self.user.groups.add(nhom1, nhom2)
        comma_tag = Tag.objects.create(name="Hợp đồng, phụ lục")
        response = self._parse(
            [
                self._row(
                    **{
                        "Đường dẫn": "a.pdf",
                        "Nhãn": "Quan trọng, 2024, quan trọng",
                        "Nhóm xem": "nhom1, nhom2",
                    },
                ),
                self._row(
                    **{
                        "Đường dẫn": "b.pdf",
                        "Nhãn": "Quan trọng; 2024",
                        "Nhóm sửa": "nhom1; nhom2",
                    },
                ),
                # a name containing a comma matches as a whole cell
                self._row(**{"Đường dẫn": "c.pdf", "Nhãn": "Hợp đồng, phụ lục"}),
            ],
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ok, semicolons, whole = response.data["rows"]
        self.assertEqual(ok["errors"], [])
        self.assertEqual(ok["tags"], [self.tag1.pk, self.tag2.pk])
        self.assertEqual(ok["view_groups"], [nhom1.pk, nhom2.pk])
        # ";" is not a separator: the whole text is an unknown name
        self.assertEqual(len(semicolons["errors"]), 2)
        self.assertIn("Quan trọng; 2024", semicolons["errors"][0])
        self.assertIn("nhom1; nhom2", semicolons["errors"][1])
        self.assertEqual(whole["errors"], [])
        self.assertEqual(whole["tags"], [comma_tag.pk])

    def test_document_links_use_commas_only(self) -> None:
        self.user.user_permissions.add(
            *Permission.objects.filter(
                codename__in=["view_customfield", "view_document"],
            ),
        )
        CustomField.objects.create(
            name="Liên quan",
            data_type=CustomField.FieldDataType.DOCUMENTLINK,
        )
        first = Document.objects.create(
            title="1",
            checksum="1",
            mime_type="application/pdf",
            owner=self.user,
        )
        second = Document.objects.create(
            title="2",
            checksum="2",
            mime_type="application/pdf",
            owner=self.user,
        )
        headers = [*HEADERS, "Liên quan"]
        blank = [None] * (len(HEADERS) - 1)
        response = self._parse(
            [
                ["a.pdf", *blank, f"{first.pk}, {second.pk}"],
                ["b.pdf", *blank, f"{first.pk}; {second.pk}"],
            ],
            headers,
        )
        ok, bad = response.data["rows"]
        self.assertEqual(ok["errors"], [])
        self.assertEqual(len(bad["errors"]), 1)

    def test_template_marks_single_and_multiple_columns(self) -> None:
        from openpyxl.utils import get_column_letter

        self.user.user_permissions.add(
            Permission.objects.get(codename="view_customfield"),
        )
        types = CustomField.FieldDataType
        CustomField.objects.create(name="Liên quan", data_type=types.DOCUMENTLINK)
        CustomField.objects.create(name="Đã ký", data_type=types.BOOL)
        workbook = load_workbook(io.BytesIO(self.client.get(TEMPLATE_URL).content))
        data = workbook[DATA_SHEET]
        headers = [c.value for c in data[1]]

        prompts = {}
        for validation in data.data_validations.dataValidation:
            letter = str(validation.sqref).split(":")[0].rstrip("0123456789")
            prompts[letter] = (validation.promptTitle, validation.prompt)

        def prompt(header: str):
            return prompts[get_column_letter(headers.index(header) + 1)]

        for header in ("Đối tác", "Loại tài liệu", "Đã ký"):
            self.assertEqual(prompt(header)[0], "Một giá trị", header)
        for header in ("Nhãn", "Người xem", "Nhóm xem", "Người sửa", "Nhóm sửa"):
            title, text = prompt(header)
            self.assertEqual(title, "Nhiều giá trị", header)
            self.assertIn("dấu phẩy (,)", text)
        # with a list, the prompt says the list picks one value at a time
        self.assertIn("một giá trị mỗi lần", prompt("Nhãn")[1])
        self.assertEqual(prompt("Liên quan")[0], "Nhiều giá trị")
        self.assertIn("dấu chấm phẩy (;)", prompt("Tác giả")[1])
        for validation in data.data_validations.dataValidation:
            self.assertLessEqual(len(validation.prompt or ""), 255)
            self.assertLessEqual(len(validation.promptTitle or ""), 32)

        guide = {
            row[0]: row[2]
            for row in workbook[GUIDE_SHEET].iter_rows(min_row=2, values_only=True)
            if row[0]
        }
        self.assertEqual(
            next(workbook[GUIDE_SHEET].iter_rows(values_only=True))[2],
            "Số giá trị",
        )
        self.assertEqual(guide["Đối tác"], "Một")
        self.assertEqual(guide["Nhãn"], "Nhiều (cách nhau bởi dấu ,)")
        self.assertEqual(guide["Tác giả"], "Nhiều (cách nhau bởi dấu ;)")
        self.assertEqual(guide["Liên quan"], "Nhiều (cách nhau bởi dấu ,)")
        self.assertEqual(guide["Đã ký"], "Một")
        self.assertIsNone(guide["Tiêu đề"])
