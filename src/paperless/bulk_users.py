"""
Bulk user provisioning: parse a CSV/XLSX file of users and create the accounts.

Supported columns (header row, case-insensitive):
    username      (required)
    email
    first_name
    last_name
    groups        (existing group names, separated by ``;``)
    is_staff      (truthy: 1/true/yes/x)
    is_superuser  (truthy: 1/true/yes/x)
    password      (optional; if empty a strong password is generated)

Rows are processed independently: a failing row (e.g. a duplicate username)
is reported but does not prevent the other rows from being created.
"""

from __future__ import annotations

import csv
import io

from django.contrib.auth.models import Group
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.utils.crypto import get_random_string

GENERATED_PASSWORD_LENGTH = 16
GROUP_SEPARATOR = ";"
_TRUTHY = {"1", "true", "yes", "y", "x", "on", "✓"}


class BulkUserRowError(Exception):
    """A per-row validation error carrying DRF-style ``{field: [messages]}``."""

    def __init__(self, errors: dict[str, list[str]]) -> None:
        self.errors = errors
        super().__init__(str(errors))


def _to_bool(value: str | None) -> bool:
    return str(value or "").strip().lower() in _TRUTHY


def _normalise_headers(headers) -> list[str]:
    return [str(h).strip().lower() if h is not None else "" for h in headers]


def _parse_csv(data: bytes) -> list[dict[str, str]]:
    # utf-8-sig transparently strips a BOM that spreadsheet apps often add.
    text = data.decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(text))
    rows: list[dict[str, str]] = []
    for raw in reader:
        row = {
            (key or "").strip().lower(): (value or "").strip()
            for key, value in raw.items()
            if key is not None
        }
        if any(row.values()):
            rows.append(row)
    return rows


def _parse_xlsx(data: bytes) -> list[dict[str, str]]:
    from openpyxl import load_workbook

    workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    worksheet = workbook.active
    row_iter = worksheet.iter_rows(values_only=True)
    try:
        headers = _normalise_headers(next(row_iter))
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
        raise ValueError(f"Could not read the uploaded file: {exc}") from exc
    raise ValueError("Unsupported file type. Please upload a .csv or .xlsx file.")


def _resolve_groups(raw: str) -> list[Group]:
    names = [name.strip() for name in raw.split(GROUP_SEPARATOR) if name.strip()]
    groups: list[Group] = []
    for name in names:
        group = Group.objects.filter(name__iexact=name).first()
        if group is None:
            raise BulkUserRowError({"groups": [f"Group '{name}' does not exist."]})
        groups.append(group)
    return groups


def _build_user(
    row: dict[str, str],
    *,
    request_user: User,
) -> tuple[User, str | None, list[Group]]:
    username = row.get("username", "").strip()
    if not username:
        raise BulkUserRowError({"username": ["This field is required."]})
    if User.objects.filter(username__iexact=username).exists():
        raise BulkUserRowError(
            {"username": ["A user with that username already exists."]},
        )

    is_staff = _to_bool(row.get("is_staff"))
    is_superuser = _to_bool(row.get("is_superuser"))
    if (is_staff or is_superuser) and not request_user.is_superuser:
        raise BulkUserRowError(
            {
                "permissions": [
                    "Only a superuser can create staff or superuser accounts.",
                ],
            },
        )

    provided_password = row.get("password", "").strip()
    generated_password: str | None = None
    if provided_password:
        try:
            validate_password(provided_password)
        except DjangoValidationError as exc:
            raise BulkUserRowError({"password": list(exc.messages)}) from exc
        password = provided_password
    else:
        password = get_random_string(GENERATED_PASSWORD_LENGTH)
        generated_password = password

    groups = _resolve_groups(row.get("groups", ""))

    user = User(
        username=username,
        email=row.get("email", "").strip(),
        first_name=row.get("first_name", "").strip(),
        last_name=row.get("last_name", "").strip(),
        is_staff=is_staff,
        is_superuser=is_superuser,
        is_active=True,
    )
    user.set_password(password)
    return user, generated_password, groups


def create_users_in_bulk(
    rows: list[dict[str, str]],
    *,
    request_user: User,
) -> dict:
    """
    Create one user per row, isolating failures so a bad row does not roll
    back the good ones. Returns a summary report with per-row results;
    ``generated_password`` is only present when a password was auto-generated.
    """
    results: list[dict] = []
    created = 0

    # Header occupies spreadsheet row 1, so data rows start at 2.
    for index, row in enumerate(rows, start=2):
        entry: dict = {"row": index, "username": row.get("username", "").strip()}
        try:
            user, generated_password, groups = _build_user(
                row,
                request_user=request_user,
            )
            with transaction.atomic():
                user.save()
                if groups:
                    user.groups.set(groups)
            created += 1
            entry.update(
                {
                    "status": "created",
                    "user_id": user.id,
                    "generated_password": generated_password,
                },
            )
        except BulkUserRowError as exc:
            entry.update({"status": "error", "errors": exc.errors})
        results.append(entry)

    return {
        "created": created,
        "failed": len(results) - created,
        "results": results,
    }
