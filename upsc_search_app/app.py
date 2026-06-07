"""
app.py — Streamlit UI for UPSC Topper Copy Search.

A clean, local, privacy-first interface for:
- Selecting the root folder containing topper PDFs
- Scanning & indexing new files with real-time progress
- Searching through OCR'd text with keyword highlighting
- Viewing PDF pages directly in the browser with highlighted OCR text
- Opening matched PDFs and folders directly

Launch:
    py -m streamlit run app.py
"""

from __future__ import annotations

import os
import re
import html as html_mod
import subprocess
import sys
import time
from pathlib import Path

import streamlit as st

# ---------------------------------------------------------------------------
# Page Configuration (must be first Streamlit call)
# ---------------------------------------------------------------------------
st.set_page_config(
    page_title="UPSC Topper Copy Search",
    page_icon="📚",
    layout="wide",
    initial_sidebar_state="expanded",
)

# Now import our modules (after set_page_config)
import config
from indexer import (
    delete_index,
    delete_document_index,
    get_index_stats,
    index_all_new,
    init_db,
    scan_for_pdfs,
)
from search import SearchResult, get_all_documents, get_page_text, search
from ocr_engine import render_single_page

# Run database initialization and any required migrations
init_db()


# ---------------------------------------------------------------------------
# Helpers — sample words for suggestions
# ---------------------------------------------------------------------------

