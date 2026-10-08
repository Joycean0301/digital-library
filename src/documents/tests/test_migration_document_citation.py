from documents.tests.utils import TestMigrations


class TestDocumentCitationMigration(TestMigrations):
    migrate_from = "0024_document_approval"
    migrate_to = "0025_document_citation"

    def setUpBeforeMigration(self, apps) -> None:
        Document = apps.get_model("documents", "Document")
        self.document_id = Document.objects.create(
            title="Existing document",
            checksum="existing-document-checksum",
        ).pk

    def test_existing_document_has_null_citation(self) -> None:
        Document = self.apps.get_model("documents", "Document")

        document = Document.objects.get(pk=self.document_id)

        self.assertIsNone(document.citation)
