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

import random
import time

def unescape_string_fields(obj):
    """Recursively replace literal backslash-escaped characters with actual control characters."""
    if isinstance(obj, str):
        return obj.replace("\\n", "\n").replace("\\t", "\t").replace("\\r", "\r")
    elif isinstance(obj, list):
        return [unescape_string_fields(item) for item in obj]
    elif isinstance(obj, dict):
        return {key: unescape_string_fields(val) for key, val in obj.items()}
    return obj


def smart_delay(attempt: int, base_delay: int = 4, max_delay: int = 60) -> None:
    """Exponential Backoff with Full Jitter to prevent thundering herd problem."""
    delay = min(base_delay * (2 ** attempt), max_delay)
    jitter = random.uniform(0, delay)  # Full jitter
    time.sleep(delay + jitter)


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
    """Manages rotation over multiple Gemini API keys with 24-hour cooldown on quota exhaustion."""
    
    _COOLDOWN_FILE = Path(__file__).parent / "api_key_cooldowns.json"
    _DISABLED_FILE = Path(__file__).parent / "api_key_disabled.json"
    _COOLDOWN_HOURS = 24

    def __init__(self, api_keys: list[str]):
        import json
        import datetime
        # Strip and filter empty keys
        self.api_keys = [k.strip() for k in api_keys if k.strip()]
        self.current_index = 0
        # Cooldown dict: key_preview -> ISO expiry timestamp
        self._cooldowns: dict[str, str] = {}
        self._load_cooldowns()
        # Disabled keys set
        self._disabled: set[str] = set()
        self._load_disabled()

    def _key_id(self, key: str) -> str:
        """Short deterministic identifier for a key (first 12 chars)."""
        return key[:12] if key else "unknown"

    def _load_cooldowns(self) -> None:
        """Load persisted cooldown state from disk."""
        import json
        import datetime
        try:
            if self._COOLDOWN_FILE.exists():
                with open(self._COOLDOWN_FILE, "r") as f:
                    raw = json.load(f)
                now = datetime.datetime.now(datetime.timezone.utc)
                # Only keep non-expired entries
                self._cooldowns = {
                    k: v for k, v in raw.items()
                    if datetime.datetime.fromisoformat(v) > now
                }
                self._save_cooldowns()
        except Exception as e:
            logger.warning("Failed to load API key cooldowns: %s", e)
            self._cooldowns = {}

    def _save_cooldowns(self) -> None:
        """Persist cooldown state to disk."""
        import json
        try:
            with open(self._COOLDOWN_FILE, "w") as f:
                json.dump(self._cooldowns, f, indent=2)
        except Exception as e:
            logger.warning("Failed to save API key cooldowns: %s", e)

    def _load_disabled(self) -> None:
        """Load persisted disabled state from disk."""
        import json
        try:
            if self._DISABLED_FILE.exists():
                with open(self._DISABLED_FILE, "r") as f:
                    self._disabled = set(json.load(f))
            else:
                self._disabled = set()
        except Exception as e:
            logger.warning("Failed to load disabled API keys: %s", e)
            self._disabled = set()

    def _save_disabled(self) -> None:
        """Persist disabled state to disk."""
        import json
        try:
            with open(self._DISABLED_FILE, "w") as f:
                json.dump(list(self._disabled), f, indent=2)
        except Exception as e:
            logger.warning("Failed to save disabled API keys: %s", e)

    def is_disabled(self, key: str) -> bool:
        """Check if a key is manually disabled."""
        kid = self._key_id(key)
        return kid in self._disabled

    def toggle_disable(self, index: int) -> bool:
        """Toggles the disabled state of a key by index. Returns the new disabled state."""
        if 0 <= index < len(self.api_keys):
            key = self.api_keys[index]
            kid = self._key_id(key)
            if kid in self._disabled:
                self._disabled.remove(kid)
                self._save_disabled()
                return False
            else:
                self._disabled.add(kid)
                self._save_disabled()
                return True
        raise ValueError("Invalid key index")

    def mark_exhausted(self, key: str, duration_seconds: int | None = None) -> None:
        """Mark a key as exhausted. Defaults to 24 hours if duration_seconds is None."""
        import datetime
        duration = datetime.timedelta(seconds=duration_seconds) if duration_seconds is not None else datetime.timedelta(hours=self._COOLDOWN_HOURS)
        expiry = datetime.datetime.now(datetime.timezone.utc) + duration
        kid = self._key_id(key)
        self._cooldowns[kid] = expiry.isoformat()
        self._save_cooldowns()
        logger.warning("🔒 API Key %s... marked as EXHAUSTED until %s", kid[:8], expiry.strftime("%Y-%m-%d %H:%M:%S UTC"))

    def is_exhausted(self, key: str) -> bool:
        """Check if a key is currently on cooldown."""
        import datetime
        kid = self._key_id(key)
        expiry_str = self._cooldowns.get(kid)
        if not expiry_str:
            return False
        expiry = datetime.datetime.fromisoformat(expiry_str)
        if datetime.datetime.now(datetime.timezone.utc) >= expiry:
            # Cooldown expired, remove it
            del self._cooldowns[kid]
            self._save_cooldowns()
            return False
        return True

    def get_key(self) -> str | None:
        """Get the current active (non-exhausted and not disabled) key, or None if all exhausted/disabled."""
        if not self.api_keys:
            return None
        # Try to find a non-exhausted and non-disabled key starting from current_index
        for _ in range(len(self.api_keys)):
            key = self.api_keys[self.current_index]
            if not self.is_disabled(key) and not self.is_exhausted(key):
                return key
            # Skip to next key
            self.current_index = (self.current_index + 1) % len(self.api_keys)
        return None  # All keys are exhausted or disabled

    def rotate(self) -> str | None:
        """Move to the next available (non-exhausted and not disabled) API key."""
        if not self.api_keys:
            return None
        # Move to next index first
        self.current_index = (self.current_index + 1) % len(self.api_keys)
        # Find next non-exhausted and non-disabled key
        for _ in range(len(self.api_keys)):
            key = self.api_keys[self.current_index]
            if not self.is_disabled(key) and not self.is_exhausted(key):
                logger.info("Rotated to Gemini API key index %d: %s...", self.current_index, key[:10] if key else "")
                return key
            self.current_index = (self.current_index + 1) % len(self.api_keys)
        logger.warning("⚠️ All API keys are currently on cooldown or manually disabled!")
        return None

    def has_keys(self) -> bool:
        return len(self.api_keys) > 0

    def get_available_count(self) -> int:
        """Returns the number of keys NOT currently on cooldown and NOT disabled."""
        return sum(1 for k in self.api_keys if not self.is_disabled(k) and not self.is_exhausted(k))

    def get_key_statuses(self) -> list[dict]:
        """Returns status info for all keys (for the API key status panel)."""
        import datetime
        statuses = []
        now = datetime.datetime.now(datetime.timezone.utc)
        for i, key in enumerate(self.api_keys):
            kid = self._key_id(key)
            is_disabled = kid in self._disabled
            expiry_str = self._cooldowns.get(kid)
            if expiry_str:
                expiry = datetime.datetime.fromisoformat(expiry_str)
                if now >= expiry:
                    status = "active"
                    remaining = None
                else:
                    status = "exhausted"
                    remaining = str(expiry - now).split(".")[0]  # e.g., "23:45:12"
                    
            else:
                status = "active"
                remaining = None
            statuses.append({
                "index": i,
                "key_preview": key[:8] + "..." + key[-4:] if len(key) > 12 else key[:8] + "...",
                "status": status,
                "cooldown_remaining": remaining,
                "disabled": is_disabled
            })
        return statuses

    @staticmethod
    def is_quota_error(error: Exception) -> bool:
        """Detect if an error is a 429 / quota exhaustion error."""
        err_str = str(error).lower()
        return "429" in err_str or "quota" in err_str or "resource_exhausted" in err_str or "rate limit" in err_str


