import pytest
from django.core.exceptions import ValidationError

from documents.citations import CitationStyle
from documents.citations import format_citation
from documents.citations import normalize_citation
from documents.data_models import DocumentMetadataOverrides
from documents.tests.factories import DocumentFactory


def test_normalize_citation_normalizes_doi_and_whitespace() -> None:
    citation = normalize_citation(
        {
            "type": "article-journal",
            "title": "  A useful article  ",
            "author": [{"given": " Ada ", "family": " Lovelace "}],
            "issued": {"date-parts": [[2024]]},
            "DOI": "https://doi.org/10.1234/example",
        },
    )

    assert citation == {
        "type": "article-journal",
        "title": "A useful article",
        "author": [{"given": "Ada", "family": "Lovelace"}],
        "issued": {"date-parts": [[2024]]},
        "DOI": "10.1234/example",
    }


@pytest.mark.parametrize(
    "citation",
    [
        {},
        {"type": "webpage", "title": "Title"},
        {"type": "book", "title": ""},
        {"type": "book", "title": "Title", "author": [{}]},
        {
            "type": "book",
            "title": "Title",
            "issued": {"date-parts": [[0]]},
        },
        {
            "type": "book",
            "title": "Title",
            "issued": {"date-parts": [["2024"]]},
        },
        {"type": "book", "title": "Title", "URL": "not-a-url"},
        {"type": "book", "title": "Title", "URL": "ftp://example.com/book"},
        {"type": "book", "title": "Title", "DOI": "invalid"},
        {"type": "book", "title": "Title", "volume": "12"},
        {"type": "article-journal", "title": "Title", "publisher": "Press"},
    ],
)
def test_normalize_citation_rejects_invalid_data(citation) -> None:
    with pytest.raises(ValidationError):
        normalize_citation(citation)


def test_format_apa_journal_article_with_multiple_authors_and_doi() -> None:
    citation = {
        "type": "article-journal",
        "title": "A useful article",
        "author": [
            {"given": "Ada", "family": "Lovelace"},
            {"given": "Alan Mathison", "family": "Turing"},
        ],
        "issued": {"date-parts": [[2024]]},
        "container-title": "Journal of Useful Things",
        "volume": "12",
        "issue": "3",
        "page": "10-20",
        "DOI": "10.1234/example",
        "URL": "https://example.com/fallback",
    }

    assert format_citation(citation) == (
        "Lovelace, A., & Turing, A. M. (2024). A useful article. "
        "Journal of Useful Things, 12(3), 10-20. https://doi.org/10.1234/example"
    )


def test_format_apa_book_without_author_or_year() -> None:
    citation = {
        "type": "book",
        "title": "The unnamed book",
        "edition": "2nd ed.",
        "publisher": "Example Press",
        "URL": "https://example.com/book",
    }

    assert format_citation(citation, CitationStyle.APA) == (
        "The unnamed book (2nd ed.). (n.d.). Example Press. "
        "https://example.com/book"
    )


def test_format_apa_more_than_twenty_authors_uses_ellipsis_without_ampersand() -> None:
    authors = [
        {"given": f"Given {index}", "family": f"Family{index}"}
        for index in range(1, 22)
    ]

    result = format_citation(
        {"type": "book", "title": "A collaborative book", "author": authors},
    )

    assert "Family19, G., … Family21, G." in result
    assert "…, & Family21" not in result


def test_format_citation_accepts_null() -> None:
    assert format_citation(None) is None


def test_format_citation_rejects_unknown_style() -> None:
    with pytest.raises(ValueError, match="Unsupported citation style"):
        format_citation({"type": "book", "title": "Title"}, "mla")


@pytest.mark.django_db
def test_document_metadata_overrides_copies_citation() -> None:
    citation = {
        "type": "book",
        "title": "A book",
        "author": [{"given": "Ada", "family": "Lovelace"}],
    }
    document = DocumentFactory(citation=citation)

    overrides = DocumentMetadataOverrides.from_document(document)

    assert overrides.citation == citation
