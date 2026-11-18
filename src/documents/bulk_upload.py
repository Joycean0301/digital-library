"""
Bulk upload from a folder + Excel sheet.

The user downloads ``template.xlsx`` (built by :func:`build_template`), fills
one row per document and then, in the web UI, picks the folder holding the
files together with the filled sheet. The browser can't read absolute paths,
so the "Đường dẫn" column is a path *relative to that folder* (or just a file
name). The backend only parses and validates the sheet
(:func:`parse_rows`): it resolves names to ids among the objects the user can
see. The frontend then matches each row to a file in the folder and uploads it
through the normal ``post_document`` API, so approval, permissions and the
consumer pipeline are exactly the same as for a single upload.
"""

from __future__ import annotations

import datetime
import io
import re
from dataclasses import dataclass
from typing import TYPE_CHECKING
from typing import Any

from django.db.models.functions import Lower
from django.utils.translation import gettext as _

from documents.models import Correspondent
from documents.models import Document
from documents.models import DocumentType
from documents.models import Tag
from documents.permissions import get_objects_for_user_owner_aware

if TYPE_CHECKING:
    from django.contrib.auth.models import User

DATA_SHEET = "Tài liệu"
GUIDE_SHEET = "Hướng dẫn"
LISTS_SHEET = "Danh mục"


@dataclass(frozen=True)
class Column:
    key: str
    header: str
    required: bool
    guide: str
    example: str


COLUMNS: tuple[Column, ...] = (
    Column(
        "path",
        "Đường dẫn",
        required=True,
        guide=(
            "Đường dẫn tới file, tính từ thư mục bạn sẽ chọn khi tải lên "
            "(không phải đường dẫn tuyệt đối trên máy). Ví dụ thư mục chọn là "
            "'Ho_so_2024' và file nằm ở 'Ho_so_2024/hop-dong/vb001.pdf' thì "
            "ghi 'hop-dong/vb001.pdf'. Có thể chỉ ghi tên file nếu trong thư "
            "mục không có file nào khác trùng tên. Dùng '/' hoặc '\\' đều được."
        ),
        example="hop-dong/vb001.pdf",
    ),
    Column(
        "title",
        "Tiêu đề",
        required=False,
        guide="Tiêu đề tài liệu. Để trống thì hệ thống lấy theo tên file.",
        example="Hợp đồng mua bán số 01/2024",
    ),
    Column(
        "correspondent",
        "Đối tác",
        required=False,
        guide=(
            "Tên đối tác đã có trong hệ thống (xem sheet 'Danh mục'), không "
            "phân biệt hoa thường. Để trống thì hệ thống tự gợi ý."
        ),
        example="Công ty ABC",
    ),
    Column(
        "document_type",
        "Loại tài liệu",
        required=False,
        guide=(
            "Tên loại tài liệu đã có trong hệ thống (xem sheet 'Danh mục'), "
            "không phân biệt hoa thường. Để trống thì hệ thống tự gợi ý."
        ),
        example="Hợp đồng",
    ),
    Column(
        "tags",
        "Nhãn",
        required=False,
        guide=(
            "Một hoặc nhiều nhãn đã có trong hệ thống (xem sheet 'Danh mục'), "
            "cách nhau bởi dấu phẩy. Ví dụ: 'Quan trọng, 2024'."
        ),
        example="Quan trọng, 2024",
    ),
    Column(
        "created",
        "Ngày tạo",
        required=False,
        guide=(
            "Ngày của tài liệu theo dạng dd/mm/yyyy (ví dụ 25/03/2024), hoặc "
            "ô kiểu ngày của Excel. Để trống thì hệ thống đọc từ nội dung."
        ),
        example="25/03/2024",
    ),
    Column(
        "archive_serial_number",
        "Số lưu trữ (ASN)",
        required=False,
        guide=(
            "Số lưu trữ là số nguyên dương, không trùng với tài liệu khác. "
            "Để trống nếu không dùng."
        ),
        example="",
    ),
)