def ocr_image_gemini_with_retry(image: Image.Image, rotator: GeminiRotator, model_name: str | None = None) -> str:
    """
    Run Gemini Vision OCR on a single PIL Image with key rotation on failure.

    Args:
        image: PIL Image to OCR.
        rotator: GeminiRotator instance containing the list of API keys.
        model_name: Optional model name to override the default.

    Returns:
        Extracted text as a string.
    """
    import google.generativeai as genai
    import time

    if not rotator.has_keys():
        raise ValueError("No Gemini API Keys configured. Please set them in your .env or sidebar.")

    max_attempts = 30
    last_error = None
    models_to_try = [model_name or config.GEMINI_MODEL, "gemini-3.1-flash-lite", "gemini-2.5-flash"]

    for attempt in range(max_attempts):
        # Round-robin model cycling
        model_to_use = models_to_try[attempt % len(models_to_try)]
        
        # Rotate key on every attempt
        rotator.rotate()
        key = rotator.get_key()
        while key is None:
            logger.info("🔒 All Gemini API Keys are currently on cooldown. Waiting 60s...")
            time.sleep(60)
            key = rotator.get_key()
            
        try:
            # Configure the client
            genai.configure(api_key=key)
            model = genai.GenerativeModel(model_to_use)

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
                "Gemini API call failed on attempt %d/%d using model=%s key=%s. Error: %s",
                attempt + 1, max_attempts, model_to_use, key_preview, str(e)
            )

            err_str = str(e).lower()
            if "503" in err_str:
                logger.warning(f"🔒 Server overloaded (503) on '{model_to_use}'. Trying next model+key in 10s...")
                time.sleep(10)
                continue
            elif GeminiRotator.is_quota_error(e):
                if "1500" in err_str:
                    rotator.mark_exhausted(key, duration_seconds=24*3600)
                else:
                    rotator.mark_exhausted(key, duration_seconds=65)

            smart_delay(min(attempt, 4))

    # If all attempts fail, raise exception
    raise RuntimeError(f"All Gemini API Keys failed or exhausted after {max_attempts} attempts. Last error: {last_error}")


