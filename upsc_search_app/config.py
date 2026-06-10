"""
config.py — Central configuration for UPSC Topper Copy Search.

Loads settings from .env file and exposes them as module-level constants.
Also configures pytesseract at import time.
"""

import os
from pathlib import Path
from dotenv import load_dotenv

# ---------------------------------------------------------------------------
# Load .env from the same directory as this script
# ---------------------------------------------------------------------------
_ENV_PATH = Path(__file__).parent / ".env"
load_dotenv(_ENV_PATH)

# ---------------------------------------------------------------------------
# Configuration Constants
# ---------------------------------------------------------------------------

# Tesseract binary path
TESSERACT_CMD: str = os.getenv("TESSERACT_CMD", "tesseract")

# Poppler bin folder (Windows requirement for pdf2image)
POPPLER_PATH: str = os.getenv(
    "POPPLER_PATH",
    r"C:\Program Files\poppler\poppler-24.08.0\Library\bin",
)

# Root folder with topper PDFs
DATA_ROOT: str = os.getenv(
    "DATA_ROOT",
    str(Path(__file__).parent.parent),  # defaults to parent of app folder
)

# SQLite database path (relative paths resolve from the app folder)
_db_raw = os.getenv("DB_PATH", "search_index.db")
DB_PATH: str = (
    _db_raw
    if os.path.isabs(_db_raw)
    else str(Path(__file__).parent / _db_raw)
)

# Separate progress tracking database
_progress_db_raw = os.getenv("PROGRESS_DB_PATH", "progress.db")
PROGRESS_DB_PATH: str = (
    _progress_db_raw
    if os.path.isabs(_progress_db_raw)
    else str(Path(__file__).parent / _progress_db_raw)
)

# OCR settings
OCR_DPI: int = int(os.getenv("OCR_DPI", "250"))
OCR_LANG: str = os.getenv("OCR_LANG", "eng")

# OCR Engine and Gemini configuration
OCR_ENGINE: str = os.getenv("OCR_ENGINE", "tesseract").lower()
GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "")
_keys_raw = os.getenv("GEMINI_API_KEYS", "")
GEMINI_API_KEYS: list[str] = [k.strip() for k in _keys_raw.split(",") if k.strip()]

# Gemini model selection (defaults to gemini-2.5-flash for stability and high availability)
GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")

# Google Cloud Storage bucket
GCS_BUCKET_NAME: str = os.getenv("GCS_BUCKET_NAME", "")

# Simple Login user credentials dictionary
_creds_raw = os.getenv("USER_CREDENTIALS", "admin:admin123")
USER_CREDENTIALS: dict[str, str] = {}
for pair in _creds_raw.split(","):
    if ":" in pair:
        _u, _p = pair.split(":", 1)
        USER_CREDENTIALS[_u.strip()] = _p.strip()


# ---------------------------------------------------------------------------
# Auto-configure pytesseract on import
# ---------------------------------------------------------------------------
try:
    import pytesseract
    pytesseract.pytesseract.tesseract_cmd = TESSERACT_CMD
except ImportError:
    pass  # pytesseract not installed yet — handled at runtime
