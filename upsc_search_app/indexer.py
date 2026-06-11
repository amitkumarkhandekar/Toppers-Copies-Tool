"""
indexer.py — Recursive PDF Scanner & SQLite/FTS5 Indexer.

Scans a root folder recursively for PDF files, checks which ones are
already indexed in the SQLite database, and runs the OCR pipeline on
new files. Results are stored in a normalized schema with an FTS5
virtual table for fast full-text search.

Usage:
    from indexer import init_db, index_all_new, get_index_stats
    init_db()
    index_all_new(root_folder, progress_callback)
    stats = get_index_stats()
"""

from __future__ import annotations

import logging
import os
import re
import sqlite3
from pathlib import Path
from typing import Callable

import config
from ocr_engine import process_pdf_with_progress, unescape_string_fields

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Database Schema
# ---------------------------------------------------------------------------

_SCHEMA_SQL = """
-- Stores one row per indexed PDF document
CREATE TABLE IF NOT EXISTS documents (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    folder_path     TEXT    NOT NULL,        -- relative folder path from data root
    file_name       TEXT    NOT NULL,        -- PDF filename
    full_path       TEXT    NOT NULL UNIQUE, -- absolute path (for opening the file)
    total_pages     INTEGER,
    pdf_total_pages INTEGER,
    ocr_engine      TEXT    DEFAULT 'gemini', -- 'tesseract' or 'gemini'
    candidate_name  TEXT,
    candidate_rank  TEXT,
    candidate_year  TEXT,            -- candidate's rank year
    subject         TEXT,
    copy_uid        TEXT,             -- unique identifier derived from filename
    extracted_date  TEXT,
    indexed_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Stores one row per page of each document
CREATE TABLE IF NOT EXISTS pages (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id INTEGER NOT NULL,
    page_number INTEGER NOT NULL,
    text_content TEXT,
    FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
    UNIQUE(document_id, page_number)
);

-- FTS5 virtual table for fast full-text search
-- content-sync'd with the pages table
CREATE VIRTUAL TABLE IF NOT EXISTS pages_fts USING fts5(
    text_content,
    content='pages',
    content_rowid='id'
);

-- Triggers to keep FTS5 in sync with pages table
CREATE TRIGGER IF NOT EXISTS pages_ai AFTER INSERT ON pages BEGIN
    INSERT INTO pages_fts(rowid, text_content) VALUES (new.id, new.text_content);
END;

CREATE TRIGGER IF NOT EXISTS pages_ad AFTER DELETE ON pages BEGIN
    INSERT INTO pages_fts(pages_fts, rowid, text_content)
        VALUES('delete', old.id, old.text_content);
END;

CREATE TRIGGER IF NOT EXISTS pages_au AFTER UPDATE ON pages BEGIN
    INSERT INTO pages_fts(pages_fts, rowid, text_content)
        VALUES('delete', old.id, old.text_content);
    INSERT INTO pages_fts(rowid, text_content) VALUES (new.id, new.text_content);
END;

-- Stores syllabus mappings, Q&As, and fodder materials
CREATE TABLE IF NOT EXISTS qa_mappings (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id      INTEGER NOT NULL,
    page_number      INTEGER NOT NULL,
    syllabus_section TEXT NOT NULL,
    syllabus_point   TEXT NOT NULL,
    question         TEXT NOT NULL,
    answer           TEXT NOT NULL,
    data_definitions TEXT,
    case_studies     TEXT,
    mnemonics        TEXT,
    FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
);

-- FTS5 virtual table for fast full-text search over mapped questions, answers, and fodder
CREATE VIRTUAL TABLE IF NOT EXISTS qa_mappings_fts USING fts5(
    question,
    answer,
    syllabus_section,
    syllabus_point,
    data_definitions,
    case_studies,
    mnemonics,
    content='qa_mappings',
    content_rowid='id'
);

-- Triggers to keep FTS5 in sync with qa_mappings table
CREATE TRIGGER IF NOT EXISTS qa_mappings_ai AFTER INSERT ON qa_mappings BEGIN
    INSERT INTO qa_mappings_fts(rowid, question, answer, syllabus_section, syllabus_point, data_definitions, case_studies, mnemonics) 
    VALUES (new.id, new.question, new.answer, new.syllabus_section, new.syllabus_point, new.data_definitions, new.case_studies, new.mnemonics);
END;

CREATE TRIGGER IF NOT EXISTS qa_mappings_ad AFTER DELETE ON qa_mappings BEGIN
    INSERT INTO qa_mappings_fts(qa_mappings_fts, rowid, question, answer, syllabus_section, syllabus_point, data_definitions, case_studies, mnemonics)
        VALUES('delete', old.id, old.question, old.answer, old.syllabus_section, old.syllabus_point, old.data_definitions, old.case_studies, old.mnemonics);
END;

CREATE TRIGGER IF NOT EXISTS qa_mappings_au AFTER UPDATE ON qa_mappings BEGIN
    INSERT INTO qa_mappings_fts(qa_mappings_fts, rowid, question, answer, syllabus_section, syllabus_point, data_definitions, case_studies, mnemonics)
        VALUES('delete', old.id, old.question, old.answer, old.syllabus_section, old.syllabus_point, old.data_definitions, old.case_studies, old.mnemonics);
    INSERT INTO qa_mappings_fts(rowid, question, answer, syllabus_section, syllabus_point, data_definitions, case_studies, mnemonics) 
    VALUES (new.id, new.question, new.answer, new.syllabus_section, new.syllabus_point, new.data_definitions, new.case_studies, new.mnemonics);
END;

-- Stores user notes taken from topper copies
CREATE TABLE IF NOT EXISTS user_notes (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    subject          TEXT NOT NULL,
    syllabus_section TEXT NOT NULL,
    syllabus_point   TEXT NOT NULL,
    note_text        TEXT NOT NULL,
    candidate_name   TEXT,
    candidate_rank   TEXT,
    candidate_year   TEXT,
    document_id      INTEGER,
    page_number      TEXT,
    created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
"""


