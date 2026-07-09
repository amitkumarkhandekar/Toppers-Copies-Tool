"""
batch_processor.py — Batch Folder Scanner & Processor for UPSC Topper Copies.

Scans a folder hierarchy structured as:
    Root > Subject (GS 1, GS 2, ...) > Year (2019, 2023, ...) > PDFs

Auto-parses candidate metadata (name, rank, subject, year) from folder
paths and filenames, generates unique copy IDs, and processes only
un-indexed files through the Gemini OCR + Syllabus Mapping pipeline.
"""

from __future__ import annotations

import logging
import os
import re
import datetime
import time
from pathlib import Path
from dataclasses import dataclass, asdict
from typing import Callable

import config
import ocr_engine
import indexer

logger = logging.getLogger(__name__)

# Maximum file size in MB — copies larger than this are skipped
MAX_FILE_SIZE_MB = 50

_cancel_requested = False

def request_cancel():
    global _cancel_requested
    _cancel_requested = True
    logger.info("Batch scan cancellation request received.")

def reset_cancel():
    global _cancel_requested
    _cancel_requested = False
    logger.info("Batch scan cancellation flag reset.")


# ---------------------------------------------------------------------------
# Subject Folder Name Mapping
# ---------------------------------------------------------------------------

_SUBJECT_MAP = {
    "gs 1": "GS 1",
    "gs1": "GS 1",
    "gs 2": "GS 2",
    "gs2": "GS 2",
    "gs 3": "GS 3",
    "gs3": "GS 3",
    "gs 4": "GS 4",
    "gs4": "GS 4",
    "ethics": "GS 4",
    "essay": "Essay",
    "anthropology": "Anthropology",
    "anthroplogy": "Anthropology",  # common typo
    "anthropology paper 1": "Anthropology Paper 1",
    "anthropology paper 2": "Anthropology Paper 2",
    "anthroplogy paper 1": "Anthropology Paper 1",  # common typo
    "anthroplogy paper 2": "Anthropology Paper 2",  # common typo
}

# Folders that contain Paper sub-folders (e.g., Paper 1, Paper 2)
_PAPER_SUBJECTS = {
    "Anthropology",
}


# ---------------------------------------------------------------------------
# Data structures
# ---------------------------------------------------------------------------

@dataclass
class CopyInfo:
    """Metadata for a discovered PDF file in the batch folder."""
    pdf_path: str           # absolute path to the PDF
    filename: str           # PDF filename
    copy_uid: str           # unique identifier derived from filename
    subject: str            # detected subject (e.g., "GS 1")
    year: str               # detected year (e.g., "2023")
    candidate_name: str     # parsed candidate name
    candidate_rank: str     # parsed rank (may be empty)
    is_indexed: bool        # whether this copy is already in the database
    file_size_mb: float = 0.0  # file size in megabytes


# ---------------------------------------------------------------------------
# Filename Parsing
# ---------------------------------------------------------------------------