_HEADER_TO_KEY = {c.header.strip().lower(): c.key for c in COLUMNS}

_DATE_FORMATS = ("%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%Y-%m-%d")


class BulkUploadFileError(ValueError):
    """The uploaded sheet can't be read at all."""


def _visible(user: User, model: Any):
    perm = f"view_{model._meta.model_name}"
    return get_objects_for_user_owner_aware(user, perm, model)


def build_template(user: User) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment
    from openpyxl.styles import Font
    from openpyxl.styles import PatternFill

    bold = Font(bold=True)
    header_fill = PatternFill("solid", fgColor="DDEBF7")
    wrap = Alignment(wrap_text=True, vertical="top")

    workbook = Workbook()

    data = workbook.active
    data.title = DATA_SHEET
    data.append([c.header + (" *" if c.required else "") for c in COLUMNS])
    data.append([c.example for c in COLUMNS])
    for index, column in enumerate(COLUMNS, start=1):
        cell = data.cell(row=1, column=index)
        cell.font = bold
        cell.fill = header_fill
        letter = cell.column_letter
        data.column_dimensions[letter].width = 34 if column.key == "path" else 24
    data.freeze_panes = "A2"

    guide = workbook.create_sheet(GUIDE_SHEET)
    guide.append(["Trường", "Bắt buộc", "Cách điền", "Ví dụ"])
    for cell in guide[1]:
        cell.font = bold
        cell.fill = header_fill
    for column in COLUMNS:
        guide.append(
            [
                column.header,
                "Có" if column.required else "Không",
                column.guide,
                column.example,
            ],
        )
    guide.append([])
    guide.append(
        [
            "Lưu ý",
            "",
            (
                "Mỗi dòng trong sheet 'Tài liệu' là một tài liệu; xóa dòng ví "
                "dụ trước khi tải lên. Không đổi tên cột hay tên sheet. Các "
                "cột có dấu * là bắt buộc. Khi tải lên, chọn đúng thư mục "
                "chứa các file rồi chọn file Excel này; hệ thống sẽ kiểm tra "
                "từng dòng và chỉ tải lên các dòng hợp lệ."
            ),
            "",
        ],
    )
    guide.column_dimensions["A"].width = 20
    guide.column_dimensions["B"].width = 10
    guide.column_dimensions["C"].width = 90
    guide.column_dimensions["D"].width = 28
    for row in guide.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = wrap

    lists = workbook.create_sheet(LISTS_SHEET)
    lists.append(["Đối tác", "Loại tài liệu", "Nhãn"])
    for cell in lists[1]:
        cell.font = bold
        cell.fill = header_fill
    columns = [
        list(
            _visible(user, model)
            .order_by(Lower("name"))
            .values_list("name", flat=True),
        )
        for model in (Correspondent, DocumentType, Tag)
    ]
    for values in zip(*(c + [""] * (max(map(len, columns)) - len(c)) for c in columns)):
        lists.append(list(values))
    for letter in ("A", "B", "C"):
        lists.column_dimensions[letter].width = 32

    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def _read_sheet(data: bytes) -> list[tuple[int, dict[str, Any]]]:
    from openpyxl import load_workbook

    try:
        workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as exc:
        raise BulkUploadFileError(
            _("Could not read the Excel file: %(error)s") % {"error": exc},
        ) from exc

    sheet = workbook[DATA_SHEET] if DATA_SHEET in workbook.sheetnames else None
    if sheet is None:
        sheet = workbook.worksheets[0]
    rows = sheet.iter_rows(values_only=True)
    try:
        headers = next(rows)
    except StopIteration:
        return []

    keys = [
        _HEADER_TO_KEY.get(str(h).replace("*", "").strip().lower())
        if h is not None
        else None
        for h in headers
    ]
    if "path" not in keys:
        raise BulkUploadFileError(
            _("The sheet has no '%(column)s' column. Please use the template.")
            % {"column": COLUMNS[0].header},
        )

    result: list[tuple[int, dict[str, Any]]] = []
    for row_number, cells in enumerate(rows, start=2):
        values = {
            key: cell
            for key, cell in zip(keys, cells)
            if key is not None and cell is not None and str(cell).strip() != ""
        }
        if values:
            result.append((row_number, values))
    return result