# ---------------------------------------------------------------------------
# Progress Tracking Database Schema (separate progress.db)
# ---------------------------------------------------------------------------

_PROGRESS_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS user_progress (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    username        TEXT NOT NULL,
    subject         TEXT NOT NULL,
    question_text   TEXT NOT NULL,
    read_date       TEXT NOT NULL, -- Format: YYYY-MM-DD
    read_timestamp  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    document_id     INTEGER  -- Optional reference to documents in search_index.db
);
"""



# ---------------------------------------------------------------------------
# Database Initialization
# ---------------------------------------------------------------------------

def _get_connection(db_path: str | None = None) -> sqlite3.Connection:
    """Open a connection to the SQLite database with WAL mode."""
    db_path = db_path or config.DB_PATH
    conn = sqlite3.connect(db_path)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    conn.row_factory = sqlite3.Row
    return conn


def init_db(db_path: str | None = None) -> None:
    """
    Create the database schema (tables, FTS5, triggers) if not exists.

    Safe to call multiple times — uses IF NOT EXISTS throughout.
    Includes auto-migration for the 'ocr_engine' and new metadata columns.
    """
    db_path = db_path or config.DB_PATH
    logger.info("Initializing database at: %s", db_path)
    conn = _get_connection(db_path)
    try:
        conn.executescript(_SCHEMA_SQL)
        
        # Migration: Add columns to documents table
        cursor = conn.execute("PRAGMA table_info(documents)")
        columns = [row["name"] for row in cursor.fetchall()]
        
        if "ocr_engine" not in columns:
            conn.execute("ALTER TABLE documents ADD COLUMN ocr_engine TEXT DEFAULT 'gemini'")
            logger.info("Database migration: Added 'ocr_engine' column to 'documents' table.")
        if "candidate_name" not in columns:
            conn.execute("ALTER TABLE documents ADD COLUMN candidate_name TEXT")
            logger.info("Database migration: Added 'candidate_name' column to 'documents' table.")
        if "subject" not in columns:
            conn.execute("ALTER TABLE documents ADD COLUMN subject TEXT")
            logger.info("Database migration: Added 'subject' column to 'documents' table.")
        if "extracted_date" not in columns:
            conn.execute("ALTER TABLE documents ADD COLUMN extracted_date TEXT")
            logger.info("Database migration: Added 'extracted_date' column to 'documents' table.")
        if "candidate_rank" not in columns:
            conn.execute("ALTER TABLE documents ADD COLUMN candidate_rank TEXT")
            logger.info("Database migration: Added 'candidate_rank' column to 'documents' table.")
        if "candidate_year" not in columns:
            conn.execute("ALTER TABLE documents ADD COLUMN candidate_year TEXT")
            logger.info("Database migration: Added 'candidate_year' column to 'documents' table.")
        if "copy_uid" not in columns:
            conn.execute("ALTER TABLE documents ADD COLUMN copy_uid TEXT")
            logger.info("Database migration: Added 'copy_uid' column to 'documents' table.")
            
        if "pdf_total_pages" not in columns:
            conn.execute("ALTER TABLE documents ADD COLUMN pdf_total_pages INTEGER")
            logger.info("Database migration: Added 'pdf_total_pages' column to 'documents' table.")
            
        # Backfill pdf_total_pages for any existing records where it is NULL
        import os
        rows_to_migrate = conn.execute("SELECT id, full_path, total_pages FROM documents WHERE pdf_total_pages IS NULL").fetchall()
        if rows_to_migrate:
            logger.info("Database migration: Backfilling 'pdf_total_pages' for %d existing documents...", len(rows_to_migrate))
            import pdf2image
            for r in rows_to_migrate:
                doc_id = r["id"]
                full_path = r["full_path"]
                db_pages = r["total_pages"] or 0
                actual_pages = db_pages
                if full_path and os.path.exists(full_path):
                    try:
                        info = pdf2image.pdfinfo_from_path(full_path, poppler_path=config.POPPLER_PATH)
                        actual_pages = int(info["Pages"])
                    except Exception as e:
                        logger.error("Failed to read actual pages for doc %d: %s", doc_id, e)
                conn.execute("UPDATE documents SET pdf_total_pages = ? WHERE id = ?", (actual_pages, doc_id))
            conn.commit()
            logger.info("Database migration: Completed backfilling 'pdf_total_pages'.")
            
        conn.commit()
        logger.info("Database schema ready.")
    finally:
        conn.close()


def init_progress_db(db_path: str | None = None) -> None:
    """Initialize the separate progress tracking database (progress.db)."""
    db_path = db_path or config.PROGRESS_DB_PATH
    logger.info("Initializing progress database at: %s", db_path)
    conn = sqlite3.connect(db_path)
    try:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.executescript(_PROGRESS_SCHEMA_SQL)
        conn.commit()
        logger.info("Progress database initialized successfully.")
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Copy UID Generation & Lookup
# ---------------------------------------------------------------------------

def generate_copy_uid(filename_stem: str) -> str:
    """
    Generate a unique identifier from a PDF filename stem by stripping
    all non-alphanumeric characters.
    
    Example: 'Vishakha_Yadav_Rank_9 _GS1_21892' -> 'VishakhaYadavRank9GS121892'
    """
    return re.sub(r'[^a-zA-Z0-9]', '', filename_stem)


def is_copy_indexed(copy_uid: str, db_path: str | None = None) -> bool:
    """
    Check if a document with this copy_uid already exists in the database.
    """
    db_path = db_path or config.DB_PATH
    if not Path(db_path).exists():
        return False
    conn = _get_connection(db_path)
    try:
        row = conn.execute("SELECT 1 FROM documents WHERE copy_uid = ?", (copy_uid,)).fetchone()
        return row is not None
    finally:
        conn.close()


def check_and_verify_copy_indexed(copy_uid: str, pdf_path: str, db_path: str | None = None) -> bool:
    """
    Checks if a document with this copy_uid exists in the database, and verifies
    if its recorded total_pages matches the actual PDF page count.
    
    If it is incomplete (partially processed), deletes the database record
    so that it can be re-indexed.
    """
    db_path = db_path or config.DB_PATH
    if not Path(db_path).exists():
        return False
    
    # 1. Get database page count
    conn = _get_connection(db_path)
    db_pages = None
    full_path = None
    try:
        row = conn.execute(
            "SELECT id, total_pages, full_path FROM documents WHERE copy_uid = ?", 
            (copy_uid,)
        ).fetchone()
        if row:
            db_pages = row["total_pages"]
            full_path = row["full_path"]
    finally:
        conn.close()
        
    if db_pages is None:
        return False
        
    # 2. Get actual PDF page count
    try:
        import pdf2image
        info = pdf2image.pdfinfo_from_path(pdf_path, poppler_path=config.POPPLER_PATH)
        actual_pages = int(info["Pages"])
    except Exception as e:
        logger.error("Failed to read actual page count for PDF '%s': %s", pdf_path, e)
        # If we cannot read the PDF, default to database status to avoid infinite processing loops
        return True
        
    # 3. Compare counts
    if db_pages != actual_pages:
        logger.warning(
            "⚠️ Mismatch detected for copy UID '%s': DB has %s pages, PDF has %s pages. Partially processed copy! Deleting old index to trigger re-indexing...",
            copy_uid, db_pages, actual_pages
        )
        # Delete the incomplete database index so it gets fully re-indexed
        delete_document_index(full_path or pdf_path, db_path=db_path)
        return False
        
    return True


# ---------------------------------------------------------------------------
# Scanning & Indexing
# ---------------------------------------------------------------------------

def scan_for_pdfs(root_folder: str) -> list[str]:
    """
    Recursively find all PDF files under root_folder.

    Returns absolute paths, sorted alphabetically.
    Skips files in the upsc_search_app directory itself.
    """
    root = Path(root_folder)
    app_dir = Path(__file__).parent.resolve()
    pdfs = []

    for pdf_path in root.rglob("*.pdf"):
        # Skip PDFs inside our own app directory
        try:
            pdf_path.resolve().relative_to(app_dir)
            continue
        except ValueError:
            pass  # Not inside app_dir — include it

        pdfs.append(str(pdf_path.resolve()))

    pdfs.sort()
    logger.info("Found %d PDFs under: %s", len(pdfs), root_folder)
    return pdfs


def get_indexed_files(db_path: str | None = None) -> set[str]:
    """
    Return the set of absolute paths that are already indexed.
    """
    db_path = db_path or config.DB_PATH
    conn = _get_connection(db_path)
    try:
        rows = conn.execute("SELECT full_path FROM documents").fetchall()
        return {row["full_path"] for row in rows}
    finally:
        conn.close()


def index_pdf(
    pdf_path: str,
    root_folder: str,
    db_path: str | None = None,
    progress_callback: Callable[[int, int, str], None] | None = None,
    engine: str = "tesseract",
    api_key: list[str] | str | None = None,
    rate_limit_free: bool = False,
    force_reindex: bool = False,
    log_callback: Callable[[str], None] | None = None,
) -> bool:
    """
    OCR a single PDF and store the results in the database.

    Args:
        pdf_path: Absolute path to the PDF.
        root_folder: Root data folder (used to compute relative folder path).
        db_path: Path to SQLite database.
        progress_callback: Called with (current_page, total_pages, filename).
        engine: "tesseract" or "gemini".
        api_key: Optional Gemini API key.
        rate_limit_free: If True, adds sleep delay between Gemini API requests.
        force_reindex: If True, deletes existing DB records for this PDF before inserting.
        log_callback: Optional status logging callback.

    Returns:
        True if indexing succeeded, False if it failed (logged, not raised).
    """
    db_path = db_path or config.DB_PATH
    pdf_abs = Path(pdf_path).resolve()
    root_abs = Path(root_folder).resolve()

    # Compute relative folder path for display
    try:
        rel = pdf_abs.parent.relative_to(root_abs)
        folder_path = str(rel) if str(rel) != "." else ""
    except ValueError:
        folder_path = str(pdf_abs.parent)

    file_name = pdf_abs.name
    full_path = str(pdf_abs)

    msg = f"📂 Indexing file: {file_name} (engine: {engine}, force_reindex: {force_reindex})"
    logger.info(msg)
    if log_callback:
        log_callback(msg)

    try:
        # Run OCR pipeline
        pages_data = process_pdf_with_progress(
            pdf_path=full_path,
            progress_callback=progress_callback,
            engine=engine,
            api_key=api_key,
            rate_limit_free=rate_limit_free,
            log_callback=log_callback,
        )
    except Exception as e:
        err_msg = f"❌ OCR failed for {file_name}: {str(e)}"
        logger.error(err_msg)
        if log_callback:
            log_callback(err_msg)
        return False

    # Insert into database (single transaction per PDF)
    conn = _get_connection(db_path)
    try:
        if force_reindex:
            conn.execute("DELETE FROM documents WHERE full_path = ?", (full_path,))

        cursor = conn.execute(
            """
            INSERT INTO documents (folder_path, file_name, full_path, total_pages, ocr_engine)
            VALUES (?, ?, ?, ?, ?)
            """,
            (folder_path, file_name, full_path, len(pages_data), engine),
        )
        doc_id = cursor.lastrowid

        for page_num, text in pages_data:
            conn.execute(
                """
                INSERT INTO pages (document_id, page_number, text_content)
                VALUES (?, ?, ?)
                """,
                (doc_id, page_num, text),
            )

        conn.commit()
        success_msg = f"💾 Stored {len(pages_data)} pages from '{file_name}' in database."
        logger.info(success_msg)
        if log_callback:
            log_callback(success_msg)
        return True

    except sqlite3.IntegrityError:
        # Already indexed (UNIQUE constraint on full_path)
        conn.rollback()
        dup_msg = f"⚠️ Already indexed (skipping): {file_name}"
        logger.warning(dup_msg)
        if log_callback:
            log_callback(dup_msg)
        return True

    except Exception as e:
        conn.rollback()
        err_db_msg = f"❌ DB insert failed for {file_name}: {str(e)}"
        logger.error(err_db_msg)
        if log_callback:
            log_callback(err_db_msg)
        return False

    finally:
        conn.close()


def index_all_new(
    root_folder: str,
    db_path: str | None = None,
    file_progress_callback: Callable[[int, int, str], None] | None = None,
    page_progress_callback: Callable[[int, int, str], None] | None = None,
    engine: str = "tesseract",
    api_key: list[str] | str | None = None,
    rate_limit_free: bool = False,
    force_reindex: bool = False,
    log_callback: Callable[[str], None] | None = None,
) -> dict:
    """
    Scan root_folder for PDFs, index only the ones not yet in the database (or all if force_reindex is True).

    Args:
        root_folder: Root data folder to scan recursively.
        db_path: Path to SQLite database.
        file_progress_callback: Called with (current_file_index, total_new_files, filename).
        page_progress_callback: Called with (current_page, total_pages, filename).
        engine: "tesseract" or "gemini".
        api_key: Optional Gemini API key.
        rate_limit_free: If True, adds sleep delay between Gemini API requests.
        force_reindex: If True, forces re-indexing of all found PDF files.
        log_callback: Optional status logging callback.

    Returns:
        Dict with keys: total_found, already_indexed, newly_indexed, failed.
    """
    db_path = db_path or config.DB_PATH
    init_db(db_path)

    def log(msg: str):
        logger.info(msg)
        if log_callback:
            log_callback(msg)

    log(f"🔍 Scanning directory: {root_folder}")
    all_pdfs = scan_for_pdfs(root_folder)
    indexed = get_indexed_files(db_path)

    new_pdfs = all_pdfs if force_reindex else [p for p in all_pdfs if p not in indexed]

    stats = {
        "total_found": len(all_pdfs),
        "already_indexed": len(indexed) if not force_reindex else 0,
        "newly_indexed": 0,
        "failed": 0,
    }

    log(f"📊 Scan Status: Found {len(all_pdfs)} total PDFs. {stats['already_indexed']} already indexed. {len(new_pdfs)} new files to process.")

    for i, pdf_path in enumerate(new_pdfs, start=1):
        file_name = Path(pdf_path).name

        if file_progress_callback:
            file_progress_callback(i, len(new_pdfs), file_name)

        success = index_pdf(
            pdf_path=pdf_path,
            root_folder=root_folder,
            db_path=db_path,
            progress_callback=page_progress_callback,
            engine=engine,
            api_key=api_key,
            rate_limit_free=rate_limit_free,
            force_reindex=force_reindex,
            log_callback=log_callback,
        )

        if success:
            stats["newly_indexed"] += 1
        else:
            stats["failed"] += 1

    log(f"🏁 Finished scan! Newly indexed: {stats['newly_indexed']}, Failed: {stats['failed']}, Skipped: {stats['already_indexed']}.")
    return stats


# ---------------------------------------------------------------------------
# Index Statistics
# ---------------------------------------------------------------------------

def get_index_stats(db_path: str | None = None) -> dict:
    """
    Return statistics about the current index.

    Returns:
        Dict with keys: total_documents, total_pages, last_indexed.
    """
    db_path = db_path or config.DB_PATH

    if not Path(db_path).exists():
        return {"total_documents": 0, "total_pages": 0, "last_indexed": None}

    conn = _get_connection(db_path)
    try:
        doc_count = conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0]
        page_count = conn.execute("SELECT COUNT(*) FROM pages").fetchone()[0]
        last = conn.execute(
            "SELECT MAX(indexed_at) FROM documents"
        ).fetchone()[0]

        return {
            "total_documents": doc_count,
            "total_pages": page_count,
            "last_indexed": last,
        }
    finally:
        conn.close()


def delete_index(db_path: str | None = None) -> None:
    """Delete the entire index database file."""
    db_path = db_path or config.DB_PATH
    if Path(db_path).exists():
        os.remove(db_path)
        logger.info("Deleted index database: %s", db_path)


def delete_document_index(full_path: str, db_path: str | None = None) -> None:
    """Delete a single document's metadata and pages from the SQLite database."""
    db_path = db_path or config.DB_PATH
    conn = _get_connection(db_path)
    file_name = None
    try:
        row = conn.execute("SELECT file_name FROM documents WHERE full_path = ?", (full_path,)).fetchone()
        if row:
            file_name = row["file_name"]
        conn.execute("DELETE FROM documents WHERE full_path = ?", (full_path,))
        conn.commit()
        logger.info("Deleted document from index: %s", full_path)
        
        # Clean up JSON file if it exists
        if file_name:
            json_dir = Path(__file__).parent / "processed_json"
            json_path = json_dir / f"{Path(file_name).stem}.json"
            if json_path.exists():
                try:
                    os.remove(json_path)
                    logger.info("Deleted processed JSON file: %s", json_path)
                except Exception as cleanup_err:
                    logger.warning("Failed to delete JSON file: %s, Error: %s", json_path, cleanup_err)
    finally:
        conn.close()


