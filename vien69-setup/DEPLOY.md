# Triển khai Thư viện số sang máy Windows (offline qua USB)

Quy trình: build image trên Linux → đóng gói + checksum → chép sang USB → kiểm tra checksum trên Windows → nạp image → chạy và kiểm tra.

Image ứng dụng: `paperless:2.0.0`. Hai image `redis:8` và `postgres:18` **không** đóng gói; máy Windows phải có mạng để tải chúng ở lần chạy đầu, hoặc đã có sẵn.

---

## 1. Build và đóng gói (Linux)

Chạy ở thư mục gốc của repo:

```bash
cd /home/joycean/Documents/SELF/digital-library
```

```bash
docker build --file Dockerfile --tag paperless:2.0.0 .
```

```bash
mkdir -p ~/thu-vien-so-export && docker save paperless:2.0.0 | gzip > ~/thu-vien-so-export/paperless-2.0.0.tar.gz
```

Chép kèm thư mục cấu hình (`docker-compose.yml`, `docker-compose.env`…):

```bash
cp -r vien69-setup ~/thu-vien-so-export/
```

## 2. Tạo file checksum (Linux)

```bash
cd ~/thu-vien-so-export && sha256sum paperless-2.0.0.tar.gz > paperless-2.0.0.tar.gz.sha256 && cat paperless-2.0.0.tar.gz.sha256
```

Ghi lại chuỗi hash để đối chiếu ở bước 4.

## 3. Chép sang USB (Linux)

```bash
cp -r ~/thu-vien-so-export /media/$USER/<TEN_USB>/ && sync
```

- Đợi `sync` chạy xong rồi mới rút USB.
- File image thường lớn hơn 4 GB: USB phải định dạng **exFAT** hoặc **NTFS** (FAT32 không chứa được file trên 4 GB).

## 4. Kiểm tra checksum (Windows, PowerShell)

Mở PowerShell trong thư mục `thu-vien-so-export` trên USB:

```powershell
Get-FileHash .\paperless-2.0.0.tar.gz -Algorithm SHA256
```

```powershell
Get-Content .\paperless-2.0.0.tar.gz.sha256
```

Hai chuỗi phải giống nhau (Windows in chữ hoa, Linux in chữ thường, không sao). So sánh tự động:

```powershell
$expected = (Get-Content .\paperless-2.0.0.tar.gz.sha256).Split(' ')[0]
$actual = (Get-FileHash .\paperless-2.0.0.tar.gz -Algorithm SHA256).Hash
if ($actual -eq $expected) { "OK - checksum khop" } else { "LOI - checksum khac, hay chep lai file" }
```

## 5. Nạp image vào Docker (Windows)

Docker Desktop phải đang chạy:

```powershell
docker version
```

```powershell
docker load -i .\paperless-2.0.0.tar.gz
```

```powershell
docker images paperless
```

`docker-compose.yml` đang dùng `image: paperless:local`. Chọn **một** trong hai cách:

- Sửa dòng đó trong `vien69-setup\docker-compose.yml` thành `image: paperless:2.0.0`, hoặc
- Gán thêm tag cũ cho image vừa nạp:

  ```powershell
  docker tag paperless:2.0.0 paperless:local
  ```

## 6. Cấu hình và khởi động (Windows)

Sửa `vien69-setup\docker-compose.env` trước khi chạy:

- `PAPERLESS_URL`: địa chỉ người dùng sẽ truy cập, ví dụ `http://192.168.1.10:8000`.
- `PAPERLESS_SECRET_KEY`: **đổi** sang một chuỗi ngẫu nhiên mới cho máy triển khai (không dùng lại khóa có sẵn trong repo).
- `PAPERLESS_TIME_ZONE`: giữ `Asia/Ho_Chi_Minh`.
- Mật khẩu Postgres (`POSTGRES_PASSWORD` trong `docker-compose.yml`) nên đổi khỏi giá trị mặc định.

