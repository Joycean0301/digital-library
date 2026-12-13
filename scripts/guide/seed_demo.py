"""
Seed the throw-away demo environment used for the user-guide screenshots.

Run by ``scripts/guide/run.sh`` with ``manage.py shell``, inside a temporary
PAPERLESS_DATA_DIR / MEDIA_ROOT, never against a real database. Documents are
generated as PDFs with real Vietnamese text and consumed synchronously.
Demo passwords are random and written to $GUIDE_ENV/credentials.json only.
"""

import json
import os
import secrets
import shutil
import tempfile
from datetime import timedelta
from pathlib import Path

from django.contrib.auth.models import Group
from django.contrib.auth.models import User
from django.core.management import call_command
from django.utils import timezone
from fpdf import FPDF

from documents import bulk_edit
from documents.approvals import document_needs_approval
from documents.citations import normalize_citation
from documents.data_models import ConsumableDocument
from documents.data_models import DocumentMetadataOverrides
from documents.data_models import DocumentSource
from documents.models import Correspondent
from documents.models import CustomField
from documents.models import Document
from documents.models import DocumentType
from documents.models import DocumentView
from documents.models import Note
from documents.models import SavedView
from documents.models import SavedViewFilterRule
from documents.models import Tag
from documents.models import UiSettings
from documents.notifications import notify_review_result
from documents.tasks import consume_file

ENV_DIR = Path(os.environ["GUIDE_ENV"])
FONT_DIR = Path("/usr/share/fonts/truetype/dejavu")

UI_SETTINGS = {
    "language": "vi-VN",
    "tour-complete": True,
    "dark-mode": {"use-system": False, "enabled": False},
    "update-checking": {"enabled": False},
}


def make_user(username, *, first, last, superuser=False, groups=()):
    password = secrets.token_urlsafe(18)
    if superuser:
        user = User.objects.create_superuser(username=username, password=password)
    else:
        user = User.objects.create_user(username=username, password=password)
    user.first_name, user.last_name = first, last
    user.email = f"{username}@vien69.example"
    user.save()
    user.groups.add(*groups)
    UiSettings.objects.update_or_create(user=user, defaults={"settings": UI_SETTINGS})
    return user, password


def make_pdf(path: Path, title: str, paragraphs: list[str]) -> None:
    pdf = FPDF(format="A4")
    pdf.add_font("DejaVu", "", str(FONT_DIR / "DejaVuSans.ttf"))
    pdf.add_font("DejaVu", "B", str(FONT_DIR / "DejaVuSans-Bold.ttf"))
    pdf.set_margins(22, 22, 22)
    for page in range(2):
        pdf.add_page()
        pdf.set_font("DejaVu", "B", 11)
        pdf.cell(0, 6, "VIỆN 69 — THƯ VIỆN SỐ", new_x="LMARGIN", new_y="NEXT")
        pdf.ln(6)
        pdf.set_font("DejaVu", "B", 16)
        pdf.multi_cell(0, 9, title if page == 0 else f"{title} (tiếp theo)", align="C")
        pdf.ln(6)
        pdf.set_font("DejaVu", "", 11.5)
        for paragraph in paragraphs:
            pdf.multi_cell(0, 6.5, paragraph)
            pdf.ln(3)
    pdf.output(str(path))


def consume(path: Path, owner: User, **overrides) -> Document:
    temp = Path(tempfile.mkdtemp(dir=os.environ["PAPERLESS_SCRATCH_DIR"]))
    target = temp / path.name
    shutil.copy(path, target)
    view_groups = overrides.pop("view_groups", None)
    result = consume_file.apply(
        kwargs={
            "input_doc": ConsumableDocument(
                source=DocumentSource.WebUI,
                original_file=target,
            ),
            "overrides": DocumentMetadataOverrides(
                owner_id=owner.pk,
                needs_approval=document_needs_approval(owner),
                view_groups=view_groups,
                **overrides,
            ),
        },
    )
    result.get(propagate=True)
    return Document.objects.order_by("-pk").first()


LOREM = (
    "Căn cứ nhu cầu thực tế và kế hoạch công tác năm 2024, các bên thống nhất "
    "các nội dung dưới đây. Mọi thay đổi phải được lập thành văn bản và có chữ "
    "ký của đại diện hợp pháp của các bên."
)

