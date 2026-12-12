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

The template is generated per request: one column per custom field the user
can see, and a "Danh mục" sheet listing every value that can be picked
(correspondents, document types, tags, parent documents, select options),
wired to the data sheet with Excel dropdowns.
"""

from __future__ import annotations

import datetime
import io
import re
from dataclasses import dataclass
from decimal import Decimal
from decimal import InvalidOperation
from typing import TYPE_CHECKING
from typing import Any

from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import URLValidator
from django.db.models.functions import Lower
from django.utils.translation import gettext as _

from documents.approvals import user_can_approve
from documents.citations import normalize_citation
from documents.correspondents import correspondents_enabled
from documents.models import Correspondent
from documents.models import CustomField
from documents.models import Document
from documents.models import DocumentType
from documents.models import Tag
from documents.permissions import get_objects_for_user_owner_aware

if TYPE_CHECKING:
    from django.contrib.auth.models import User
    from django.db.models import QuerySet

DATA_SHEET = "Tài liệu"
GUIDE_SHEET = "Hướng dẫn"
LISTS_SHEET = "Danh mục"

# Rows of the data sheet that get dropdowns
VALIDATION_LAST_ROW = 1000
# Cap for the parent-document list in "Danh mục"
MAX_PARENT_CHOICES = 2000

CITATION_BOOK = "Sách"
CITATION_ARTICLE = "Bài báo"
_CITATION_TYPES = {
    CITATION_BOOK.lower(): "book",
    CITATION_ARTICLE.lower(): "article-journal",
}
YES = "Có"
NO = "Không"
_TRUE_VALUES = {"có", "co", "x", "yes", "true", "1", "đúng", "dung"}
_FALSE_VALUES = {"không", "khong", "no", "false", "0", "sai"}

_DATE_FORMATS = ("%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%Y-%m-%d")


# Multi-value cells: several values typed in one cell, separated by a comma.
# (Excel's dropdown can only pick one value at a time.) "Tác giả" is the
# only exception: each author is written "Họ, Tên", so authors use ";".
MULTI_SEPARATOR = ","
AUTHOR_SEPARATOR = ";"

# What the "Số giá trị" column of the guide says, and the Excel input
# message shown when a cell of that column is selected.
ONE = "one"
MANY = "many"
SINGLE_LABEL = "Một"
SINGLE_PROMPT_TITLE = "Một giá trị"
SINGLE_PROMPT = "Chọn MỘT giá trị trong danh sách."
MULTI_PROMPT_TITLE = "Nhiều giá trị"


def multi_label(separator: str = MULTI_SEPARATOR) -> str:
    return f"Nhiều (cách nhau bởi dấu {separator})"


def multi_prompt(separator: str = MULTI_SEPARATOR, *, has_list: bool = True) -> str:
    name = "phẩy" if separator == MULTI_SEPARATOR else "chấm phẩy"
    example = "A, B" if separator == MULTI_SEPARATOR else "Nguyễn, Văn A; Trần, Thị B"
    prefix = (
        "Danh sách chỉ chọn được một giá trị mỗi lần. Muốn nhiều giá trị thì gõ tên"
        if has_list
        else "Gõ nhiều giá trị"
    )
    return f"{prefix}, cách nhau bởi dấu {name} ({separator}), ví dụ: {example}"


def split_multi(text: str, separator: str = MULTI_SEPARATOR) -> list[str]:
    """Split a multi-value cell, dropping blanks."""
    return [part.strip() for part in str(text or "").split(separator) if part.strip()]


def resolve_names(text: str, lookup: dict[str, Any]) -> tuple[list[Any], list[str]]:
    """
    Resolve a multi-value cell of names against ``lookup`` (lower-cased name
    -> object). The whole cell is tried first, so a name that itself contains
    a comma still matches. Returns ``(objects, unknown names)``.
    """
    whole = str(text or "").strip()
    if not whole:
        return [], []
    if whole.lower() in lookup:
        return [lookup[whole.lower()]], []
    found: list[Any] = []
    unknown: list[str] = []
    for name in split_multi(whole):
        obj = lookup.get(name.lower())
        if obj is None:
            unknown.append(name)
        elif obj not in found:
            found.append(obj)
    return found, unknown


def input_message(
    values: str,
    separator: str = MULTI_SEPARATOR,
    *,
    has_list: bool = True,
) -> dict[str, Any]:
    """``DataValidation`` kwargs for the message Excel shows on a cell."""
    many = values == MANY
    return {
        "showInputMessage": True,
        "promptTitle": MULTI_PROMPT_TITLE if many else SINGLE_PROMPT_TITLE,
        "prompt": (
            multi_prompt(separator, has_list=has_list) if many else SINGLE_PROMPT
        ),
    }


@dataclass(frozen=True)
class Column:
    key: str
    header: str
    guide: str
    required: bool = False
    group: str = ""
    # ONE = pick one value from a list, MANY = several values in one cell
    values: str = ""
    separator: str = MULTI_SEPARATOR

    @property
    def values_label(self) -> str:
        if self.values == MANY:
            return multi_label(self.separator)
        return SINGLE_LABEL if self.values == ONE else ""


# Header colors per column group, reused by every sheet of the template
GROUP_COLORS = {
    "": "DDEBF7",  # basic columns (blue)
    "citation": "FCE4D6",  # APA citation (orange)
    "custom": "E2EFDA",  # custom fields (green)
    "permission": "E4DFEC",  # permissions (purple)
}

_ARTICLE_ONLY = "Chỉ dùng khi Loại trích dẫn là 'Bài báo'."
_BOOK_ONLY = "Chỉ dùng khi Loại trích dẫn là 'Sách'."

COLUMNS: tuple[Column, ...] = (
    Column(
        "path",
        "Đường dẫn",
        required=True,
        guide=(
            "Tên file (hoặc đường dẫn) nằm trong thư mục bạn sẽ chọn khi tải "
            "lên, ví dụ 'vb001.pdf'. Không dùng đường dẫn tuyệt đối trên máy. "
            "Nếu file nằm trong thư mục con thì ghi thêm tên thư mục con, ví "
            "dụ 'nam-2024/vb001.pdf'."
        ),
    ),
    Column(
        "title",
        "Tiêu đề",
        guide="Tiêu đề tài liệu. Để trống thì hệ thống lấy theo tên file.",
    ),
    Column(
        "correspondent",
        "Đối tác",
        values=ONE,
        guide=(
            "Chọn từ danh sách thả xuống (lấy từ sheet 'Danh mục'). "
            "Để trống thì hệ thống tự gợi ý."
        ),
    ),
    Column(
        "document_type",
        "Loại tài liệu",
        values=ONE,
        guide=(
            "Chọn từ danh sách thả xuống (lấy từ sheet 'Danh mục'). "
            "Để trống thì hệ thống tự gợi ý."
        ),
    ),
    Column(
        "tags",
        "Nhãn",
        values=MANY,
        guide=(
            "Chọn từ danh sách thả xuống (sheet 'Danh mục'). Danh sách chỉ "
            "chọn được một nhãn; muốn gắn nhiều nhãn thì gõ các tên nhãn có "
            "sẵn, cách nhau bởi dấu phẩy, ví dụ 'Nhãn A, Nhãn B'."
        ),
    ),
    Column(
        "created",
        "Ngày tạo",
        guide=(
            "Ngày của tài liệu, dạng dd/mm/yyyy (ví dụ 25/03/2024) hoặc ô kiểu "
            "ngày của Excel. Để trống thì hệ thống đọc từ nội dung."
        ),
    ),
    Column(
        "archive_serial_number",
        "Số lưu trữ (ASN)",
        guide=(
            "Số nguyên dương, không trùng với tài liệu khác. Để trống nếu không dùng."
        ),
    ),
    Column(
        "note",
        "Ghi chú",
        guide="Ghi chú sẽ được thêm vào tài liệu sau khi tải lên.",
    ),
    Column(
        "parent",
        "Tài liệu cha",
        values=ONE,
        guide=(
            "Tài liệu cha đã có trong hệ thống (ví dụ văn bản chính của một "
            "phụ lục). Chọn từ danh sách thả xuống dạng 'ID - Tiêu đề', hoặc "
            "chỉ ghi ID."
        ),
    ),
    Column(
        "citation_type",
        "Loại trích dẫn",
        values=ONE,
        group="citation",
        guide=(
            "Chỉ điền khi muốn lưu trích dẫn APA. Chọn 'Sách' hoặc 'Bài báo'. "
            "Bắt buộc nếu có điền bất kỳ cột trích dẫn nào. Tiêu đề trích "
            "dẫn lấy theo cột Tiêu đề (hoặc tên file)."
        ),
    ),
    Column(
        "citation_authors",
        "Tác giả",
        values=MANY,
        separator=AUTHOR_SEPARATOR,
        group="citation",
        guide=(
            "Mỗi tác giả dạng 'Họ, Tên', nhiều tác giả cách nhau bởi dấu chấm "
            "phẩy. Ví dụ: 'Nguyễn, Văn A; Trần, Thị B'."
        ),
    ),
    Column(
        "citation_year",
        "Năm xuất bản",
        group="citation",
        guide="Năm xuất bản, ví dụ 2024.",
    ),
    Column(
        "citation_container",
        "Tên tạp chí",
        group="citation",
        guide=f"Tên tạp chí đăng bài. {_ARTICLE_ONLY}",
    ),
    Column(
        "citation_volume",
        "Tập",
        group="citation",
        guide=f"Tập (volume). {_ARTICLE_ONLY}",
    ),
    Column(
        "citation_issue",
        "Số",
        group="citation",
        guide=f"Số (issue). {_ARTICLE_ONLY}",
    ),
    Column(
        "citation_page",
        "Trang",
        group="citation",
        guide=f"Trang, ví dụ 12-25. {_ARTICLE_ONLY}",
    ),
    Column(
        "citation_publisher",
        "Nhà xuất bản",
        group="citation",
        guide=f"Nhà xuất bản. {_BOOK_ONLY}",
    ),
    Column(
        "citation_edition",
        "Lần xuất bản",
        group="citation",
        guide=f"Lần xuất bản, ví dụ 2. {_BOOK_ONLY}",
    ),
    Column(
        "citation_doi",
        "DOI",
        group="citation",
        guide="Mã DOI, ví dụ 10.1000/xyz123.",
    ),
    Column(
        "citation_url",
        "URL",
        group="citation",
        guide="Đường dẫn web (http:// hoặc https://).",
    ),
    Column(
        "view_users",
        "Người xem",
        values=MANY,
        group="permission",
        guide=(
            "Những người được xem tài liệu (tên đăng nhập, xem sheet 'Danh "
            "mục'), cách nhau bởi dấu phẩy. Để trống cả 4 cột phân quyền thì "
            "chỉ người tải lên xem được tài liệu."
        ),
    ),
    Column(
        "view_groups",
        "Nhóm xem",
        values=MANY,
        group="permission",
        guide=(
            "Những nhóm được xem tài liệu (xem sheet 'Danh mục'), cách nhau "
            "bởi dấu phẩy. Mọi thành viên của nhóm đều xem được."
        ),
    ),
    Column(
        "change_users",
        "Người sửa",
        values=MANY,
        group="permission",
        guide=(
            "Những người được sửa tài liệu (tên đăng nhập), cách nhau bởi dấu "
            "phẩy. Người được sửa cũng xem được."
        ),
    ),
    Column(
        "change_groups",
        "Nhóm sửa",
        values=MANY,
        group="permission",
        guide=(
            "Những nhóm được sửa tài liệu, cách nhau bởi dấu phẩy. Thành viên "
            "nhóm được sửa cũng xem được."
        ),
    ),
)

_PERMISSION_KEYS = ("view_users", "view_groups", "change_users", "change_groups")

_FIXED_KEYS = {c.key for c in COLUMNS}


def template_columns() -> tuple[Column, ...]:
    """The fixed columns of the template (no "Đối tác" while it is disabled)."""
    if correspondents_enabled():
        return COLUMNS
    return tuple(c for c in COLUMNS if c.key != "correspondent")


_CITATION_FIELD_MAP = {
    "citation_container": "container-title",
    "citation_volume": "volume",
    "citation_issue": "issue",
    "citation_page": "page",
    "citation_publisher": "publisher",
    "citation_edition": "edition",
    "citation_doi": "DOI",
    "citation_url": "URL",
}
_ARTICLE_KEYS = {
    "citation_container",
    "citation_volume",
    "citation_issue",
    "citation_page",
}
_BOOK_KEYS = {"citation_publisher", "citation_edition"}

_CUSTOM_FIELD_TYPE_LABELS = {
    CustomField.FieldDataType.STRING: ("Văn bản", "Văn bản ngắn (tối đa 128 ký tự)."),
    CustomField.FieldDataType.LONG_TEXT: ("Văn bản dài", "Văn bản tự do."),
    CustomField.FieldDataType.URL: ("URL", "Đường dẫn web, ví dụ https://..."),
    CustomField.FieldDataType.DATE: ("Ngày", "Dạng dd/mm/yyyy, ví dụ 25/03/2024."),
    CustomField.FieldDataType.BOOL: ("Đúng/Sai", f"Chọn '{YES}' hoặc '{NO}'."),
    CustomField.FieldDataType.INT: ("Số nguyên", "Số nguyên, ví dụ 12."),
    CustomField.FieldDataType.FLOAT: ("Số thực", "Số, ví dụ 12.5."),
    CustomField.FieldDataType.MONETARY: (
        "Tiền tệ",
        "Số tiền, ví dụ 1500000 hoặc kèm mã tiền tệ: VND1500000.",
    ),
    CustomField.FieldDataType.SELECT: (
        "Lựa chọn",
        "Chọn một giá trị từ danh sách thả xuống (sheet 'Danh mục').",
    ),
    CustomField.FieldDataType.DOCUMENTLINK: (
        "Liên kết tài liệu",
        "ID các tài liệu, cách nhau bởi dấu phẩy, ví dụ 12, 15.",
    ),
}


class BulkUploadFileError(ValueError):
    """The uploaded sheet can't be read at all."""


