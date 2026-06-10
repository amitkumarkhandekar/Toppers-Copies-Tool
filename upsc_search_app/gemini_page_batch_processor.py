"""
gemini_page_batch_processor.py — Gemini Page-by-Page Batch Folder Processor

Uses gemini_page_engine for OCR instead of Google Cloud Vision, processing
images one-by-one to avoid Gemini Files API PDF upload blocks.
"""

from __future__ import annotations

import logging
import datetime
from typing import Callable

import config
import ocr_engine
import indexer
import batch_processor
import gemini_page_engine

logger = logging.getLogger(__name__)

def _process_single_copy_page_by_page(
    copy: batch_processor.CopyInfo,
    rotator: ocr_engine.GeminiRotator,
    log_callback: Callable[[str], None] | None,
    model_name: str | None,
    log: Callable[[str], None],
) -> bool:
    """
    Process a single copy through the Gemini Page-by-Page pipeline.
    """
    try:
        mappings, raw_pages = gemini_page_engine.process_pdf_page_by_page_gemini(
            pdf_path=copy.pdf_path,
            subject=copy.subject,
            rotator=rotator,
            log_callback=log_callback,
            model_name=model_name
        )
        
        if not raw_pages:
            log(f"⚠️ No text extracted for {copy.filename}. Skipping indexing.")
            return False
            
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
            log(f"⚠️ RECITATION error for {copy.filename} — skipping permanently.")
        elif "cooldown" in err_str or "exhausted" in err_str:
            log(f"🔒 All API keys exhausted processing {copy.filename}.")
        else:
            log(f"❌ Error processing {copy.filename}: {str(e)}")
        return False
    except Exception as e:
        log(f"❌ Unexpected error processing {copy.filename}: {str(e)}")
        return False


def run_batch_processing_page_by_page(
    root_path: str,
    log_callback: Callable[[str], None] | None = None,
    model_name: str | None = None,
) -> dict:
    """
    Runs the Gemini Page-by-Page batch processing pipeline.
    """
    def log(msg: str):
        logger.info(msg)
        if log_callback:
            log_callback(msg)
    
    log(f"📂 Starting Gemini Page-by-Page batch scan of folder: {root_path}")
    copies = batch_processor.scan_folder(root_path)
    
    total = len(copies)
    if total == 0:
        log("⚠️ No PDF files found in the folder structure.")
        return {"total": 0, "processed": 0, "skipped": 0, "failed": 0}
        
    unindexed = [c for c in copies if not c.is_indexed]
    already_indexed = total - len(unindexed)
    
    log(f"📊 Found {total} total PDFs. {already_indexed} already indexed, {len(unindexed)} new to process.")
    
    if not unindexed:
        log("✅ All copies are already indexed. Nothing to do!")
        return {"total": total, "processed": 0, "skipped": already_indexed, "failed": 0}
        
    rotator = ocr_engine._setup_rotator(config.GEMINI_API_KEYS)
    if not rotator.has_keys():
        log("❌ No Gemini API Keys configured. Please check your .env file.")
        return {"total": total, "processed": 0, "skipped": already_indexed, "failed": len(unindexed)}
        
    processed = 0
    failed_copies: list[batch_processor.CopyInfo] = []
    permanently_failed: list[str] = []
    
    log(f"\n{'='*60}")
    log(f"🚀 PASS 1: Processing {len(unindexed)} copies")
    log(f"{'='*60}")
    
    for idx, copy in enumerate(unindexed, start=1):
        if batch_processor._cancel_requested:
            log("🛑 Cancellation requested by user. Aborting batch processing.")
            failed_copies.extend(unindexed[idx-1:])
            break
            
        log(f"\n{'='*60}")
        log(f"📄 Pass 1 [{idx}/{len(unindexed)}] Processing: {copy.filename}")
        
        success = _process_single_copy_page_by_page(copy, rotator, log_callback, model_name, log)
        
        if success:
            processed += 1
        else:
            failed_copies.append(copy)
            log(f"⏭️ Skipping '{copy.filename}' for now.")
            
    if failed_copies and not batch_processor._cancel_requested:
        log(f"\n{'='*60}")
        log(f"🔄 PASS 2: Retrying {len(failed_copies)} failed copies")
        log(f"{'='*60}")
        
        for idx, copy in enumerate(failed_copies, start=1):
            if batch_processor._cancel_requested:
                log("🛑 Cancellation requested. Aborting retry pass.")
                permanently_failed.extend(c.filename for c in failed_copies[idx-1:])
                break
                
            log(f"\n{'='*60}")
            log(f"🔄 Pass 2 [{idx}/{len(failed_copies)}] Retrying: {copy.filename}")
            
            success = _process_single_copy_page_by_page(copy, rotator, log_callback, model_name, log)
            
            if success:
                processed += 1
            else:
                permanently_failed.append(copy.filename)
                log(f"❌ '{copy.filename}' failed again in Pass 2. Marking as permanently failed.")
                
    elif failed_copies and batch_processor._cancel_requested:
        permanently_failed = [c.filename for c in failed_copies]
        
    failed = len(permanently_failed)
    summary = {
        "total": total,
        "processed": processed,
        "skipped": already_indexed,
        "failed": failed,
    }
    log(f"\n{'='*60}")
    log(f"🏁 Gemini Page-by-Page Batch processing complete!")
    log(f"   Total: {total} | Processed: {processed} | Already Indexed: {already_indexed} | Failed: {failed}")
    
    return summary