DOCS = [
    {
        "file": "hop-dong-thiet-bi-2024.pdf",
        "title": "Hợp đồng mua bán thiết bị văn phòng số 15/2024",
        "type": "Hợp đồng",
        "corr": "Công ty CP Thiết bị Hà Nội",
        "tags": ["Quan trọng", "2024"],
        "text": [
            "Hợp đồng mua bán thiết bị văn phòng số 15 năm 2024 giữa Viện 69 và "
            "Công ty cổ phần Thiết bị Hà Nội. Bên bán cung cấp máy in, máy tính, "
            "bàn ghế và các thiết bị khác theo phụ lục đính kèm.",
            "Thời hạn giao hàng là ba mươi ngày kể từ ngày ký. Giá trị hợp đồng là "
            "năm trăm triệu đồng, thanh toán làm hai đợt bằng chuyển khoản.",
            LOREM,
        ],
        "asn": 101,
        "number": "15/2024/HĐMB",
    },
    {
        "file": "phu-luc-hop-dong.pdf",
        "title": "Phụ lục 01 — Danh mục thiết bị",
        "type": "Hợp đồng",
        "corr": "Công ty CP Thiết bị Hà Nội",
        "tags": ["2024"],
        "text": [
            "Phụ lục kèm theo hợp đồng số 15/2024: danh mục gồm 20 máy tính để "
            "bàn, 5 máy in laser, 30 bộ bàn ghế làm việc và 2 máy chiếu.",
            LOREM,
        ],
        "parent_of": 0,
    },
    {
        "file": "bao-cao-uav.pdf",
        "title": "Báo cáo kết quả nghiên cứu bầy UAV tìm kiếm cứu nạn",
        "type": "Báo cáo",
        "corr": "Viện Khoa học Kỹ thuật",
        "tags": ["Nội bộ"],
        "text": [
            "Báo cáo kết quả nghiên cứu khoa học về thuật toán điều khiển bầy máy "
            "bay không người lái trong tìm kiếm cứu nạn. Nhóm tác giả đề xuất "
            "phương pháp phân chia vùng tìm kiếm và đánh giá trên mô phỏng.",
            "Kết quả cho thấy thời gian bao phủ khu vực giảm 35% so với phương "
            "pháp truyền thống, đồng thời tăng độ tin cậy khi mất kết nối.",
        ],
        "asn": 102,
    },
    {
        "file": "cong-van-dao-tao.pdf",
        "title": "Công văn số 125 về kế hoạch đào tạo năm 2025",
        "type": "Công văn",
        "corr": "Bộ Quốc phòng",
        "tags": ["Cần xử lý"],
        "text": [
            "Về việc xây dựng kế hoạch đào tạo, bồi dưỡng cán bộ năm 2025. Đề nghị "
            "các đơn vị đăng ký nhu cầu đào tạo trước ngày 30 tháng 11.",
            LOREM,
        ],
        "number": "125/CV-BQP",
    },
    {
        "file": "bai-bao-swarm.pdf",
        "title": "Điều khiển phân tán cho bầy robot di động",
        "type": "Bài báo khoa học",
        "corr": "Trường Đại học Bách khoa",
        "tags": ["Nội bộ", "2024"],
        "text": [
            "Bài báo trình bày một thuật toán điều khiển phân tán cho bầy robot "
            "di động, dựa trên đồng thuận và tránh va chạm. Thực nghiệm trên 12 "
            "robot cho thấy hệ hội tụ ổn định trong môi trường có vật cản.",
            "Từ khóa: robot bầy đàn, điều khiển phân tán, đồng thuận.",
        ],
        "citation": {
            "type": "article-journal",
            "title": "Điều khiển phân tán cho bầy robot di động",
            "author": [
                {"family": "Nguyễn", "given": "Văn An"},
                {"family": "Trần", "given": "Thị Lan"},
            ],
            "issued": {"date-parts": [[2024]]},
            "container-title": "Tạp chí Khoa học và Công nghệ",
            "volume": "62",
            "issue": "3",
            "page": "45-58",
        },
    },
    {
        "file": "quy-che-thu-vien.pdf",
        "title": "Quy chế quản lý tài liệu số",
        "type": "Công văn",
        "corr": "Viện Khoa học Kỹ thuật",
        "tags": ["Quan trọng", "Nội bộ"],
        "text": [
            "Quy chế quy định việc tải lên, phê duyệt, phân quyền, lưu trữ và khai "
            "thác tài liệu trên hệ thống Thư viện số của Viện 69.",
            "Tài liệu do cán bộ tải lên phải được người phê duyệt kiểm tra trước "
            "khi được chia sẻ. Tài liệu bị từ chối được chuyển vào thùng rác.",
        ],
    },
]