# --------------------------------------------------------------------------
# Data available to the user
# --------------------------------------------------------------------------


def _visible(user: User, model: Any) -> QuerySet:
    perm = f"view_{model._meta.model_name}"
    return get_objects_for_user_owner_aware(user, perm, model)


def _visible_names(user: User, model: Any) -> list[str]:
    return list(
        _visible(user, model).order_by(Lower("name")).values_list("name", flat=True),
    )


def _visible_documents(user: User) -> QuerySet:
    documents = _visible(user, Document).filter(root_document__isnull=True)
    if not user_can_approve(user):
        documents = documents.filter(
            approval_status=Document.ApprovalStatus.APPROVED,
        )
    return documents


def _visible_custom_fields(user: User) -> list[CustomField]:
    # Custom fields have no owner: access is the global view permission.
    if not (user.is_superuser or user.has_perm("documents.view_customfield")):
        return []
    return list(CustomField.objects.order_by(Lower("name"), "pk"))


def _allowed_users(user: User) -> QuerySet:
    """Users that may be granted access: everyone with user-view rights,
    otherwise only the uploader themself."""
    from django.contrib.auth.models import User as UserModel

    users = UserModel.objects.filter(is_active=True).exclude(
        username="AnonymousUser",
    )
    if user.is_superuser or user.has_perm("auth.view_user"):
        return users.order_by(Lower("username"))
    return users.filter(pk=user.pk)


