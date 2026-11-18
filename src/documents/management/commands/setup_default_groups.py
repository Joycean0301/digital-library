import logging

from django.contrib.auth.models import Group
from django.contrib.auth.models import Permission
from django.core.management.base import BaseCommand
from django.db import transaction

logger = logging.getLogger("paperless.management.groups")

# All referenced models live in the "documents" app, so codenames are unique
# there and can be looked up by codename alone (scoped to the app for safety).
APP_LABEL = "documents"

# Baseline for someone who uploads and reads documents but does NOT approve.
# Their uploads still go through the approval queue (no bypass permission).
NORMAL_USER_PERMISSIONS = [
    # Documents: view / upload / edit metadata (no delete)
    "view_document",
    "add_document",
    "change_document",
    # Pick / create the taxonomy needed while uploading
    "view_tag",
    "add_tag",
    "view_correspondent",
    "add_correspondent",
    "view_documenttype",
    "view_customfield",
    # Personal saved searches: full control (they own them)
    "view_savedview",
    "add_savedview",
    "change_savedview",
    "delete_savedview",
    # Notes on documents
    "view_note",
    "add_note",
    # See processing status of their own uploads
    "view_paperlesstask",
    # Required for the UI to persist per-user settings
    "view_uisettings",
    "add_uisettings",
    "change_uisettings",
]

# Reviewers get everything a normal user has, plus the right to approve/reject.
APPROVER_PERMISSIONS = [
    *NORMAL_USER_PERMISSIONS,
    "approve_document",
    # Reviewers usually need the file itself; normal users do not get it.
    "download_document",
]

GROUPS = {
    "Người dùng thông thường": NORMAL_USER_PERMISSIONS,
    "Người phê duyệt": APPROVER_PERMISSIONS,
}


class Command(BaseCommand):
    help = (
        "Creates (or updates) the default permission groups:\n"
        '  "Người dùng thông thường" — upload & read, uploads await approval\n'
        '  "Người phê duyệt"         — the above plus approve/reject and download\n'
        "Safe to run repeatedly: each group's permissions are synced exactly."
    )

    @transaction.atomic
    def handle(self, *args, **options) -> None:
        for group_name, codenames in GROUPS.items():
            group, created = Group.objects.get_or_create(name=group_name)

            permissions = []
            missing = []
            for codename in codenames:
                perm = Permission.objects.filter(
                    codename=codename,
                    content_type__app_label=APP_LABEL,
                ).first()
                if perm is None:
                    missing.append(codename)
                else:
                    permissions.append(perm)

            # set() replaces the group's permissions, so re-running is idempotent.
            group.permissions.set(permissions)

            verb = "Created" if created else "Updated"
            self.stdout.write(
                self.style.SUCCESS(
                    f'{verb} group "{group_name}" with {len(permissions)} '
                    f"permission(s).",
                ),
            )
            if missing:
                self.stdout.write(
                    self.style.WARNING(
                        f"  Skipped unknown permission codename(s): "
                        f"{', '.join(missing)}",
                    ),
                )
