"""
Keep the whole test suite away from the developer's real library.

``[tool.pytest_env]`` points DATA_DIR / MEDIA_ROOT / CONSUMPTION_DIR /
SCRATCH_DIR at /tmp/paperless-pytest, so tests that don't use
``DirectoriesMixin`` (several upstream ones) can't create or delete files in
./data or ./media. This file makes sure those folders exist and refuses to run
if the settings still point inside the repository.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from django.conf import settings

REPO_ROOT = Path(__file__).resolve().parent.parent


def _inside_repo(path: Path) -> bool:
    return Path(path).resolve().is_relative_to(REPO_ROOT)


@pytest.fixture(scope="session", autouse=True)
def isolated_test_directories() -> None:
    guarded = {
        "DATA_DIR": settings.DATA_DIR,
        "MEDIA_ROOT": settings.MEDIA_ROOT,
        "CONSUMPTION_DIR": settings.CONSUMPTION_DIR,
        "SCRATCH_DIR": settings.SCRATCH_DIR,
    }
    leaking = {name: path for name, path in guarded.items() if _inside_repo(path)}
    if leaking:
        pytest.exit(
            f"Refusing to run tests against the real library: {leaking}. "
            "Check [tool.pytest_env] in pyproject.toml.",
            returncode=1,
        )

    for path in (
        settings.DATA_DIR,
        settings.LOGGING_DIR,
        settings.ORIGINALS_DIR,
        settings.ARCHIVE_DIR,
        settings.THUMBNAIL_DIR,
        settings.CONSUMPTION_DIR,
        settings.SCRATCH_DIR,
    ):
        Path(path).mkdir(parents=True, exist_ok=True)
