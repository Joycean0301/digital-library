from datetime import date
from datetime import datetime
from unittest import mock

from django.contrib.auth.models import Permission
from django.contrib.auth.models import User
from django.utils import timezone
from guardian.shortcuts import assign_perm
from rest_framework import status
from rest_framework.test import APITestCase

from documents.models import Correspondent
from documents.models import Document
from documents.models import DocumentType
from documents.models import StoragePath
from documents.models import Tag


class TestAnalyticsApi(APITestCase):
    def setUp(self) -> None:
        self.user = User.objects.create_superuser(username="analytics-admin")
        self.client.force_authenticate(user=self.user)

    def create_document(self, title: str, added: date, **kwargs) -> Document:
        added_at = timezone.make_aware(datetime.combine(added, datetime.min.time()))
        return Document.objects.create(
            title=title,
            checksum=f"checksum-{title}",
            mime_type=kwargs.pop("mime_type", "application/pdf"),
            added=added_at,
            **kwargs,
        )

    @mock.patch("documents.views.timezone.localdate", return_value=date(2026, 8, 19))
    def test_default_period_and_empty_daily_buckets(self, mocked_localdate) -> None:
        self.create_document("included", date(2026, 8, 1))
        self.create_document("excluded", date(2026, 7, 20))

        response = self.client.get("/api/analytics/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            response.data["period"],
            {
                "start": "2026-07-21",
                "end": "2026-08-19",
                "granularity": "day",
            },
        )
        self.assertEqual(response.data["summary"]["documents_total"], 1)
        self.assertEqual(len(response.data["timeline"]), 30)
        self.assertEqual(
            next(
                item
                for item in response.data["timeline"]
                if item["date"] == "2026-08-01"
            )["count"],
            1,
        )
        self.assertEqual(response.data["timeline"][0]["count"], 0)

    def test_filters_and_breakdowns(self) -> None:
        document_type = DocumentType.objects.create(name="Invoice")
        other_type = DocumentType.objects.create(name="Letter")
        correspondent = Correspondent.objects.create(name="Acme")
        storage_path = StoragePath.objects.create(name="Archive", path="archive")
        tag = Tag.objects.create(name="Important")
        included = self.create_document(
            "included",
            date(2026, 8, 10),
            document_type=document_type,
            correspondent=correspondent,
            storage_path=storage_path,
        )
        included.tags.add(tag)
        self.create_document(
            "excluded",
            date(2026, 8, 10),
            document_type=other_type,
            mime_type="text/plain",
        )

        response = self.client.get(
            "/api/analytics/",
            {
                "added__date__gte": "2026-08-01",
                "added__date__lte": "2026-08-19",
                "document_type__id__in": str(document_type.id),
                "correspondent__id__in": str(correspondent.id),
                "tags__id__in": str(tag.id),
                "storage_path__id__in": str(storage_path.id),
            },
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["summary"]["documents_total"], 1)
        self.assertEqual(
            response.data["breakdowns"]["document_types"],
            [{"id": document_type.id, "name": "Invoice", "count": 1}],
        )
        self.assertEqual(
            response.data["breakdowns"]["correspondents"],
            [{"id": correspondent.id, "name": "Acme", "count": 1}],
        )
        self.assertEqual(
            response.data["breakdowns"]["file_formats"],
            [{"mime_type": "application/pdf", "name": "application/pdf", "count": 1}],
        )
        self.assertEqual(
            response.data["distributions"]["tags"],
            {
                "items": [
                    {
                        "id": tag.id,
                        "name": "Important",
                        "color": tag.color,
                        "count": 1,
                    },
                ],
                "other_count": 0,
                "unassigned_count": 0,
                "total_count": 1,
                "category_count": 1,
            },
        )

    def test_monthly_buckets_and_top_five_tie_order(self) -> None:
        for name in ["Zulu", "Echo", "Delta", "Charlie", "Bravo", "Alpha"]:
            document_type = DocumentType.objects.create(name=name)
            self.create_document(
                name,
                date(2026, 1, 15),
                document_type=document_type,
            )

        response = self.client.get(
            "/api/analytics/",
            {
                "added__date__gte": "2026-01-01",
                "added__date__lte": "2026-08-19",
            },
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["period"]["granularity"], "month")
        self.assertEqual(len(response.data["timeline"]), 8)
        self.assertEqual(response.data["timeline"][0]["count"], 6)
        self.assertEqual(response.data["timeline"][1]["count"], 0)
        self.assertEqual(
            [item["name"] for item in response.data["breakdowns"]["document_types"]],
            ["Alpha", "Bravo", "Charlie", "Delta", "Echo"],
        )
        self.assertEqual(
            response.data["distributions"]["document_types"],
            {
                "items": response.data["breakdowns"]["document_types"],
                "other_count": 1,
                "unassigned_count": 0,
                "total_count": 6,
                "category_count": 6,
            },
        )

    def test_tag_distribution_counts_assignments_other_and_untagged(self) -> None:
        tags = [
            Tag.objects.create(name=name, color=color)
            for name, color in [
                ("Alpha", "#111111"),
                ("Bravo", "#222222"),
                ("Charlie", "#333333"),
                ("Delta", "#444444"),
                ("Echo", "#555555"),
                ("Foxtrot", "#666666"),
            ]
        ]
        first = self.create_document("first", date(2026, 8, 10))
        second = self.create_document("second", date(2026, 8, 11))
        self.create_document("untagged", date(2026, 8, 12))
        first.tags.add(tags[0], tags[1])
        second.tags.add(tags[0], *tags[2:])

        response = self.client.get(
            "/api/analytics/",
            {
                "added__date__gte": "2026-08-01",
                "added__date__lte": "2026-08-19",
            },
        )

        distribution = response.data["distributions"]["tags"]
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            [item["name"] for item in distribution["items"]],
            ["Alpha", "Bravo", "Charlie", "Delta", "Echo"],
        )
        self.assertEqual(distribution["items"][0]["count"], 2)
        self.assertEqual(distribution["other_count"], 1)
        self.assertEqual(distribution["unassigned_count"], 1)
        self.assertEqual(distribution["total_count"], 8)
        self.assertEqual(distribution["category_count"], 6)

        filtered_response = self.client.get(
            "/api/analytics/",
            {
                "added__date__gte": "2026-08-01",
                "added__date__lte": "2026-08-19",
                "tags__id__in": str(tags[0].id),
            },
        )
        filtered_distribution = filtered_response.data["distributions"]["tags"]
        self.assertEqual(filtered_response.data["summary"]["documents_total"], 2)
        self.assertEqual(filtered_distribution["items"][0]["count"], 2)
        self.assertEqual(filtered_distribution["total_count"], 7)
        self.assertEqual(filtered_distribution["unassigned_count"], 0)

    def test_granularity_changes_after_ninety_inclusive_days(self) -> None:
        daily_response = self.client.get(
            "/api/analytics/",
            {
                "added__date__gte": "2026-01-01",
                "added__date__lte": "2026-03-31",
            },
        )
        monthly_response = self.client.get(
            "/api/analytics/",
            {
                "added__date__gte": "2026-01-01",
                "added__date__lte": "2026-04-01",
            },
        )

        self.assertEqual(daily_response.data["period"]["granularity"], "day")
        self.assertEqual(len(daily_response.data["timeline"]), 90)
        self.assertEqual(monthly_response.data["period"]["granularity"], "month")
        self.assertEqual(len(monthly_response.data["timeline"]), 4)

    def test_inbox_count_excludes_document_versions(self) -> None:
        inbox = Tag.objects.create(name="Inbox", is_inbox_tag=True)
        root = self.create_document("root", date(2026, 8, 1))
        root.tags.add(inbox)
        child = self.create_document(
            "child",
            date(2026, 8, 2),
            root_document=root,
            version_index=2,
        )
        child.tags.add(inbox)

        response = self.client.get(
            "/api/analytics/",
            {
                "added__date__gte": "2026-08-01",
                "added__date__lte": "2026-08-19",
            },
        )

        self.assertEqual(response.data["summary"]["documents_total"], 1)
        self.assertEqual(response.data["summary"]["documents_inbox"], 1)
        self.assertEqual(
            response.data["distributions"]["tags"]["items"][0]["count"],
            1,
        )
        self.assertEqual(response.data["distributions"]["tags"]["total_count"], 1)

    def test_permissions_and_global_statistics_permission(self) -> None:
        owner = User.objects.create_user(username="owner")
        viewer = User.objects.create_user(username="viewer")
        owned = self.create_document("owned", date(2026, 8, 1), owner=owner)
        unowned = self.create_document("unowned", date(2026, 8, 1))
        visible_tag = Tag.objects.create(name="Visible")
        unowned.tags.add(visible_tag)
        assign_perm("view_document", viewer, owned)
        self.client.force_authenticate(user=viewer)

        response = self.client.get(
            "/api/analytics/",
            {
                "added__date__gte": "2026-08-01",
                "added__date__lte": "2026-08-19",
            },
        )
        self.assertEqual(response.data["summary"]["documents_total"], 2)

        hidden = self.create_document(
            "hidden",
            date(2026, 8, 1),
            owner=User.objects.create_user(username="other-owner"),
        )
        hidden_tag = Tag.objects.create(name="Hidden")
        hidden.tags.add(hidden_tag)
        self.assertNotEqual(hidden.owner, viewer)
        response = self.client.get(
            "/api/analytics/",
            {
                "added__date__gte": "2026-08-01",
                "added__date__lte": "2026-08-19",
            },
        )
        self.assertEqual(response.data["summary"]["documents_total"], 2)
        self.assertEqual(
            response.data["distributions"]["tags"]["category_count"],
            1,
        )

        viewer.user_permissions.add(
            Permission.objects.get(codename="view_global_statistics"),
        )
        viewer = User.objects.get(pk=viewer.pk)
        self.client.force_authenticate(user=viewer)
        response = self.client.get(
            "/api/analytics/",
            {
                "added__date__gte": "2026-08-01",
                "added__date__lte": "2026-08-19",
            },
        )
        self.assertEqual(response.data["summary"]["documents_total"], 3)
        self.assertEqual(
            response.data["distributions"]["tags"]["category_count"],
            2,
        )

    def test_invalid_period_and_filter_ids(self) -> None:
        invalid_date = self.client.get(
            "/api/analytics/",
            {"added__date__gte": "not-a-date"},
        )
        reversed_period = self.client.get(
            "/api/analytics/",
            {
                "added__date__gte": "2026-08-20",
                "added__date__lte": "2026-08-19",
            },
        )
        invalid_ids = self.client.get(
            "/api/analytics/",
            {"tags__id__in": "1,nope"},
        )

        self.assertEqual(invalid_date.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(reversed_period.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(invalid_ids.status_code, status.HTTP_400_BAD_REQUEST)
