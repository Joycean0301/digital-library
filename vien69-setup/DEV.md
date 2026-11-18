# Thư viện số — Hướng dẫn chạy Dev Mode (auto-reload)

Chế độ dev cho phép **sửa code là tự cập nhật** cho cả Backend (Django) lẫn Frontend (Angular),
khác với `docker compose` production (code đã build cứng, không reload).

> App production dùng image `paperless:local` (gunicorn + frontend đã build). Dev mode chạy
> trực tiếp trên máy: `runserver` (BE tự reload) + `ng serve` (FE hot-reload).

---

## 1. Yêu cầu công cụ (chỉ làm 1 lần)

| Công cụ | Kiểm tra | Ghi chú |
|---|---|---|
| Docker | `docker info` | Để chạy Redis dev |
| uv | `uv --version` | Quản lý deps Python của backend |
| Node 20+ | `node --version` | Đã có sẵn |
| pnpm | `pnpm --version` | Nếu thiếu: `corepack enable && corepack prepare pnpm@latest --activate` |
| ImageMagick | `convert -version` | Tạo ảnh thumbnail cho tài liệu. Nếu thiếu: `sudo apt install imagemagick` |

---

## 2. Cài đặt lần đầu

Chạy tại **thư mục gốc repo** (`digital-library/`):

```bash
# Backend: tạo .venv và cài dependencies Python
uv sync --dev
```

```bash
# Frontend: cài dependencies
cd src-ui && pnpm install && cd ..
```

```bash
# Tạo các thư mục dữ liệu (bắt buộc, nếu không migrate sẽ báo lỗi system check)
mkdir -p data media consume static
```

Cấu hình dev nằm ở file `paperless.conf` tại gốc repo (đã được `.gitignore` bỏ qua).
Nếu chưa có, tạo với nội dung:

```ini
PAPERLESS_DEBUG=YES
PAPERLESS_REDIS=redis://localhost:6379
PAPERLESS_TIME_ZONE=Asia/Ho_Chi_Minh
PAPERLESS_APP_TITLE=Thư viện số
PAPERLESS_SECRET_KEY=dev-only-not-secret-change-in-prod
```

> `PAPERLESS_DEBUG=YES` là mấu chốt: nó tự cho phép CORS/CSRF từ `localhost:4200`
> (Angular dev server) gọi vào API backend ở `localhost:8000`. Dev mode dùng **SQLite**,
> không cần PostgreSQL.

Khởi tạo database + tài khoản admin:

```bash
cd src
uv run python manage.py migrate
uv run python manage.py createsuperuser   # nhập username/mật khẩu, ví dụ admin/admin
cd ..
```

---

## 3. Khởi động Dev Mode

Cần **4 tiến trình**. Mở 3 terminal (hoặc chạy nền) — Redis chạy bằng Docker.

**Redis** (websocket realtime + hàng đợi Celery):

```bash
docker run -d --name paperless-dev-redis -p 6379:6379 docker.io/library/redis:8
```

> Lần sau chỉ cần bật lại: `docker start paperless-dev-redis`

**Terminal 1 — Backend** (API + auto-reload khi sửa `.py`):

```bash
cd src && uv run python manage.py runserver
```

**Terminal 2 — Celery** (xử lý tác vụ nền):

```bash
cd src && uv run celery --app paperless worker -l INFO
```

**Terminal 3 — Frontend** (Angular HMR khi sửa `src-ui/src/`):

```bash
cd src-ui && pnpm start
```

---

## 4. Truy cập

👉 **http://localhost:4200** — đăng nhập bằng tài khoản superuser đã tạo.

| Cổng | Mục đích |
|---|---|
| **4200** | Frontend dev server — **dùng cổng này để có hot-reload** |
| 8000 | API backend (Angular gọi ngầm; mở trực tiếp sẽ ra UI production cũ, không reload) |

**Cách hoạt động:**
- Sửa file `.py` trong `src/` → Django tự khởi động lại (~1–2 giây).
- Sửa `.ts` / `.html` / `.scss` trong `src-ui/src/` → Angular cập nhật trình duyệt tức thì.

---

## 5. Dừng Dev Mode

- Nhấn `Ctrl+C` ở 3 terminal (runserver, celery, ng serve).
- Dừng Redis: `docker stop paperless-dev-redis`

---

## 6. Build lại Frontend

Chạy trong thư mục `src-ui/`:

```bash
cd src-ui
pnpm build --configuration production
pnpm start
```

- `pnpm build --configuration production`: build frontend bản production, đặt vào thư mục static để Django phục vụ ở cổng 8000.
- `pnpm start`: khởi động lại dev server Angular ở cổng 4200.

---

## 7. Chạy test e2e (Playwright)

Cài trình duyệt Chromium cho Playwright (chỉ làm 1 lần):

```bash
cd src-ui
pnpm exec playwright install chromium
```

Chạy test e2e (Playwright tự bật `ng serve` ở cổng 4200, dùng dữ liệu giả nên không cần backend):

```bash
cd src-ui
pnpm playwright test
```

> **Test backend (`uv run pytest`) không dùng `data/` và `media/` của bạn.** `[tool.pytest_env]` trong `pyproject.toml` chuyển chúng sang `/tmp/paperless-pytest`. Lý do: một số test upstream (ví dụ `TestTrashAPI`) không tự cô lập thư mục, nên trước đây chúng đã xóa file gốc và thumbnail thật của tài liệu có id 1 và 2. `src/conftest.py` sẽ dừng test ngay nếu đường dẫn còn trỏ vào repo.

---

## 8. Sự cố thường gặp

| Triệu chứng | Nguyên nhân & cách xử lý |
|---|---|
| `Error: That port is already in use` (8000) | Container production đang chạy. Dừng: `docker stop paperless-webserver-1` (hoặc `cd vien69-setup && docker compose down`). |
| Trang login không gọi được API / lỗi CORS | Thiếu `PAPERLESS_DEBUG=YES` trong `paperless.conf`, hoặc backend chưa chạy. |
| `PAPERLESS_..._DIR ... doesn't exist` khi migrate | Chưa tạo thư mục: `mkdir -p data media consume static`. |
| `Paperless can't find tesseract` | Chỉ ảnh hưởng OCR khi nạp tài liệu mới, không cản dev. Cần OCR tiếng Việt: `sudo apt install tesseract-ocr tesseract-ocr-vie ghostscript poppler-utils`. |
| Thumbnail tài liệu chỉ hiện biểu tượng chung, không có ảnh trang đầu | Thiếu ImageMagick (log có `Unable to make thumbnail with convert`). Cài `sudo apt install imagemagick`, rồi tạo lại: `cd src && uv run python manage.py document_thumbnails`. |
| `pnpm: command not found` | `corepack enable && corepack prepare pnpm@latest --activate` |

---

## 9. Quay lại chạy Production (Docker)

Dừng các tiến trình dev, sau đó:

```bash
cd vien69-setup && docker compose up -d
```
