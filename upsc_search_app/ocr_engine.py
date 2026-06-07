"""
ocr_engine.py — PDF-to-Text OCR Pipeline.

Converts handwritten PDF pages into images using pdf2image (Poppler),
then extracts text from each page image using pytesseract (Tesseract OCR).

Usage:
    from ocr_engine import process_pdf
    pages = process_pdf("path/to/file.pdf")
    # pages = [(1, "extracted text..."), (2, "more text..."), ...]
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Callable

import pytesseract
from pdf2image import convert_from_path
from PIL import Image

import config  # auto-configures pytesseract on import

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Low-level helpers
# ---------------------------------------------------------------------------

def pdf_to_images(pdf_path: str, dpi: int | None = None) -> list[Image.Image]:
    """
    Convert a PDF file into a list of PIL Images (one per page).

    Uses Poppler under the hood via pdf2image. Each page is rendered
    at the specified DPI (defaults to config.OCR_DPI).

    Args:
        pdf_path: Absolute or relative path to the PDF file.
        dpi: Dots-per-inch for rendering. Higher = sharper but slower.

    Returns:
        List of PIL Image objects, one per page.
    """
    dpi = dpi or config.OCR_DPI
    logger.info("Converting PDF to images: %s (dpi=%d)", pdf_path, dpi)

    images = convert_from_path(
        pdf_path,
        dpi=dpi,
        poppler_path=config.POPPLER_PATH,
        fmt="jpeg",              # JPEG is faster than PNG for OCR
        thread_count=2,          # Parallel page rendering
        grayscale=True,          # Grayscale improves OCR on handwriting
    )
    logger.info("Converted %d pages from: %s", len(images), pdf_path)
    return images


def ocr_image(image: Image.Image, lang: str | None = None) -> str:
    """
    Run Tesseract OCR on a single PIL Image.

    Uses --psm 6 (assume a single uniform block of text) which works
    best for full-page handwritten answer sheets.

    Args:
        image: PIL Image to OCR.
        lang: Tesseract language code (defaults to config.OCR_LANG).

    Returns:
        Extracted text as a string.
    """
    lang = lang or config.OCR_LANG
    custom_config = r"--psm 6 --oem 3"  # PSM 6 = uniform text block, OEM 3 = default
    text = pytesseract.image_to_string(image, lang=lang, config=custom_config)
    return text.strip()


# ---------------------------------------------------------------------------
# Gemini OCR Key Rotator & Helper
# ---------------------------------------------------------------------------

class GeminiRotator:
    """Manages rotation over multiple Gemini API keys to handle rate limits and errors."""
    def __init__(self, api_keys: list[str]):
        # Strip and filter empty keys
        self.api_keys = [k.strip() for k in api_keys if k.strip()]
        self.current_index = 0

    def get_key(self) -> str | None:
        if not self.api_keys:
            return None
        return self.api_keys[self.current_index]

    def rotate(self) -> str | None:
        if not self.api_keys:
            return None
        # Move to next key index
        self.current_index = (self.current_index + 1) % len(self.api_keys)
        logger.info("Rotated to Gemini API key index %d: %s...", self.current_index, self.get_key()[:10] if self.get_key() else "")
        return self.get_key()

    def has_keys(self) -> bool:
        return len(self.api_keys) > 0


def ocr_image_gemini_with_retry(image: Image.Image, rotator: GeminiRotator) -> str:
    """
    Run Gemini Vision OCR on a single PIL Image with key rotation on failure.

    Args:
        image: PIL Image to OCR.
        rotator: GeminiRotator instance containing the list of API keys.

    Returns:
        Extracted text as a string.
    """
    import google.generativeai as genai
    import time

    if not rotator.has_keys():
        raise ValueError("No Gemini API Keys configured. Please set them in your .env or sidebar.")

    # Try each key multiple times (up to len(keys) * 2 total attempts)
    max_retries = max(2, len(rotator.api_keys) * 2)
    last_error = None

    for attempt in range(max_retries):
        key = rotator.get_key()
        try:
            # Configure the client
            genai.configure(api_key=key)

            # Use gemini-3.5-flash as it is fast, highly accurate, and very cost-effective
            model = genai.GenerativeModel('gemini-3.5-flash')

            prompt = (
                "You are an expert OCR engine specializing in handwritten answer sheets. "
                "Transcribe the handwritten text on this page exactly, including any headings, numbers, and diagrams if present. "
                "Do not add any conversational commentary, explanations, or metadata. "
                "Output ONLY the transcribed text."
            )

            response = model.generate_content([prompt, image])
            if response and response.text:
                return response.text.strip()
            return ""
        except Exception as e:
            last_error = e
            key_preview = key[:8] + "..." if key else "None"
            logger.warning(
                "Gemini API call failed on attempt %d/%d using key %s. Error: %s",
                attempt + 1, max_retries, key_preview, str(e)
            )

            # Switch to the next key
            rotator.rotate()

            # Short pause before retry
            time.sleep(1.0)

    # If all attempts fail, raise exception
    raise RuntimeError(f"All Gemini API Keys failed or exhausted after {max_retries} attempts. Last error: {last_error}")


# ---------------------------------------------------------------------------
# High-level pipeline
# ---------------------------------------------------------------------------

import re

def parse_gemini_ocr_output(ocr_text: str) -> list[tuple[int, str]]:
    """
    Parses Gemini OCR output text to split it into page-by-page texts.
    Looks for markers like '=== PAGE X ===' or '=== PAGE X' or '--- PAGE X ---' etc.
    """
    if not ocr_text:
        return []
    
    # We want to support markers like:
    # === PAGE 1 ===
    # === PAGE 1
    # --- PAGE 1 ---
    # PAGE 1:
    pattern = r'(?:===|---|###)?\s*PAGE\s+(\d+)\s*(?:===|---|:)?'
    
    matches = list(re.finditer(pattern, ocr_text, re.IGNORECASE))
    
    if not matches:
        # Fallback: if no markers found, treat entire content as page 1
        return [(1, ocr_text.strip())]
        
    pages = []
    for i, match in enumerate(matches):
        page_num = int(match.group(1))
        start_idx = match.end()
        end_idx = matches[i + 1].start() if i + 1 < len(matches) else len(ocr_text)
        page_content = ocr_text[start_idx:end_idx].strip()
        pages.append((page_num, page_content))
        
    return pages


def ocr_pdf_gemini_files_api(
    pdf_path: str,
    rotator: GeminiRotator,
    log_callback: Callable[[str], None] | None = None,
) -> list[tuple[int, str]]:
    """
    Uploads a PDF file using Google GenAI Files API, requests page-by-page OCR transcription
    using gemini-3.5-flash with key rotation on failure, and returns the parsed pages.
    """
    from google import genai
    from google.genai import types
    import time
    
    def log(msg: str):
        logger.info(msg)
        if log_callback:
            log_callback(msg)

    if not rotator.has_keys():
        raise ValueError("No Gemini API Keys configured. Please set them in your .env file.")

    max_retries = max(2, len(rotator.api_keys) * 2)
    last_error = None

    for attempt in range(max_retries):
        key = rotator.get_key()
        key_preview = key[:8] + "..." if key else "None"
        log(f"🔄 Attempt {attempt + 1}/{max_retries}: Uploading '{Path(pdf_path).name}' using Gemini API Key index {rotator.current_index} ({key_preview})...")
        
        uploaded_file = None
        try:
            # 1. Initialize client
            client = genai.Client(api_key=key)
            
            # 2. Upload file
            uploaded_file = client.files.upload(file=pdf_path)
            log(f"✅ Uploaded successfully. Backend Name: {uploaded_file.name}")
            
            # 3. Wait for the file to process (some PDFs take a moment to be processed by Google backend)
            log("⏳ Waiting for file processing on Google backend...")
            start_wait = time.time()
            uploaded_file = client.files.get(name=uploaded_file.name)
            while uploaded_file.state.name == "PROCESSING":
                time.sleep(2.0)
                uploaded_file = client.files.get(name=uploaded_file.name)
                # Fail-safe timeout (e.g. 5 minutes)
                if time.time() - start_wait > 300:
                    raise TimeoutError("Timeout waiting for PDF file processing on Google backend.")
                
            if uploaded_file.state.name == "FAILED":
                raise ValueError(f"Gemini file processing failed: {uploaded_file.error.message}")
                
            log("🤖 Gemini is active. Prompting gemini-3.5-flash to extract text page-by-page...")
            
            system_instruction = (
                "You are an expert OCR and text extraction system. Your sole task is to "
                "transcribe and extract all readable text content from the provided document "
                "page by page. Do not summarize, explain, comment, or format it as a conversation. "
                "For each page, you MUST print a clear marker '=== PAGE X ===' (where X is the page number "
                "starting from 1) on a new line, followed by the raw text of that page. "
                "Output just the raw extracted text."
            )
            
            prompt = (
                "Please extract and output all the text content from this document page-by-page. "
                "Mark the beginning of each page with a '=== PAGE X ===' marker (where X is the 1-indexed page number, e.g. === PAGE 1 ===)."
            )
            
            # 4. Generate content
            response = client.models.generate_content(
                model="gemini-3.5-flash",
                contents=[uploaded_file, prompt],
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    temperature=0.0
                )
            )
            
            extracted_text = response.text or ""
            pages_data = parse_gemini_ocr_output(extracted_text)
            
            log(f"🎉 Successfully extracted {len(pages_data)} pages from '{Path(pdf_path).name}' using Files API!")
            return pages_data
            
        except Exception as e:
            last_error = e
            log(f"⚠️ Error with API Key index {rotator.current_index}: {str(e)}")
            
            # Switch to next key
            rotator.rotate()
            
            # Pause slightly
            time.sleep(1.0)
            
        finally:
            # Clean up the file from Google servers immediately
            if uploaded_file is not None:
                try:
                    log(f"🗑️ Deleting file '{uploaded_file.name}' from Gemini storage...")
                    client.files.delete(name=uploaded_file.name)
                    log("✅ Deleted from storage.")
                except Exception as cleanup_err:
                    log(f"⚠️ Cleanup failed: {str(cleanup_err)}")

    raise RuntimeError(f"All Gemini API Keys failed or exhausted after {max_retries} attempts. Last error: {last_error}")


def _setup_rotator(api_keys: list[str] | str | None) -> GeminiRotator:
    """Build list of keys and initialize GeminiRotator."""
    keys_list = []
    if isinstance(api_keys, list):
        keys_list = api_keys
    elif isinstance(api_keys, str):
        keys_list = [k.strip() for k in api_keys.split(",") if k.strip()]

    # Fallbacks
    if not keys_list:
        keys_list = config.GEMINI_API_KEYS
    if not keys_list and config.GEMINI_API_KEY:
        keys_list = [config.GEMINI_API_KEY]

    return GeminiRotator(keys_list)


def process_pdf(
    pdf_path: str,
    engine: str = "tesseract",
    api_key: list[str] | str | None = None,
    rate_limit_free: bool = False,
    log_callback: Callable[[str], None] | None = None,
) -> list[tuple[int, str]]:
    """
    Full OCR pipeline: PDF → page images → extracted text (using chosen engine).

    Args:
        pdf_path: Path to the PDF file.
        engine: "tesseract" or "gemini".
        api_key: Comma-separated string, list of keys, or single key.
        rate_limit_free: If True, adds sleep delay between Gemini API requests.
        log_callback: Optional status logging callback.

    Returns:
        List of (page_number, extracted_text) tuples.
        Page numbers are 1-indexed.
    """
    if engine == "gemini":
        rotator = _setup_rotator(api_key)
        return ocr_pdf_gemini_files_api(pdf_path, rotator, log_callback)

    images = pdf_to_images(pdf_path)
    results: list[tuple[int, str]] = []
    
    for page_num, image in enumerate(images, start=1):
        logger.info("OCR page %d/%d of %s (engine=%s)", page_num, len(images), Path(pdf_path).name, engine)
        if log_callback:
            log_callback(f"OCR page {page_num}/{len(images)} of {Path(pdf_path).name} using local Tesseract...")
            
        try:
            text = ocr_image(image)
        except Exception as e:
            logger.error("Error OCR-ing page %d of %s: %s", page_num, Path(pdf_path).name, e)
            text = f"[OCR FAILED: {str(e)}]"

        results.append((page_num, text))
        image.close()

    return results


def process_pdf_with_progress(
    pdf_path: str,
    progress_callback: Callable[[int, int, str], None] | None = None,
    engine: str = "tesseract",
    api_key: list[str] | str | None = None,
    rate_limit_free: bool = False,
    log_callback: Callable[[str], None] | None = None,
) -> list[tuple[int, str]]:
    """
    Full OCR pipeline with progress reporting for the Streamlit UI.

    Args:
        pdf_path: Path to the PDF file.
        progress_callback: Called with (current_page, total_pages, filename)
                          after each page is processed.
        engine: "tesseract" or "gemini".
        api_key: Comma-separated string, list of keys, or single key.
        rate_limit_free: If True, adds sleep delay between Gemini API requests.
        log_callback: Optional status logging callback.

    Returns:
        List of (page_number, extracted_text) tuples.
    """
    if engine == "gemini":
        rotator = _setup_rotator(api_key)
        results = ocr_pdf_gemini_files_api(pdf_path, rotator, log_callback)
        total_pages = len(results)
        for idx, (page_num, text) in enumerate(results, start=1):
            if progress_callback:
                progress_callback(idx, total_pages, Path(pdf_path).name)
        return results

    filename = Path(pdf_path).name
    images = pdf_to_images(pdf_path)
    total_pages = len(images)
    results: list[tuple[int, str]] = []

    for page_num, image in enumerate(images, start=1):
        logger.info("OCR page %d/%d of %s (engine=%s)", page_num, total_pages, filename, engine)
        if log_callback:
            log_callback(f"OCR page {page_num}/{total_pages} of {filename} using local Tesseract...")
            
        try:
            text = ocr_image(image)
        except Exception as e:
            logger.error("Error OCR-ing page %d of %s: %s", page_num, filename, e)
            text = f"[OCR FAILED: {str(e)}]"

        results.append((page_num, text))
        image.close()

        if progress_callback:
            progress_callback(page_num, total_pages, filename)

    return results



# ---------------------------------------------------------------------------
# Single-page rendering (for in-browser viewer)
# ---------------------------------------------------------------------------

def render_single_page(
    pdf_path: str,
    page_number: int,
    dpi: int | None = None,
) -> Image.Image | None:
    """
    Render a single page of a PDF as a PIL Image.

    Uses first_page/last_page params to avoid loading the entire PDF.
    Returns the image in color (not grayscale) for better viewing.

    Args:
        pdf_path: Path to the PDF file.
        page_number: 1-indexed page number to render.
        dpi: DPI for rendering (defaults to config.OCR_DPI).

    Returns:
        PIL Image of the requested page, or None if it fails.
    """
    dpi = dpi or config.OCR_DPI
    try:
        images = convert_from_path(
            pdf_path,
            dpi=dpi,
            poppler_path=config.POPPLER_PATH,
            fmt="jpeg",
            first_page=page_number,
            last_page=page_number,
            thread_count=1,
        )
        if images:
            return images[0]
        return None
    except Exception as e:
        logger.error("Failed to render page %d of %s: %s", page_number, pdf_path, e)
        return None


# ---------------------------------------------------------------------------
# Syllabus Mapping & JSON Serialization
# ---------------------------------------------------------------------------

from pydantic import BaseModel
from typing import List

class FodderMaterial(BaseModel):
    data_definitions: str  # key data points, facts, or definitions that enhance the mains answer
    case_studies: str      # real-world examples, cases, or incidents mentioned or related
    mnemonics: str         # mnemonics, keywords, or memory tricks to remember the core concepts of this answer

class QAPair(BaseModel):
    question: str
    answer: str
    fodder_material: FodderMaterial

class MappedQA(BaseModel):
    page_number: int
    syllabus_section: str
    syllabus_point: str
    qa_pairs: List[QAPair]

class SyllabusMappingResult(BaseModel):
    processed_documents: List[MappedQA]


def map_questions_to_syllabus(
    full_text: str,
    subject: str,
    rotator: GeminiRotator,
    log_callback: Callable[[str], None] | None = None,
) -> list[dict]:
    """
    Sends the full OCR text of the PDF along with the syllabus details to Gemini,
    asking it to extract QA pairs, map them to the specific syllabus points,
    and generate fodder material (data definitions, case studies, mnemonics).
    Returns the parsed list of mappings.
    """
    from google import genai
    from google.genai import types
    import json
    import time
    from syllabus import SYLLABUS
    
    def log(msg: str):
        logger.info(msg)
        if log_callback:
            log_callback(msg)

    # Get syllabus details for the subject
    subject_syllabus = SYLLABUS.get(subject, [])
    syllabus_str = json.dumps(subject_syllabus, indent=2)

    prompt = f"""
    You are an expert UPSC mentor and evaluator. Below is the full text of a candidate's handwritten answer copy (which includes page markers like '=== PAGE X ===').
    Your task is to:
    1. Read through the text and extract all the questions written by the candidate (or printed on the paper) and their corresponding handwritten answers.
    2. For each question-answer pair, identify the page number it resides on based on the page markers.
    3. Map each question-answer pair to the most relevant syllabus section and specific syllabus point from the official UPSC syllabus provided below.
    4. For each question-answer, identify or generate relevant "fodder materials" containing:
       - 'data_definitions': key facts, data, stats, or structural definitions that can enhance this mains answer.
       - 'case_studies': real-world examples, cases, commissions, or incidents mentioned in the copy or highly relevant to the question.
       - 'mnemonics': mnemonics, acronyms, or keywords used to easily memorize the core points/arguments of the answer. If no mnemonic exists, create an intuitive one.

    Official Syllabus for {subject}:
    {syllabus_str}

    Instructions for mapping:
    - CRITICAL: If a question is present in the copy but does not have a corresponding handwritten answer (e.g., the candidate skipped it, left it blank, or did not write any response), you MUST skip it entirely. Do NOT extract it or include it in the output.
    - Choose the 'syllabus_section' and 'syllabus_point' strictly from the syllabus provided above. Do not invent sections or points.
    - If a question does not match any point, map it to the closest general point or section.
    - Group QAs that belong to the same page, section, and point together under one 'processed_document' entry.
    - Output only the structured JSON matching the requested schema.

    Extracted Answer Sheet Text:
    {full_text}
    """

    max_retries = max(2, len(rotator.api_keys) * 2)
    last_error = None

    for attempt in range(max_retries):
        key = rotator.get_key()
        key_preview = key[:8] + "..." if key else "None"
        log(f"🔄 Attempting syllabus mapping using API Key index {rotator.current_index} ({key_preview})...")
        
        try:
            client = genai.Client(api_key=key)
            
            response = client.models.generate_content(
                model="gemini-3.5-flash",
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=SyllabusMappingResult,
                    temperature=0.0
                )
            )
            
            # Response will be valid JSON matching SyllabusMappingResult
            result_dict = json.loads(response.text)
            log("✅ Syllabus mapping completed successfully!")
            return result_dict.get("processed_documents", [])
            
        except Exception as e:
            last_error = e
            log(f"⚠️ Syllabus mapping error with API Key index {rotator.current_index}: {str(e)}")
            rotator.rotate()
            time.sleep(1.0)
            
    raise RuntimeError(f"All Gemini API Keys failed or exhausted during syllabus mapping. Last error: {last_error}")


def save_processed_json(
    candidate_name: str,
    candidate_rank: str,
    subject: str,
    local_file_path: str,
    extracted_date: str,
    processed_documents: list[dict],
) -> str:
    """
    Serializes the final syllabus-mapped results to a JSON file exactly matching the user's requested schema.
    """
    import json
    from pathlib import Path
    
    json_dir = Path(__file__).parent / "processed_json"
    json_dir.mkdir(parents=True, exist_ok=True)
    
    formatted_docs = []
    for doc in processed_documents:
        qa_list = []
        for qa in doc.get("qa_pairs", []):
            fodder = qa.get("fodder_material", {})
            qa_list.append({
                "question": qa.get("question", ""),
                "answer": qa.get("answer", ""),
                "fodder_material": {
                    "data_definitions": fodder.get("data_definitions", ""),
                    "case_studies": fodder.get("case_studies", ""),
                    "mnemonics": fodder.get("mnemonics", "")
                }
            })
            
        formatted_docs.append({
            "subject": subject,
            "syllabus_section": doc.get("syllabus_section", ""),
            "syllabus_point": doc.get("syllabus_point", ""),
            "source_metadata": {
                "local_file_path": local_file_path,
                "page_number": doc.get("page_number", 1)
            },
            "qa_pairs": qa_list
        })
        
    json_data = {
        "candidate_name": candidate_name,
        "candidate_rank": candidate_rank,
        "extracted_date": extracted_date,
        "processed_documents": formatted_docs
    }
    
    file_name = Path(local_file_path).name
    json_file_path = json_dir / f"{Path(file_name).stem}.json"
    with open(json_file_path, "w", encoding="utf-8") as f:
        json.dump(json_data, f, indent=2, ensure_ascii=False)
        
    return str(json_file_path)