def get_sample_words(db_path: str | None = None, limit: int = 20) -> list[str]:
    """
    Extract a sample of real words from indexed pages to help users
    discover what's searchable. Returns common capitalized words > 4 chars.
    """
    import sqlite3
    from collections import Counter
    db_path = db_path or config.DB_PATH
    if not Path(db_path).exists():
        return []
    conn = sqlite3.connect(db_path)
    try:
        rows = conn.execute(
            "SELECT text_content FROM pages WHERE text_content != '' LIMIT 30"
        ).fetchall()
        word_counts: Counter = Counter()
        for row in rows:
            words = re.findall(r'[A-Za-z]{4,}', row[0])
            word_counts.update(w.capitalize() for w in words if w[0].isupper())
        return [w for w, _ in word_counts.most_common(limit)]
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Custom CSS for Premium Styling
# ---------------------------------------------------------------------------
st.markdown(
    """
    <style>
    /* ── Import Google Font ─────────────────────────────────────── */
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap');

    /* ── Global Overrides ───────────────────────────────────────── */
    html, body, [class*="st-"] {
        font-family: 'Inter', sans-serif;
    }

    /* ── Hero Title ─────────────────────────────────────────────── */
    .hero-title {
        font-size: 2.2rem;
        font-weight: 700;
        background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        background-clip: text;
        margin-bottom: 0.2rem;
        letter-spacing: -0.5px;
    }
    .hero-subtitle {
        font-size: 1rem;
        color: #8892a4;
        font-weight: 400;
        margin-bottom: 1.5rem;
    }

    /* ── Result Card ────────────────────────────────────────────── */
    .result-card {
        border: 1px solid rgba(102, 126, 234, 0.15);
        border-radius: 12px;
        padding: 1.25rem 1.5rem;
        margin-bottom: 1rem;
        background: linear-gradient(135deg,
            rgba(102, 126, 234, 0.03) 0%,
            rgba(118, 75, 162, 0.03) 100%);
        transition: all 0.2s ease;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
    }
    .result-card:hover {
        border-color: rgba(102, 126, 234, 0.35);
        box-shadow: 0 4px 12px rgba(102, 126, 234, 0.1);
        transform: translateY(-1px);
    }

    .result-header {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        margin-bottom: 0.5rem;
    }
    .result-filename {
        font-size: 1.05rem;
        font-weight: 600;
        color: #e2e8f0;
    }
    .result-page-badge {
        display: inline-flex;
        align-items: center;
        gap: 0.25rem;
        background: linear-gradient(135deg, #667eea, #764ba2);
        color: white;
        padding: 0.2rem 0.65rem;
        border-radius: 20px;
        font-size: 0.78rem;
        font-weight: 600;
        letter-spacing: 0.3px;
    }
    .result-folder {
        font-size: 0.82rem;
        color: #718096;
        margin-bottom: 0.6rem;
    }
    .result-snippet {
        font-size: 0.92rem;
        color: #cbd5e0;
        line-height: 1.65;
        padding: 0.75rem 1rem;
        background: rgba(0, 0, 0, 0.15);
        border-radius: 8px;
        border-left: 3px solid #667eea;
        margin-top: 0.5rem;
        word-wrap: break-word;
    }
    .result-snippet b {
        color: #fbbf24;
        font-weight: 700;
        background: rgba(251, 191, 36, 0.12);
        padding: 0.05rem 0.2rem;
        border-radius: 3px;
    }

    /* ── Stats Cards ────────────────────────────────────────────── */
    .stat-card {
        background: linear-gradient(135deg,
            rgba(102, 126, 234, 0.08) 0%,
            rgba(118, 75, 162, 0.08) 100%);
        border: 1px solid rgba(102, 126, 234, 0.15);
        border-radius: 10px;
        padding: 1rem;
        text-align: center;
        margin-bottom: 0.5rem;
    }
    .stat-number {
        font-size: 1.8rem;
        font-weight: 700;
        background: linear-gradient(135deg, #667eea, #764ba2);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        background-clip: text;
    }
    .stat-label {
        font-size: 0.78rem;
        color: #718096;
        text-transform: uppercase;
        letter-spacing: 1px;
        font-weight: 500;
    }

    /* ── Sidebar Styling ────────────────────────────────────────── */
    section[data-testid="stSidebar"] {
        background: linear-gradient(180deg,
            rgba(26, 32, 44, 0.95) 0%,
            rgba(17, 24, 39, 0.98) 100%);
    }

    /* ── Search Input ───────────────────────────────────────────── */
    .stTextInput > div > div > input {
        border-radius: 10px;
        border: 1px solid rgba(102, 126, 234, 0.3);
        padding: 0.75rem 1rem;
        font-size: 1.05rem;
        transition: all 0.2s ease;
    }
    .stTextInput > div > div > input:focus {
        border-color: #667eea;
        box-shadow: 0 0 0 3px rgba(102, 126, 234, 0.15);
    }

    /* ── Empty State ────────────────────────────────────────────── */
    .empty-state {
        text-align: center;
        padding: 3rem 1rem;
        color: #718096;
    }
    .empty-state .icon {
        font-size: 3.5rem;
        margin-bottom: 1rem;
        opacity: 0.5;
    }
    .empty-state h3 {
        font-weight: 600;
        color: #a0aec0;
        margin-bottom: 0.5rem;
    }

    /* ── Page Viewer ───────────────────────────────────────────── */
    .viewer-header {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        margin-bottom: 1rem;
        padding: 1rem 1.25rem;
        background: linear-gradient(135deg,
            rgba(102, 126, 234, 0.1) 0%,
            rgba(118, 75, 162, 0.1) 100%);
        border-radius: 12px;
        border: 1px solid rgba(102, 126, 234, 0.2);
    }
    .viewer-header h3 {
        margin: 0;
        font-size: 1.1rem;
        font-weight: 600;
        color: #e2e8f0;
    }
    .viewer-header .badge {
        background: linear-gradient(135deg, #667eea, #764ba2);
        color: white;
        padding: 0.2rem 0.7rem;
        border-radius: 20px;
        font-size: 0.8rem;
        font-weight: 600;
    }
    .ocr-text-box {
        padding: 1rem 1.25rem;
        background: rgba(0, 0, 0, 0.2);
        border-radius: 10px;
        border: 1px solid rgba(102, 126, 234, 0.12);
        font-size: 0.9rem;
        line-height: 1.8;
        color: #cbd5e0;
        white-space: pre-wrap;
        word-wrap: break-word;
        max-height: 400px;
        overflow-y: auto;
    }
    .ocr-text-box mark {
        background: rgba(251, 191, 36, 0.25);
        color: #fbbf24;
        font-weight: 700;
        padding: 0.1rem 0.25rem;
        border-radius: 3px;
    }

    /* ── Hide Streamlit Branding ────────────────────────────────── */
    #MainMenu {visibility: hidden;}
    footer {visibility: hidden;}
    header {visibility: hidden;}
    </style>
    """,
    unsafe_allow_html=True,
)