def _allowed_groups(user: User) -> QuerySet:
    """Groups that may be granted access: all with group-view rights,
    otherwise only the uploader's own groups."""
    from django.contrib.auth.models import Group

    if user.is_superuser or user.has_perm("auth.view_group"):
        return Group.objects.order_by(Lower("name"))
    return user.groups.order_by(Lower("name"))


def _select_options(field: CustomField) -> list[dict[str, str]]:
    options = (field.extra_data or {}).get("select_options") or []
    return [o for o in options if o.get("label")]


def _parent_label(document_id: int, title: str) -> str:
    return f"{document_id} - {title}"


def _custom_field_headers(fields: list[CustomField]) -> list[tuple[str, CustomField]]:
    taken = {c.header.strip().lower() for c in COLUMNS}
    headers: list[tuple[str, CustomField]] = []
    for field in fields:
        header = field.name.strip()
        if header.lower() in taken:
            header = f"{header} (trường tùy chỉnh)"
        taken.add(header.lower())
        headers.append((header, field))
    return headers


# --------------------------------------------------------------------------
# Template
# --------------------------------------------------------------------------


def _custom_field_values(field: CustomField) -> str:
    types = CustomField.FieldDataType
    if field.data_type == types.DOCUMENTLINK:
        return MANY
    if field.data_type in (types.SELECT, types.BOOL):
        return ONE
    return ""


