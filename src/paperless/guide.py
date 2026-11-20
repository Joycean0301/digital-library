"""
The Vietnamese user guide ("Hướng dẫn sử dụng"), served at ``/huong-dan/``.

It is a static page (``documents/static/huong-dan/``) with screenshots, made
for this fork; every link that used to point at docs.paperless-ngx.com now
points at a section of it through ``guide_url()`` (backend) or ``guideLink()``
(frontend). The page is public so the login page can link to it too.
"""

from __future__ import annotations

import mimetypes
from pathlib import Path

from django.conf import settings
from django.http import FileResponse
from django.http import Http404
from django.views import View

GUIDE_DIR = (
    Path(__file__).resolve().parent.parent / "documents" / "static" / "huong-dan"
)
GUIDE_PATH = "huong-dan/"


def guide_url(anchor: str = "") -> str:
    """Link to the guide (or one of its sections). Absolute when
    ``PAPERLESS_URL`` is configured, otherwise relative to the site root."""
    base = (getattr(settings, "PAPERLESS_URL", None) or "").rstrip("/")
    url = f"{base}{settings.BASE_URL}{GUIDE_PATH}"
    return f"{url}#{anchor}" if anchor else url


class GuideView(View):
    def get(self, request, path: str = ""):
        target = (GUIDE_DIR / (path or "index.html")).resolve()
        if target.is_dir():
            target = target / "index.html"
        if not target.is_relative_to(GUIDE_DIR.resolve()) or not target.is_file():
            raise Http404
        content_type, _ = mimetypes.guess_type(target.name)
        response = FileResponse(
            target.open("rb"),
            content_type=content_type or "application/octet-stream",
        )
        response["Cache-Control"] = "no-cache"
        return response
