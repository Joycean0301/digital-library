from __future__ import annotations

import re
from pathlib import Path

from django.contrib.auth.models import User
from django.test import TestCase
from django.test import override_settings

from paperless.guide import ANCHORS
from paperless.guide import GUIDE_DIR
from paperless.guide import PAGES
from paperless.guide import TEMPLATE_DIR
from paperless.guide import guide_url

ROOT = Path(__file__).resolve().parents[3]
FRONTEND = ROOT / "src-ui" / "src" / "app"
BACKEND = ROOT / "src"


def _ids() -> set[str]:
    return set(ANCHORS)


def _page_html(slug: str) -> str:
    return (TEMPLATE_DIR / f"{slug}.html").read_text()


ADMIN_SLUGS = {page.slug for page in PAGES if page.admin}


class TestGuideView(TestCase):
    def test_index_is_public(self) -> None:
        response = self.client.get("/huong-dan/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "text/html; charset=utf-8")
        body = response.content.decode()
        self.assertIn("<title>Hướng dẫn sử dụng · Thư viện số</title>", body)

    def test_assets(self) -> None:
        response = self.client.get("/huong-dan/img/dang-nhap-1.png")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "image/png")
        response = self.client.get("/huong-dan/guide.css")
        self.assertEqual(response["Content-Type"], "text/css")
        response = self.client.get("/huong-dan/icons.svg")
        self.assertEqual(response["Content-Type"], "image/svg+xml")

    def test_missing_and_traversal(self) -> None:
        self.assertEqual(self.client.get("/huong-dan/nope.png").status_code, 404)
        for path in (
            "../../paperless/settings/__init__.py",
            "img/../../logo_vien69.png",
        ):
            self.assertEqual(
                self.client.get(f"/huong-dan/{path}").status_code,
                404,
                path,
            )


class TestGuideUrl(TestCase):
    @override_settings(PAPERLESS_URL=None, BASE_URL="/")
    def test_relative(self) -> None:
        self.assertEqual(guide_url(), "/huong-dan/")
        self.assertEqual(guide_url("api"), "/huong-dan/#api")

    @override_settings(PAPERLESS_URL="https://tvs.vien69.vn/", BASE_URL="/app/")
    def test_absolute(self) -> None:
        self.assertEqual(
            guide_url("thung-rac"),
            "https://tvs.vien69.vn/app/huong-dan/#thung-rac",
        )


class TestGuideContent(TestCase):
    """Every section the code links to must exist in the guide."""

    def test_backend_anchors_exist(self) -> None:
        anchors = set()
        for path in BACKEND.rglob("*.py"):
            if "tests" in path.parts or "migrations" in path.parts:
                continue
            anchors |= set(
                re.findall(r"guide_url\(\s*[\"']([\w-]+)[\"']", path.read_text()),
            )
        anchors |= set(
            re.findall(
                r"huong-dan/#([\w-]+)",
                (BACKEND / "paperless" / "settings" / "__init__.py").read_text()
                + (BACKEND / "documents" / "templates" / "index.html").read_text(),
            ),
        )
        self.assertTrue(anchors)
        self.assertEqual(anchors - _ids(), set())

    def test_frontend_anchors_exist(self) -> None:
        anchors = set()
        for path in FRONTEND.rglob("*"):
            if path.suffix not in {".html", ".ts"} or path.name.endswith(".spec.ts"):
                continue
            text = path.read_text()
            anchors |= set(re.findall(r'infoLink="([\w-]+)"', text))
            anchors |= set(re.findall(r"infoLink: '([\w-]+)'", text))
        config_keys = re.findall(
            r"config_key: '([A-Z_]+)'",
            (FRONTEND / "data" / "paperless-config.ts").read_text(),
        )
        anchors |= {f"cau-hinh-{key}" for key in config_keys}
        self.assertGreater(len(config_keys), 10)
        self.assertEqual(anchors - _ids(), set())

    def test_every_page_has_a_template_and_admin_pages_are_the_admin_group(
        self,
    ) -> None:
        self.assertEqual(
            {p.name.removesuffix(".html") for p in TEMPLATE_DIR.glob("*.html")},
            {page.slug for page in PAGES},
        )
        self.assertEqual(
            ADMIN_SLUGS,
            {
                "nguoi-dung-nhom",
                "cau-hinh",
                "tac-vu",
                "nhat-ky",
                "quan-tri-he-thong",
            },
        )

    def test_images_exist_and_internal_links_resolve(self) -> None:
        images = 0
        for page in PAGES:
            html = _page_html(page.slug)
            ids_here = set(re.findall(r'\bid="([^"]+)"', html))
            for image in re.findall(r'src="\{\{ root \}\}(img/[^"]+)"', html):
                images += 1
                self.assertTrue((GUIDE_DIR / image).is_file(), image)
            for anchor in re.findall(r'href="#([^"]+)"', html):
                self.assertIn(anchor, ids_here, page.slug)
            for slug, anchor in re.findall(
                r'href="\{\{ root \}\}([\w-]*)/?(?:#([\w-]+))?"',
                html,
            ):
                slug = slug or "gioi-thieu"
                self.assertIn(slug, {p.slug for p in PAGES}, page.slug)
                if anchor:
                    self.assertEqual(ANCHORS.get(anchor), slug, anchor)
        self.assertGreater(images, 30)

    def test_no_upstream_docs_links_left(self) -> None:
        offenders = []
        for base, suffixes in (
            (BACKEND, {".py", ".html"}),
            (FRONTEND, {".ts", ".html"}),
        ):
            for path in base.rglob("*"):
                if (
                    path.suffix in suffixes
                    and "tests" not in path.parts
                    and not path.name.endswith(".spec.ts")
                    and "static" not in path.parts
                    and path.name != "guide.py"
                    and "docs.paperless-ngx.com" in path.read_text(errors="ignore")
                ):
                    offenders.append(str(path.relative_to(ROOT)))
        self.assertEqual(offenders, [])


