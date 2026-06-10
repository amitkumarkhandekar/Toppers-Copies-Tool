"""
search.py — Full-Text Search Engine.

Queries the FTS5 index for keyword matches and returns structured results
with highlighted snippets. Supports multi-word queries and phrase search.

Usage:
    from search import search
    results = search("Fiscal Deficit")
    for r in results:
        print(r.file_name, r.page_number, r.snippet)
"""

from __future__ import annotations

import re
import sqlite3
from dataclasses import dataclass
from pathlib import Path

import config


# ---------------------------------------------------------------------------
# Result Model
# ---------------------------------------------------------------------------

@dataclass
class SearchResult:
    """A single search result representing a matched page."""
    folder_path: str    # Relative folder (e.g., "GS 4 - Ethics/Ishita Kishore")
    file_name: str      # PDF filename
    full_path: str      # Absolute path (for opening the file)
    page_number: int    # 1-indexed page number
    total_pages: int    # Total pages in the document
    snippet: str        # Text snippet with highlighted matches
    rank: float         # FTS5 relevance rank (lower = more relevant)


# ---------------------------------------------------------------------------
# Database Connection
# ---------------------------------------------------------------------------

def _get_connection(db_path: str | None = None) -> sqlite3.Connection:
    """Open a read-only connection to the search database."""
    db_path = db_path or config.DB_PATH
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    return conn


# ---------------------------------------------------------------------------
# Search
# ---------------------------------------------------------------------------

def _sanitize_query(query: str) -> str:
    """
    Sanitize a user query for FTS5 MATCH syntax.

    - Strips special FTS5 operators to prevent syntax errors
    - Wraps individual words so they match as prefix-free terms
    - Supports quoted phrases if the user wraps them in quotes
    """
    # If user used quotes, keep the phrase intact
    if '"' in query:
        # Clean any unbalanced quotes
        quote_count = query.count('"')
        if quote_count % 2 != 0:
            query = query.replace('"', '')
        else:
            return query.strip()

    # Remove FTS5 special characters
    cleaned = re.sub(r'[^\w\s]', ' ', query)
    # Split into words and filter empties
    words = [w.strip() for w in cleaned.split() if w.strip()]

    if not words:
        return ""

    # Join with implicit AND (FTS5 default for space-separated terms)
    # Use * suffix for prefix matching (e.g., "secular" matches "secularism")
    return " ".join(f"{w}*" for w in words)


def search(
    query: str,
    db_path: str | None = None,
    limit: int = 50,
) -> list[SearchResult]:
    """
    Search the FTS5 index for pages matching the query.

    Args:
        query: User search query (keywords, phrases).
        db_path: Path to SQLite database.
        limit: Maximum number of results to return.

    Returns:
        List of SearchResult objects, ordered by relevance.
    """
    db_path = db_path or config.DB_PATH

    if not Path(db_path).exists():
        return []

    sanitized = _sanitize_query(query)
    if not sanitized:
        return []

    conn = _get_connection(db_path)
    try:
        # FTS5 query with snippet extraction and relevance ranking
        # snippet() params: fts_table, column_index, before_match, after_match,
        #                    ellipsis, max_tokens
        rows = conn.execute(
            """
            SELECT
                d.folder_path,
                d.file_name,
                d.full_path,
                p.page_number,
                d.total_pages,
                snippet(pages_fts, 0, '**', '**', '…', 40) AS snippet,
                rank
            FROM pages_fts
            JOIN pages p ON p.id = pages_fts.rowid
            JOIN documents d ON d.id = p.document_id
            WHERE pages_fts MATCH ?
            ORDER BY rank
            LIMIT ?
            """,
            (sanitized, limit),
        ).fetchall()

        results = [
            SearchResult(
                folder_path=row["folder_path"],
                file_name=row["file_name"],
                full_path=row["full_path"],
                page_number=row["page_number"],
                total_pages=row["total_pages"],
                snippet=row["snippet"] or "",
                rank=row["rank"],
            )
            for row in rows
        ]

        return results

    except Exception as e:
        # Log but don't crash — return empty results
        import logging
        logging.getLogger(__name__).error("Search error: %s", e)
        return []

    finally:
        conn.close()


def get_all_documents(db_path: str | None = None) -> list[dict]:
    """
    Return a list of all indexed documents (for browsing).

    Returns:
        List of dicts with keys: folder_path, file_name, full_path,
        total_pages, ocr_engine, indexed_at.
    """
    db_path = db_path or config.DB_PATH

    if not Path(db_path).exists():
        return []

    conn = _get_connection(db_path)
    try:
        rows = conn.execute(
            """
            SELECT folder_path, file_name, full_path, total_pages, ocr_engine, indexed_at
            FROM documents
            ORDER BY folder_path, file_name
            """
        ).fetchall()
        return [dict(row) for row in rows]
    finally:
        conn.close()


def get_page_text(
    full_path: str,
    page_number: int,
    db_path: str | None = None,
) -> str | None:
    """
    Retrieve the full OCR text for a specific page of a document.

    Args:
        full_path: Absolute path to the PDF file.
        page_number: 1-indexed page number.
        db_path: Path to SQLite database.

    Returns:
        The full extracted text of the page, or None if not found.
    """
    db_path = db_path or config.DB_PATH

    if not Path(db_path).exists():
        return None

    conn = _get_connection(db_path)
    try:
        row = conn.execute(
            """
            SELECT p.text_content
            FROM pages p
            JOIN documents d ON d.id = p.document_id
            WHERE d.full_path = ? AND p.page_number = ?
            """,
            (full_path, page_number),
        ).fetchone()
        return row["text_content"] if row else None
    finally:
        conn.close()


