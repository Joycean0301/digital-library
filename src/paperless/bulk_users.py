"""
Bulk user provisioning from a CSV/XLSX file.

Flow used by the "Nhập người dùng" dialog:

1. ``build_user_template`` returns an Excel template ("Người dùng" sheet to
   fill, "Hướng dẫn" guide, "Danh mục" with the existing groups);
2. ``check_users_in_bulk`` validates every row without writing anything;
3. ``create_users_in_bulk`` validates again and creates the valid rows.

Columns (header row, case-insensitive; the Vietnamese template headers and the
original English names are both accepted):
    username      / Tên tài khoản   (required)
    email         / Email
    first_name    / Tên
    last_name     / Họ
    groups        / Nhóm            (existing group names, separated by ``,``)
    password      / Mật khẩu        (optional; empty = a strong one is generated)
    is_staff      / Quản trị viên   (Có / 1 / true / yes / x)
    is_superuser  / Quản trị tối cao

Rows are processed independently: a failing row (e.g. a duplicate username)
is reported but does not prevent the other rows from being created.
"""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass
from dataclasses import field

from django.contrib.auth.models import Group
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email
from django.db import IntegrityError
from django.db import transaction
from django.utils.crypto import get_random_string
from django.utils.translation import gettext as _

from documents.bulk_upload import GROUP_COLORS
from documents.bulk_upload import MANY
from documents.bulk_upload import MULTI_SEPARATOR
from documents.bulk_upload import NO
from documents.bulk_upload import ONE
from documents.bulk_upload import SINGLE_LABEL
from documents.bulk_upload import YES
from documents.bulk_upload import input_message
from documents.bulk_upload import multi_label
from documents.bulk_upload import resolve_names
from documents.bulk_upload import split_multi

GENERATED_PASSWORD_LENGTH = 16
_TRUTHY = {"1", "true", "yes", "y", "x", "on", "✓", "có", "co", "đúng", "dung"}

DATA_SHEET = "Người dùng"
GUIDE_SHEET = "Hướng dẫn"
LISTS_SHEET = "Danh mục"
VALIDATION_LAST_ROW = 1000


@dataclass(frozen=True)
class Column:
    key: str
    header: str
    guide: str
    example: str = ""
    required: bool = False
    group: str = ""
    # ONE = pick one value from a list, MANY = several values in one cell
    values: str = ""

    @property
    def values_label(self) -> str:
        if self.values == MANY:
            return multi_label()
        return SINGLE_LABEL if self.values == ONE else ""


COLUMNS: tuple[Column, ...] = (
    Column(
        "username",
        "Tên tài khoản",
        required=True,
        example="nguyenvana",
        guide=(
            "Tên dùng để đăng nhập. Không được trùng với tài khoản đã có, và "
            "không được lặp lại trong file. Nên dùng chữ không dấu, số, và các "
            "ký tự . _ - @ +."
        ),
    ),
    Column(
        "email",
        "Email",
        example="nguyenvana@vien69.vn",
        guide="Không bắt buộc. Nếu điền thì phải là địa chỉ email hợp lệ.",
    ),
    Column(
        "first_name",
        "Tên",
        example="An",
        guide="Không bắt buộc. Tên hiển thị trong hệ thống.",
    ),
    Column(
        "last_name",
        "Họ",
        example="Nguyễn Văn",
        guide="Không bắt buộc. Họ (và tên đệm) hiển thị trong hệ thống.",
    ),
    Column(
        "groups",
        "Nhóm",
        group="permission",
        values=MANY,
        guide=(
            "Không bắt buộc. Chọn một nhóm trong danh sách (sheet 'Danh mục'); "
            "danh sách chỉ chọn được một nhóm, muốn nhiều nhóm thì gõ tên, "
            "cách nhau bởi dấu phẩy, ví dụ 'Nhóm A, Nhóm B'. Nhóm phải có sẵn trong hệ thống. Người dùng "
            "được hưởng mọi quyền của nhóm."
        ),
    ),
    Column(
        "password",
        "Mật khẩu",
        guide=(
            "Không bắt buộc. Để trống thì hệ thống tự tạo một mật khẩu mạnh và "
            "chỉ hiện MỘT lần sau khi tạo. Nếu điền thì phải đủ mạnh (ít nhất 8 "
            "ký tự, không quá đơn giản, không toàn số)."
        ),
    ),
    Column(
        "is_staff",
        "Quản trị viên",
        group="permission",
        values=ONE,
        example=NO,
        guide=(
            "Có / Không (để trống = Không). Quản trị viên vào được Trạng thái "
            "hệ thống, Nhật ký và trang quản trị Django, nhưng KHÔNG tự xem "
            "được tài liệu của người khác. Chỉ Quản trị tối cao mới tạo được."
        ),
    ),
    Column(
        "is_superuser",
        "Quản trị tối cao",
        group="permission",
        values=ONE,
        example=NO,
        guide=(
            "Có / Không (để trống = Không). Có mọi quyền và xem được mọi tài "
            "liệu. Chỉ cấp cho rất ít người. Chỉ Quản trị tối cao mới tạo được."
        ),
    ),
)

