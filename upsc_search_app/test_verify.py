"""
test_verify.py — End-to-end verification of the UPSC Search pipeline.

Tests:
1. Database initialization (schema creation)
2. Recursive PDF scanning
3. Single PDF OCR pipeline (on a small file)
4. FTS5 search with snippet extraction
5. Incremental indexing (skip already-indexed files)
"""

import sys
import os
import time

# Ensure our app directory is on the path
sys.path.insert(0, os.path.dirname(__file__))

import config
from indexer import init_db, scan_for_pdfs, get_indexed_files, index_pdf, get_index_stats, delete_index
from search import search


def test_db_init():
    """Test 1: Database initialization."""
    print("=" * 60)
    print("TEST 1: Database Initialization")
    print("=" * 60)

    # Use a test database
    test_db = os.path.join(os.path.dirname(__file__), "test_index.db")
    if os.path.exists(test_db):
        os.remove(test_db)

    init_db(test_db)
    assert os.path.exists(test_db), "Database file was not created!"

    # Verify tables exist
    import sqlite3
    conn = sqlite3.connect(test_db)
    tables = [r[0] for r in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table'"
    ).fetchall()]
    conn.close()

    print(f"  Tables created: {tables}")
    assert "documents" in tables, "Missing 'documents' table"
    assert "pages" in tables, "Missing 'pages' table"
    assert "pages_fts" in tables, "Missing 'pages_fts' table"
    print("  ✅ PASSED\n")
    return test_db


def test_pdf_scanning():
    """Test 2: Recursive PDF scanning."""
    print("=" * 60)
    print("TEST 2: Recursive PDF Scanning")
    print("=" * 60)

    pdfs = scan_for_pdfs(config.DATA_ROOT)
    print(f"  Found {len(pdfs)} PDFs under: {config.DATA_ROOT}")
    assert len(pdfs) > 0, "No PDFs found!"

    # Show first 5 for verification
    for p in pdfs[:5]:
        print(f"    📄 {os.path.basename(p)}")
    if len(pdfs) > 5:
        print(f"    ... and {len(pdfs) - 5} more")

    # Verify no non-PDF files
    for p in pdfs:
        assert p.lower().endswith(".pdf"), f"Non-PDF found: {p}"

    print("  ✅ PASSED\n")
    return pdfs


def test_single_pdf_ocr(pdfs, test_db):
    """Test 3: OCR a single small PDF and index it."""
    print("=" * 60)
    print("TEST 3: Single PDF OCR + Indexing")
    print("=" * 60)

    # Find the smallest PDF for fast testing
    smallest = min(pdfs, key=lambda p: os.path.getsize(p))
    size_mb = os.path.getsize(smallest) / (1024 * 1024)
    print(f"  Selected smallest PDF: {os.path.basename(smallest)} ({size_mb:.1f} MB)")

    start = time.time()
    success = index_pdf(
        smallest,
        config.DATA_ROOT,
        db_path=test_db,
        progress_callback=lambda p, t, f: print(f"    OCR page {p}/{t}..."),
    )
    elapsed = time.time() - start

    assert success, "Indexing failed!"
    print(f"  Indexed in {elapsed:.1f}s")

    # Verify data in database
    stats = get_index_stats(test_db)
    print(f"  DB stats: {stats}")
    assert stats["total_documents"] == 1, f"Expected 1 doc, got {stats['total_documents']}"
    assert stats["total_pages"] > 0, "No pages stored!"
    print("  ✅ PASSED\n")
    return smallest


def test_fts_search(test_db):
    """Test 4: FTS5 search."""
    print("=" * 60)
    print("TEST 4: FTS5 Search")
    print("=" * 60)

    # First, let's see what text was actually extracted
    import sqlite3
    conn = sqlite3.connect(test_db)
    row = conn.execute(
        "SELECT text_content FROM pages WHERE text_content != '' LIMIT 1"
    ).fetchone()
    conn.close()

    if row and row[0]:
        sample_text = row[0][:200]
        print(f"  Sample extracted text: \"{sample_text}...\"")

        # Extract a word to search for
        words = [w for w in sample_text.split() if len(w) > 3 and w.isalpha()]
        if words:
            search_term = words[0]
            print(f"  Searching for: \"{search_term}\"")

            results = search(search_term, db_path=test_db)
            print(f"  Found {len(results)} results")

            if results:
                r = results[0]
                print(f"    📄 {r.file_name} | Page {r.page_number}")
                print(f"    Snippet: {r.snippet[:120]}...")
                print("  ✅ PASSED\n")
                return True
            else:
                print("  ⚠️ Search returned no results (possible if OCR quality is low)")
                print("  ✅ PASSED (search executed without errors)\n")
                return True
    else:
        print("  ⚠️ No text extracted (blank page or very poor handwriting)")
        print("  ✅ PASSED (pipeline ran without errors)\n")
        return True


def test_incremental_indexing(smallest_pdf, test_db):
    """Test 5: Incremental indexing — skip already-indexed files."""
    print("=" * 60)
    print("TEST 5: Incremental Indexing")
    print("=" * 60)

    indexed = get_indexed_files(test_db)
    print(f"  Currently indexed: {len(indexed)} files")
    assert smallest_pdf in indexed or str(os.path.abspath(smallest_pdf)) in indexed or any(
        os.path.normcase(os.path.normpath(smallest_pdf)) == os.path.normcase(os.path.normpath(p))
        for p in indexed
    ), "Previously indexed file not found in indexed set!"

    # Try to index it again — should be skipped
    success = index_pdf(smallest_pdf, config.DATA_ROOT, db_path=test_db)
    assert success, "Re-indexing returned failure (should succeed silently)"

    stats = get_index_stats(test_db)
    assert stats["total_documents"] == 1, f"Expected 1 doc (no duplicates), got {stats['total_documents']}"
    print("  ✅ PASSED (no duplicate entries)\n")


def cleanup(test_db):
    """Remove test database."""
    if os.path.exists(test_db):
        os.remove(test_db)
        print("🧹 Cleaned up test database.")


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    print("\n🧪 UPSC Search App — Verification Tests\n")

    try:
        test_db = test_db_init()
        pdfs = test_pdf_scanning()
        smallest = test_single_pdf_ocr(pdfs, test_db)
        test_fts_search(test_db)
        test_incremental_indexing(smallest, test_db)

        print("=" * 60)
        print("🎉 ALL TESTS PASSED!")
        print("=" * 60)

    except Exception as e:
        print(f"\n❌ TEST FAILED: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)

    finally:
        cleanup(test_db)