class TestGuidePages(TestCase):
    def setUp(self) -> None:
        self.superuser = User.objects.create_superuser(username="admin")
        self.staff = User.objects.create_user(username="staff", is_staff=True)
        self.normal = User.objects.create_user(username="normal")

    def _get(self, url: str, user: User | None = None):
        self.client.logout()
        if user:
            self.client.force_login(user)
        return self.client.get(url)

    def test_home_header_and_sidebar_for_anonymous(self) -> None:
        response = self._get("/huong-dan/")
        self.assertEqual(response.status_code, 200)
        body = response.content.decode()
        # header like the app: plain (not bold) app title, then the guide title
        header = body.split("<header", 1)[1].split("</header>", 1)[0]
        self.assertIn('<span class="app-title">Thư viện số</span>', header)
        self.assertNotIn("<strong>", header)
        self.assertNotIn("<b>", header)
        self.assertIn("Đăng nhập", header)
        sidebar = body.split('<nav class="sidebar"', 1)[1].split("</nav>", 1)[0]
        self.assertIn("Làm việc với tài liệu", sidebar)
        self.assertIn('href="/huong-dan/thung-rac/"', sidebar)
        # no admin group, no admin page links, not even as home cards
        self.assertNotIn("Quản trị", sidebar)
        for slug in ADMIN_SLUGS:
            self.assertNotIn(f"/huong-dan/{slug}/", body, slug)

    def test_regular_page(self) -> None:
        response = self._get("/huong-dan/thung-rac/", self.normal)
        self.assertEqual(response.status_code, 200)
        body = response.content.decode()
        self.assertIn('<section id="thung-rac">', body)
        self.assertIn('class="active" aria-current="page"', body)
        self.assertIn("normal", body.split("</header>", 1)[0])
        # the pager links the neighbours
        self.assertIn('href="/huong-dan/trung-lap/"', body)

    def test_admin_pages_hidden_from_non_admins(self) -> None:
        for user in (None, self.normal):
            for slug in ADMIN_SLUGS:
                response = self._get(f"/huong-dan/{slug}/", user)
                self.assertEqual(response.status_code, 403, (slug, user))
                body = response.content.decode()
                self.assertIn("chỉ dành cho quản trị viên", body)
                self.assertNotIn(f'<section id="{slug}">', body)
        login = self._get("/huong-dan/cau-hinh/").content.decode()
        self.assertIn("next=%2Fhuong-dan%2Fcau-hinh%2F", login)

    def test_admin_pages_for_superuser_and_staff(self) -> None:
        for user in (self.superuser, self.staff):
            response = self._get("/huong-dan/cau-hinh/", user)
            self.assertEqual(response.status_code, 200)
            body = response.content.decode()
            self.assertIn('id="cau-hinh-PAPERLESS_OCR_LANGUAGE"', body)
            self.assertIn("nav-group-admin", body)
            self.assertIn('href="/huong-dan/quan-tri-he-thong/#api"', body)

    def test_every_page_renders_for_admin(self) -> None:
        for page in PAGES:
            url = (
                "/huong-dan/"
                if page.slug == "gioi-thieu"
                else f"/huong-dan/{page.slug}/"
            )
            response = self._get(url, self.superuser)
            self.assertEqual(response.status_code, 200, page.slug)
            self.assertIn(f'<section id="{page.slug}">', response.content.decode())

    def test_redirects(self) -> None:
        response = self._get("/huong-dan/thung-rac")
        self.assertRedirects(response, "/huong-dan/thung-rac/", target_status_code=200)
        response = self._get("/huong-dan/gioi-thieu/")
        self.assertRedirects(response, "/huong-dan/", target_status_code=200)

    def test_anchor_map_points_old_links_to_pages(self) -> None:
        body = self._get("/huong-dan/").content.decode()
        self.assertIn('id="guide-anchors"', body)
        self.assertEqual(ANCHORS["cau-hinh-PAPERLESS_OCR_LANGUAGE"], "cau-hinh")
        self.assertEqual(ANCHORS["truong-tuy-chinh"], "thuoc-tinh")
        self.assertEqual(ANCHORS["su-co-uuid"], "quan-tri-he-thong")
        self.assertIn('"thung-rac": "/huong-dan/thung-rac/"', body)

    def test_search_index_respects_admin(self) -> None:
        entries = self._get("/huong-dan/tim-kiem.json", self.normal).json()
        slugs = {e["slug"] for e in entries}
        self.assertIn("thung-rac", slugs)
        self.assertEqual(slugs & ADMIN_SLUGS, set())
        trash = next(e for e in entries if e["slug"] == "thung-rac")
        self.assertEqual(trash["url"], "/huong-dan/thung-rac/")
        self.assertIn("khôi phục", trash["text"].lower())
        self.assertNotIn("<", trash["text"])

        entries = self._get("/huong-dan/tim-kiem.json", self.superuser).json()
        self.assertTrue({e["slug"] for e in entries} >= ADMIN_SLUGS)