def ocr_and_map_image_gemini_with_retry(
    image: Image.Image,
    page_num: int,
    subject: str,
    rotator: GeminiRotator,
    model_name: str | None = None,
    log_callback: Callable[[str], None] | None = None,
) -> tuple[str, list[dict]]:
    """
    Combines OCR Extraction and Syllabus Mapping into a SINGLE Gemini call per page.
    Returns:
        tuple containing (extracted_text: str, mappings: list[dict])
    """
    from google import genai
    from google.genai import types
    import json
    import time
    from syllabus import SYLLABUS

    if not rotator.has_keys():
        raise ValueError("No Gemini API Keys configured. Please set them in your .env or sidebar.")

    if "Anthropology" in subject:
        subject_syllabus = SYLLABUS.get("Anthropology Paper 1", []) + SYLLABUS.get("Anthropology Paper 2", [])
        subject_name_in_prompt = "Anthropology Paper 1 & 2"
    else:
        subject_syllabus = SYLLABUS.get(subject, [])
        subject_name_in_prompt = subject

    syllabus_str = json.dumps(subject_syllabus, indent=2)

    prompt = f"""
    You are an expert OCR engine, UPSC mentor, and evaluator.
    I have provided an image of a single page from a candidate's handwritten answer sheet. 
    This is PAGE NUMBER {page_num}.

    Your task is two-fold:
    
    1. TRANSCRIBE & FORMAT (VERBATIM):
       - Transcribe all the readable text on this page.
       - Correct minor spelling and grammatical errors to ensure the text is clean and readable, but do NOT rewrite or summarize. Keep the exact original meaning.
       - STRICT FORMATTING RULES:
          * Highlight important keywords, facts, and titles by using **bold** text.
          * Headings MUST be formatted exactly as `### **HEADING**`.
          * Subheadings MUST be formatted exactly as `#### *Subheading*`.
          * Preserve the candidate's exact point-wise and paragraph-wise structure verbatim. If the candidate used bullet points (like `-`, `*`, or arrows), keep them as bullet points. If they used numbers (like `1.`, `(1)`, `1)`), keep them in that exact numbering format. If they wrote paragraphs without any list markers, keep them as normal paragraphs.
          * Examples MUST be formatted exactly as `**Example:** ...`.
          * Preserve original paragraph breaks EXACTLY as shown in the handwriting. Separate distinct paragraphs with double newlines (\n\n).
       - Output this exact verbatim transcription perfectly formatted in the `page_transcripts` array (with `page_number`: {page_num}).

    2. SYLLABUS MAPPING:
       - Read the transcribed text and extract the question and the corresponding handwritten answer.
       - CRITICAL: If the page contains ONLY general test instructions, cover pages, evaluator feedback, or topper metadata (e.g., "GENERAL INSTRUCTIONS", "Student's Queries for the Evaluator"), you MUST ignore it completely. Return an empty array `[]` for `processed_documents` if the page has no actual syllabus question and answer content.
       - IMPORTANT: If the page contains a continuation of an answer from a previous page (i.e. there is no explicit new question), DO NOT infer a new question. You MUST set the question text EXACTLY to '[CONTINUATION]'. We will link it to the previous page's question automatically.
       - If there is no explicit question AND it is NOT a continuation, INFER a realistic UPSC Mains-style question based on the answer content.
       - Map the question-answer pair to the most relevant syllabus section and point from the Official Syllabus provided below.
       - Extract fodder materials: 'data_definitions', 'case_studies', and 'mnemonics'.
       - Output this in the `processed_documents` array (with `page_number`: {page_num}).
       - CRITICAL: The 'answer' field inside the QA pair MUST contain the EXACT VERBATIM text from the image, perfectly formatted according to the STRICT FORMATTING RULES above. Do not output it as a single unformatted string.

    Official Syllabus for {subject_name_in_prompt}:
    {syllabus_str}
    """

    max_attempts = 30
    last_error = None
    models_to_try = [model_name or config.GEMINI_MODEL, "gemini-3.1-flash-lite", "gemini-2.5-flash"]
    recitation_models: set[str] = set()

    for attempt in range(max_attempts):
        active_model = models_to_try[attempt % len(models_to_try)]
        
        if active_model in recitation_models:
            if len(recitation_models) >= len(models_to_try):
                raise RuntimeError("All models returned RECITATION for this content.")
            continue
        
        rotator.rotate()
        key = rotator.get_key()
        while key is None:
            time.sleep(60)
            key = rotator.get_key()
            
        try:
            client = genai.Client(api_key=key)
            safety_settings = [
                types.SafetySetting(
                    category=types.HarmCategory.HARM_CATEGORY_HARASSMENT,
                    threshold=types.HarmBlockThreshold.BLOCK_NONE,
                ),
                types.SafetySetting(
                    category=types.HarmCategory.HARM_CATEGORY_HATE_SPEECH,
                    threshold=types.HarmBlockThreshold.BLOCK_NONE,
                ),
                types.SafetySetting(
                    category=types.HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
                    threshold=types.HarmBlockThreshold.BLOCK_NONE,
                ),
                types.SafetySetting(
                    category=types.HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
                    threshold=types.HarmBlockThreshold.BLOCK_NONE,
                ),
                types.SafetySetting(
                    category=types.HarmCategory.HARM_CATEGORY_CIVIC_INTEGRITY,
                    threshold=types.HarmBlockThreshold.BLOCK_NONE,
                ),
            ]

            response = client.models.generate_content(
                model=active_model,
                contents=[prompt, image],
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=SyllabusMappingResult,
                    temperature=0.0,
                    safety_settings=safety_settings
                )
            )
            
            if response.text is None:
                raise ValueError("Gemini returned an empty or blocked response.")
            
            result_dict = unescape_string_fields(json.loads(response.text))
            
            # Extract transcript
            transcripts = result_dict.get("page_transcripts", [])
            page_text = transcripts[0]["text_content"] if transcripts else ""
            
            # Extract mappings
            mappings = result_dict.get("processed_documents", [])
            
            # Post-process CONTINUATION
            active_question = None
            active_section = None
            active_point = None
            mappings.sort(key=lambda x: x.get("page_number", 1))
            for mapping in mappings:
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
            
            return page_text, mappings

        except Exception as e:
            last_error = e
            err_str = str(e).lower()
            
            if "recitation" in err_str:
                recitation_models.add(active_model)
                time.sleep(5)
                continue

            if ("safety" in err_str or "blocked" in err_str) and "recitation" not in err_str:
                break

            if "503" in err_str:
                time.sleep(10)
                continue
            elif GeminiRotator.is_quota_error(e):
                if "1500" in err_str:
                    rotator.mark_exhausted(key, duration_seconds=24*3600)
                else:
                    rotator.mark_exhausted(key, duration_seconds=65)

            smart_delay(min(attempt, 4))

    raise RuntimeError(f"OCR and Syllabus mapping failed after {max_attempts} attempts. Last error: {last_error}")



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

    max_attempts = 30
    last_error = None
    models_to_try = [config.GEMINI_MODEL, "gemini-3.1-flash-lite", "gemini-2.5-flash"]
    recitation_models: set[str] = set()

    for attempt in range(max_attempts):
        # Round-robin: cycle model on every attempt
        active_model = models_to_try[attempt % len(models_to_try)]
        
        if active_model in recitation_models:
            if len(recitation_models) >= len(models_to_try):
                raise RuntimeError("All models returned RECITATION for this content.")
            continue
        
        # Rotate API key on every attempt
        rotator.rotate()
        key = rotator.get_key()
        while key is None:
            log("🔒 All Gemini API Keys are currently on cooldown. Waiting 60s...")
            time.sleep(60)
            key = rotator.get_key()
            
        key_preview = key[:8] + "..." if key else "None"
        log(f"🔄 Attempt {attempt + 1}/{max_attempts}: Model={active_model} | Key index {rotator.current_index} ({key_preview}) | File='{Path(pdf_path).name}'")
        
        uploaded_file = None
        try:
            # 1. Initialize client
            client = genai.Client(api_key=key)
            
            # 2. Upload file
            uploaded_file = client.files.upload(file=pdf_path)
            log(f"✅ Uploaded successfully. Backend Name: {uploaded_file.name}")
            
            # 3. Wait for the file to process
            log("⏳ Waiting for file processing on Google backend...")
            start_wait = time.time()
            uploaded_file = client.files.get(name=uploaded_file.name)
            while uploaded_file.state.name == "PROCESSING":
                time.sleep(2.0)
                uploaded_file = client.files.get(name=uploaded_file.name)
                if time.time() - start_wait > 300:
                    raise TimeoutError("Timeout waiting for PDF file processing on Google backend.")
                
            if uploaded_file.state.name == "FAILED":
                raise ValueError(f"Gemini file processing failed: {uploaded_file.error.message}")
                
            log(f"🤖 Gemini is active. Prompting {active_model} to extract text page-by-page...")
            
            system_instruction = (
                "You are an expert OCR and text extraction system. Your sole task is to "
                "transcribe and extract all readable text content from the provided document "
                "page by page. Correct minor spelling and grammatical errors minimally without rewriting.\n"
                "Clean up and format the extracted text perfectly using strict Markdown.\n"
                "STRICT FORMATTING RULES:\n"
                "- Highlight important keywords, facts, and titles by using **bold** text.\n"
                "- Headings MUST be formatted exactly as `### **HEADING**`.\n"
                "- Subheadings MUST be formatted exactly as `#### *Subheading*`.\n"
                "- Preserve the candidate's exact point-wise and paragraph-wise structure verbatim. If the candidate used bullet points (like `-`, `*`, or arrows), keep them as bullet points. If they used numbers (like `1.`, `(1)`, `1)`), keep them in that exact numbering format. If they wrote paragraphs without any list markers, keep them as normal paragraphs. Do NOT force all list items/bullets to a single strict numbered format.\n"
                "- Examples MUST be formatted exactly as `**Example:** ...`.\n"
                "- Preserve original paragraph breaks EXACTLY as shown in the handwriting. Separate distinct paragraphs with double newlines (\\n\\n).\n"
                "Do not summarize, explain, comment, or format it as a conversation. "
                "For each page, you MUST print a clear marker '=== PAGE X ===' (where X is the page number "
                "starting from 1) on a new line, followed by the transcribed text of that page. "
                "Output just the transcribed text."
            )
            
            prompt = (
                "Please extract and output all the text content from this document page-by-page. "
                "Clean up and format it perfectly according to the STRICT FORMATTING RULES. "
                "Mark the beginning of each page with a '=== PAGE X ===' marker (where X is the 1-indexed page number, e.g. === PAGE 1 ===)."
            )
            
            # 4. Generate content
            response = client.models.generate_content(
                model=active_model,
                contents=[uploaded_file, prompt],
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    temperature=0.0
                )
            )
            
            extracted_text = response.text or ""
            pages_data = parse_gemini_ocr_output(extracted_text)
            
            log(f"🎉 Successfully extracted {len(pages_data)} pages from '{Path(pdf_path).name}' using {active_model}!")
            return pages_data
            
        except Exception as e:
            last_error = e
            err_str = str(e).lower()
            log(f"⚠️ Error with model={active_model}, key index {rotator.current_index}: {str(e)}")
            
            if "recitation" in err_str:
                recitation_models.add(active_model)
                log(f"⚠️ RECITATION on model '{active_model}'. Will try other models.")
                time.sleep(5)
                continue

            if ("safety" in err_str or "blocked" in err_str) and "recitation" not in err_str:
                log("🛑 Content safety block detected (non-RECITATION). Aborting.")
                break

            if "503" in err_str:
                log(f"🔒 Server overloaded (503) on '{active_model}'. Will try next model+key combo in 10s...")
                time.sleep(10)
                continue
            elif GeminiRotator.is_quota_error(e):
                if "1500" in err_str:
                    rotator.mark_exhausted(key, duration_seconds=24*3600)
                    log(f"🔒 Daily Quota Exceeded (RPD). Key index {rotator.current_index} exhausted for 24 hours.")
                else:
                    rotator.mark_exhausted(key, duration_seconds=65)
                    log(f"🔒 Rate Limit Exceeded (RPM/TPM). Key index {rotator.current_index} cooling down for 65s.")
            
            smart_delay(min(attempt, 4))
            
        finally:
            # Clean up the file from Google servers immediately
            if uploaded_file is not None:
                try:
                    log(f"🗑️ Deleting file '{uploaded_file.name}' from Gemini storage...")
                    client.files.delete(name=uploaded_file.name)
                    log("✅ Deleted from storage.")
                except Exception as cleanup_err:
                    log(f"⚠️ Cleanup failed: {str(cleanup_err)}")

    raise RuntimeError(f"OCR extraction failed after {max_attempts} attempts. Last error: {last_error}")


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