def build_template(user: User) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment
    from openpyxl.styles import Font
    from openpyxl.styles import PatternFill
    from openpyxl.utils import get_column_letter
    from openpyxl.worksheet.datavalidation import DataValidation

    bold = Font(bold=True)
    fills = {
        group: PatternFill("solid", fgColor=color)
        for group, color in GROUP_COLORS.items()
    }
    header_fill = fills[""]
    custom_fill = fills["custom"]
    wrap = Alignment(wrap_text=True, vertical="top")

    columns = template_columns()
    correspondents = (
        _visible_names(user, Correspondent) if correspondents_enabled() else []
    )
    document_types = _visible_names(user, DocumentType)
    tags = _visible_names(user, Tag)
    parents = [
        _parent_label(pk, title)
        for pk, title in _visible_documents(user)
        .order_by("-pk")
        .values_list("pk", "title")[:MAX_PARENT_CHOICES]
    ]
    custom_headers = _custom_field_headers(_visible_custom_fields(user))
    usernames = list(_allowed_users(user).values_list("username", flat=True))
    group_names = list(_allowed_groups(user).values_list("name", flat=True))

    workbook = Workbook()

    # ---- "Danh mục": one column per list, referenced by the dropdowns ----
    lists = workbook.active
    lists.title = LISTS_SHEET
    # (header, values, column group: decides the header color)
    list_columns: list[tuple[str, list[str], str]] = [
        *([("Đối tác", correspondents, "")] if correspondents_enabled() else []),
        ("Loại tài liệu", document_types, ""),
        ("Nhãn", tags, ""),
        ("Tài liệu cha (ID - Tiêu đề)", parents, ""),
        ("Loại trích dẫn", [CITATION_BOOK, CITATION_ARTICLE], "citation"),
        ("Người dùng", usernames, "permission"),
        ("Nhóm", group_names, "permission"),
        ("Đúng/Sai", [YES, NO], "custom"),
    ]
    for header, field in custom_headers:
        if field.data_type == CustomField.FieldDataType.SELECT:
            list_columns.append(
                (header, [o["label"] for o in _select_options(field)], "custom"),
            )
    list_ranges: dict[str, str | None] = {}
    for index, (header, values, group) in enumerate(list_columns, start=1):
        letter = get_column_letter(index)
        cell = lists.cell(row=1, column=index, value=header)
        cell.font = bold
        cell.fill = fills[group]
        for row, value in enumerate(values, start=2):
            lists.cell(row=row, column=index, value=value)
        lists.column_dimensions[letter].width = 34
        list_ranges[header] = (
            f"'{LISTS_SHEET}'!${letter}$2:${letter}${len(values) + 1}"
            if values
            else None
        )

    # Custom field reference table, to the right of the lists
    table_col = len(list_columns) + 2
    for offset, title in enumerate(("Trường tùy chỉnh", "Kiểu dữ liệu", "Cách nhập")):
        cell = lists.cell(row=1, column=table_col + offset, value=title)
        cell.font = bold
        cell.fill = custom_fill
        lists.column_dimensions[get_column_letter(table_col + offset)].width = (
            50 if offset == 2 else 26
        )
    for row, (header, field) in enumerate(custom_headers, start=2):
        type_label, how = _CUSTOM_FIELD_TYPE_LABELS.get(
            field.data_type,
            (field.data_type, ""),
        )
        lists.cell(row=row, column=table_col, value=header)
        lists.cell(row=row, column=table_col + 1, value=type_label)
        lists.cell(row=row, column=table_col + 2, value=how).alignment = wrap

    # ---- "Tài liệu": the sheet to fill in ----
    data = workbook.create_sheet(DATA_SHEET, 0)
    workbook.active = 0
    headers = [c.header + (" *" if c.required else "") for c in columns]
    headers += [header for header, _field in custom_headers]
    data.append(headers)
    example = {
        "path": "vb001.pdf",
        "title": "Tiêu đề tài liệu",
        "correspondent": correspondents[0] if correspondents else None,
        "document_type": document_types[0] if document_types else None,
        # two tags (when there are) show how several values are typed
        "tags": f"{MULTI_SEPARATOR} ".join(tags[:2]) or None,
    }
    data.append([example.get(c.key) for c in columns])

    for index, column in enumerate(columns, start=1):
        cell = data.cell(row=1, column=index)
        cell.font = bold
        cell.fill = fills[column.group]
        width = 28 if column.key in {"path", "title", "note", "parent"} else 18
        data.column_dimensions[cell.column_letter].width = width
    for offset in range(len(custom_headers)):
        cell = data.cell(row=1, column=len(columns) + 1 + offset)
        cell.font = bold
        cell.fill = custom_fill
        data.column_dimensions[cell.column_letter].width = 20
    data.freeze_panes = "B2"

    def add_dropdown(
        column_index: int,
        source: str | None,
        *,
        strict: bool,
        values: str,
    ) -> None:
        if source is None:
            add_prompt(column_index, values, has_list=False)
            return
        validation = DataValidation(
            type="list",
            formula1=f"={source}" if source.startswith("'") else source,
            allow_blank=True,
            showErrorMessage=strict,
            errorStyle="stop",
            errorTitle="Giá trị không hợp lệ",
            error="Vui lòng chọn một giá trị trong danh sách.",
            **input_message(values),
        )
        letter = get_column_letter(column_index)
        validation.add(f"{letter}2:{letter}{VALIDATION_LAST_ROW}")
        data.add_data_validation(validation)

    def add_prompt(
        column_index: int,
        values: str,
        separator: str = MULTI_SEPARATOR,
        *,
        has_list: bool = False,
    ) -> None:
        """Only the input message, no list (multi-value free-text columns)."""
        if values != MANY:
            return
        validation = DataValidation(
            allow_blank=True,
            **input_message(values, separator, has_list=has_list),
        )
        letter = get_column_letter(column_index)
        validation.add(f"{letter}2:{letter}{VALIDATION_LAST_ROW}")
        data.add_data_validation(validation)

    column_index = {c.key: i for i, c in enumerate(columns, start=1)}
    # single value, strictly from the list
    for key, source in (
        ("correspondent", "Đối tác"),
        ("document_type", "Loại tài liệu"),
        ("citation_type", "Loại trích dẫn"),
    ):
        if key not in column_index:
            continue
        add_dropdown(column_index[key], list_ranges[source], strict=True, values=ONE)
    # single value, but a bare id may be typed, so the list only suggests
    add_dropdown(
        column_index["parent"],
        list_ranges["Tài liệu cha (ID - Tiêu đề)"],
        strict=False,
        values=ONE,
    )
    # several values may be typed (comma separated), so these lists only suggest
    for key, source in (
        ("tags", "Nhãn"),
        ("view_users", "Người dùng"),
        ("view_groups", "Nhóm"),
        ("change_users", "Người dùng"),
        ("change_groups", "Nhóm"),
    ):
        add_dropdown(column_index[key], list_ranges[source], strict=False, values=MANY)
    add_prompt(column_index["citation_authors"], MANY, AUTHOR_SEPARATOR)
    for offset, (header, field) in enumerate(custom_headers):
        target = len(columns) + 1 + offset
        values = _custom_field_values(field)
        if field.data_type == CustomField.FieldDataType.SELECT:
            add_dropdown(target, list_ranges.get(header), strict=True, values=values)
        elif field.data_type == CustomField.FieldDataType.BOOL:
            add_dropdown(target, list_ranges["Đúng/Sai"], strict=True, values=values)
        else:
            add_prompt(target, values)

    # ---- "Hướng dẫn" ----
    guide = workbook.create_sheet(GUIDE_SHEET, 1)
    guide.append(["Cột", "Bắt buộc", "Số giá trị", "Cách điền"])
    for cell in guide[1]:
        cell.font = bold
        cell.fill = header_fill
    # each row gets the same color as the column's header in "Tài liệu"
    for column in columns:
        guide.append(
            [
                column.header,
                "Có" if column.required else "Không",
                column.values_label,
                column.guide,
            ],
        )
        for cell in guide[guide.max_row]:
            cell.fill = fills[column.group]
    for header, field in custom_headers:
        type_label, how = _CUSTOM_FIELD_TYPE_LABELS.get(
            field.data_type,
            (field.data_type, ""),
        )
        values = _custom_field_values(field)
        guide.append(
            [
                header,
                "Không",
                multi_label() if values == MANY else SINGLE_LABEL if values else "",
                f"Trường tùy chỉnh ({type_label}). {how}",
            ],
        )
        for cell in guide[guide.max_row]:
            cell.fill = custom_fill
    guide.append([])
    guide.append(
        [
            "Lưu ý",
            "",
            "",
            (
                "Mỗi dòng trong sheet 'Tài liệu' là một tài liệu; xóa dòng ví "
                "dụ trước khi tải lên. Cột 'Số giá trị' cho biết ô nhận một "
                "hay nhiều giá trị. Danh sách thả xuống chỉ chọn được MỘT giá "
                "trị mỗi lần; với cột 'Nhiều' hãy gõ các giá trị, cách nhau "
                "bởi dấu phẩy (riêng cột Tác giả dùng dấu chấm phẩy). Không đổi tên cột hay tên sheet. Cột có "
                "dấu * là bắt buộc. Màu của từng dòng trong sheet này trùng màu "
                "tiêu đề cột ở sheet 'Tài liệu': xanh dương là thông tin cơ "
                "bản, cam là trích dẫn APA, tím là phân quyền, xanh lá là trường "
                "tùy chỉnh. Để trống cả 4 cột phân quyền thì chỉ người tải lên "
                "xem được tài liệu. File mẫu được tạo theo dữ liệu hiện tại; khi "
                "có đối tác, nhãn, người dùng, nhóm hay trường tùy chỉnh mới, "
                "hãy tải lại file mẫu. Khi tải lên, chọn đúng thư mục chứa các file rồi "
                "chọn file Excel này; hệ thống kiểm tra từng dòng và chỉ tải "
                "lên các dòng hợp lệ."
            ),
        ],
    )
    guide.column_dimensions["A"].width = 26
    guide.column_dimensions["B"].width = 10
    guide.column_dimensions["C"].width = 28
    guide.column_dimensions["D"].width = 100
    for row in guide.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = wrap

    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