def parse_candidate_info(filename_stem: str) -> tuple[str, str]:
    """
    Parse candidate name and rank from a PDF filename stem.
    
    Handles multiple naming conventions:
        - "Aditya Shrivastav AIR 1 GS1 1"  -> ("Aditya Shrivastav", "1")
        - "Pakshal Secretry Rank 8"         -> ("Pakshal Secretry", "8")
        - "vishakha-yadav_Ethics_rank_6_2019" -> ("Vishakha Yadav", "6")
        - "DEEPALI MAHTO Rank 36 (2025)"    -> ("Deepali Mahto", "36")
        - "Srujana Gudelli_AIR-55 (2025)"   -> ("Srujana Gudelli", "55")
        - "GS1 FLT1 Animesh AIR2"          -> ("Animesh", "2")
        - "Vishakha Yadav Gs1"              -> ("Vishakha Yadav", "")
    
    Returns:
        (candidate_name, candidate_rank) tuple.
    """
    # Normalize: replace underscores and hyphens with spaces
    normalized = filename_stem.replace('_', ' ').replace('-', ' ')
    
    # Remove year patterns like (2025) or (2019)
    normalized = re.sub(r'\(\s*\d{4}\s*\)', '', normalized)
    
    # Remove common suffixes/noise tokens (subject codes, test numbers)
    # Remove tokens like GS1, GS2, GS 1, Ethics, Essay, FLT1, FLT2, etc.
    noise_tokens = [
        r'\bGS\s*\d\b', r'\bEthics\b', r'\bEssay\b', r'\bFLT\s*\d+\b',
        r'\bTest\s*\d+\b', r'\bPaper\s*\d*\b', r'\bAnthropology\b', r'\bAnthro\b',
    ]
    cleaned = normalized
    for pattern in noise_tokens:
        cleaned = re.sub(pattern, '', cleaned, flags=re.IGNORECASE)
    
    # Try to extract rank: look for "Rank N", "AIR N", "AIR-N", "Rank_N"
    rank = ""
    name = ""
    
    # Pattern 1: "Name Rank/AIR N" (with possible spaces/punctuation)
    rank_match = re.search(r'(.*?)\s*(?:Rank|AIR)\s*[\s\-_]*(\d+)', cleaned, re.IGNORECASE)
    if rank_match:
        name = rank_match.group(1).strip()
        rank = rank_match.group(2).strip()
    else:
        # No rank found — use everything as name
        name = cleaned.strip()
    
    # Clean up the name: remove trailing numbers, extra spaces
    name = re.sub(r'\s+\d+\s*$', '', name)  # Remove trailing numbers like "1", "2"
    name = re.sub(r'\s+', ' ', name).strip()  # Collapse whitespace
    
    # Title case the name
    if name:
        name = name.title()
    
    return name, rank


def _detect_subject(folder_name: str) -> str:
    """Map a folder name to a standardized subject string.
    
    Handles prefixed folder names like 'I.Essay', 'H.Anthroplogy' by
    stripping the leading letter+dot prefix before looking up.
    """
    raw = folder_name.strip()
    key = raw.lower()
    
    # Direct match first
    if key in _SUBJECT_MAP:
        return _SUBJECT_MAP[key]
    
    # Strip leading letter+dot prefix (e.g., "I.Essay" → "Essay", "H.Anthroplogy" → "Anthroplogy")
    stripped = re.sub(r'^[A-Za-z]\s*\.\s*', '', raw)
    stripped_key = stripped.lower()
    if stripped_key in _SUBJECT_MAP:
        return _SUBJECT_MAP[stripped_key]
    
    # Fallback: return the raw folder name
    return raw


# ---------------------------------------------------------------------------
# Folder Scanning
# ---------------------------------------------------------------------------

def _scan_year_folder(
    year_dir: Path,
    subject: str,
    copies: list[CopyInfo],
) -> None:
    """Scan a year folder for PDFs and append CopyInfo objects."""
    year = year_dir.name.strip()
    if not re.match(r'^\d{4}$', year):
        logger.warning("Skipping non-year folder: %s", year_dir)
        return
    
    for pdf_file in sorted(year_dir.glob("*.pdf")):
        filename_stem = pdf_file.stem
        copy_uid = indexer.generate_copy_uid(filename_stem)
        candidate_name, candidate_rank = parse_candidate_info(filename_stem)
        is_indexed = indexer.check_and_verify_copy_indexed(copy_uid, str(pdf_file.resolve()))
        file_size_mb = pdf_file.stat().st_size / (1024 * 1024)
        
        copies.append(CopyInfo(
            pdf_path=str(pdf_file.resolve()),
            filename=pdf_file.name,
            copy_uid=copy_uid,
            subject=subject,
            year=year,
            candidate_name=candidate_name,
            candidate_rank=candidate_rank,
            is_indexed=is_indexed,
            file_size_mb=round(file_size_mb, 2),
        ))


