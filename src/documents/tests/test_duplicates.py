from __future__ import annotations

from unittest import mock

from django.contrib.auth.models import Permission
from django.contrib.auth.models import User
from django.test import TestCase
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from documents.duplicates import check_duplicates_on_consumption
from documents.duplicates import find_similar_documents
from documents.duplicates import record_duplicates
from documents.models import Document
from documents.models import DocumentDuplicate
from documents.tests.utils import DirectoriesMixin

CONTRACT = (
    "Hợp đồng mua bán thiết bị văn phòng số 15 năm 2024 giữa Viện 69 và công "
    "ty cổ phần thiết bị Hà Nội. Bên bán cung cấp máy in, máy tính, bàn ghế "
    "và các thiết bị khác theo phụ lục đính kèm. Thời hạn giao hàng là ba mươi "
    "ngày kể từ ngày ký. Giá trị hợp đồng là năm trăm triệu đồng, thanh toán "
    "làm hai đợt bằng chuyển khoản."
)
CONTRACT_EDITED = CONTRACT.replace("ba mươi", "bốn mươi lăm").replace(
    "năm trăm",
    "sáu trăm",
)
REPORT = (
    "Báo cáo kết quả nghiên cứu khoa học về thuật toán điều khiển bầy máy bay "
    "không người lái trong tìm kiếm cứu nạn. Nhóm tác giả đề xuất phương pháp "
    "phân chia vùng tìm kiếm và đánh giá trên mô phỏng với nhiều kịch bản."
)

_counter = 0


def _doc(content: str = "", **kwargs) -> Document:
    global _counter
    _counter += 1
    kwargs.setdefault("checksum", f"checksum-{_counter}")
    return Document.objects.create(
        title=kwargs.pop("title", f"doc {_counter}"),
        content=content,
        mime_type="application/pdf",
        **kwargs,
    )


class TestFindDuplicates(DirectoriesMixin, TestCase):
    def test_identical_file_is_100(self) -> None:
        old = _doc(REPORT, checksum="same")
        new = _doc("", checksum="other", archive_checksum="same")
        self.assertEqual(find_similar_documents(new), [(old.pk, 100.0)])

    def test_similar_text_is_reported(self) -> None:
        old = _doc(CONTRACT)
        _doc(REPORT)
        new = _doc(CONTRACT_EDITED)
        matches = find_similar_documents(new)
        self.assertEqual([m[0] for m in matches], [old.pk])
        self.assertGreaterEqual(matches[0][1], 80)
        self.assertLess(matches[0][1], 100)

    def test_different_and_short_texts_are_ignored(self) -> None:
        _doc(REPORT)
        _doc("ngắn")
        self.assertEqual(find_similar_documents(_doc(CONTRACT)), [])
        self.assertEqual(find_similar_documents(_doc("ngắn")), [])

    def test_trash_and_versions_are_skipped(self) -> None:
        trashed = _doc(CONTRACT)
        trashed.delete()
        root = _doc(REPORT)
        _doc(CONTRACT, root_document=root)
        self.assertEqual(find_similar_documents(_doc(CONTRACT)), [])

    def test_threshold_comes_from_settings(self) -> None:
        _doc(CONTRACT)
        new = _doc(CONTRACT_EDITED)
        with override_settings(DUPLICATE_THRESHOLD=99.9):
            self.assertEqual(find_similar_documents(new), [])

    def test_record_does_not_duplicate_pairs(self) -> None:
        old = _doc(CONTRACT)
        new = _doc(CONTRACT_EDITED)
        self.assertEqual(len(record_duplicates(new)), 1)
        self.assertEqual(record_duplicates(new), [])
        # the reverse direction is the same pair
        self.assertEqual(record_duplicates(old), [])
        pair = DocumentDuplicate.objects.get()
        self.assertEqual(pair.new_document, new)
        self.assertEqual(pair.existing_document, old)

    def test_ignored_pair_is_not_reported_again(self) -> None:
        old = _doc(CONTRACT)
        new = _doc(CONTRACT_EDITED)
        DocumentDuplicate.objects.create(
            new_document=new,
            existing_document=old,
            similarity=90,
            status=DocumentDuplicate.Status.IGNORED,
        )
        self.assertEqual(record_duplicates(new), [])

    def test_consumption_handler(self) -> None:
        old = _doc(CONTRACT)
        new = _doc(CONTRACT_EDITED)
        check_duplicates_on_consumption(sender=None, document=new)
        self.assertTrue(
            DocumentDuplicate.objects.filter(
                new_document=new,
                existing_document=old,
            ).exists(),
        )
        # versions are not checked, and errors never escape
        version = _doc(CONTRACT, root_document=old)
        check_duplicates_on_consumption(sender=None, document=version)
        self.assertFalse(
            DocumentDuplicate.objects.filter(new_document=version).exists(),
        )
        with mock.patch(
            "documents.duplicates.record_duplicates",
            side_effect=RuntimeError("boom"),
        ):
            check_duplicates_on_consumption(sender=None, document=new)