class PageTranscript(BaseModel):
    page_number: int
    text_content: str

class SyllabusMappingResult(BaseModel):
    processed_documents: List[MappedQA]
    page_transcripts: List[PageTranscript]

def map_questions_to_syllabus(
    full_text: str,
    subject: str,
    rotator: GeminiRotator,
    log_callback: Callable[[str], None] | None = None,
    model_name: str | None = None,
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
    if "Anthropology" in subject:
        subject_syllabus = SYLLABUS.get("Anthropology Paper 1", []) + SYLLABUS.get("Anthropology Paper 2", [])
        subject_name_in_prompt = "Anthropology Paper 1 & 2"
    else:
        subject_syllabus = SYLLABUS.get(subject, [])
        subject_name_in_prompt = subject

    syllabus_str = json.dumps(subject_syllabus, indent=2)

    prompt = f"""
    You are an expert UPSC mentor and evaluator. Below is the full text of a candidate's handwritten answer copy (which includes page markers like '=== PAGE X ===').
    Your task is to:
    1. Read through the text and extract all the questions written by the candidate (or printed on the paper) and their corresponding handwritten answers.
       - IMPORTANT: Some answer copies may NOT contain explicit questions at all — the candidate only wrote answers directly. In such cases, you MUST carefully read each answer and INFER or GENERATE a suitable UPSC Mains-style question that the answer is addressing. Use the syllabus context and the answer content to craft a realistic, exam-appropriate question. The generated question should be concise, specific, and match the style of actual UPSC Mains questions (e.g., 'Discuss the role of...', 'Critically examine...', 'What are the challenges...'). Never leave the 'question' field empty or blank.
    2. For each question-answer pair, identify the page number it resides on based on the page markers.
       - CRITICAL: If an answer spans multiple pages, you MUST split the answer page-by-page. Create a separate mapped entry for each page.
       - EVERY single page in the input text (except pages that are completely blank or have no answers) MUST have at least one entry in the 'processed_documents' output list. If a page contains a continuation of an answer from a previous page, you MUST create a MappedQA entry for this page, with the page_number set to this page's number, and set the question EXACTLY to '[CONTINUATION]'. Do not append '(Contd.)' or infer a new question. We will link it to the previous page automatically.
       - The 'answer' field for that page's QA pair MUST ONLY contain text that actually appears on that page in the input. Do not combine or merge text from multiple pages into a single page's answer. Keep them strictly separated by their page markers.
    3. Map each question-answer pair to the most relevant syllabus section and specific syllabus point from the official UPSC syllabus provided below.
    4. Clean and format the answer text of each page perfectly using STRICT FORMATTING RULES:
       - Transcribe the text clearly. Correct minor spelling and grammatical errors to ensure the text is clean and readable, but do NOT rewrite or summarize. Keep the exact original meaning.
       - Highlight important keywords, facts, and titles by using **bold** text.
       - Headings MUST be formatted exactly as `### **HEADING**`.
       - Subheadings MUST be formatted exactly as `#### *Subheading*`.
       - Preserve the candidate's exact point-wise and paragraph-wise structure verbatim. If the candidate used bullet points (like `-`, `*`, or arrows), keep them as bullet points. If they used numbers (like `1.`, `(1)`, `1)`), keep them in that exact numbering format. If they wrote paragraphs without any list markers, keep them as normal paragraphs. Do NOT force all list items/bullets to a single strict numbered format.
       - Examples MUST be formatted exactly as `**Example:** ...`.
       - Preserve original paragraph breaks EXACTLY as shown in the handwriting. Separate distinct paragraphs with double newlines (\n\n).
       - CRITICAL: The 'answer' field in the JSON MUST be formatted as a multi-line Markdown string. You MUST preserve the line breaks (\n\n) and include numbered lists (1., 2.), and headings (###) inside the string value. Do NOT output the answer as a single line or paragraph.
    5. For each question-answer, identify or generate relevant "fodder materials" containing:
       - 'data_definitions': key facts, data, stats, or structural definitions that can enhance this mains answer.
       - 'case_studies': real-world examples, cases, commissions, or incidents mentioned in the copy or highly relevant to the question.
       - 'mnemonics': mnemonics, acronyms, or keywords used to easily memorize the core points/arguments of the answer. If no mnemonic exists, create an intuitive one.

    Official Syllabus for {subject}:
    {syllabus_str}

    Instructions for mapping:
    - CRITICAL: If a page contains ONLY general test instructions, cover pages, evaluator feedback, or topper metadata (e.g., "GENERAL INSTRUCTIONS", "Student's Queries for the Evaluator"), you MUST skip it. Do NOT extract QA pairs for such administrative content.
    - CRITICAL: If a question is present in the copy but does not have a corresponding handwritten answer (e.g., the candidate skipped it, left it blank, or did not write any response), you MUST skip it entirely. Do NOT extract it or include it in the output.
    - CRITICAL: If the answer copy does NOT contain any explicit questions (only answers are written), you MUST infer a relevant UPSC Mains-style question from the answer content. Analyze the topic, arguments, and structure of each answer to generate a realistic question. The 'question' field must NEVER be empty — always provide a meaningful question string.
    - Choose the 'syllabus_section' and 'syllabus_point' strictly from the syllabus provided above. Do not invent sections or points.
    - Group QAs that belong to the same page, section, and point together under one 'processed_document' entry.
    - Output only the structured JSON matching the requested schema.

    Example of splitting a multi-page answer:
    Suppose Page 5 has the start of "Q1. What is inflation?" and the answer starts there.
    Page 6 has the continuation of the "Q1. What is inflation?" answer.
    You must output:
    - A MappedQA entry for page 5:
      {{
        "page_number": 5,
        "syllabus_section": "...",
        "syllabus_point": "...",
        "qa_pairs": [
          {{
            "question": "Q1. What is inflation?",
            "answer": "First part of the answer written on Page 5...\\n\\n1. Point one...\\n2. Point two...",
            "fodder_material": {{
              "data_definitions": "...",
              "case_studies": "...",
              "mnemonics": "..."
            }}
          }}
        ]
      }}
    - A MappedQA entry for page 6:
      {{
        "page_number": 6,
        "syllabus_section": "...",
        "syllabus_point": "...",
        "qa_pairs": [
          {{
            "question": "Q1. What is inflation? (Contd.)",
            "answer": "Second part of the answer written on Page 6...\\n\\n### Contemporary Relevance:\\n- Item A\\n- Item B",
            "fodder_material": {{
              "data_definitions": "...",
              "case_studies": "...",
              "mnemonics": "..."
            }}
          }}
        ]
      }}

    Extracted Answer Sheet Text:
    {full_text}
    """

    max_attempts = 30
    last_error = None
    models_to_try = [model_name or config.GEMINI_MODEL, "gemini-3.1-flash-lite", "gemini-2.5-flash"]
    recitation_models: set[str] = set()

    for attempt in range(max_attempts):
        # Round-robin: cycle model on every attempt
        active_model = models_to_try[attempt % len(models_to_try)]
        
        # Skip models that hit RECITATION for this content
        if active_model in recitation_models:
            if len(recitation_models) >= len(models_to_try):
                log("🛑 All models returned RECITATION. Skipping.")
                raise RuntimeError("All models returned RECITATION for this content.")
            continue
        
        # Rotate API key on every attempt
        rotator.rotate()
        key = rotator.get_key()
        while key is None:
            log("🔒 All Gemini API Keys are currently on cooldown. Waiting 60s...")
            time.sleep(60)
            key = rotator.get_key()
            
        key_preview = key[:8] + "..." if key else "None"
        log(f"🔄 Attempting syllabus mapping: Model={active_model} | Key index {rotator.current_index} ({key_preview})...")
        
        try:
            client = genai.Client(api_key=key)
            # Define safety settings to block nothing for UPSC copy analysis
            safety_settings = [
                types.SafetySetting(
                    category=types.HarmCategory.HARM_CATEGORY_HARASSMENT,
                    threshold=types.HarmBlockThreshold.BLOCK_NONE,
                ),
                types.SafetySetting(
                    category=types.HarmCategory.HARM_CATEGORY_HATE_SPEECH,
                    threshold=types.HarmBlockThreshold.BLOCK_NONE,
                ),
                types.SafetySetting(
                    category=types.HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
                    threshold=types.HarmBlockThreshold.BLOCK_NONE,
                ),
                types.SafetySetting(
                    category=types.HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
                    threshold=types.HarmBlockThreshold.BLOCK_NONE,
                ),
                types.SafetySetting(
                    category=types.HarmCategory.HARM_CATEGORY_CIVIC_INTEGRITY,
                    threshold=types.HarmBlockThreshold.BLOCK_NONE,
                ),
            ]

            response = client.models.generate_content(
                model=active_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=SyllabusMappingResult,
                    temperature=0.0,
                    safety_settings=safety_settings
                )
            )
            
            if response.text is None:
                block_reason = "Gemini returned an empty or blocked response (response.text is None)"
                if response.candidates:
                    first_cand = response.candidates[0]
                    if first_cand.finish_reason:
                        block_reason = f"Gemini content generation blocked. Finish reason: {first_cand.finish_reason}"
                        if hasattr(first_cand, "safety_ratings") and first_cand.safety_ratings:
                            ratings_str = ", ".join([f"{r.category}: {r.probability}" for r in first_cand.safety_ratings])
                            block_reason += f" (Safety ratings: {ratings_str})"
                elif response.prompt_feedback:
                    block_reason = f"Gemini prompt analysis blocked. Feedback: {response.prompt_feedback}"
                raise ValueError(block_reason)
            
            # Response will be valid JSON matching SyllabusMappingResult
            result_dict = unescape_string_fields(json.loads(response.text))
            mappings = result_dict.get("processed_documents", [])
            
            # Post-process CONTINUATION
            active_question = None
            active_section = None
            active_point = None
            mappings.sort(key=lambda x: x.get("page_number", 1))
            for mapping in mappings:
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
                        
            log("✅ Syllabus mapping completed successfully!")
            return mappings
            
        except Exception as e:
            last_error = e
            err_str = str(e).lower()
            log(f"⚠️ Syllabus mapping error: model={active_model}, key index {rotator.current_index}: {str(e)}")
            
            if "recitation" in err_str:
                recitation_models.add(active_model)
                log(f"⚠️ RECITATION on model '{active_model}'. Will try other models.")
                time.sleep(5)
                continue

            if ("safety" in err_str or "blocked" in err_str) and "recitation" not in err_str:
                log("🛑 Content safety block detected (non-RECITATION). Aborting.")
                break

            if "503" in err_str:
                log(f"🔒 Server overloaded (503) on '{active_model}'. Will try next model+key combo in 10s...")
                time.sleep(10)
                continue
            elif GeminiRotator.is_quota_error(e):
                if "1500" in err_str:
                    rotator.mark_exhausted(key, duration_seconds=24*3600)
                    log(f"🔒 Daily Quota Exceeded (RPD). Key index {rotator.current_index} exhausted for 24 hours.")
                else:
                    rotator.mark_exhausted(key, duration_seconds=65)
                    log(f"🔒 Rate Limit Exceeded (RPM/TPM). Key index {rotator.current_index} cooling down for 65s.")
            
            smart_delay(min(attempt, 4))
            
    raise RuntimeError(f"Syllabus mapping failed after {max_attempts} attempts. Last error: {last_error}")


