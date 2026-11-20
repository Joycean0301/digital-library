"""
The Vietnamese user guide ("Hướng dẫn sử dụng"), served at ``/huong-dan/``.

Every section is its own page: a Django template in
``documents/templates/huong-dan/pages/<slug>.html`` listed in ``PAGES``.
Assets (css, js, icons, screenshots) live in ``documents/static/huong-dan/``.
The guide is public so the login page can link to it, except the
"Quản trị" pages, which only admins (superuser or staff) can open.

Every link that used to point at docs.paperless-ngx.com points at a section
through ``guide_url()`` (backend) or ``guideLink()`` (frontend), both as
``huong-dan/#<anchor>``; ``guide.js`` sends such a link to the page that
holds the anchor (``ANCHORS``).
"""

from __future__ import annotations

import html
import mimetypes
import re
from dataclasses import dataclass
from dataclasses import field
from pathlib import Path
from urllib.parse import urlencode

from django.conf import settings
from django.http import FileResponse
from django.http import Http404
from django.http import HttpResponseRedirect
from django.http import JsonResponse
from django.shortcuts import render
from django.template.loader import render_to_string
from django.urls import reverse
from django.views import View

GUIDE_DIR = (
    Path(__file__).resolve().parent.parent / "documents" / "static" / "huong-dan"
)
TEMPLATE_DIR = (
    Path(__file__).resolve().parent.parent
    / "documents"
    / "templates"
    / "huong-dan"
    / "pages"
)
GUIDE_PATH = "huong-dan/"
HOME = "gioi-thieu"
SEARCH_FILE = "tim-kiem.json"


@dataclass(frozen=True)
class GuidePage:
    slug: str
    title: str
    group: str
    icon: str
    admin: bool = False
    # (anchor, title) of sections inside the page shown under it in the sidebar
    children: tuple[tuple[str, str], ...] = field(default_factory=tuple)


START = "Bắt đầu"
DOCUMENTS = "Làm việc với tài liệu"
MANAGE = "Quản lý"
ADMIN = "Quản trị"
SUPPORT = "Hỗ trợ"

PAGES: tuple[GuidePage, ...] = (
    GuidePage(HOME, "Giới thiệu", START, "info-circle"),
    GuidePage("dang-nhap", "Đăng nhập, đăng xuất", START, "box-arrow-in-right"),
    GuidePage("giao-dien", "Giao diện chung", START, "window-sidebar"),
    GuidePage("thong-bao", "Thông báo", START, "bell"),
    GuidePage("cai-dat", "Cài đặt cá nhân", START, "gear"),
    GuidePage("tai-lieu", "Danh sách tài liệu", DOCUMENTS, "file-text"),
    GuidePage(
        "chi-tiet-tai-lieu",
        "Chi tiết tài liệu",
        DOCUMENTS,
        "file-earmark-text",
    ),
    GuidePage("tai-len", "Tải tài liệu lên", DOCUMENTS, "cloud-upload"),
    GuidePage("danh-muc-tai-lieu", "Danh mục tài liệu", DOCUMENTS, "folder"),
    GuidePage("phan-tich", "Phân tích", DOCUMENTS, "bar-chart-line"),
    GuidePage("tro-ly-ai", "Trợ lý AI (demo)", DOCUMENTS, "stars"),
    GuidePage("bo-loc-da-luu", "Bộ lọc đã lưu", DOCUMENTS, "funnel"),
    GuidePage("phe-duyet", "Phê duyệt tài liệu", MANAGE, "check-circle"),
    GuidePage("trung-lap", "Tài liệu trùng lặp", MANAGE, "files"),
    GuidePage(
        "thuoc-tinh",
        "Thuộc tính",
        MANAGE,
        "stack",
        children=(("truong-tuy-chinh", "Trường tùy chỉnh"),),
    ),
    GuidePage("thung-rac", "Thùng rác", MANAGE, "trash"),
    GuidePage("nguoi-dung-nhom", "Người dùng & Nhóm", ADMIN, "people", admin=True),
    GuidePage(
        "cau-hinh",
        "Cấu hình hệ thống",
        ADMIN,
        "sliders2-vertical",
        admin=True,
    ),
    GuidePage("tac-vu", "Tác vụ", ADMIN, "list-task", admin=True),
    GuidePage("nhat-ky", "Nhật ký", ADMIN, "text-left", admin=True),
    GuidePage(
        "quan-tri-he-thong",
        "Dành cho quản trị hệ thống",
        ADMIN,
        "hdd-stack",
        admin=True,
        children=(("api", "REST API"), ("nang-cap", "Nâng cấp")),
    ),
    GuidePage("hoi-dap", "Câu hỏi thường gặp", SUPPORT, "question-circle"),
    GuidePage("su-co", "Xử lý sự cố", SUPPORT, "tools"),
)
PAGES_BY_SLUG = {page.slug: page for page in PAGES}


