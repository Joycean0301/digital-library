from __future__ import annotations

from django.contrib.auth.models import Permission
from django.contrib.auth.models import User
from guardian.shortcuts import assign_perm
from rest_framework import status
from rest_framework.test import APITestCase

from documents.models import Document
from documents.tests.utils import DirectoriesMixin


class TestDocumentRelationshipsApi(DirectoriesMixin, APITestCase):
    """
    Tests for the parent/child document relationship feature.

    A document may have at most one ``parent``. Its ``children`` are the
    documents pointing back at it, and ``related`` documents are the siblings
    that share the same parent (derived, never stored).
    """

    def setUp(self) -> None:
        super().setUp()
        self.user = User.objects.create_superuser(username="temp_admin")
        self.client.force_authenticate(user=self.user)

    def _make_doc(self, title: str, *, parent: Document | None = None) -> Document:
        return Document.objects.create(
            title=title,
            checksum=title,
            mime_type="application/pdf",
            parent=parent,
        )

    def test_set_parent_via_patch(self) -> None:
        parent = self._make_doc("Main document")
        child = self._make_doc("Appendix A")

        resp = self.client.patch(
            f"/api/documents/{child.pk}/",
            {"parent": parent.pk},
            format="json",
        )

        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        child.refresh_from_db()
        self.assertEqual(child.parent_id, parent.pk)

    def test_clear_parent(self) -> None:
        parent = self._make_doc("Main document")
        child = self._make_doc("Appendix A", parent=parent)

        resp = self.client.patch(
            f"/api/documents/{child.pk}/",
            {"parent": None},
            format="json",
        )

        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        child.refresh_from_db()
        self.assertIsNone(child.parent_id)

    def test_children_and_related_serialized_on_detail(self) -> None:
        parent = self._make_doc("Main document")
        child_a = self._make_doc("Appendix A", parent=parent)
        child_b = self._make_doc("Appendix B", parent=parent)

        # Parent lists its children
        resp = self.client.get(f"/api/documents/{parent.pk}/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        child_ids = {c["id"] for c in resp.data["children"]}
        self.assertEqual(child_ids, {child_a.pk, child_b.pk})
        self.assertEqual(resp.data["related"], [])

        # A child sees its parent and its sibling as "related"
        resp = self.client.get(f"/api/documents/{child_a.pk}/")
        self.assertEqual(resp.data["parent"], parent.pk)
        related_ids = {r["id"] for r in resp.data["related"]}
        self.assertEqual(related_ids, {child_b.pk})

    def test_cannot_be_own_parent(self) -> None:
        doc = self._make_doc("Self")

        resp = self.client.patch(
            f"/api/documents/{doc.pk}/",
            {"parent": doc.pk},
            format="json",
        )

        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        doc.refresh_from_db()
        self.assertIsNone(doc.parent_id)

    def test_cannot_create_parent_cycle(self) -> None:
        a = self._make_doc("A")
        b = self._make_doc("B", parent=a)  # B is child of A

        # Trying to make A a child of B would create a cycle A -> B -> A
        resp = self.client.patch(
            f"/api/documents/{a.pk}/",
            {"parent": b.pk},
            format="json",
        )

        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        a.refresh_from_db()
        self.assertIsNone(a.parent_id)

    def test_would_create_parent_cycle_helper(self) -> None:
        a = self._make_doc("A")
        b = self._make_doc("B", parent=a)
        c = self._make_doc("C", parent=b)

        # a -> (parent) would cycle if pointed at any descendant
        self.assertTrue(a.would_create_parent_cycle(a))
        self.assertTrue(a.would_create_parent_cycle(b))
        self.assertTrue(a.would_create_parent_cycle(c))
        # b can point at an unrelated doc without cycling
        unrelated = self._make_doc("Unrelated")
        self.assertFalse(b.would_create_parent_cycle(unrelated))

    def test_deleting_parent_orphans_children(self) -> None:
        parent = self._make_doc("Main document")
        child = self._make_doc("Appendix A", parent=parent)

        # Hard delete the parent row; SET_NULL should keep the child
        Document.objects.filter(pk=parent.pk).delete()

        child.refresh_from_db()
        self.assertIsNone(child.parent_id)

    def test_cannot_link_to_parent_without_view_permission(self) -> None:
        # A non-superuser who cannot view the target parent
        regular = User.objects.create_user(username="regular")
        regular.user_permissions.add(
            Permission.objects.get(codename="change_document"),
            Permission.objects.get(codename="view_document"),
        )
        hidden_parent = self._make_doc("Hidden parent")
        hidden_parent.owner = self.user
        hidden_parent.save()

        child = self._make_doc("Child")
        child.owner = regular
        child.save()
        assign_perm("change_document", regular, child)
        assign_perm("view_document", regular, child)

        self.client.force_authenticate(user=regular)
        resp = self.client.patch(
            f"/api/documents/{child.pk}/",
            {"parent": hidden_parent.pk},
            format="json",
        )

        self.assertIn(
            resp.status_code,
            (status.HTTP_400_BAD_REQUEST, status.HTTP_403_FORBIDDEN),
        )
        child.refresh_from_db()
        self.assertIsNone(child.parent_id)

    def test_related_excludes_documents_without_view_permission(self) -> None:
        regular = User.objects.create_user(username="regular2")
        regular.user_permissions.add(
            Permission.objects.get(codename="view_document"),
        )
        parent = self._make_doc("Main document")
        parent.owner = regular
        parent.save()
        assign_perm("view_document", regular, parent)

        visible_sibling = self._make_doc("Visible sibling", parent=parent)
        visible_sibling.owner = regular
        visible_sibling.save()
        assign_perm("view_document", regular, visible_sibling)

        current = self._make_doc("Current", parent=parent)
        current.owner = regular
        current.save()
        assign_perm("view_document", regular, current)

        # Sibling the regular user may NOT view: owned by the admin, no
        # object-level permission granted to the regular user.
        hidden = self._make_doc("Hidden sibling", parent=parent)
        hidden.owner = self.user
        hidden.save()

        self.client.force_authenticate(user=regular)
        resp = self.client.get(f"/api/documents/{current.pk}/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        related_ids = {r["id"] for r in resp.data["related"]}
        self.assertEqual(related_ids, {visible_sibling.pk})