def save_processed_json(
    candidate_name: str,
    candidate_rank: str,
    candidate_year: str,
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
        "candidate_year": candidate_year,
        "subject": subject,
        "extracted_date": extracted_date,
        "processed_documents": formatted_docs
    }
    
    file_name = Path(local_file_path).name
    json_file_path = json_dir / f"{Path(file_name).stem}.json"
    with open(json_file_path, "w", encoding="utf-8") as f:
        json.dump(json_data, f, indent=2, ensure_ascii=False)
        
    return str(json_file_path)


def ocr_and_map_pdf_gemini(
    pdf_path: str,
    subject: str,
    rotator: GeminiRotator,
    log_callback: Callable[[str], None] | None = None,
    model_name: str | None = None,
) -> tuple[list[dict], list[tuple[int, str]]]:
    """
    Uploads a PDF file using Google GenAI Files API, prompts Gemini to perform
    page-by-page OCR transcription and syllabus-mapped QA pair extraction,
    and returns both the mappings and the page-by-page transcripts.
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
    if "Anthropology" in subject:
        subject_syllabus = SYLLABUS.get("Anthropology Paper 1", []) + SYLLABUS.get("Anthropology Paper 2", [])
        subject_name_in_prompt = "Anthropology Paper 1 & 2"
    else:
        subject_syllabus = SYLLABUS.get(subject, [])
        subject_name_in_prompt = subject

    syllabus_str = json.dumps(subject_syllabus, indent=2)

    prompt = f"""
    You are an expert UPSC mentor and evaluator. Below is the uploaded candidate's handwritten answer copy.
    Your task is to perform page-by-page transcription, syllabus mapping, question extraction, and fodder generation in a single pass.
    
    CRITICAL INSTRUCTIONS:
    1. Page-by-Page Transcription:
       - Transcribe the handwritten text on each page exactly, preserving layout and using perfectly clean Markdown formatting.
       - Correct minor spelling and grammatical errors to ensure the text is clean and readable, but do NOT rewrite or summarize. Keep the exact original meaning.
       - STRICT FORMATTING RULES:
         * Highlight important keywords, facts, and titles by using **bold** text.
         * Headings MUST be formatted exactly as `### **HEADING**`.
         * Subheadings MUST be formatted exactly as `#### *Subheading*`.
         * Preserve the candidate's exact point-wise and paragraph-wise structure verbatim. If the candidate used bullet points (like `-`, `*`, or arrows), keep them as bullet points. If they used numbers (like `1.`, `(1)`, `1)`), keep them in that exact numbering format. If they wrote paragraphs without any list markers, keep them as normal paragraphs. Do NOT force all list items/bullets to a single strict numbered format.
         * Examples MUST be formatted exactly as `**Example:** ...`.
         * Preserve original paragraph breaks EXACTLY as shown in the handwriting. Separate distinct paragraphs with double newlines (\\n\\n).
       - Skip diagrams, drawings, sketches, or flowcharts entirely. Do not try to transcribe them as text/diagram markers.
       - Convert any tables in the document into text format (e.g. structured lists, indented descriptions) to ensure they show up clearly on the UI.
       - Return these transcripts in the `page_transcripts` list, matching page numbers exactly (1-indexed).
       
    2. Question Extraction and Syllabus Mapping:
       - Extract all mains questions written by the candidate (or printed on the paper) and their corresponding handwritten answers.
       - CRITICAL: If a page contains ONLY general test instructions, cover pages, evaluator feedback, or topper metadata (e.g., "GENERAL INSTRUCTIONS", "Student's Queries for the Evaluator"), you MUST ignore it completely. Do NOT extract QA pairs for non-academic/administrative pages.
       - IMPORTANT: Some answer copies may NOT contain explicit questions at all — the candidate only wrote answers directly. In such cases, you MUST carefully read each answer and INFER or GENERATE a suitable UPSC Mains-style question that the answer is addressing.
       - Map each question-answer pair to the most relevant syllabus section and specific syllabus point from the official UPSC syllabus provided below.
       
    3. Multi-page Answer Splitting:
       - If an answer spans multiple pages, you MUST split the answer page-by-page in the output list.
       - EVERY single page containing actual answer text MUST have a corresponding MappedQA entry.
       - For subsequent pages of a continuing answer, create a new MappedQA entry with the page_number set to that page, set the question EXACTLY to '[CONTINUATION]', and populate the answer field with ONLY the content written on that specific page. Do not append '(Contd.)' or infer a new question.
       - The 'answer' field inside the JSON MUST be a multi-line Markdown string. Preserve newlines (\\n) and format exactly according to the STRICT FORMATTING RULES above.
       
    4. Fodder Materials Generation:
       - 'data_definitions': key facts, data, stats, or structural definitions that can enhance this mains answer.
       - 'case_studies': real-world examples, cases, commissions, or incidents mentioned in the copy or highly relevant to the question.
       - 'mnemonics': mnemonics, acronyms, or keywords used to easily memorize the core points/arguments of the answer. If no mnemonic exists, create an intuitive one.

    Official Syllabus for {subject_name_in_prompt}:
    {syllabus_str}

    Instructions for mapping:
    - CRITICAL: Do NOT extract QA pairs for administrative pages, test instructions, or evaluator feedback.
    - CRITICAL: If the answer copy does NOT contain any explicit questions (only answers are written), you MUST infer a relevant UPSC Mains-style question from the answer content. The 'question' field must NEVER be empty.
    - CRITICAL: If a question is present in the copy but does not have a corresponding handwritten answer, you MUST skip it entirely.
    - Choose the 'syllabus_section' and 'syllabus_point' strictly from the syllabus provided above. Do not invent sections or points.
    - Group QAs that belong to the same page, section, and point together under one 'processed_document' entry.

    Example of splitting a multi-page answer:
    Suppose Page 5 has the start of "Q1. What is inflation?" and the answer starts there.
    Page 6 has the continuation of the "Q1. What is inflation?" answer.
    You must output:
    - A MappedQA entry for page 5:
      {{
        "page_number": 5,
        "syllabus_section": "...",
        "syllabus_point": "...",
        "qa_pairs": [
          {{
            "question": "Q1. What is inflation?",
            "answer": "First part of the answer written on Page 5...\\n\\n1. Point one...\\n2. Point two...",
            "fodder_material": {{
              "data_definitions": "...",
              "case_studies": "...",
              "mnemonics": "..."
            }}
          }}
        ]
      }}
    - A MappedQA entry for page 6:
      {{
        "page_number": 6,
        "syllabus_section": "...",
        "syllabus_point": "...",
        "qa_pairs": [
          {{
            "question": "Q1. What is inflation? (Contd.)",
            "answer": "Second part of the answer written on Page 6...\\n\\n### Contemporary Relevance:\\n- Item A\\n- Item B",
            "fodder_material": {{
              "data_definitions": "...",
              "case_studies": "...",
              "mnemonics": "..."
            }}
          }}
        ]
      }}
    """

    max_attempts = 30  # Max attempts per copy before giving up
    last_error = None
    # Model priority: gemini-3.1-flash-lite has highest free-tier limits (15 RPM, 500 RPD)
    # Round-robin cycle through models on every retry attempt
    models_to_try = [model_name or config.GEMINI_MODEL, "gemini-3.1-flash-lite", "gemini-2.5-flash"]
    # Track which models hit RECITATION for this specific content
    recitation_models: set[str] = set()

    for attempt in range(max_attempts):
        # Round-robin: cycle model on every attempt
        active_model = models_to_try[attempt % len(models_to_try)]
        
        # Skip models that hit RECITATION for this specific PDF
        if active_model in recitation_models:
            if len(recitation_models) >= len(models_to_try):
                # ALL models hit RECITATION — this is truly content-specific
                log("🛑 All models returned RECITATION for this PDF. Skipping this copy.")
                raise RuntimeError(f"All models returned RECITATION for '{Path(pdf_path).name}'. Content cannot be processed.")
            continue
        
        # Rotate API key on every attempt to spread load across backend shards
        rotator.rotate()
        key = rotator.get_key()
        while key is None:
            log("🔒 All Gemini API Keys are currently on cooldown. Waiting 60s...")
            time.sleep(60)
            key = rotator.get_key()
            
        key_preview = key[:8] + "..." if key else "None"
        log(f"🔄 Attempt {attempt + 1}/{max_attempts}: Model={active_model} | Key index {rotator.current_index} ({key_preview}) | File='{Path(pdf_path).name}'")
        
        uploaded_file = None
        try:
            client = genai.Client(api_key=key)
            uploaded_file = client.files.upload(file=pdf_path)
            log(f"✅ Uploaded successfully. Backend Name: {uploaded_file.name}")
            
            # Wait for file processing
            log("⏳ Waiting for file processing on Google backend...")
            start_wait = time.time()
            uploaded_file = client.files.get(name=uploaded_file.name)
            while uploaded_file.state.name == "PROCESSING":
                time.sleep(2.0)
                uploaded_file = client.files.get(name=uploaded_file.name)
                if time.time() - start_wait > 300:
                    raise TimeoutError("Timeout waiting for PDF file processing on Google backend.")
                
            if uploaded_file.state.name == "FAILED":
                raise ValueError(f"Gemini file processing failed: {uploaded_file.error.message}")
                
            # Define safety settings to block nothing for UPSC copy analysis
            safety_settings = [
                types.SafetySetting(
                    category=types.HarmCategory.HARM_CATEGORY_HARASSMENT,
                    threshold=types.HarmBlockThreshold.BLOCK_NONE,
                ),
                types.SafetySetting(
                    category=types.HarmCategory.HARM_CATEGORY_HATE_SPEECH,
                    threshold=types.HarmBlockThreshold.BLOCK_NONE,
                ),
                types.SafetySetting(
                    category=types.HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
                    threshold=types.HarmBlockThreshold.BLOCK_NONE,
                ),
                types.SafetySetting(
                    category=types.HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
                    threshold=types.HarmBlockThreshold.BLOCK_NONE,
                ),
                types.SafetySetting(
                    category=types.HarmCategory.HARM_CATEGORY_CIVIC_INTEGRITY,
                    threshold=types.HarmBlockThreshold.BLOCK_NONE,
                ),
            ]

            response = client.models.generate_content(
                model=active_model,
                contents=[uploaded_file, prompt],
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=SyllabusMappingResult,
                    temperature=0.0,
                    safety_settings=safety_settings
                )
            )
            
            if response.text is None:
                block_reason = "Gemini returned an empty or blocked response (response.text is None)"
                finish_reason_str = ""
                if response.candidates:
                    first_cand = response.candidates[0]
                    if first_cand.finish_reason:
                        finish_reason_str = str(first_cand.finish_reason)
                        block_reason = f"Gemini content generation blocked. Finish reason: {first_cand.finish_reason}"
                        if hasattr(first_cand, "safety_ratings") and first_cand.safety_ratings:
                            ratings_str = ", ".join([f"{r.category}: {r.probability}" for r in first_cand.safety_ratings])
                            block_reason += f" (Safety ratings: {ratings_str})"
                elif response.prompt_feedback:
                    block_reason = f"Gemini prompt analysis blocked. Feedback: {response.prompt_feedback}"
                raise ValueError(block_reason)
            
            result_dict = unescape_string_fields(json.loads(response.text))
            
            # Parse page transcripts into list of (page_num, text)
            page_transcripts = result_dict.get("page_transcripts", [])
            raw_pages = [(item.get("page_number", 1), item.get("text_content", "")) for item in page_transcripts]
            # Sort page transcripts by page number
            raw_pages.sort(key=lambda x: x[0])
            
            processed_documents = result_dict.get("processed_documents", [])
            
            # Post-process CONTINUATION
            active_question = None
            active_section = None
            active_point = None
            processed_documents.sort(key=lambda x: x.get("page_number", 1))
            for mapping in processed_documents:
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
            
            log(f"🎉 Successfully transcribed and mapped {len(raw_pages)} pages using {active_model}!")
            return processed_documents, raw_pages
            
        except Exception as e:
            last_error = e
            err_str = str(e).lower()
            log(f"⚠️ Error with model={active_model}, key index {rotator.current_index}: {str(e)}")
            
            # RECITATION: model-specific, not content-specific — try other models
            if "recitation" in err_str:
                recitation_models.add(active_model)
                log(f"⚠️ RECITATION on model '{active_model}'. Will try other models. ({len(recitation_models)}/{len(models_to_try)} models blocked)")
                time.sleep(5)
                continue

            # True safety blocks (hate speech, harassment etc.) — content-specific, abort
            if ("safety" in err_str or "blocked" in err_str) and "recitation" not in err_str:
                if "finish reason" in err_str and "recitation" not in err_str:
                    log("🛑 Content safety block detected (non-RECITATION). Aborting.")
                    break

            if "503" in err_str:
                log(f"🔒 Server overloaded (503) on model '{active_model}'. Will try next model+key combo in 10s...")
                time.sleep(10)
                continue
            elif GeminiRotator.is_quota_error(e):
                if "1500" in err_str:
                    rotator.mark_exhausted(key, duration_seconds=24*3600)
                    log(f"🔒 Daily Quota Exceeded (RPD). API Key index {rotator.current_index} marked as exhausted for 24 hours.")
                else:
                    rotator.mark_exhausted(key, duration_seconds=65)
                    log(f"🔒 Rate Limit Exceeded (RPM/TPM). API Key index {rotator.current_index} cooling down for 65s.")
            
            # For other errors, brief backoff
            smart_delay(min(attempt, 4))
            
        finally:
            if uploaded_file is not None:
                try:
                    log(f"🗑️ Deleting file '{uploaded_file.name}' from Gemini storage...")
                    client.files.delete(name=uploaded_file.name)
                    log("✅ Deleted from storage.")
                except Exception as cleanup_err:
                    log(f"⚠️ Cleanup failed: {str(cleanup_err)}")

    raise RuntimeError(f"Failed to process '{Path(pdf_path).name}' after {max_attempts} attempts. Last error: {last_error}")