_HEADER_ALIASES: dict[str, str] = {}
for _column in COLUMNS:
    _HEADER_ALIASES[_column.key] = _column.key
    _HEADER_ALIASES[_column.header.lower()] = _column.key


class BulkUserRowError(Exception):
    """A per-row validation error carrying DRF-style ``{field: [messages]}``."""

    def __init__(self, errors: dict[str, list[str]]) -> None:
        self.errors = errors
        super().__init__(str(errors))


def _to_bool(value: str | None) -> bool:
    return str(value or "").strip().lower() in _TRUTHY


def _normalise_header(header) -> str:
    if header is None:
        return ""
    name = str(header).strip().rstrip("*").strip().lower()
    return _HEADER_ALIASES.get(name, name)


def _parse_csv(data: bytes) -> list[dict[str, str]]:
    # utf-8-sig transparently strips a BOM that spreadsheet apps often add.
    text = data.decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(text))
    rows: list[dict[str, str]] = []
    for raw in reader:
        row = {
            _normalise_header(key): (value or "").strip()
            for key, value in raw.items()
            if key is not None
        }
        if any(row.values()):
            rows.append(row)
    return rows


def _parse_xlsx(data: bytes) -> list[dict[str, str]]:
    from openpyxl import load_workbook

    workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    worksheet = (
        workbook[DATA_SHEET] if DATA_SHEET in workbook.sheetnames else workbook.active
    )
    row_iter = worksheet.iter_rows(values_only=True)
    try:
        headers = [_normalise_header(h) for h in next(row_iter)]
    except StopIteration:
        return []

    rows: list[dict[str, str]] = []
    for cells in row_iter:
        values = ["" if cell is None else str(cell).strip() for cell in cells]
        if not any(values):
            continue
        row: dict[str, str] = {}
        for header, value in zip(headers, values):
            if header:
                row[header] = value
        rows.append(row)
    return rows


def parse_user_file(filename: str, data: bytes) -> list[dict[str, str]]:
    """
    Parse an uploaded CSV or XLSX file into a list of column->value dicts.

    Raises ``ValueError`` for an unsupported extension or malformed file.
    """
    name = (filename or "").lower()
    try:
        if name.endswith(".csv"):
            return _parse_csv(data)
        if name.endswith(".xlsx"):
            return _parse_xlsx(data)
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(
            _("Could not read the uploaded file: %(error)s") % {"error": exc},
        ) from exc
    raise ValueError(_("Unsupported file type. Please upload a .csv or .xlsx file."))


# --------------------------------------------------------------------------
# Validation
# --------------------------------------------------------------------------


@dataclass
class CheckedRow:
    row: int
    values: dict[str, str]
    is_staff: bool
    is_superuser: bool
    groups: list[Group] = field(default_factory=list)
    errors: dict[str, list[str]] = field(default_factory=dict)

    @property
    def username(self) -> str:
        return self.values.get("username", "")

    @property
    def password(self) -> str:
        return self.values.get("password", "")

    def add_error(self, key: str, message: str) -> None:
        self.errors.setdefault(key, []).append(message)


def _clean(row: dict[str, str]) -> dict[str, str]:
    return {c.key: str(row.get(c.key) or "").strip() for c in COLUMNS}