def _collect_anchors() -> dict[str, str]:
    """Every element id of every page -> slug of the page that holds it."""
    anchors: dict[str, str] = {}
    for page in PAGES:
        text = (TEMPLATE_DIR / f"{page.slug}.html").read_text()
        for anchor in re.findall(r'\bid="([^"]+)"', text):
            anchors.setdefault(anchor, page.slug)
    return anchors


ANCHORS = _collect_anchors()


def guide_url(anchor: str = "") -> str:
    """Link to the guide (or one of its sections). Absolute when
    ``PAPERLESS_URL`` is configured, otherwise relative to the site root."""
    base = (getattr(settings, "PAPERLESS_URL", None) or "").rstrip("/")
    url = f"{base}{settings.BASE_URL}{GUIDE_PATH}"
    return f"{url}#{anchor}" if anchor else url


def is_guide_admin(user) -> bool:
    """Who may read the "Quản trị" pages: superusers and staff."""
    return bool(
        user and user.is_authenticated and (user.is_superuser or user.is_staff),
    )


def visible_pages(user) -> list[GuidePage]:
    admin = is_guide_admin(user)
    return [page for page in PAGES if admin or not page.admin]


def _app_title() -> str:
    from paperless.config import GeneralConfig

    title = GeneralConfig().app_title or settings.APP_TITLE
    return title or "Thư viện số"


def _page_url(root: str, slug: str) -> str:
    return root if slug == HOME else f"{root}{slug}/"


def _context(request, current: GuidePage | None) -> dict:
    root = reverse("user_guide", kwargs={"path": ""})
    pages = visible_pages(request.user)
    visible = {page.slug for page in pages}
    groups: list[dict] = []
    for page in pages:
        if not groups or groups[-1]["name"] != page.group:
            groups.append({"name": page.group, "admin": page.admin, "pages": []})
        groups[-1]["pages"].append(
            {"page": page, "url": _page_url(root, page.slug)},
        )
    prev_page = next_page = None
    if current in pages:
        i = pages.index(current)
        if i > 0:
            prev_page = {
                "title": pages[i - 1].title,
                "url": _page_url(root, pages[i - 1].slug),
            }
        if i + 1 < len(pages):
            next_page = {
                "title": pages[i + 1].title,
                "url": _page_url(root, pages[i + 1].slug),
            }
    return {
        "root": root,
        "app_url": settings.BASE_URL,
        "app_title": _app_title(),
        "groups": groups,
        "current": current,
        "prev_page": prev_page,
        "next_page": next_page,
        "is_guide_admin": is_guide_admin(request.user),
        # only pages the reader may open: admin pages stay unlisted
        "anchors": {
            anchor: _page_url(root, slug)
            for anchor, slug in ANCHORS.items()
            if slug in visible
        },
    }


def _search_index(request) -> list[dict]:
    """Plain text of every page the user may read, for the search box."""
    context = _context(request, None)
    entries = []
    for page in visible_pages(request.user):
        body = render_to_string(
            f"huong-dan/pages/{page.slug}.html",
            {**context, "current": page},
            request=request,
        )
        body = body.split("<!--content-->", 2)[1] if "<!--content-->" in body else ""
        text = html.unescape(re.sub(r"<[^>]+>", " ", body))
        entries.append(
            {
                "slug": page.slug,
                "title": page.title,
                "group": page.group,
                "url": context["anchors"].get(page.slug) or context["root"],
                "text": re.sub(r"\s+", " ", text).strip(),
            },
        )
    return entries


class GuideView(View):
    def get(self, request, path: str = ""):
        if path in ("", "index.html"):
            return self._page(request, PAGES_BY_SLUG[HOME])
        if path == SEARCH_FILE:
            response = JsonResponse(_search_index(request), safe=False)
            response["Cache-Control"] = "private, no-cache"
            return response
        slug = path.rstrip("/")
        if slug in PAGES_BY_SLUG:
            if slug == HOME:
                return HttpResponseRedirect(reverse("user_guide", kwargs={"path": ""}))
            if not path.endswith("/"):
                return HttpResponseRedirect(f"{request.path}/")
            return self._page(request, PAGES_BY_SLUG[slug])
        return self._asset(path)

    def _page(self, request, page: GuidePage):
        context = _context(request, page)
        if page.admin and not context["is_guide_admin"]:
            context["login_url"] = (
                f"{settings.LOGIN_URL}?{urlencode({'next': request.get_full_path()})}"
                if not request.user.is_authenticated
                else None
            )
            return render(request, "huong-dan/forbidden.html", context, status=403)
        response = render(request, f"huong-dan/pages/{page.slug}.html", context)
        response["Cache-Control"] = "private, no-cache"
        return response

    def _asset(self, path: str):
        target = (GUIDE_DIR / path).resolve()
        if not target.is_relative_to(GUIDE_DIR.resolve()) or not target.is_file():
            raise Http404
        content_type, _ = mimetypes.guess_type(target.name)
        response = FileResponse(
            target.open("rb"),
            content_type=content_type or "application/octet-stream",
        )
        response["Cache-Control"] = "no-cache"
        return response