# --------------------------------------------------------------------------
# Parsing
# --------------------------------------------------------------------------


def _read_sheet(
    data: bytes,
    custom_headers: list[tuple[str, CustomField]],
) -> list[tuple[int, dict[str, Any]]]:
    from openpyxl import load_workbook

    try:
        workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as exc:
        raise BulkUploadFileError(
            _("Could not read the Excel file: %(error)s") % {"error": exc},
        ) from exc

    if DATA_SHEET in workbook.sheetnames:
        sheet = workbook[DATA_SHEET]
    else:
        sheet = workbook.worksheets[0]
    rows = sheet.iter_rows(values_only=True)
    try:
        headers = next(rows)
    except StopIteration:
        return []

    header_to_key: dict[str, str] = {c.header.strip().lower(): c.key for c in COLUMNS}
    for header, field in custom_headers:
        header_to_key[header.strip().lower()] = f"cf:{field.pk}"

    keys = [
        header_to_key.get(str(h).replace("*", "").strip().lower())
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


def _text(value: Any) -> str:
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def _parse_date(value: Any) -> datetime.date | None:
    if isinstance(value, datetime.datetime):
        return value.date()
    if isinstance(value, datetime.date):
        return value
    text = _text(value)
    for fmt in _DATE_FORMATS:
        try:
            return datetime.datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def _parse_int(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    text = _text(value)
    if re.fullmatch(r"-?\d+(\.0+)?", text):
        return int(float(text))
    return None


def _by_name(user: User, model: Any) -> dict[str, Any]:
    return {obj.name.strip().lower(): obj for obj in _visible(user, model)}


def _parse_authors(raw: str) -> list[dict[str, str]] | None:
    authors = []
    for part in (p.strip() for p in raw.split(";")):
        if not part:
            continue
        if "," in part:
            family, given = (s.strip() for s in part.split(",", 1))
        else:
            family, given = part, ""
        author = {}
        if family:
            author["family"] = family
        if given:
            author["given"] = given
        if not author:
            return None
        authors.append(author)
    return authors


def _parse_citation(
    values: dict[str, Any],
    title: str,
    errors: list[str],
) -> dict[str, Any] | None:
    keys = {k for k in values if k.startswith("citation_")}
    if not keys:
        return None
    raw_type = _text(values.get("citation_type", "")).lower()
    citation_type = _CITATION_TYPES.get(raw_type)
    if citation_type is None:
        errors.append(
            _("Citation type is required ('%(book)s' or '%(article)s').")
            % {"book": CITATION_BOOK, "article": CITATION_ARTICLE},
        )
        return None

    wrong = _BOOK_KEYS if citation_type == "article-journal" else _ARTICLE_KEYS
    misplaced = sorted(c.header for c in COLUMNS if c.key in keys and c.key in wrong)
    if misplaced:
        errors.append(
            _("Column(s) %(columns)s do not apply to this citation type.")
            % {"columns": ", ".join(misplaced)},
        )
        return None

    citation: dict[str, Any] = {"type": citation_type, "title": title}
    if "citation_authors" in values:
        authors = _parse_authors(_text(values["citation_authors"]))
        if not authors:
            errors.append(
                _("Invalid authors, expected 'Family, Given; Family, Given'."),
            )
            return None
        citation["author"] = authors
    if "citation_year" in values:
        year = _parse_int(values["citation_year"])
        if year is None or not 1 <= year <= 9999:
            errors.append(
                _("Invalid publication year: %(value)s")
                % {"value": values["citation_year"]},
            )
            return None
        citation["issued"] = {"date-parts": [[year]]}
    for key, csl_key in _CITATION_FIELD_MAP.items():
        if key in values:
            citation[csl_key] = _text(values[key])

    try:
        return normalize_citation(citation)
    except DjangoValidationError as error:
        details = (
            "; ".join(
                f"{field}: {' '.join(messages)}"
                for field, messages in error.message_dict.items()
            )
            if hasattr(error, "error_dict")
            else " ".join(error.messages)
        )
        errors.append(_("Invalid citation: %(error)s") % {"error": details})
        return None


def _parse_custom_value(
    field: CustomField,
    value: Any,
    visible_document_ids: set[int],
) -> tuple[Any, str | None]:
    """Return (converted value, error message or None)."""
    data_type = field.data_type
    text = _text(value)
    types = CustomField.FieldDataType
    if data_type in (types.STRING, types.LONG_TEXT):
        if data_type == types.STRING and len(text) > 128:
            return None, _("at most 128 characters")
        return text, None
    if data_type == types.URL:
        try:
            URLValidator()(text)
        except DjangoValidationError:
            return None, _("must be a valid URL")
        return text, None
    if data_type == types.DATE:
        date = _parse_date(value)
        if date is None:
            return None, _("must be a date (dd/mm/yyyy)")
        return date.isoformat(), None
    if data_type == types.BOOL:
        if isinstance(value, bool):
            return value, None
        lowered = text.lower()
        if lowered in _TRUE_VALUES:
            return True, None
        if lowered in _FALSE_VALUES:
            return False, None
        return None, _("must be '%(yes)s' or '%(no)s'") % {"yes": YES, "no": NO}
    if data_type == types.INT:
        number = _parse_int(value)
        if number is None or not -2147483648 <= number <= 2147483647:
            return None, _("must be an integer")
        return number, None
    if data_type == types.FLOAT:
        try:
            return float(text.replace(",", ".")), None
        except ValueError:
            return None, _("must be a number")
    if data_type == types.MONETARY:
        match = re.fullmatch(r"([A-Za-z]{3})?\s*(-?[\d.,]+)", text.replace(" ", ""))
        if match:
            currency, amount = match.groups()
            try:
                number = Decimal(amount.replace(",", ""))
            except InvalidOperation:
                number = None
            if number is not None and abs(number) < Decimal("1e10"):
                formatted = f"{number:.2f}"
                return (
                    f"{currency.upper()}{formatted}" if currency else formatted
                ), None
        return None, _("must be an amount, e.g. 1500000 or VND1500000")
    if data_type == types.SELECT:
        for option in _select_options(field):
            if option["label"].strip().lower() == text.lower():
                return option.get("id"), None
        return None, _("must be one of the listed choices")
    if data_type == types.DOCUMENTLINK:
        ids = []
        for part in split_multi(text):
            doc_id = _parse_int(part.split(" - ", 1)[0])
            if doc_id is None or doc_id not in visible_document_ids:
                return None, _("unknown document id: %(value)s") % {"value": part}
            ids.append(doc_id)
        return ids, None
    return text, None


def _resolve_parent(
    raw: Any,
    documents: QuerySet,
) -> tuple[int | None, str | None]:
    text = _text(raw)
    doc_id = _parse_int(text.split(" - ", 1)[0]) if text else None
    if doc_id is not None:
        found = documents.filter(pk=doc_id).values_list("pk", "title").first()
        if found:
            return found
        return None, None
    matches = list(documents.filter(title__iexact=text).values_list("pk", "title")[:2])
    if len(matches) == 1:
        return matches[0]
    return None, None


def parse_rows(data: bytes, user: User) -> list[dict[str, Any]]:
    """
    Validate every data row. Each result has the resolved ids (or ``None``)
    plus an ``errors`` list; rows with errors must not be uploaded.
    """
    custom_headers = _custom_field_headers(_visible_custom_fields(user))
    custom_fields = {f"cf:{field.pk}": field for _header, field in custom_headers}
    raw_rows = _read_sheet(data, custom_headers)
    correspondents = _by_name(user, Correspondent) if correspondents_enabled() else {}
    document_types = _by_name(user, DocumentType)
    tags = _by_name(user, Tag)
    documents = _visible_documents(user)
    visible_document_ids: set[int] | None = None
    allowed_users = {
        u.username.lower(): u for u in _allowed_users(user).only("pk", "username")
    }
    allowed_groups = {
        g.name.lower(): g for g in _allowed_groups(user).only("pk", "name")
    }

    seen_asns: set[int] = set()
    parsed: list[dict[str, Any]] = []
    for row_number, values in raw_rows:
        errors: list[str] = []
        path = _text(values.get("path", ""))
        title = _text(values["title"]) if "title" in values else None
        row: dict[str, Any] = {
            "row": row_number,
            "path": path,
            "title": title,
            "correspondent": None,
            "correspondent_name": None,
            "document_type": None,
            "document_type_name": None,
            "tags": [],
            "tag_names": [],
            "created": None,
            "archive_serial_number": None,
            "note": _text(values["note"]) if "note" in values else None,
            "parent": None,
            "parent_title": None,
            "citation": None,
            "custom_fields": {},
            "custom_field_names": [],
            "view_users": None,
            "view_groups": None,
            "change_users": None,
            "change_groups": None,
            "permission_names": [],
            "errors": errors,
        }

        if not path:
            errors.append(_("The path is required."))

        # A "Đối tác" column from an old template is ignored while disabled
        if "correspondent" in values and correspondents_enabled():
            name = _text(values["correspondent"])
            obj = correspondents.get(name.lower())
            if obj is None:
                errors.append(
                    _("Unknown correspondent: %(name)s") % {"name": name},
                )
            else:
                row["correspondent"] = obj.pk
                row["correspondent_name"] = obj.name

        if "document_type" in values:
            name = _text(values["document_type"])
            obj = document_types.get(name.lower())
            if obj is None:
                errors.append(
                    _("Unknown document type: %(name)s") % {"name": name},
                )
            else:
                row["document_type"] = obj.pk
                row["document_type_name"] = obj.name

        if "tags" in values:
            found, unknown = resolve_names(_text(values["tags"]), tags)
            errors.extend(_("Unknown tag: %(name)s") % {"name": n} for n in unknown)
            row["tags"] = [obj.pk for obj in found]
            row["tag_names"] = [obj.name for obj in found]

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
            raw = _text(values["archive_serial_number"])
            asn = _parse_int(raw)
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

        if "parent" in values:
            parent_id, parent_title = _resolve_parent(values["parent"], documents)
            if parent_id is None:
                errors.append(
                    _("Unknown parent document: %(value)s")
                    % {"value": _text(values["parent"])},
                )
            else:
                row["parent"] = parent_id
                row["parent_title"] = parent_title

        # the citation title is the document title, or the file name stem
        file_stem = path.replace("\\", "/").rsplit("/", 1)[-1].rsplit(".", 1)[0]
        citation_title = title or file_stem or path
        row["citation"] = _parse_citation(values, citation_title, errors)

        for key in _PERMISSION_KEYS:
            if key not in values:
                continue
            is_users = key.endswith("_users")
            allowed = allowed_users if is_users else allowed_groups
            found, unknown = resolve_names(_text(values[key]), allowed)
            errors.extend(
                (
                    _("Unknown or not allowed user: %(name)s")
                    if is_users
                    else _("Unknown or not allowed group: %(name)s")
                )
                % {"name": name}
                for name in unknown
            )
            ids = [obj.pk for obj in found]
            names = [obj.username if is_users else obj.name for obj in found]
            if ids:
                row[key] = ids
                label = {
                    "view_users": "Người xem",
                    "view_groups": "Nhóm xem",
                    "change_users": "Người sửa",
                    "change_groups": "Nhóm sửa",
                }[key]
                row["permission_names"].append(f"{label}: {', '.join(names)}")

        for key, field in custom_fields.items():
            if key not in values:
                continue
            if (
                field.data_type == CustomField.FieldDataType.DOCUMENTLINK
                and visible_document_ids is None
            ):
                visible_document_ids = set(
                    _visible(user, Document).values_list("pk", flat=True),
                )
            value, error = _parse_custom_value(
                field,
                values[key],
                visible_document_ids or set(),
            )
            if error:
                errors.append(f"{field.name}: {error}")
            else:
                row["custom_fields"][str(field.pk)] = value
                row["custom_field_names"].append(field.name)

        parsed.append(row)
    return parsed