def _parse_date(value: Any) -> datetime.date | None:
    if isinstance(value, datetime.datetime):
        return value.date()
    if isinstance(value, datetime.date):
        return value
    text = str(value).strip()
    for fmt in _DATE_FORMATS:
        try:
            return datetime.datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def _by_name(user: User, model: Any) -> dict[str, Any]:
    return {obj.name.strip().lower(): obj for obj in _visible(user, model)}


def parse_rows(data: bytes, user: User) -> list[dict[str, Any]]:
    """
    Validate every data row. Each result has the resolved ids (or ``None``)
    plus an ``errors`` list; rows with errors must not be uploaded.
    """
    raw_rows = _read_sheet(data)
    correspondents = _by_name(user, Correspondent)
    document_types = _by_name(user, DocumentType)
    tags = _by_name(user, Tag)

    seen_asns: set[int] = set()
    parsed: list[dict[str, Any]] = []
    for row_number, values in raw_rows:
        errors: list[str] = []
        row: dict[str, Any] = {
            "row": row_number,
            "path": str(values.get("path", "")).strip(),
            "title": str(values["title"]).strip() if "title" in values else None,
            "correspondent": None,
            "correspondent_name": None,
            "document_type": None,
            "document_type_name": None,
            "tags": [],
            "tag_names": [],
            "created": None,
            "archive_serial_number": None,
            "errors": errors,
        }

        if not row["path"]:
            errors.append(_("The path is required."))

        if "correspondent" in values:
            name = str(values["correspondent"]).strip()
            obj = correspondents.get(name.lower())
            if obj is None:
                errors.append(
                    _("Unknown correspondent: %(name)s") % {"name": name},
                )
            else:
                row["correspondent"] = obj.pk
                row["correspondent_name"] = obj.name

        if "document_type" in values:
            name = str(values["document_type"]).strip()
            obj = document_types.get(name.lower())
            if obj is None:
                errors.append(
                    _("Unknown document type: %(name)s") % {"name": name},
                )
            else:
                row["document_type"] = obj.pk
                row["document_type_name"] = obj.name

        if "tags" in values:
            for name in (n.strip() for n in str(values["tags"]).split(",")):
                if not name:
                    continue
                obj = tags.get(name.lower())
                if obj is None:
                    errors.append(_("Unknown tag: %(name)s") % {"name": name})
                elif obj.pk not in row["tags"]:
                    row["tags"].append(obj.pk)
                    row["tag_names"].append(obj.name)

        if "created" in values:
            date = _parse_date(values["created"])
            if date is None:
                errors.append(
                    _("Invalid date (expected dd/mm/yyyy): %(value)s")
                    % {"value": values["created"]},
                )
            else:
                row["created"] = date.isoformat()

        if "archive_serial_number" in values:
            raw = str(values["archive_serial_number"]).strip()
            asn = None
            if re.fullmatch(r"\d+(\.0+)?", raw):
                asn = int(float(raw))
            if asn is None or not (
                Document.ARCHIVE_SERIAL_NUMBER_MIN
                <= asn
                <= Document.ARCHIVE_SERIAL_NUMBER_MAX
            ):
                errors.append(
                    _("Invalid archive serial number: %(value)s") % {"value": raw},
                )
            elif (
                asn in seen_asns
                or Document.global_objects.filter(
                    archive_serial_number=asn,
                ).exists()
            ):
                errors.append(
                    _("Archive serial number %(asn)s is already in use.")
                    % {"asn": asn},
                )
            else:
                seen_asns.add(asn)
                row["archive_serial_number"] = asn

        parsed.append(row)
    return parsed