def run() -> dict:
    call_command("setup_default_groups")
    normal = Group.objects.get(name="Người dùng thông thường")
    approver_group = Group.objects.get(name="Người phê duyệt")
    office = Group.objects.create(name="Phòng Hành chính")

    admin, admin_pw = make_user("quantri", first="Minh", last="Lê", superuser=True)
    approver, approver_pw = make_user(
        "pheduyet",
        first="Lan",
        last="Trần",
        groups=[approver_group, office],
    )
    staff, staff_pw = make_user(
        "nhanvien",
        first="An",
        last="Nguyễn Văn",
        groups=[normal, office],
    )
    make_user("nhanvien2", first="Bình", last="Phạm", groups=[normal])

    for name in ("Bộ Quốc phòng", "Công ty CP Thiết bị Hà Nội"):
        Correspondent.objects.create(name=name)
    for name in ("Viện Khoa học Kỹ thuật", "Trường Đại học Bách khoa"):
        Correspondent.objects.create(name=name)
    for name in ("Hợp đồng", "Báo cáo", "Công văn", "Bài báo khoa học"):
        DocumentType.objects.create(name=name)
    for name, color in (
        ("Quan trọng", "#d63333"),
        ("2024", "#3a7bd5"),
        ("Nội bộ", "#2e9d5b"),
        ("Cần xử lý", "#e0a800"),
    ):
        Tag.objects.create(name=name, color=color)
    number_field = CustomField.objects.create(
        name="Số hiệu văn bản",
        data_type=CustomField.FieldDataType.STRING,
    )
    CustomField.objects.create(
        name="Mức độ mật",
        data_type=CustomField.FieldDataType.SELECT,
        extra_data={
            "select_options": [
                {"id": "thuong", "label": "Thường"},
                {"id": "mat", "label": "Mật"},
            ],
        },
    )

    pdf_dir = ENV_DIR / "pdf"
    pdf_dir.mkdir(exist_ok=True)
    all_groups = [normal.pk, approver_group.pk, office.pk]
    created: list[Document] = []
    for spec in DOCS:
        path = pdf_dir / spec["file"]
        make_pdf(path, spec["title"], spec["text"])
        document = consume(
            path,
            admin,
            title=spec["title"],
            document_type_id=DocumentType.objects.get(name=spec["type"]).pk,
            correspondent_id=Correspondent.objects.get(name=spec["corr"]).pk,
            tag_ids=[Tag.objects.get(name=t).pk for t in spec["tags"]],
            asn=spec.get("asn"),
            view_groups=all_groups,
        )
        if "parent_of" in spec:
            document.parent = created[spec["parent_of"]]
        if "citation" in spec:
            document.citation = normalize_citation(spec["citation"])
        document.save()
        if "number" in spec:
            document.custom_fields.create(field=number_field, value_text=spec["number"])
        created.append(document)

    Note.objects.create(
        document=created[0],
        note="Đã đối chiếu với phụ lục, chờ bàn giao đợt 1.",
        user=admin,
    )

    # "recently viewed": the admin opened a few documents earlier, so the
    # documents list (sorted by recently viewed by default) shows them first
    now = timezone.now()
    for index, minutes in ((3, 5), (0, 90), (5, 60 * 26)):
        if index < len(created):
            DocumentView.objects.create(
                user=admin,
                document=created[index],
                last_viewed=now - timedelta(minutes=minutes),
            )

    # uploads by a normal user: they need approval; like the single upload of
    # the web UI they are shared with the uploader's groups
    staff_groups = [normal.pk, office.pk]
    pending_path = pdf_dir / "de-xuat-mua-sam.pdf"
    make_pdf(
        pending_path,
        "Đề xuất mua sắm vật tư quý IV",
        [
            "Phòng Hành chính đề xuất mua sắm vật tư văn phòng cho quý IV gồm "
            "giấy in, mực in và văn phòng phẩm, tổng kinh phí dự kiến 25 triệu "
            "đồng.",
            LOREM,
        ],
    )
    consume(
        pending_path,
        staff,
        title="Đề xuất mua sắm vật tư quý IV",
        view_groups=staff_groups,
    )

    duplicate_path = pdf_dir / "hop-dong-thiet-bi-ban-sao.pdf"
    make_pdf(
        duplicate_path,
        "Hợp đồng mua bán thiết bị văn phòng số 15/2024",
        [
            text.replace("ba mươi", "bốn mươi lăm").replace("năm trăm", "sáu trăm")
            for text in DOCS[0]["text"]
        ],
    )
    consume(
        duplicate_path,
        staff,
        title="Hợp đồng thiết bị (bản scan lại)",
        view_groups=staff_groups,
    )

    rejected_path = pdf_dir / "tai-lieu-nhap.pdf"
    make_pdf(rejected_path, "Bản nháp báo cáo tháng", [LOREM])
    rejected = consume(
        rejected_path,
        staff,
        title="Bản nháp báo cáo tháng 10",
        view_groups=staff_groups,
    )
    rejected.approval_status = Document.ApprovalStatus.REJECTED
    rejected.approval_by = approver
    rejected.approval_at = timezone.now()
    rejected.rejection_reason = "Bản nháp chưa có chữ ký, vui lòng tải bản chính thức."
    rejected.save()
    notify_review_result(rejected, approver)
    bulk_edit.delete([rejected.pk])

    view = SavedView.objects.create(
        name="Hợp đồng quan trọng",
        owner=admin,
        sort_field="created",
        sort_reverse=True,
    )
    settings = admin.ui_settings.settings
    settings["saved-views"] = {
        "sidebar-views-visible-ids": [view.pk],
        "sidebar-views-show-count": True,
    }
    admin.ui_settings.save()
    SavedViewFilterRule.objects.create(
        saved_view=view,
        rule_type=6,  # has tags (all)
        value=str(Tag.objects.get(name="Quan trọng").pk),
    )

    return {
        "quantri": admin_pw,
        "pheduyet": approver_pw,
        "nhanvien": staff_pw,
    }


credentials = run()
(ENV_DIR / "credentials.json").write_text(json.dumps(credentials))
print("Demo data ready:", Document.objects.count(), "documents")
