"""
Feature gate for mail import (IMAP mail accounts, mail rules, processed mail).

This product does not import documents from mailboxes, so the feature is hidden
from the UI and, unless ``settings.MAIL_ENABLED`` is on, every write to mail
data through the API is rejected and mail is never fetched. The app and its
tables are kept: workflows reference ``MailRule`` and the ``.eml`` parser,
exporter and serializers import from this app. Sending documents by e-mail
(SMTP) is a separate feature and is not affected.
"""

from __future__ import annotations

from django.conf import settings
from django.utils.translation import gettext_lazy as _

MAIL_DISABLED_MESSAGE = _("Mail is disabled.")


def mail_enabled() -> bool:
    return bool(getattr(settings, "MAIL_ENABLED", False))