def search_qa_mappings(
    query: str,
    db_path: str | None = None,
    limit: int = 50,
) -> list[dict]:
    """
    Search the FTS5 index of syllabus mapped QA pairs.
    """
    db_path = db_path or config.DB_PATH

    if not Path(db_path).exists():
        return []

    sanitized = _sanitize_query(query)
    if not sanitized:
        return []

    conn = _get_connection(db_path)
    try:
        # We perform FTS5 match on qa_mappings_fts
        # And join with qa_mappings and documents
        rows = conn.execute(
            """
            SELECT
                q.id AS qa_id,
                d.id AS document_id,
                d.candidate_name,
                d.candidate_rank,
                d.subject,
                d.file_name,
                d.full_path,
                q.page_number,
                q.syllabus_section,
                q.syllabus_point,
                q.question,
                q.answer,
                q.data_definitions,
                q.case_studies,
                q.mnemonics,
                snippet(qa_mappings_fts, 0, '**', '**', '…', 40) AS question_snippet,
                snippet(qa_mappings_fts, 1, '**', '**', '…', 40) AS answer_snippet,
                rank
            FROM qa_mappings_fts
            JOIN qa_mappings q ON q.id = qa_mappings_fts.rowid
            JOIN documents d ON d.id = q.document_id
            WHERE qa_mappings_fts MATCH ?
            ORDER BY rank
            LIMIT ?
            """,
            (sanitized, limit),
        ).fetchall()

        results = []
        for row in rows:
            q_text = row["question"]
            s_sec = row["syllabus_section"]
            s_pt = row["syllabus_point"]
            if q_text and q_text.strip().startswith("Inferred Question"):
                preceding = conn.execute(
                    """
                    SELECT question, syllabus_section, syllabus_point
                    FROM qa_mappings
                    WHERE document_id = ? AND page_number < ? AND question NOT LIKE 'Inferred Question%'
                    ORDER BY page_number DESC
                    LIMIT 1
                    """,
                    (row["document_id"], row["page_number"])
                ).fetchone()
                if preceding:
                    q_text = preceding["question"]
                    s_sec = preceding["syllabus_section"]
                    s_pt = preceding["syllabus_point"]
            
            results.append({
                "qa_id": row["qa_id"],
                "document_id": row["document_id"],
                "candidate_name": row["candidate_name"] or "Unknown",
                "candidate_rank": row["candidate_rank"] or "",
                "subject": row["subject"] or "GS",
                "file_name": row["file_name"],
                "full_path": row["full_path"],
                "page_number": row["page_number"],
                "syllabus_section": s_sec,
                "syllabus_point": s_pt,
                "question": q_text,
                "answer": row["answer"],
                "data_definitions": row["data_definitions"] or "",
                "case_studies": row["case_studies"] or "",
                "mnemonics": row["mnemonics"] or "",
                "question_snippet": q_text,
                "answer_snippet": row["answer_snippet"] or "",
                "rank": row["rank"]
            })
        return results
    except Exception as e:
        import logging
        logging.getLogger(__name__).error("QA Search error: %s", e)
        return []
    finally:
        conn.close()


def get_recent_qa_mappings(
    db_path: str | None = None,
    limit: int = 50,
) -> list[dict]:
    """
    Fetch the most recently indexed QA mappings without searching keywords.
    """
    db_path = db_path or config.DB_PATH

    if not Path(db_path).exists():
        return []

    conn = _get_connection(db_path)
    try:
        rows = conn.execute(
            """
            SELECT
                q.id AS qa_id,
                d.id AS document_id,
                d.candidate_name,
                d.candidate_rank,
                d.subject,
                d.file_name,
                d.full_path,
                q.page_number,
                q.syllabus_section,
                q.syllabus_point,
                q.question,
                q.answer,
                q.data_definitions,
                q.case_studies,
                q.mnemonics
            FROM qa_mappings q
            JOIN documents d ON d.id = q.document_id
            ORDER BY q.id DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()

        results = []
        for row in rows:
            q_text = row["question"]
            s_sec = row["syllabus_section"]
            s_pt = row["syllabus_point"]
            if q_text and q_text.strip().startswith("Inferred Question"):
                preceding = conn.execute(
                    """
                    SELECT question, syllabus_section, syllabus_point
                    FROM qa_mappings
                    WHERE document_id = ? AND page_number < ? AND question NOT LIKE 'Inferred Question%'
                    ORDER BY page_number DESC
                    LIMIT 1
                    """,
                    (row["document_id"], row["page_number"])
                ).fetchone()
                if preceding:
                    q_text = preceding["question"]
                    s_sec = preceding["syllabus_section"]
                    s_pt = preceding["syllabus_point"]
            
            results.append({
                "qa_id": row["qa_id"],
                "document_id": row["document_id"],
                "candidate_name": row["candidate_name"] or "Unknown",
                "candidate_rank": row["candidate_rank"] or "",
                "subject": row["subject"] or "GS",
                "file_name": row["file_name"],
                "full_path": row["full_path"],
                "page_number": row["page_number"],
                "syllabus_section": s_sec,
                "syllabus_point": s_pt,
                "question": q_text,
                "answer": row["answer"],
                "data_definitions": row["data_definitions"] or "",
                "case_studies": row["case_studies"] or "",
                "mnemonics": row["mnemonics"] or "",
                "question_snippet": q_text,
                "answer_snippet": row["answer"][:150] + "..." if len(row["answer"]) > 150 else row["answer"],
                "rank": 0
            })
        return results
    except Exception as e:
        import logging
        logging.getLogger(__name__).error("Recent QA error: %s", e)
        return []
    finally:
        conn.close()