def _check_row(
    index: int,
    row: dict[str, str],
    *,
    request_user: User,
    seen: dict[str, int],
    groups_by_name: dict[str, Group],
) -> CheckedRow:
    values = _clean(row)
    checked = CheckedRow(
        row=index,
        values=values,
        is_staff=_to_bool(values["is_staff"]),
        is_superuser=_to_bool(values["is_superuser"]),
    )

    username = checked.username
    if not username:
        checked.add_error("username", _("This field is required."))
    elif username.lower() in seen:
        checked.add_error(
            "username",
            _("Username is repeated in the file (row %(row)s).")
            % {"row": seen[username.lower()]},
        )
    elif User.objects.filter(username__iexact=username).exists():
        checked.add_error("username", _("A user with that username already exists."))
    if username and username.lower() not in seen:
        seen[username.lower()] = index

    if values["email"]:
        try:
            validate_email(values["email"])
        except DjangoValidationError:
            checked.add_error("email", _("Enter a valid email address."))

    if (checked.is_staff or checked.is_superuser) and not request_user.is_superuser:
        checked.add_error(
            "permissions",
            _("Only a superuser can create staff or superuser accounts."),
        )

    if checked.password:
        try:
            validate_password(checked.password)
        except DjangoValidationError as exc:
            for message in exc.messages:
                checked.add_error("password", message)

    found, unknown = resolve_names(values["groups"], groups_by_name)
    checked.groups = found
    for name in unknown:
        checked.add_error(
            "groups",
            _("Group '%(name)s' does not exist.") % {"name": name},
        )

    return checked


def check_rows(
    rows: list[dict[str, str]],
    *,
    request_user: User,
) -> list[CheckedRow]:
    """Validate every row; nothing is written."""
    seen: dict[str, int] = {}
    groups_by_name = {g.name.strip().lower(): g for g in Group.objects.all()}
    # Header occupies spreadsheet row 1, so data rows start at 2.
    return [
        _check_row(
            index,
            row,
            request_user=request_user,
            seen=seen,
            groups_by_name=groups_by_name,
        )
        for index, row in enumerate(rows, start=2)
    ]


def check_users_in_bulk(
    rows: list[dict[str, str]],
    *,
    request_user: User,
) -> dict:
    """
    Dry run for the "Kiểm tra" step: one entry per row with the values that
    would be used and the errors. Passwords are never echoed.
    """
    results = []
    for checked in check_rows(rows, request_user=request_user):
        values = checked.values
        results.append(
            {
                "row": checked.row,
                "username": checked.username,
                "email": values["email"],
                "first_name": values["first_name"],
                "last_name": values["last_name"],
                "groups": (
                    [g.name for g in checked.groups]
                    if not checked.errors.get("groups")
                    else split_multi(values["groups"])
                ),
                "is_staff": checked.is_staff,
                "is_superuser": checked.is_superuser,
                "password": "provided" if checked.password else "generated",
                "status": "error" if checked.errors else "ok",
                "errors": checked.errors,
            },
        )
    invalid = sum(1 for r in results if r["status"] == "error")
    return {"valid": len(results) - invalid, "invalid": invalid, "rows": results}


def create_users_in_bulk(
    rows: list[dict[str, str]],
    *,
    request_user: User,
) -> dict:
    """
    Create one user per valid row, isolating failures so a bad row does not
    roll back the good ones. Returns a summary report with per-row results;
    ``generated_password`` is only present when a password was auto-generated.
    """
    results: list[dict] = []
    created = 0

    for checked in check_rows(rows, request_user=request_user):
        entry: dict = {"row": checked.row, "username": checked.username}
        if checked.errors:
            entry.update({"status": "error", "errors": checked.errors})
            results.append(entry)
            continue

        generated_password: str | None = None
        password = checked.password
        if not password:
            password = get_random_string(GENERATED_PASSWORD_LENGTH)
            generated_password = password

        values = checked.values
        user = User(
            username=checked.username,
            email=values["email"],
            first_name=values["first_name"],
            last_name=values["last_name"],
            is_staff=checked.is_staff,
            is_superuser=checked.is_superuser,
            is_active=True,
        )
        user.set_password(password)
        try:
            with transaction.atomic():
                user.save()
                if checked.groups:
                    user.groups.set(checked.groups)
        except IntegrityError:
            entry.update(
                {
                    "status": "error",
                    "errors": {
                        "username": [
                            _("A user with that username already exists."),
                        ],
                    },
                },
            )
            results.append(entry)
            continue
        created += 1
        entry.update(
            {
                "status": "created",
                "user_id": user.id,
                "generated_password": generated_password,
            },
        )
        results.append(entry)

    return {
        "created": created,
        "failed": len(results) - created,
        "results": results,
    }


