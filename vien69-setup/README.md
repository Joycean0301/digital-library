# Thư viện số - Hướng dẫn sử dụng

## 1. Build Docker Image

Di chuyển vào thư mục `paperless-ngx`:

```bash
cd paperless-ngx
```

Build image:

```bash
docker build --file Dockerfile --tag paperless:local .
```

---

## 2. Chạy hệ thống

Di chuyển vào thư mục `vien69-setup`:

```bash
cd vien69-setup
```

Khởi động các service:

```bash
docker compose up -d
```

---

## 3. Một số lệnh thường dùng

Xem trạng thái service:

```bash
docker compose ps
```

Xem log:

```bash
docker compose logs -f
```

Dừng hệ thống:

```bash
docker compose down
```

Khởi động lại:

```bash
docker compose restart
```

---

## Cấu trúc thư mục

```text

paperless-ngx/      # Source code Paperless-ngx
└── vien69-setup/       # Docker Compose để chạy hệ thống
```

## Quy trình nhanh

```bash
cd paperless-ngx
docker build --file Dockerfile --tag paperless:local .

cd ../vien69-setup
docker compose up -d
```