def scan_folder(root_path: str) -> list[CopyInfo]:
    """
    Walk the folder structure and return a list of CopyInfo objects.
    
    Supports two folder layouts:
    
    Standard (2-level):  Root > Subject > Year > PDFs
        Topper Copies/
        ├── GS 1/
        │   ├── 2019/
        │   │   └── Vishakha Yadav Gs1.pdf
        │   └── 2023/
        │       └── Aditya Shrivastav AIR 1 GS1 1.pdf
        └── I.Essay/
            └── 2025/
                └── Ankur Tripathi.pdf
    
    Paper-split (3-level):  Root > Subject > Paper N > Year > PDFs
        Topper Copies/
        └── H.Anthroplogy/
            ├── Paper 1/
            │   └── 2025/
            │       └── Aniket_Ranjan_Rank_48.pdf
            └── Paper 2/
                └── 2025/
                    └── Aryan_Sirsikar_Rank_175.pdf
    """
    root = Path(root_path)
    if not root.exists() or not root.is_dir():
        logger.error("Batch scan: Root folder does not exist: %s", root_path)
        return []
    
    copies: list[CopyInfo] = []
    
    for subject_dir in sorted(root.iterdir()):
        if not subject_dir.is_dir():
            continue
        
        base_subject = _detect_subject(subject_dir.name)
        
        # Check if this is a paper-split subject (e.g., Anthropology with Paper 1/Paper 2)
        if base_subject in _PAPER_SUBJECTS:
            # Look for "Paper N" sub-folders
            has_paper_folders = False
            for child in sorted(subject_dir.iterdir()):
                if not child.is_dir():
                    continue
                paper_match = re.match(r'^Paper\s*(\d+)$', child.name.strip(), re.IGNORECASE)
                if paper_match:
                    has_paper_folders = True
                    paper_num = paper_match.group(1)
                    paper_subject = f"{base_subject} Paper {paper_num}"
                    logger.info("Scanning paper-split folder: %s → subject '%s'", child, paper_subject)
                    
                    # Year folders inside Paper N
                    for year_dir in sorted(child.iterdir()):
                        if year_dir.is_dir():
                            _scan_year_folder(year_dir, paper_subject, copies)
                else:
                    # Could be a year folder directly under the subject (flat layout)
                    year_str = child.name.strip()
                    if re.match(r'^\d{4}$', year_str):
                        # Default to Paper 1 for flat year folders
                        _scan_year_folder(child, f"{base_subject} Paper 1", copies)
                    else:
                        logger.warning("Skipping unrecognized folder in paper-split subject: %s", child)
            
            if not has_paper_folders:
                # Fallback: treat as standard 2-level layout with default Paper 1
                for year_dir in sorted(subject_dir.iterdir()):
                    if year_dir.is_dir():
                        _scan_year_folder(year_dir, f"{base_subject} Paper 1", copies)
        else:
            # Standard 2-level: Subject > Year > PDFs
            for year_dir in sorted(subject_dir.iterdir()):
                if year_dir.is_dir():
                    _scan_year_folder(year_dir, base_subject, copies)
    
    logger.info("Batch scan found %d PDF files in: %s", len(copies), root_path)
    return copies


# ---------------------------------------------------------------------------
# Batch Processing Pipeline
# ---------------------------------------------------------------------------

def _process_single_copy(
    copy: CopyInfo,
    rotator: ocr_engine.GeminiRotator,
    log_callback: Callable[[str], None] | None,
    model_name: str | None,
    log: Callable[[str], None],
) -> bool:
    """
    Process a single copy through the OCR + Syllabus Mapping pipeline.
    Returns True on success, False on failure.
    """
    try:
        # Run the combined OCR + Syllabus Mapping pipeline
        mappings, raw_pages = ocr_engine.ocr_and_map_pdf_gemini(
            pdf_path=copy.pdf_path,
            subject=copy.subject,
            rotator=rotator,
            log_callback=log_callback,
            model_name=model_name
        )
        
        if not raw_pages:
            log(f"⚠️ OCR returned no text for {copy.filename}. Skipping indexing.")
            return False
        
        # Save JSON file
        today_str = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        json_path = ocr_engine.save_processed_json(
            candidate_name=copy.candidate_name,
            candidate_rank=copy.candidate_rank,
            candidate_year=copy.year,
            subject=copy.subject,
            local_file_path=copy.pdf_path,
            extracted_date=today_str,
            processed_documents=mappings
        )
        log(f"💾 JSON saved: {json_path}")
        
        # Index into SQLite
        success = indexer.index_syllabus_mapped_document(
            candidate_name=copy.candidate_name,
            candidate_rank=copy.candidate_rank,
            candidate_year=copy.year,
            subject=copy.subject,
            local_file_path=copy.pdf_path,
            extracted_date=today_str,
            processed_documents=mappings,
            raw_pages=raw_pages,
            copy_uid=copy.copy_uid
        )
        
        if success:
            log(f"✅ Successfully processed and indexed: {copy.filename}")
            return True
        else:
            log(f"❌ Failed to index: {copy.filename}")
            return False
            
    except RuntimeError as e:
        err_str = str(e).lower()
        if "recitation" in err_str:
            log(f"⚠️ RECITATION error for {copy.filename} — all models refused. Skipping permanently.")
        elif "cooldown" in err_str or "exhausted" in err_str:
            log(f"🔒 All API keys exhausted processing {copy.filename}.")
        else:
            log(f"❌ Error processing {copy.filename}: {str(e)}")
        return False
    except Exception as e:
        log(f"❌ Unexpected error processing {copy.filename}: {str(e)}")
        return False


