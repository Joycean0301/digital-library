#!/usr/bin/env bash
# Regenerate the screenshots of the user guide (src/documents/static/huong-dan/img).
#
# Builds a throw-away demo environment under $GUIDE_ENV (default
# /tmp/thu-vien-so-guide): its own data/media/consume dirs and SQLite DB, so the
# real dev database is never touched. Needs Redis (docker container
# paperless-dev-redis) and a production frontend build (done here).
#
#   scripts/guide/run.sh            # seed + capture
#   SKIP_BUILD=1 scripts/guide/run.sh   # reuse the existing frontend build
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export GUIDE_ENV="${GUIDE_ENV:-/tmp/thu-vien-so-guide}"
export GUIDE_PORT="${GUIDE_PORT:-8100}"

export PAPERLESS_DATA_DIR="$GUIDE_ENV/data"
export PAPERLESS_MEDIA_ROOT="$GUIDE_ENV/media"
export PAPERLESS_CONSUMPTION_DIR="$GUIDE_ENV/consume"
export PAPERLESS_SCRATCH_DIR="$GUIDE_ENV/scratch"
export PAPERLESS_REDIS="${PAPERLESS_REDIS:-redis://localhost:6379/5}"
export PAPERLESS_DEBUG=YES
export PAPERLESS_OCR_MODE=skip
export PAPERLESS_OCR_LANGUAGE=vie+eng
export PAPERLESS_DUPLICATE_THRESHOLD=80
export PAPERLESS_URL="http://localhost:$GUIDE_PORT"

rm -rf "$GUIDE_ENV"
mkdir -p "$PAPERLESS_DATA_DIR" "$PAPERLESS_MEDIA_ROOT" "$PAPERLESS_CONSUMPTION_DIR" "$PAPERLESS_SCRATCH_DIR"

docker start paperless-dev-redis >/dev/null

if [ -z "${SKIP_BUILD:-}" ]; then
  (cd "$ROOT/src-ui" && pnpm build --configuration production >/dev/null)
fi

cd "$ROOT/src"
uv run python manage.py migrate --no-input >/dev/null
uv run python manage.py shell < "$ROOT/scripts/guide/seed_demo.py"

uv run python manage.py runserver "$GUIDE_PORT" --noreload >"$GUIDE_ENV/server.log" 2>&1 &
SERVER_PID=$!
trap 'kill $SERVER_PID 2>/dev/null || true' EXIT
for _ in $(seq 60); do
  curl -sf -o /dev/null "http://localhost:$GUIDE_PORT/accounts/login/" && break
  sleep 1
done

cd "$ROOT/src-ui"
mkdir -p "$ROOT/src/documents/static/huong-dan/img"
GUIDE_BASE_URL="http://localhost:$GUIDE_PORT" npx playwright test -c scripts/guide/playwright.config.ts "$@"
echo "Screenshots written to src/documents/static/huong-dan/img/"
