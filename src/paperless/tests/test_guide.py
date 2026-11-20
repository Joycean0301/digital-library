from __future__ import annotations

import re
from pathlib import Path

from django.test import TestCase
from django.test import override_settings

from paperless.guide import GUIDE_DIR
from paperless.guide import guide_url

ROOT = Path(__file__).resolve().parents[3]
FRONTEND = ROOT / "src-ui" / "src" / "app"
BACKEND = ROOT / "src"


def _ids() -> set[str]:
    return set(re.findall(r'id="([^"]+)"', (GUIDE_DIR / "index.html").read_text()))


class TestGuideView(TestCase):
    def test_index_is_public(self) -> None:
        response = self.client.get("/huong-dan/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "text/html")
        body = b"".join(response.streaming_content).decode()
        self.assertIn("Hướng dẫn sử dụng Thư viện số", body)

    def test_assets(self) -> None:
        response = self.client.get("/huong-dan/img/dang-nhap-1.png")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "image/png")
        response = self.client.get("/huong-dan/guide.css")
        self.assertEqual(response["Content-Type"], "text/css")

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

    def test_images_exist_and_internal_links_resolve(self) -> None:
        html = (GUIDE_DIR / "index.html").read_text()
        images = re.findall(r'src="(img/[^"]+)"', html)
        self.assertTrue(images)
        for image in images:
            self.assertTrue((GUIDE_DIR / image).is_file(), image)
        ids = _ids()
        for anchor in re.findall(r'href="#([^"]+)"', html):
            self.assertIn(anchor, ids)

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
