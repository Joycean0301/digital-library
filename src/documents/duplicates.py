"""
Duplicate detection run after each consumption.

Every newly consumed document is compared with every other document in the
library (not in the trash, not a version):

* byte-identical files (same checksum / archive checksum) score 100;
* otherwise the text content is compared with TF-IDF cosine similarity.

Pairs reaching ``settings.DUPLICATE_THRESHOLD`` percent are stored as
``DocumentDuplicate`` rows and listed on the "Trùng lặp" page, where a user can
move one of the two documents to the trash or ignore the pair.
"""

from __future__ import annotations

import logging
import re
from typing import TYPE_CHECKING

from django.conf import settings
from django.db.models import Q

from documents.models import Document
from documents.models import DocumentDuplicate

if TYPE_CHECKING:
    from collections.abc import Iterable

logger = logging.getLogger("paperless.duplicates")

# Texts shorter than this (letters/digits only) are not compared by content:
# empty or nearly empty scans would otherwise all look alike.
MIN_TEXT_LENGTH = 50

_WORDISH = re.compile(r"\w", re.UNICODE)


def _meaningful_length(text: str | None) -> int:
    return len(_WORDISH.findall(text or ""))


def _candidates(document: Document):
    return (
        Document.objects.filter(root_document__isnull=True)
        .exclude(pk=document.pk)
        .only("pk", "content", "checksum", "archive_checksum")
    )


def _text_similarities(
    document: Document,
    others: Iterable[Document],
) -> dict[int, float]:
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.metrics.pairwise import linear_kernel

    others = [o for o in others if _meaningful_length(o.content) >= MIN_TEXT_LENGTH]
    if not others:
        return {}
    texts = [document.content] + [o.content for o in others]
    vectorizer = TfidfVectorizer(sublinear_tf=True, ngram_range=(1, 2))
    try:
        matrix = vectorizer.fit_transform(texts)
    except ValueError:  # empty vocabulary
        return {}
    # rows are L2-normalised, so the linear kernel is the cosine similarity
    scores = linear_kernel(matrix[0:1], matrix[1:]).ravel()
    return {
        other.pk: round(float(min(score, 1.0)) * 100, 1)
        for other, score in zip(others, scores)
    }


def find_similar_documents(document: Document) -> list[tuple[int, float]]:
    """
    Return ``(document id, similarity percent)`` for every other document at
    or above the configured threshold, most similar first.
    """
    threshold = float(settings.DUPLICATE_THRESHOLD)
    candidates = list(_candidates(document))

    checksums = {c for c in (document.checksum, document.archive_checksum) if c}
    results: dict[int, float] = {
        other.pk: 100.0
        for other in candidates
        if checksums & {other.checksum, other.archive_checksum}
    }

    if _meaningful_length(document.content) >= MIN_TEXT_LENGTH:
        remaining = [o for o in candidates if o.pk not in results]
        for pk, score in _text_similarities(document, remaining).items():
            if score >= threshold:
                results[pk] = score

    return sorted(results.items(), key=lambda item: (-item[1], item[0]))


def record_duplicates(document: Document) -> list[DocumentDuplicate]:
    """
    Store the pairs found for a newly consumed document. A pair that already
    exists in either direction (whatever its status, so ignored pairs stay
    ignored) is not created again.
    """
    matches = find_similar_documents(document)
    if not matches:
        return []
    known = set(
        DocumentDuplicate.objects.filter(
            Q(new_document=document, existing_document_id__in=[m[0] for m in matches])
            | Q(
                existing_document=document,
                new_document_id__in=[m[0] for m in matches],
            ),
        ).values_list("new_document_id", "existing_document_id"),
    )
    known_ids = {a if b == document.pk else b for a, b in known}
    created = [
        DocumentDuplicate.objects.create(
            new_document=document,
            existing_document_id=other_id,
            similarity=similarity,
        )
        for other_id, similarity in matches
        if other_id not in known_ids
    ]
    if created:
        logger.info(
            "Document %s looks like a duplicate of %s",
            document.pk,
            ", ".join(f"#{d.existing_document_id} ({d.similarity}%)" for d in created),
        )
    return created


def check_duplicates_on_consumption(sender, document: Document, **kwargs) -> None:
    """``document_consumption_finished`` handler; never fails the consumption."""
    if document.root_document_id is not None:
        return
    try:
        record_duplicates(document)
    except Exception:  # pragma: no cover - defensive, logged
        logger.exception("Duplicate check failed for document %s", document.pk)