# ---------------------------------------------------------------------------
# Session State Initialization
# ---------------------------------------------------------------------------
if "data_root" not in st.session_state:
    st.session_state.data_root = config.DATA_ROOT

if "indexing_active" not in st.session_state:
    st.session_state.indexing_active = False

if "last_search" not in st.session_state:
    st.session_state.last_search = ""

# Page viewer state — stores info about which page to show inline
if "view_page" not in st.session_state:
    st.session_state.view_page = None

if "workspace" not in st.session_state:
    st.session_state.workspace = "🔍 Search & View"


# ---------------------------------------------------------------------------
# Helper Functions
# ---------------------------------------------------------------------------

def open_file(file_path: str) -> None:
    """Open a file with the default system application."""
    try:
        os.startfile(file_path)
    except Exception as e:
        st.error(f"Could not open file: {e}")


def open_folder(file_path: str) -> None:
    """Open the containing folder in Windows Explorer and select the file."""
    try:
        subprocess.Popen(
            ["explorer", "/select,", os.path.normpath(file_path)]
        )
    except Exception as e:
        st.error(f"Could not open folder: {e}")


def format_snippet(snippet: str) -> str:
    """Convert FTS5 ** markers to HTML bold tags for highlighting."""
    safe = html_mod.escape(snippet)
    safe = safe.replace("**", "<b>", 1)
    while "**" in safe:
        safe = safe.replace("**", "</b>", 1)
        if "**" in safe:
            safe = safe.replace("**", "<b>", 1)
    return safe


def highlight_text(text: str, query: str) -> str:
    """
    Highlight all occurrences of query words in the full OCR text
    using <mark> tags for the in-browser page viewer.
    """
    safe = html_mod.escape(text)
    words = re.findall(r'\w+', query)
    for word in words:
        if len(word) < 2:
            continue
        pattern = re.compile(re.escape(word), re.IGNORECASE)
        safe = pattern.sub(lambda m: f"<mark>{m.group()}</mark>", safe)
    return safe


def render_result_card(result: SearchResult, idx: int, current_query: str) -> None:
    """Render a single search result as a styled card with View Page button."""
    snippet_html = format_snippet(result.snippet)

    st.markdown(
        f"""
        <div class="result-card">
            <div class="result-header">
                <span class="result-filename">📄 {result.file_name}</span>
                <span class="result-page-badge">📃 Page {result.page_number} / {result.total_pages}</span>
            </div>
            <div class="result-folder">📁 {result.folder_path or "Root Folder"}</div>
            <div class="result-snippet">{snippet_html}</div>
        </div>
        """,
        unsafe_allow_html=True,
    )

    # Action buttons — includes View Page for in-browser preview
    col1, col2, col3, col4 = st.columns([1, 1, 1, 3])
    with col1:
        if st.button("👁️ View Page", key=f"view_{idx}", use_container_width=True):
            st.session_state.view_page = {
                "full_path": result.full_path,
                "page_number": result.page_number,
                "file_name": result.file_name,
                "folder_path": result.folder_path,
                "total_pages": result.total_pages,
                "query": current_query,
            }
            st.rerun()
    with col2:
        if st.button("📄 Open PDF", key=f"open_pdf_{idx}", use_container_width=True):
            open_file(result.full_path)
    with col3:
        if st.button("📁 Open Folder", key=f"open_folder_{idx}", use_container_width=True):
            open_folder(result.full_path)


# ---------------------------------------------------------------------------
# Sidebar Navigation
# ---------------------------------------------------------------------------