# --------------------------------------------------------------------------
# Template
# --------------------------------------------------------------------------


def build_user_template() -> bytes:
    """The Excel template of the "Nhập người dùng" dialog."""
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
    wrap = Alignment(wrap_text=True, vertical="top")
    group_names = list(Group.objects.order_by("name").values_list("name", flat=True))

    workbook = Workbook()

    # ---- "Danh mục" ----
    lists = workbook.active
    lists.title = LISTS_SHEET
    list_columns = (("Nhóm", group_names, "permission"), ("Có/Không", [YES, NO], ""))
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

    # ---- "Người dùng": the sheet to fill in ----
    data = workbook.create_sheet(DATA_SHEET, 0)
    workbook.active = 0
    data.append([c.header + (" *" if c.required else "") for c in COLUMNS])
    example = {c.key: c.example for c in COLUMNS}
    if group_names:
        # two groups (when there are) show how several values are typed
        example["groups"] = f"{MULTI_SEPARATOR} ".join(group_names[:2])
    data.append([example[c.key] or None for c in COLUMNS])
    for index, column in enumerate(COLUMNS, start=1):
        cell = data.cell(row=1, column=index)
        cell.font = bold
        cell.fill = fills[column.group]
        data.column_dimensions[cell.column_letter].width = (
            28 if column.key in {"username", "email", "groups"} else 18
        )
    data.freeze_panes = "A2"

    def add_dropdown(key: str, source: str | None, *, strict: bool) -> None:
        column = next(c for c in COLUMNS if c.key == key)
        if source is None:
            # no list to pick from: still say how to type several values
            validation = DataValidation(
                allow_blank=True,
                **input_message(column.values, has_list=False),
            )
        else:
            validation = DataValidation(
                type="list",
                formula1=f"={source}",
                allow_blank=True,
                showErrorMessage=strict,
                errorStyle="stop",
                errorTitle="Giá trị không hợp lệ",
                error="Vui lòng chọn một giá trị trong danh sách.",
                **input_message(column.values),
            )
        index = COLUMNS.index(column) + 1
        letter = get_column_letter(index)
        validation.add(f"{letter}2:{letter}{VALIDATION_LAST_ROW}")
        data.add_data_validation(validation)

    # several groups may be typed (comma separated), so the list only suggests
    add_dropdown("groups", list_ranges["Nhóm"], strict=False)
    add_dropdown("is_staff", list_ranges["Có/Không"], strict=True)
    add_dropdown("is_superuser", list_ranges["Có/Không"], strict=True)

    # ---- "Hướng dẫn" ----
    guide = workbook.create_sheet(GUIDE_SHEET, 1)
    guide.append(["Cột", "Bắt buộc", "Số giá trị", "Cách điền"])
    for cell in guide[1]:
        cell.font = bold
        cell.fill = fills[""]
    for column in COLUMNS:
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
    guide.append([])
    guide.append(
        [
            "Lưu ý",
            "",
            "",
            (
                "Mỗi dòng trong sheet 'Người dùng' là một tài khoản; xóa dòng ví "
                "dụ trước khi tải lên. Cột 'Số giá trị' cho biết ô nhận một "
                "hay nhiều giá trị. Danh sách thả xuống chỉ chọn được MỘT giá "
                "trị mỗi lần; với cột 'Nhiều' hãy gõ các giá trị, cách nhau "
                "bởi dấu phẩy. Không đổi tên cột hay tên sheet. Cột có "
                "dấu * là bắt buộc. Màu của từng dòng trong sheet này trùng màu "
                "tiêu đề cột ở sheet 'Người dùng': xanh dương là thông tin tài "
                "khoản, tím là nhóm và quyền. File mẫu được tạo theo dữ liệu "
                "hiện tại; khi có nhóm mới, hãy tải lại file mẫu. Sau khi tải "
                "file lên, bấm 'Kiểm tra' để xem từng dòng hợp lệ hay lỗi; chỉ "
                "các dòng hợp lệ được tạo tài khoản."
            ),
        ],
    )
    guide.column_dimensions["A"].width = 22
    guide.column_dimensions["B"].width = 10
    guide.column_dimensions["C"].width = 28
    guide.column_dimensions["D"].width = 100
    for row in guide.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = wrap

    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()
