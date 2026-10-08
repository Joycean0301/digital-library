import re
from enum import StrEnum
from typing import Any

from django.core.exceptions import ValidationError
from django.core.validators import URLValidator


class CitationStyle(StrEnum):
    APA = "apa"


SUPPORTED_CITATION_TYPES = {"article-journal", "book"}
_COMMON_FIELDS = {"type", "title", "author", "issued", "DOI", "URL"}
_ARTICLE_FIELDS = {"container-title", "volume", "issue", "page"}
_BOOK_FIELDS = {"publisher", "edition"}
_DOI_PATTERN = re.compile(r"^10\.\d{4,9}/\S+$", re.IGNORECASE)


def _optional_string(value: Any, field_name: str) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValidationError({field_name: "Must be a string."})
    value = value.strip()
    return value or None


def _normalize_doi(value: Any) -> str | None:
    doi = _optional_string(value, "DOI")
    if doi is None:
        return None
    doi = re.sub(r"^(?:doi:\s*|https?://(?:dx\.)?doi\.org/)", "", doi, flags=re.I)
    if not _DOI_PATTERN.match(doi):
        raise ValidationError({"DOI": "Enter a valid DOI."})
    return doi


def normalize_citation(value: Any) -> dict[str, Any] | None:
    if value is None:
        return None
    if not isinstance(value, dict):
        raise ValidationError("Citation must be an object or null.")

    citation_type = value.get("type")
    if citation_type not in SUPPORTED_CITATION_TYPES:
        raise ValidationError(
            {"type": "Must be either 'article-journal' or 'book'."},
        )

    type_fields = (
        _ARTICLE_FIELDS if citation_type == "article-journal" else _BOOK_FIELDS
    )
    allowed_fields = _COMMON_FIELDS | type_fields
    unknown_fields = set(value) - allowed_fields
    if unknown_fields:
        raise ValidationError(
            {field: "Unknown citation field." for field in sorted(unknown_fields)},
        )

    title = _optional_string(value.get("title"), "title")
    if title is None:
        raise ValidationError({"title": "This field is required."})

    normalized: dict[str, Any] = {"type": citation_type, "title": title}

    authors = value.get("author", [])
    if authors is None:
        authors = []
    if not isinstance(authors, list):
        raise ValidationError({"author": "Must be a list."})
    normalized_authors: list[dict[str, str]] = []
    for index, author in enumerate(authors):
        if not isinstance(author, dict):
            raise ValidationError({"author": f"Author {index + 1} must be an object."})
        unknown_author_fields = set(author) - {"given", "family"}
        if unknown_author_fields:
            raise ValidationError(
                {
                    "author": (
                        f"Author {index + 1} has unknown field(s): "
                        f"{', '.join(sorted(unknown_author_fields))}."
                    ),
                },
            )
        given = _optional_string(author.get("given"), "given")
        family = _optional_string(author.get("family"), "family")
        if given is None and family is None:
            raise ValidationError(
                {
                    "author": (
                        f"Enter a given name or a family name for author {index + 1}."
                    ),
                },
            )
        normalized_author = {}
        if given is not None:
            normalized_author["given"] = given
        if family is not None:
            normalized_author["family"] = family
        normalized_authors.append(normalized_author)
    if normalized_authors:
        normalized["author"] = normalized_authors

    issued = value.get("issued")
    if issued is not None:
        if not isinstance(issued, dict) or set(issued) != {"date-parts"}:
            raise ValidationError(
                {"issued": "Must contain only a date-parts value."},
            )
        date_parts = issued["date-parts"]
        if (
            not isinstance(date_parts, list)
            or len(date_parts) != 1
            or not isinstance(date_parts[0], list)
            or len(date_parts[0]) != 1
            or isinstance(date_parts[0][0], bool)
            or not isinstance(date_parts[0][0], int)
            or not 1 <= date_parts[0][0] <= 9999
        ):
            raise ValidationError(
                {"issued": "Publication year must be an integer from 1 to 9999."},
            )
        normalized["issued"] = {"date-parts": [[date_parts[0][0]]]}

    for field in type_fields:
        field_value = _optional_string(value.get(field), field)
        if field_value is not None:
            normalized[field] = field_value

    doi = _normalize_doi(value.get("DOI"))
    if doi is not None:
        normalized["DOI"] = doi

    url = _optional_string(value.get("URL"), "URL")
    if url is not None:
        try:
            URLValidator(schemes=["http", "https"])(url)
        except ValidationError as error:
            raise ValidationError({"URL": "Enter a valid URL."}) from error
        normalized["URL"] = url

    return normalized


def _initials(given_name: str) -> str:
    words = re.findall(r"[^\W\d_]+", given_name, flags=re.UNICODE)
    return " ".join(f"{word[0].upper()}." for word in words)


def _format_author(author: dict[str, str]) -> str:
    family = author.get("family", "")
    initials = _initials(author.get("given", ""))
    if family and initials:
        return f"{family}, {initials}"
    return family or initials


def _format_authors(authors: list[dict[str, str]]) -> str:
    formatted = [_format_author(author) for author in authors]
    if len(formatted) > 20:
        return f"{', '.join(formatted[:19])}, … {formatted[-1]}"
    if len(formatted) == 1:
        return formatted[0]
    if len(formatted) == 2:
        return f"{formatted[0]}, & {formatted[1]}"
    if formatted:
        return f"{', '.join(formatted[:-1])}, & {formatted[-1]}"
    return ""


def _with_period(value: str) -> str:
    return value if value.endswith((".", "?", "!")) else f"{value}."


def _format_apa(citation: dict[str, Any]) -> str:
    title = citation["title"]
    if citation["type"] == "book" and citation.get("edition"):
        title = f"{title} ({citation['edition']})"
    year = citation.get("issued", {}).get("date-parts", [["n.d."]])[0][0]
    authors = _format_authors(citation.get("author", []))

    parts: list[str] = []
    if authors:
        parts.extend([authors, f"({year}).", _with_period(title)])
    else:
        parts.extend([_with_period(title), f"({year})."])

    if citation["type"] == "article-journal":
        publication = citation.get("container-title", "")
        volume = citation.get("volume")
        issue = citation.get("issue")
        page = citation.get("page")
        if volume:
            publication += f"{', ' if publication else ''}{volume}"
        if issue:
            publication += f"({issue})"
        if page:
            publication += f"{', ' if publication else ''}{page}"
        if publication:
            parts.append(_with_period(publication))
    else:
        publisher = citation.get("publisher")
        if publisher:
            parts.append(_with_period(publisher))

    if citation.get("DOI"):
        parts.append(f"https://doi.org/{citation['DOI']}")
    elif citation.get("URL"):
        parts.append(citation["URL"])

    return " ".join(parts)


def format_citation(
    citation: dict[str, Any] | None,
    style: CitationStyle | str = CitationStyle.APA,
) -> str | None:
    if citation is None:
        return None
    normalized = normalize_citation(citation)
    if style != CitationStyle.APA:
        raise ValueError(f"Unsupported citation style: {style}")
    return _format_apa(normalized)