with st.sidebar:
    st.markdown(
        '<div class="hero-title">📚 UPSC Search</div>'
        '<div class="hero-subtitle">Topper Copy Finder</div>',
        unsafe_allow_html=True,
    )

    st.divider()

    # Workspace Selector
    workspace = st.radio(
        "Workspace Navigation",
        ["🔍 Search & View", "⚙️ OCR Indexing & Settings"],
        index=0 if st.session_state.workspace == "🔍 Search & View" else 1,
        help="Switch between searching topper copies and managing/OCR-ing your PDF documents."
    )
    st.session_state.workspace = workspace

    st.divider()

    # Simple index stats shown in the sidebar for quick reference
    stats = get_index_stats()
    st.markdown("##### 📊 Database Status")
    col_d, col_p = st.columns(2)
    with col_d:
        st.markdown(
            f"""
            <div class="stat-card" style="padding: 0.6rem 0.2rem;">
                <div class="stat-number" style="font-size: 1.3rem;">{stats['total_documents']}</div>
                <div class="stat-label" style="font-size: 0.65rem;">Documents</div>
            </div>
            """,
            unsafe_allow_html=True,
        )
    with col_p:
        st.markdown(
            f"""
            <div class="stat-card" style="padding: 0.6rem 0.2rem;">
                <div class="stat-number" style="font-size: 1.3rem;">{stats['total_pages']}</div>
                <div class="stat-label" style="font-size: 0.65rem;">Pages</div>
            </div>
            """,
            unsafe_allow_html=True,
        )


# ---------------------------------------------------------------------------
# Workspace 1: Search & View Answers (Pure copy viewing)
# ---------------------------------------------------------------------------

if st.session_state.workspace == "🔍 Search & View":
    # Workspace title
    st.markdown(
        '<div class="hero-title">📚 UPSC Topper Copy Search</div>'
        '<div class="hero-subtitle">Search through handwritten topper answer sheets instantly</div>',
        unsafe_allow_html=True,
    )

    # ── In-Browser Page Viewer (shown when user clicks "View Page" on a result) ──
    if st.session_state.view_page is not None:
        vp = st.session_state.view_page

        # Close viewer button
        if st.button("✕ Close Page Viewer", key="close_viewer"):
            st.session_state.view_page = None
            st.rerun()

        # Viewer header with file info
        st.markdown(
            f"""
            <div class="viewer-header">
                <span>📄</span>
                <h3>{vp['file_name']}</h3>
                <span class="badge">Page {vp['page_number']} / {vp['total_pages']}</span>
                <span style="color: #718096; font-size: 0.85rem;">📁 {vp.get('folder_path') or 'Root'}</span>
            </div>
            """,
            unsafe_allow_html=True,
        )

        # Page navigation buttons
        nav_col1, nav_col2, nav_col3, nav_col4 = st.columns([1, 1, 1, 3])
        with nav_col1:
            if vp["page_number"] > 1:
                if st.button("⬅️ Previous Page", key="prev_page", use_container_width=True):
                    st.session_state.view_page["page_number"] -= 1
                    st.rerun()
        with nav_col2:
            if vp["page_number"] < vp["total_pages"]:
                if st.button("Next Page ➡️", key="next_page", use_container_width=True):
                    st.session_state.view_page["page_number"] += 1
                    st.rerun()
        with nav_col3:
            if st.button("📄 Open in PDF Viewer", key="open_ext", use_container_width=True):
                open_file(vp["full_path"])

        # Render page image (left) and OCR text with highlights (right)
        img_col, text_col = st.columns([3, 2])

        with img_col:
            with st.spinner(f"Rendering page {vp['page_number']}..."):
                page_img = render_single_page(vp["full_path"], vp["page_number"])
            if page_img:
                st.image(
                    page_img,
                    caption=f"Page {vp['page_number']} of {vp['file_name']}",
                    use_container_width=True,
                )
            else:
                st.error("Could not render this page. The PDF may be corrupted.")

        with text_col:
            st.markdown("**✍️ OCR Extracted Text** *(keywords highlighted)*")
            page_text = get_page_text(vp["full_path"], vp["page_number"])
            if page_text:
                highlighted = highlight_text(page_text, vp.get("query", ""))
                st.markdown(
                    f'<div class="ocr-text-box">{highlighted}</div>',
                    unsafe_allow_html=True,
                )
            else:
                st.caption("No text was extracted from this page.")

        st.divider()

    # ── Search Input & Execution ──
    query = st.text_input(
        "🔍 Search Keywords",
        placeholder="Type topic keywords... e.g. French Revolution, Fiscal Deficit, Secularism",
        label_visibility="collapsed",
        key="search_input",
    )

    if query and query.strip():
        results = search(query.strip())

        if results:
            st.markdown(
                f"**{len(results)}** result{'s' if len(results) != 1 else ''} "
                f"for **\"{query}\"**"
            )
            st.divider()

            for i, result in enumerate(results):
                render_result_card(result, i, query.strip())

        else:
            st.markdown(
                f"""
                <div class="empty-state">
                    <div class="icon">🔍</div>
                    <h3>No results found for "{query}"</h3>
                    <p>Try different keywords, or switch to the **OCR Indexing** tab to check if the relevant copies are indexed.</p>
                </div>
                """,
                unsafe_allow_html=True,
            )

            sample_words = get_sample_words()
            if sample_words:
                st.markdown("**💡 Try these words that exist in your index:**")
                st.code(", ".join(sample_words), language=None)

    elif stats["total_documents"] > 0:
        st.markdown(
            """
            <div class="empty-state">
                <div class="icon">✨</div>
                <h3>Start searching</h3>
                <p>Type keywords in the search bar above to find answers across topper copies.</p>
            </div>
            """,
            unsafe_allow_html=True,
        )
        
        with st.expander(f"📋 Browse all indexed documents ({stats['total_documents']} files)"):
            docs = get_all_documents()
            for doc in docs:
                col1, col2, col3 = st.columns([4, 1, 1])
                with col1:
                    folder_display = doc["folder_path"] or "Root"
                    engine_val = doc.get("ocr_engine", "tesseract")
                    engine_display = "Gemini" if engine_val == "gemini" else "Tesseract"
                    st.markdown(f"**{doc['file_name']}**  \n`📁 {folder_display}` | `🤖 {engine_display}`")
                with col2:
                    st.caption(f"📄 {doc['total_pages']} pages")
                with col3:
                    if st.button("Open", key=f"browse_{doc['full_path']}", use_container_width=True):
                        open_file(doc["full_path"])
    else:
        st.markdown(
            """
            <div class="empty-state">
                <div class="icon">📁</div>
                <h3>No files indexed yet</h3>
                <p>Switch to the <strong>"⚙️ OCR Indexing & Settings"</strong> workspace in the sidebar to configure folders and index topper copies.</p>
            </div>
            """,
            unsafe_allow_html=True,
        )