```powershell
cd .\vien69-setup
```

```powershell
docker compose up -d
```

Lần đầu: tạo tài khoản quản trị tối cao:

```powershell
docker compose exec webserver python3 manage.py createsuperuser
```

Tạo các nhóm quyền mặc định (Người dùng thông thường, Người phê duyệt):

```powershell
docker compose exec webserver python3 manage.py setup_default_groups
```

Mở trình duyệt: `http://localhost:8000` (hướng dẫn sử dụng: `http://localhost:8000/huong-dan/`).

## 7. Kiểm tra trạng thái (Windows)

Các container có đang chạy không (cột STATUS phải là `Up`, webserver có `(healthy)`):

```powershell
docker compose ps
```

Xem log (Ctrl+C để thoát):

```powershell
docker compose logs -f webserver
```

```powershell
docker compose logs --tail 100 db broker
```

Kiểm tra web có trả lời không (mong đợi `StatusCode : 200`):

```powershell
Invoke-WebRequest -UseBasicParsing http://localhost:8000/accounts/login/ | Select-Object StatusCode
```

```powershell
Invoke-WebRequest -UseBasicParsing http://localhost:8000/huong-dan/ | Select-Object StatusCode
```

Kiểm tra cấu hình Django và kết nối DB:

```powershell
docker compose exec webserver python3 manage.py check
```

```powershell
docker compose exec webserver python3 manage.py showmigrations documents
```

Kiểm tra Redis (mong đợi `PONG`) và Postgres (mong đợi `accepting connections`):

```powershell
docker compose exec broker redis-cli ping
```

```powershell
docker compose exec db pg_isready -U paperless
```

Tài nguyên đang dùng (CPU, RAM) và dung lượng Docker:

```powershell
docker stats --no-stream
```

```powershell
docker system df
```

Cổng 8000 có bị chương trình khác chiếm không:

```powershell
Get-NetTCPConnection -LocalPort 8000 -ErrorAction SilentlyContinue
```

Image đang chạy đúng phiên bản chưa:

```powershell
docker compose images
```

## 8. Vận hành thường ngày (Windows)

```powershell
docker compose restart webserver
```

```powershell
docker compose down
```

```powershell
docker compose up -d
```

`docker compose down` **không** xóa dữ liệu (DB và tài liệu nằm trong các volume `pgdata`, `data`, `media`). **Không** dùng `docker compose down -v` nếu không muốn mất dữ liệu.

Sao lưu tài liệu và dữ liệu ra thư mục `vien69-setup\export`:

```powershell
docker compose exec webserver document_exporter ../export
```

## 9. Cập nhật lên phiên bản mới

1. Trên Linux build tag mới (ví dụ `paperless:2.1.0`), làm lại bước 1–3 với tên file mới.
2. Trên Windows: kiểm tra checksum, `docker load`, sửa `image:` trong `docker-compose.yml` (hoặc `docker tag`).
3. Sao lưu (mục 8), rồi:

   ```powershell
   docker compose up -d
   ```

   Migration chạy tự động khi container khởi động. Kiểm tra lại bằng các lệnh ở mục 7.

## Xử lý sự cố nhanh

| Hiện tượng | Kiểm tra |
|---|---|
| `docker load` báo lỗi / file hỏng | Checksum ở bước 4 có khớp không; chép lại file |
| `docker compose up` báo `pull access denied for paperless` | Image chưa nạp hoặc sai tag: `docker images paperless`, xem lại bước 5 |
| Không tải được `redis` / `postgres` | Máy chưa có mạng; nạp hai image này từ máy khác bằng `docker save` / `docker load` |
| Web không mở được | `docker compose ps`, `docker compose logs webserver`, cổng 8000 có bị chiếm không |
| Lỗi CSRF khi đăng nhập từ máy khác | `PAPERLESS_URL` trong `docker-compose.env` phải đúng địa chỉ truy cập; rồi `docker compose up -d` |