class TestDuplicateApi(DirectoriesMixin, APITestCase):
    def setUp(self) -> None:
        super().setUp()
        self.user = User.objects.create_user(username="user1")
        self.user.user_permissions.add(
            *Permission.objects.filter(
                codename__in=["view_document", "delete_document"],
            ),
        )
        self.client.force_authenticate(self.user)
        self.old = _doc(CONTRACT, owner=self.user, title="Cũ")
        self.new = _doc(CONTRACT_EDITED, owner=self.user, title="Mới")
        self.pair = DocumentDuplicate.objects.create(
            new_document=self.new,
            existing_document=self.old,
            similarity=91.5,
        )

    def test_list_and_count(self) -> None:
        response = self.client.get("/api/duplicates/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["count"], 1)
        row = response.data["results"][0]
        self.assertEqual(row["new_document"]["id"], self.new.pk)
        self.assertEqual(row["new_document"]["title"], "Mới")
        self.assertEqual(row["new_document"]["owner_username"], "user1")
        self.assertEqual(row["existing_document"]["id"], self.old.pk)
        self.assertEqual(row["similarity"], 91.5)
        self.assertEqual(
            self.client.get("/api/duplicates/count/").data,
            {"count": 1},
        )

    def test_only_pairs_with_both_documents_visible(self) -> None:
        other = User.objects.create_user(username="other")
        hidden = _doc(CONTRACT, owner=other)
        DocumentDuplicate.objects.create(
            new_document=self.new,
            existing_document=hidden,
            similarity=95,
        )
        self.assertEqual(self.client.get("/api/duplicates/count/").data["count"], 1)

    def test_requires_view_document(self) -> None:
        self.client.force_authenticate(User.objects.create_user(username="nobody"))
        self.assertEqual(
            self.client.get("/api/duplicates/").status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_ignore(self) -> None:
        response = self.client.post(f"/api/duplicates/{self.pair.pk}/ignore/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.pair.refresh_from_db()
        self.assertEqual(self.pair.status, DocumentDuplicate.Status.IGNORED)
        self.assertEqual(self.pair.resolved_by, self.user)
        self.assertEqual(self.client.get("/api/duplicates/count/").data["count"], 0)

    def test_delete_one_side_moves_it_to_trash(self) -> None:
        third = _doc(CONTRACT, owner=self.user)
        other_pair = DocumentDuplicate.objects.create(
            new_document=third,
            existing_document=self.new,
            similarity=88,
        )
        response = self.client.post(
            f"/api/duplicates/{self.pair.pk}/delete_document/",
            {"document": self.new.pk},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse(Document.objects.filter(pk=self.new.pk).exists())
        self.assertTrue(Document.deleted_objects.filter(pk=self.new.pk).exists())
        self.assertTrue(Document.objects.filter(pk=self.old.pk).exists())
        self.assertEqual(response.data["status"], DocumentDuplicate.Status.RESOLVED)
        # pairs of the trashed document (this one and others) are gone
        self.assertFalse(
            DocumentDuplicate.objects.filter(
                pk__in=[self.pair.pk, other_pair.pk],
            ).exists(),
        )
        self.assertEqual(self.client.get("/api/duplicates/count/").data["count"], 0)

    def test_delete_rejects_foreign_document_and_missing_permission(self) -> None:
        stranger = _doc(REPORT, owner=self.user)
        response = self.client.post(
            f"/api/duplicates/{self.pair.pk}/delete_document/",
            {"document": stranger.pk},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        viewer = User.objects.create_user(username="viewer")
        viewer.user_permissions.add(Permission.objects.get(codename="view_document"))
        self.old.owner = None
        self.old.save()
        self.new.owner = None
        self.new.save()
        self.client.force_authenticate(viewer)
        response = self.client.post(
            f"/api/duplicates/{self.pair.pk}/delete_document/",
            {"document": self.new.pk},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(Document.objects.filter(pk=self.new.pk).exists())

    def test_filters(self) -> None:
        third = _doc(CONTRACT, owner=self.user)
        second = DocumentDuplicate.objects.create(
            new_document=third,
            existing_document=self.new,
            similarity=85,
        )
        # only the new side matches: self.new is the existing side of `second`
        response = self.client.get(
            f"/api/duplicates/?new_document__id__in={self.new.pk}",
        )
        self.assertEqual(
            [r["id"] for r in response.data["results"]],
            [self.pair.pk],
        )
        response = self.client.get(
            f"/api/duplicates/?new_document__id__in={self.new.pk},{third.pk}",
        )
        self.assertEqual(response.data["count"], 2)
        response = self.client.get(f"/api/duplicates/?id={second.pk}")
        self.assertEqual([r["id"] for r in response.data["results"]], [second.pk])
        self.assertEqual(
            self.client.get(
                f"/api/duplicates/count/?new_document__id__in={third.pk}",
            ).data,
            {"count": 1},
        )
        # values that are not numbers are ignored
        response = self.client.get("/api/duplicates/?id=abc&new_document__id__in=x")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["count"], 2)