# ---------------------------------------------------------------------------
# Workspace 2: OCR Indexing & Document Settings (Processing window)
# ---------------------------------------------------------------------------

elif st.session_state.workspace == "⚙️ OCR Indexing & Settings":
    
    if st.session_state.indexing_active:
        st.markdown(
            '<div class="hero-title">⚡ OCR Indexing in Progress</div>'
            '<div class="hero-subtitle">Processing topper copy PDFs, transcribing handwriting, and indexing text...</div>',
            unsafe_allow_html=True,
        )
        
        # Containers for progress indicators
        file_status = st.empty()
        file_progress = st.progress(0.0)
        page_status = st.empty()
        page_progress = st.progress(0.0)
        
        st.markdown("### 🖥️ Live Logs Console")
        log_container = st.container(height=350)
        with log_container:
            log_placeholder = st.empty()
            
        log_lines = []
        
        def log_cb(msg: str):
            timestamp = time.strftime("%H:%M:%S")
            log_lines.append(f"[{timestamp}] {msg}")
            log_placeholder.code("\n".join(log_lines), language="text")

        def file_progress_cb(current: int, total: int, filename: str) -> None:
            pct = current / total if total else 0
            file_status.markdown(
                f"**📁 Processed Files {current}/{total}:** `{filename}`"
            )
            file_progress.progress(pct)

        def page_progress_cb(current_page: int, total_pages: int, filename: str) -> None:
            pct = current_page / total_pages if total_pages else 0
            page_status.markdown(
                f"**📄 Page OCR Progress {current_page}/{total_pages}** of `{filename}`"
            )
            page_progress.progress(pct)

        # Gather settings from session state
        engine_val = st.session_state.get("ocr_engine", "tesseract")
        rate_limit = st.session_state.get("rate_limit_free", False)
        force = st.session_state.get("force_reindex", False)
        
        # Load keys strictly from .env
        key_list = config.GEMINI_API_KEYS
        if not key_list and config.GEMINI_API_KEY:
            key_list = [config.GEMINI_API_KEY]

        log_cb("🚀 Initializing indexing engine...")
        try:
            result = index_all_new(
                root_folder=st.session_state.data_root,
                file_progress_callback=file_progress_cb,
                page_progress_callback=page_progress_cb,
                engine=engine_val,
                api_key=key_list,
                rate_limit_free=rate_limit,
                force_reindex=force,
                log_callback=log_cb
            )

            file_progress.progress(1.0)
            page_progress.progress(1.0)

            st.success(
                f"✅ **Indexing complete!** "
                f"Processed **{result['newly_indexed']}** new files. "
                f"({result['failed']} failed, {result['already_indexed']} already indexed)"
            )
            log_cb(f"✅ Scanning completed. Newly indexed: {result['newly_indexed']}, Failed: {result['failed']}, Already Indexed: {result['already_indexed']}.")
        except Exception as e:
            st.error(f"❌ Critical error during indexing: {str(e)}")
            log_cb(f"CRITICAL ERROR: {str(e)}")

        st.session_state.indexing_active = False
        st.button("⚙️ Return to Settings", use_container_width=True)

    else:
        st.markdown(
            '<div class="hero-title">⚙️ Document Indexing & OCR Settings</div>'
            '<div class="hero-subtitle">Scan folder directories, configure options, and run OCR indexing</div>',
            unsafe_allow_html=True,
        )

        col_config, col_stats = st.columns([1, 1])

        with col_config:
            st.markdown("### 📁 Configuration")
            
            # 1. Folder Selection
            data_root = st.text_input(
                "Data folder path",
                value=st.session_state.data_root,
                help="The root folder containing topper PDF copies (scanned recursively).",
            )
            st.session_state.data_root = data_root

            if not Path(data_root).is_dir():
                st.error("⚠️ Data folder does not exist!")

            # 2. Engine selector
            ocr_engine_label = st.selectbox(
                "Select OCR Engine",
                options=["Tesseract (Local, Free)", "Gemini API (Cloud, High Quality)"],
                index=0 if st.session_state.get("ocr_engine", "tesseract") == "tesseract" else 1,
                help="Gemini Vision API handles handwriting significantly better than Tesseract."
            )
            engine_name = "gemini" if "Gemini" in ocr_engine_label else "tesseract"
            st.session_state.ocr_engine = engine_name

            # 3. Rate limiting and re-index checkboxes
            rate_limit_free = False
            if engine_name == "gemini":
                rate_limit_free = st.checkbox(
                    "🐢 Enable Free Tier Rate Limiting (15 RPM)",
                    value=st.session_state.get("rate_limit_free", True),
                    key="rate_limit_free_chk",
                    help="Limits requests to 15 pages per minute to respect Gemini's free tier limits."
                )
                st.session_state.rate_limit_free = rate_limit_free
                st.caption("ℹ️ Cloud OCR sends page images to Gemini Vision. Cost is ~$0.10 per 1,000 pages on paid tier.")
                
            force_reindex = st.checkbox(
                "🔄 Force Re-Index all files",
                value=st.session_state.get("force_reindex", False),
                key="force_reindex_chk",
                help="Re-runs OCR on all files and overwrites existing records. Useful to upgrade from Tesseract to Gemini."
            )
            st.session_state.force_reindex = force_reindex

        with col_stats:
            st.markdown("### 🔑 API Key Status")
            if engine_name == "gemini":
                keys_count = len(config.GEMINI_API_KEYS)
                if keys_count > 0:
                    st.success(f"✅ Loaded **{keys_count}** Gemini API Key(s) from `.env` file for automatic rotation.")
                    api_key_valid = True
                elif config.GEMINI_API_KEY:
                    st.success("✅ Loaded **1** Gemini API Key from `.env`.")
                    api_key_valid = True
                else:
                    st.error("⚠️ No Gemini API keys found in your `.env` file! Please configure `GEMINI_API_KEYS` in your `.env` file to use Gemini OCR.")
                    api_key_valid = False
            else:
                st.info("🤖 Local Tesseract engine active. No API keys required.")
                api_key_valid = True

            st.markdown("### 📊 Index Statistics")
            if stats["last_indexed"]:
                st.caption(f"Last indexed: {stats['last_indexed']}")

            if Path(data_root).is_dir():
                pdf_count = len(scan_for_pdfs(data_root))
                indexed_count = stats["total_documents"]
                unindexed = pdf_count - indexed_count

                if unindexed > 0:
                    st.info(f"🔎 Found **{pdf_count}** PDFs total — **{unindexed}** not yet indexed.")
                elif pdf_count > 0:
                    st.success(f"✅ All **{pdf_count}** PDFs are indexed!")
                else:
                    st.warning("No PDF files found in this folder.")

        # ── Scan & Index Trigger Button ──
        st.divider()
        btn_disabled = st.session_state.indexing_active or (engine_name == "gemini" and not api_key_valid) or not Path(data_root).is_dir()
        
        if st.button(
            "⚡ Start Scan & OCR Indexing",
            use_container_width=True,
            type="primary",
            disabled=btn_disabled,
            help="Process documents recursively using selected OCR configurations."
        ):
            st.session_state.indexing_active = True
            st.rerun()

        # ── Browse & Edit Section ──
        st.divider()
        if stats["total_documents"] > 0:
            with st.expander(f"📋 Browse & Manage Indexed Documents ({stats['total_documents']} files)"):
                docs = get_all_documents()
                for doc in docs:
                    col1, col2, col3, col4, col5 = st.columns([3.5, 1, 1, 1.2, 1])
                    with col1:
                        folder_display = doc["folder_path"] or "Root"
                        engine_val = doc.get("ocr_engine", "tesseract")
                        engine_display = "Gemini" if engine_val == "gemini" else "Tesseract"
                        st.markdown(f"**{doc['file_name']}**  \n`📁 {folder_display}` | `🤖 {engine_display}`")
                    with col2:
                        st.caption(f"📄 {doc['total_pages']} pages")
                    with col3:
                        if st.button("Open", key=f"browse_{doc['full_path']}", use_container_width=True):
                            open_file(doc["full_path"])
                    with col4:
                        if st.button("Re-Index", key=f"reindex_{doc['full_path']}", use_container_width=True, help="Re-index this file using currently selected OCR engine"):
                            with st.spinner(f"Re-indexing {doc['file_name']}..."):
                                engine_name_sel = st.session_state.get("ocr_engine", "tesseract")
                                key_list_sel = config.GEMINI_API_KEYS
                                if not key_list_sel and config.GEMINI_API_KEY:
                                    key_list_sel = [config.GEMINI_API_KEY]
                                rate_limit_sel = st.session_state.get("rate_limit_free", False) if engine_name_sel == "gemini" else False
                                
                                if engine_name_sel == "gemini" and not key_list_sel:
                                    st.error("No API Keys configured in `.env`!")
                                else:
                                    from indexer import index_pdf
                                    success = index_pdf(
                                        pdf_path=doc['full_path'],
                                        root_folder=st.session_state.data_root,
                                        engine=engine_name_sel,
                                        api_key=key_list_sel,
                                        rate_limit_free=rate_limit_sel,
                                        force_reindex=True
                                    )
                                    if success:
                                        st.success("Re-indexed successfully!")
                                        time.sleep(1)
                                        st.rerun()
                                    else:
                                        st.error("Indexing failed.")
                    with col5:
                        if st.button("Delete", key=f"delete_{doc['full_path']}", use_container_width=True, type="secondary", help="Delete this document from the search index"):
                            delete_document_index(doc['full_path'])
                            st.warning("Index deleted successfully!")
                            time.sleep(1)
                            st.rerun()

        # ── Danger Zone ──
        with st.expander("🗑️ Danger Zone"):
            st.caption("Delete the entire search index and start fresh.")
            if st.button("Delete Index", type="secondary", use_container_width=True):
                delete_index()
                st.success("Index deleted.")
                time.sleep(1)
                st.rerun()
