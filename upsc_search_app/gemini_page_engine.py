"""
gemini_page_engine.py — Gemini Page-by-Page OCR & Mapping Pipeline.

Converts PDFs to images locally and uses Gemini Vision to transcribe them
one by one, avoiding massive PDF uploads to the Gemini Files API. Then it passes
the mapped string to Gemini for syllabus mapping.
"""

import logging
import concurrent.futures
from pathlib import Path
from typing import Callable, Tuple, List

import ocr_engine

logger = logging.getLogger(__name__)

def process_pdf_page_by_page_gemini(
    pdf_path: str,
    subject: str,
    rotator: ocr_engine.GeminiRotator,
    log_callback: Callable[[str], None] | None = None,
    model_name: str | None = None
) -> Tuple[List[dict], List[dict]]:
    """
    Executes the full pipeline:
    1. Convert PDF to images locally.
    2. Extract text from each image using Gemini Vision (page-by-page).
    3. Compile extracted text into a lightweight structured string payload.
    4. Pass to Gemini for syllabus mapping.
    """
    def log(msg):
        logger.info(msg)
        if log_callback:
            log_callback(msg)

    filename = Path(pdf_path).name
    
    log(f"📄 Converting '{filename}' to images locally...")
    images = ocr_engine.pdf_to_images(pdf_path)
    total_pages = len(images)
    
    if total_pages == 0:
        raise ValueError("No pages found in PDF.")
        
    raw_pages = []
    all_mappings = []
    
    log(f"🔍 Extracting raw text page-by-page using Gemini Vision ({total_pages} pages) in parallel...")
    
    def process_page(page_num, image):
        try:
            text = ocr_engine.ocr_image_gemini_with_retry(
                image=image, 
                rotator=rotator, 
                model_name=model_name
            )
            return page_num, text
        except Exception as e:
            return page_num, f"[Error extracting text: {e}]"
        finally:
            image.close()

    # Use ThreadPoolExecutor for concurrent page OCR (to speed up processing)
    results = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as executor:
        futures = {executor.submit(process_page, p_num, img): p_num for p_num, img in enumerate(images, start=1)}
        for future in concurrent.futures.as_completed(futures):
            p_num = futures[future]
            try:
                p_num, text = future.result()
                results.append((p_num, text))
                log(f"   ✓ OCR completed for page {p_num}/{total_pages}")
            except Exception as e:
                log(f"   ❌ Unhandled exception on page {p_num}: {e}")
                results.append((p_num, ""))

    # Sort results to ensure pages are in correct order
    results.sort(key=lambda x: x[0])
    
    raw_pages = []
    full_text_parts = []
    for page_num, page_text in results:
        raw_pages.append((page_num, page_text))
        full_text_parts.append(f"=== PAGE {page_num} ===\n{page_text}")
    
    full_text = "\n\n".join(full_text_parts)
    
    log("📚 Mapping questions and answers to syllabus using global context-aware prompt...")
    all_mappings = ocr_engine.map_questions_to_syllabus(
        full_text=full_text,
        subject=subject,
        rotator=rotator,
        log_callback=log_callback,
        model_name=model_name
    )
    
    # Post-process CONTINUATION in mappings
    active_question = None
    active_section = None
    active_point = None
    all_mappings.sort(key=lambda x: x.get("page_number", 1))
    for mapping in all_mappings:
        for qa in mapping.get("qa_pairs", []):
            q_text = qa.get("question", "").strip()
            if q_text == "[CONTINUATION]":
                if active_question:
                    qa["question"] = active_question
                    mapping["syllabus_section"] = active_section
                    mapping["syllabus_point"] = active_point
                else:
                    qa["question"] = f"Inferred Question (Page {mapping.get('page_number', 1)})"
            else:
                active_question = q_text
                active_section = mapping.get("syllabus_section", "")
                active_point = mapping.get("syllabus_point", "")

    if not raw_pages:
        raise ValueError("No text extracted from PDF.")
        
    return all_mappings, raw_pages