def run_batch_processing(
    root_path: str,
    log_callback: Callable[[str], None] | None = None,
    model_name: str | None = None,
) -> dict:
    """
    Runs the full batch processing pipeline with skip-and-retry architecture:
    
    Pass 1: Process all un-indexed PDFs. If a copy fails, skip it and continue.
    Pass 2: Retry all failed copies from Pass 1 (server conditions may have changed).
    
    This maximizes throughput by never blocking the pipeline on a single stubborn file.
    
    Returns a summary dict with counts.
    """
    def log(msg: str):
        logger.info(msg)
        if log_callback:
            log_callback(msg)
    
    log(f"📂 Starting batch scan of folder: {root_path}")
    copies = scan_folder(root_path)
    
    total = len(copies)
    
    if total == 0:
        log("⚠️ No PDF files found in the folder structure. Ensure the folder follows Subject > Year > PDF layout.")
        return {"total": 0, "processed": 0, "skipped": 0, "failed": 0}
    
    # --- Skip oversized copies (> MAX_FILE_SIZE_MB) ---
    oversized = [c for c in copies if c.file_size_mb > MAX_FILE_SIZE_MB]
    if oversized:
        skipped_file_path = os.path.join(root_path, "Skipped Copies.txt")
        log(f"\n⚠️ Found {len(oversized)} copies exceeding {MAX_FILE_SIZE_MB} MB size limit:")
        with open(skipped_file_path, "a", encoding="utf-8") as f:
            f.write(f"\n--- Skipped on {datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')} ---\n")
            for c in oversized:
                log(f"   ⏭️ SKIPPED (Size: {c.file_size_mb:.1f} MB > {MAX_FILE_SIZE_MB} MB): {c.filename}")
                log(f"      Path: {c.pdf_path}")
                f.write(f"[{c.file_size_mb:.1f} MB] {c.pdf_path}\n")
        log(f"📝 Skipped copy paths saved to: {skipped_file_path}")
        # Remove oversized from processing list
        copies = [c for c in copies if c.file_size_mb <= MAX_FILE_SIZE_MB]
    
    # Count already indexed
    unindexed = [c for c in copies if not c.is_indexed]
    already_indexed = len(copies) - len(unindexed)
    
    log(f"📊 Found {total} total PDFs. {already_indexed} already indexed, {len(unindexed)} new to process, {len(oversized)} skipped (too large).")
    
    if not unindexed:
        log("✅ All copies are already indexed. Nothing to do!")
        return {"total": total, "processed": 0, "skipped": already_indexed + len(oversized), "failed": 0}
    
    # Setup API rotator
    rotator = ocr_engine._setup_rotator(config.GEMINI_API_KEYS)
    if not rotator.has_keys():
        log("❌ No Gemini API Keys configured. Please check your .env file.")
        return {"total": total, "processed": 0, "skipped": already_indexed, "failed": len(unindexed)}
    
    processed = 0
    failed_copies: list[CopyInfo] = []  # Copies that failed in Pass 1
    permanently_failed: list[str] = []  # Copies that failed in both passes
    
    # =====================================================================
    # PASS 1: Process all copies, skip failures
    # =====================================================================
    log(f"\n{'='*60}")
    log(f"🚀 PASS 1: Processing {len(unindexed)} copies (skip failures for retry later)")
    log(f"{'='*60}")
    
    for idx, copy in enumerate(unindexed, start=1):
        start_time = time.time()
        
        if _cancel_requested:
            log("🛑 Cancellation requested by user. Aborting batch processing.")
            # Count remaining as failed
            failed_copies.extend(unindexed[idx-1:])
            break
            
        log(f"\n{'='*60}")
        log(f"📄 Pass 1 [{idx}/{len(unindexed)}] Processing: {copy.filename}")
        log(f"   Subject: {copy.subject} | Year: {copy.year} | Name: {copy.candidate_name} | Rank: {copy.candidate_rank or 'N/A'}")
        log(f"   Copy UID: {copy.copy_uid}")
        
        # Check available keys
        available = rotator.get_available_count()
        while available == 0:
            log(f"🔒 All API keys are on cooldown. Waiting 60 seconds...")
            time.sleep(60)
            if _cancel_requested:
                break
            available = rotator.get_available_count()
                
        if _cancel_requested:
            log("🛑 Cancellation requested during cooldown wait.")
            failed_copies.extend(unindexed[idx-1:])
            break
        
        log(f"   🔑 {available}/{len(rotator.api_keys)} API keys available")
        
        success = _process_single_copy(copy, rotator, log_callback, model_name, log)
        
        if success:
            processed += 1
        else:
            failed_copies.append(copy)
            log(f"⏭️ Skipping '{copy.filename}' for now. Will retry in Pass 2.")
            
        # Intentional Pacing: minimum 60 seconds per file to avoid overwhelming APIs
        elapsed_time = time.time() - start_time
        if elapsed_time < 60:
            sleep_needed = 60 - elapsed_time
            log(f"⏳ Pacing: Sleeping for {sleep_needed:.1f}s to guarantee smooth pipeline execution...")
            time.sleep(sleep_needed)
    
    # =====================================================================
    # PASS 2: Retry failed copies (server conditions may have changed)
    # =====================================================================
    if failed_copies and not _cancel_requested:
        log(f"\n{'='*60}")
        log(f"🔄 PASS 2: Retrying {len(failed_copies)} failed copies (server conditions may have improved)")
        log(f"{'='*60}")
        
        # Wait 90 seconds before starting retries to let servers recover
        log("⏳ Waiting 90 seconds before starting retry pass...")
        time.sleep(90)
        
        for idx, copy in enumerate(failed_copies, start=1):
            start_time = time.time()
            
            if _cancel_requested:
                log("🛑 Cancellation requested. Aborting retry pass.")
                permanently_failed.extend(c.filename for c in failed_copies[idx-1:])
                break
            
            log(f"\n{'='*60}")
            log(f"🔄 Pass 2 [{idx}/{len(failed_copies)}] Retrying: {copy.filename}")
            
            # Wait for available keys
            available = rotator.get_available_count()
            while available == 0:
                log(f"🔒 All API keys on cooldown. Waiting 60s...")
                time.sleep(60)
                if _cancel_requested:
                    break
                available = rotator.get_available_count()
            
            if _cancel_requested:
                permanently_failed.extend(c.filename for c in failed_copies[idx-1:])
                break
                
            success = _process_single_copy(copy, rotator, log_callback, model_name, log)
            
            if success:
                processed += 1
            else:
                permanently_failed.append(copy.filename)
                log(f"❌ '{copy.filename}' failed again in Pass 2. Marking as permanently failed.")
            
            # Longer pacing for retry pass (90 seconds)
            elapsed_time = time.time() - start_time
            if elapsed_time < 90:
                sleep_needed = 90 - elapsed_time
                log(f"⏳ Pacing (retry): Sleeping for {sleep_needed:.1f}s...")
                time.sleep(sleep_needed)
    elif failed_copies and _cancel_requested:
        permanently_failed = [c.filename for c in failed_copies]
    
    # =====================================================================
    # Summary
    # =====================================================================
    failed = len(permanently_failed)
    size_skipped = len(oversized)
    summary = {
        "total": total,
        "processed": processed,
        "skipped": already_indexed,
        "failed": failed,
        "size_skipped": size_skipped,
    }
    log(f"\n{'='*60}")
    log(f"🏁 Batch processing complete!")
    log(f"   Total: {total} | Processed: {processed} | Already Indexed: {already_indexed} | Skipped (Too Large): {size_skipped} | Failed: {failed}")
    if permanently_failed:
        log(f"   ❌ Permanently failed files:")
        for fname in permanently_failed:
            log(f"      - {fname}")
    if oversized:
        log(f"   ⏭️ Skipped files (>{MAX_FILE_SIZE_MB} MB):")
        for c in oversized:
            log(f"      - {c.filename} ({c.file_size_mb:.1f} MB)")
    
    return summary