def index_syllabus_mapped_document(
    candidate_name: str,
    candidate_rank: str,
    candidate_year: str,
    subject: str,
    local_file_path: str,
    extracted_date: str,
    processed_documents: list[dict],
    raw_pages: list[tuple[int, str]],
    copy_uid: str = "",
    db_path: str | None = None,
) -> bool:
    """
    Inserts a processed topper copy into the SQLite database.
    Saves document metadata, raw page OCR content, and syllabus mapped QA pairs.
    """
    db_path = db_path or config.DB_PATH
    pdf_abs = Path(local_file_path).resolve()
    file_name = pdf_abs.name
    full_path = str(pdf_abs)
    
    # Generate copy_uid if not provided
    if not copy_uid:
        copy_uid = generate_copy_uid(pdf_abs.stem)
    
    conn = _get_connection(db_path)
    try:
        # Delete existing entries for this path or UID (force overwrite)
        conn.execute("DELETE FROM documents WHERE full_path = ? OR copy_uid = ?", (full_path, copy_uid))
        
        # Calculate actual PDF page count
        pdf_total_pages = len(raw_pages)
        try:
            import pdf2image
            info = pdf2image.pdfinfo_from_path(full_path, poppler_path=config.POPPLER_PATH)
            pdf_total_pages = int(info["Pages"])
        except Exception as e:
            logger.error("Failed to read actual page count for PDF '%s': %s", full_path, e)

        # 1. Insert into documents table
        cursor = conn.execute(
            """
            INSERT INTO documents (folder_path, file_name, full_path, total_pages, pdf_total_pages, ocr_engine, candidate_name, candidate_rank, candidate_year, subject, copy_uid, extracted_date)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            ("", file_name, full_path, len(raw_pages), pdf_total_pages, "gemini", candidate_name, candidate_rank, candidate_year, subject, copy_uid, extracted_date),
        )
        doc_id = cursor.lastrowid
        
        # 2. Insert raw page OCR texts
        for page_num, text in raw_pages:
            conn.execute(
                """
                INSERT INTO pages (document_id, page_number, text_content)
                VALUES (?, ?, ?)
                """,
                (doc_id, page_num, unescape_string_fields(text)),
            )
            
        # 3. Insert question-answer syllabus mappings
        for doc in processed_documents:
            page_number = doc.get("page_number", 1)
            syllabus_section = unescape_string_fields(doc.get("syllabus_section", ""))
            syllabus_point = unescape_string_fields(doc.get("syllabus_point", ""))
            for qa in doc.get("qa_pairs", []):
                question = unescape_string_fields(qa.get("question", ""))
                answer = unescape_string_fields(qa.get("answer", ""))
                
                # Extract fodder material
                fodder = qa.get("fodder_material", {})
                data_defs = unescape_string_fields(fodder.get("data_definitions", ""))
                cases = unescape_string_fields(fodder.get("case_studies", ""))
                mnems = unescape_string_fields(fodder.get("mnemonics", ""))
                
                conn.execute(
                    """
                    INSERT INTO qa_mappings (document_id, page_number, syllabus_section, syllabus_point, question, answer, data_definitions, case_studies, mnemonics)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (doc_id, page_number, syllabus_section, syllabus_point, question, answer, data_defs, cases, mnems),
                )
                
        conn.commit()
        logger.info("Successfully indexed syllabus-mapped document: %s", file_name)
        return True
    except Exception as e:
        conn.rollback()
        logger.error("Failed to index syllabus mapped document %s: %s", file_name, e)
        return False
    finally:
        conn.close()

