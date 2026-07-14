# api.py — FastAPI Backend service

from fastapi import FastAPI, HTTPException, File, UploadFile, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, Response
from pydantic import BaseModel
from typing import List
import os
import json
import time
import queue
import threading
import datetime
import logging
import base64
from pathlib import Path

logger = logging.getLogger(__name__)

# Add project modules to python path
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import config
import ocr_engine
import indexer
import search

app = FastAPI(title="UPSC Search App API")

# Configure CORS so React frontend on localhost:5173 can access
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize Database Schemas
indexer.init_db()
indexer.init_progress_db()

# ---------------------------------------------------------------------------
# Startup migration: fix subject names from raw folder names to standardized
# ---------------------------------------------------------------------------
def _migrate_subject_names():
    """Fix documents stored with raw folder names like 'I.Essay' instead of 'Essay'."""
    import sqlite3
    db_path = config.DB_PATH
    if not os.path.exists(db_path):
        return
    
    # Mapping from incorrect subject names to corrected ones
    fixes = {
        "I.Essay": "Essay",
        "H.Anthroplogy": "Anthropology Paper 1",
        "H.Anthropology": "Anthropology Paper 1",
    }
    
    conn = sqlite3.connect(db_path)
    try:
        for wrong, correct in fixes.items():
            result = conn.execute(
                "UPDATE documents SET subject = ? WHERE subject = ?",
                (correct, wrong)
            )
            if result.rowcount > 0:
                logger.info("Migrated %d documents from subject '%s' to '%s'", result.rowcount, wrong, correct)
        conn.commit()
    except Exception as e:
        logger.error("Subject migration failed: %s", e)
    finally:
        conn.close()

_migrate_subject_names()


class ProcessRequest(BaseModel):
    file_path: str
    subject: str
    candidate_name: str
    candidate_rank: str


@app.get("/api/process-stream")
def process_stream(file_path: str, subject: str, candidate_name: str, candidate_rank: str, candidate_year: str, model_name: str = None):
    """
    Asynchronously runs the OCR extraction and syllabus mapping pipeline for a single file.
    Streams execution logs back to the client in real-time via Server-Sent Events (SSE).
    """
    clean_path = file_path.strip().strip('"').strip("'")
    
    if not os.path.exists(clean_path):
        def err_gen():
            yield f"data: ❌ Error: File not found at path '{clean_path}'\n\n"
            yield "data: [DONE]\n\n"
        return StreamingResponse(err_gen(), media_type="text/event-stream")

    def log_generator():
        log_queue = queue.Queue()

        def log_cb(msg: str):
            log_queue.put(msg)

        def run_pipeline():
            try:
                log_cb(f"🚀 Starting UPSC processing pipeline...")
                log_cb(f"📁 Local File Path: {clean_path}")
                log_cb(f"📚 Subject selected: {subject}")
                log_cb(f"👤 Candidate Name: {candidate_name}")
                log_cb(f"🏅 Candidate Rank: {candidate_rank}")
                log_cb(f"📅 Topper Year: {candidate_year}")
                if model_name:
                    log_cb(f"🤖 Model Override: {model_name}")

                # 1. Setup API rotator
                rotator = ocr_engine._setup_rotator(config.GEMINI_API_KEYS)
                if not rotator.has_keys():
                    raise ValueError("No Gemini API Keys configured. Please check your `.env` file.")

                # 2. Run combined OCR and Syllabus Mapping (single request)
                log_cb("🔄 Initiating combined OCR & Syllabus Mapping via Gemini Files API...")
                mappings, raw_pages = ocr_engine.ocr_and_map_pdf_gemini(
                    pdf_path=clean_path,
                    subject=subject,
                    rotator=rotator,
                    log_callback=log_cb,
                    model_name=model_name
                )

                if not raw_pages:
                    raise ValueError("OCR returned no text content.")

                # 3. Save JSON Schema file
                log_cb("💾 Serializing syllabus-mapped JSON file...")
                today_str = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                json_path = ocr_engine.save_processed_json(
                    candidate_name=candidate_name,
                    candidate_rank=candidate_rank,
                    candidate_year=candidate_year,
                    subject=subject,
                    local_file_path=clean_path,
                    extracted_date=today_str,
                    processed_documents=mappings
                )
                log_cb(f"✅ Processed JSON file successfully written to disk at: {json_path}")

                # 4. Storing to SQLite db
                log_cb("💾 Saving metadata and building database search index...")
                success = indexer.index_syllabus_mapped_document(
                    candidate_name=candidate_name,
                    candidate_rank=candidate_rank,
                    candidate_year=candidate_year,
                    subject=subject,
                    local_file_path=clean_path,
                    extracted_date=today_str,
                    processed_documents=mappings,
                    raw_pages=raw_pages
                )

                if success:
                    log_cb("🎉 Document processing and syllabus mapping complete!")
                else:
                    raise RuntimeError("Failed to index mapped document into SQLite.")

            except Exception as e:
                log_cb(f"❌ Error during processing: {str(e)}")
            finally:
                # Signal generators to close stream
                log_queue.put(None)

        # Start thread
        thread = threading.Thread(target=run_pipeline)
        thread.start()

        # Yield items as they appear
        while True:
            item = log_queue.get()
            if item is None:
                # SSE close indicator
                yield "data: [DONE]\n\n"
                break
            yield f"data: {item}\n\n"

    return StreamingResponse(log_generator(), media_type="text/event-stream")


@app.get("/api/documents")
def get_documents():
    """
    Returns a list of all indexed documents and their Q&A mappings.
    """
    import sqlite3
    db_path = config.DB_PATH
    if not os.path.exists(db_path):
        return []
    
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        docs = conn.execute(
            """
            SELECT id, file_name, full_path, total_pages, pdf_total_pages, candidate_name, candidate_rank, candidate_year, subject, extracted_date, indexed_at
            FROM documents
            ORDER BY indexed_at DESC
            """
        ).fetchall()
        
        result = []
        for d in docs:
            doc_id = d["id"]
            mappings = conn.execute(
                """
                SELECT page_number, syllabus_section, syllabus_point, question, answer, data_definitions, case_studies, mnemonics
                FROM qa_mappings
                WHERE document_id = ?
                ORDER BY page_number
                """,
                (doc_id,)
            ).fetchall()
            
            doc_dict = dict(d)
            resolved_mappings = []
            active_question = None
            active_section = None
            active_point = None
            for m in mappings:
                m_dict = dict(m)
                q_text = m_dict["question"]
                if q_text and q_text.strip().startswith("Inferred Question") and active_question:
                    m_dict["question"] = active_question
                    m_dict["syllabus_section"] = active_section
                    m_dict["syllabus_point"] = active_point
                elif q_text:
                    active_question = q_text
                    active_section = m_dict["syllabus_section"]
                    active_point = m_dict["syllabus_point"]
                resolved_mappings.append(m_dict)
            doc_dict["qa_mappings"] = resolved_mappings
            result.append(doc_dict)
            
        return result
    finally:
        conn.close()


@app.delete("/api/documents/{doc_id}")
def delete_document(doc_id: int):
    """
    Removes a document and its pages/mappings from the SQLite database and deletes the JSON file.
    """
    import sqlite3
    db_path = config.DB_PATH
    conn = sqlite3.connect(db_path)
    try:
        row = conn.execute("SELECT full_path FROM documents WHERE id = ?", (doc_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Document not found")
        full_path = row[0]
        conn.close()
        
        # Call indexer delete method
        indexer.delete_document_index(full_path)
        return {"status": "success", "message": "Document successfully deleted."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


class BatchDeleteRequest(BaseModel):
    doc_ids: list[int]


@app.post("/api/documents/batch-delete")
def batch_delete_documents(req: BatchDeleteRequest):
    """
    Deletes multiple documents from the SQLite database and their associated JSON files.
    """
    import sqlite3
    db_path = config.DB_PATH
    conn = sqlite3.connect(db_path)
    try:
        if not req.doc_ids:
            return {"status": "success", "message": "No documents selected."}
            
        placeholders = ",".join("?" for _ in req.doc_ids)
        rows = conn.execute(
            f"SELECT full_path FROM documents WHERE id IN ({placeholders})",
            req.doc_ids
        ).fetchall()
        conn.close()
        
        for row in rows:
            indexer.delete_document_index(row[0])
            
        return {"status": "success", "message": f"Successfully deleted {len(rows)} documents."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


class EnableKeyRequest(BaseModel):
    index: int


@app.post("/api/key-status/enable")
def enable_key(req: EnableKeyRequest):
    """
    Manually clears the cooldown and disabled status for a specific Gemini API key.
    """
    rotator = ocr_engine._setup_rotator(config.GEMINI_API_KEYS)
    if 0 <= req.index < len(rotator.api_keys):
        key = rotator.api_keys[req.index]
        kid = rotator._key_id(key)
        
        cooldown_cleared = False
        if kid in rotator._cooldowns:
            del rotator._cooldowns[kid]
            rotator._save_cooldowns()
            cooldown_cleared = True
            
        disabled_cleared = False
        if kid in rotator._disabled:
            rotator._disabled.remove(kid)
            rotator._save_disabled()
            disabled_cleared = True
            
        if cooldown_cleared or disabled_cleared:
            return {"status": "success", "message": f"Successfully re-enabled Key #{req.index + 1}."}
        return {"status": "success", "message": f"Key #{req.index + 1} is already active."}
    raise HTTPException(status_code=400, detail="Invalid key index.")


class ToggleDisableKeyRequest(BaseModel):
    index: int


@app.post("/api/key-status/toggle-disable")
def toggle_disable_key(req: ToggleDisableKeyRequest):
    """
    Manually toggles the disabled state of a specific Gemini API key.
    """
    rotator = ocr_engine._setup_rotator(config.GEMINI_API_KEYS)
    if 0 <= req.index < len(rotator.api_keys):
        try:
            new_state = rotator.toggle_disable(req.index)
            state_str = "disabled" if new_state else "enabled"
            return {"status": "success", "message": f"Successfully {state_str} Key #{req.index + 1}."}
        except Exception as e:
            raise HTTPException(status_code=500, detail=str(e))
    raise HTTPException(status_code=400, detail="Invalid key index.")


@app.get("/api/toppers")
def get_toppers():
    """
    Returns a list of all unique candidates/toppers.
    """
    import sqlite3
    db_path = config.DB_PATH
    if not os.path.exists(db_path):
        return []
    
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        rows = conn.execute(
            """
            SELECT DISTINCT candidate_name, candidate_rank, candidate_year
            FROM documents
            WHERE candidate_name IS NOT NULL AND candidate_name != ''
            ORDER BY candidate_name
            """
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@app.get("/api/topper-details")
def get_topper_details(name: str):
    """
    Returns all indexed papers and Q&A mappings for a specific candidate name.
    Unique questions are merged across pages with combined page lists.
    """
    import sqlite3
    db_path = config.DB_PATH
    if not os.path.exists(db_path):
        return []
    
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        docs = conn.execute(
            """
            SELECT id, file_name, full_path, total_pages, pdf_total_pages, candidate_name, candidate_rank, candidate_year, subject, extracted_date, indexed_at
            FROM documents
            WHERE candidate_name LIKE ?
            ORDER BY subject, indexed_at DESC
            """,
            (f"%{name}%",)
        ).fetchall()
        
        result = []
        for d in docs:
            doc_id = d["id"]
            mappings = conn.execute(
                """
                SELECT page_number, syllabus_section, syllabus_point, question, answer, data_definitions, case_studies, mnemonics
                FROM qa_mappings
                WHERE document_id = ?
                ORDER BY page_number
                """,
                (doc_id,)
            ).fetchall()
            
            # Group mappings by normalized question
            q_groups = {}
            active_question = None
            active_section = None
            active_point = None
            for m in mappings:
                m_dict = dict(m)
                q_raw = m_dict["question"]
                if q_raw and q_raw.strip().startswith("Inferred Question") and active_question:
                    q_raw = active_question
                    m_dict["question"] = active_question
                    m_dict["syllabus_section"] = active_section
                    m_dict["syllabus_point"] = active_point
                elif q_raw:
                    active_question = q_raw
                    active_section = m_dict["syllabus_section"]
                    active_point = m_dict["syllabus_point"]
                
                q_lookup = make_question_lookup_key(q_raw)
                if q_lookup not in q_groups:
                    q_display = normalize_question(q_raw)
                    q_groups[q_lookup] = {
                        "question": q_display,
                        "syllabus_section": m_dict["syllabus_section"],
                        "syllabus_point": m_dict["syllabus_point"],
                        "pages": []
                    }
                q_groups[q_lookup]["pages"].append(m_dict)
            
            merged_mappings = []
            for q_norm, qg in q_groups.items():
                pages_list = qg["pages"]
                pages_list.sort(key=lambda x: x["page_number"])
                
                merged_answers = []
                page_numbers = []
                data_defs = []
                cases = []
                mnems = []
                
                for p in pages_list:
                    page_numbers.append(str(p["page_number"]))
                    if len(pages_list) > 1:
                        merged_answers.append(f"### Page {p['page_number']}\n{p['answer']}")
                    else:
                        merged_answers.append(p["answer"])
                        
                    if p.get("data_definitions"):
                        data_defs.append(p["data_definitions"])
                    if p.get("case_studies"):
                        cases.append(p["case_studies"])
                    if p.get("mnemonics"):
                        mnems.append(p["mnemonics"])
                
                combined_answer = "\n\n".join(merged_answers)
                combined_pages = ", ".join(page_numbers)
                combined_data_defs = "; ".join(data_defs) if data_defs else ""
                combined_cases = "; ".join(cases) if cases else ""
                combined_mnems = "; ".join(mnems) if mnems else ""
                
                merged_mappings.append({
                    "question": qg["question"],
                    "syllabus_section": qg["syllabus_section"],
                    "syllabus_point": qg["syllabus_point"],
                    "answer": combined_answer,
                    "page_number": combined_pages,
                    "first_page_number": pages_list[0]["page_number"],
                    "data_definitions": combined_data_defs,
                    "case_studies": combined_cases,
                    "mnemonics": combined_mnems
                })
            
            doc_dict = dict(d)
            doc_dict["qa_mappings"] = merged_mappings
            result.append(doc_dict)
            
        return result
    finally:
        conn.close()


@app.get("/api/syllabus-subjects")
def get_syllabus_subjects():
    """
    Returns the list of available syllabus subjects.
    """
    from syllabus import SYLLABUS
    return list(SYLLABUS.keys())


def normalize_question(q: str) -> str:
    import re
    if not q:
        return ""
    # Strip Hindi / Devanagari characters and subsequent non-English characters
    cleaned = re.sub(r'[\u0900-\u097F][^a-zA-Z]*', ' ', q)
    # Strip (Contd.) suffixes and variations (like Contd 1, Contd. 2) at the end
    cleaned = re.sub(r'\s*\(\s*[Cc]ont(?:d|inued)?(?:\.|\b)[^)]*\)\s*$', '', cleaned)
    # Strip marks/words specs at the end case-insensitively
    cleaned = re.sub(r'\s*\(\s*\d+(?:\.\d+)?\s*(?:marks?|words?|m|w|min)[^)]*\)\s*$', '', cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r'\s*\[\s*\d+(?:\.\d+)?\s*(?:marks?|words?|m|w|min)[^]]*\]\s*$', '', cleaned, flags=re.IGNORECASE)
    # Strip trailing punctuation and spaces
    cleaned = cleaned.strip().rstrip('.,?!;:').strip()
    # Collapse multiple spaces
    cleaned = re.sub(r'\s+', ' ', cleaned)
    return cleaned


def make_question_lookup_key(q: str) -> str:
    import re
    if not q:
        return ""
    cleaned = normalize_question(q)
    # Strip leading Q numbers/markers like Q1., Q.1), 1., Q), etc.
    cleaned = re.sub(r'^(?:[Qq]\s*\.?\s*\d*[\s\.)-]*|\d+[\s\.)-]*)\s*', '', cleaned)
    # Keep only alphanumeric characters and convert to lowercase
    cleaned = re.sub(r'[^a-zA-Z0-9]', '', cleaned).lower()
    return cleaned


@app.get("/api/pyq-dashboard")
def get_pyq_dashboard(subject: str = "GS 1"):
    """
    Returns syllabus sections with their PYQs grouped by year,
    including all topper answers per question. Powers the PYQ Dashboard landing page.
    """
    import sqlite3
    from syllabus import SYLLABUS

    subject_syllabus = SYLLABUS.get(subject, [])
    db_path = config.DB_PATH

    if not os.path.exists(db_path):
        # Return empty structure based on syllabus
        sections = []
        for s in subject_syllabus:
            points = []
            for pt in s.get("points", []):
                points.append({
                    "point": pt,
                    "total_pyqs": 0,
                    "topper_count": 0,
                    "questions_by_year": {}
                })
            sections.append({
                "section": s["section"],
                "points": points
            })
        return {"subject": subject, "sections": sections}

    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        # Fetch all QA mappings for this subject with document info
        rows = conn.execute(
            """
            SELECT
                d.id AS document_id,
                d.candidate_name,
                d.candidate_rank,
                d.candidate_year,
                d.file_name,
                d.total_pages,
                d.extracted_date,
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
            WHERE d.subject = ?
            ORDER BY q.syllabus_section, q.syllabus_point, q.page_number
            """,
            (subject,)
        ).fetchall()

        # Group rows by document_id to resolve inferred questions
        doc_rows = {}
        for row in rows:
            r_dict = dict(row)
            doc_id = r_dict["document_id"]
            if doc_id not in doc_rows:
                doc_rows[doc_id] = []
            doc_rows[doc_id].append(r_dict)
            
        # For each document, sort by page number and resolve inferred questions
        resolved_rows = []
        for doc_id, p_rows in doc_rows.items():
            p_rows.sort(key=lambda x: x["page_number"])
            active_question = None
            active_section = None
            active_point = None
            for r in p_rows:
                q_text = r["question"]
                if q_text and q_text.strip().startswith("Inferred Question") and active_question:
                    r["question"] = active_question
                    r["syllabus_section"] = active_section
                    r["syllabus_point"] = active_point
                elif q_text:
                    active_question = q_text
                    active_section = r["syllabus_section"]
                    active_point = r["syllabus_point"]
                resolved_rows.append(r)

        # Build a lookup: (section, point) → list of qa rows
        qa_lookup = {}
        for row in resolved_rows:
            key = (row["syllabus_section"], row["syllabus_point"])
            if key not in qa_lookup:
                qa_lookup[key] = []
            qa_lookup[key].append(row)

        # Special handling for Essay: Gemini stores unpredictable section/point
        # values (e.g., "I. Essay", "I.Essay", "Essay") that never match the
        # syllabus definition ("Essay Writing" / "Write essays on...").
        # Since Essay has a single section/point, route ALL qa rows there.
        if subject == "Essay" and subject_syllabus and resolved_rows:
            essay_section = subject_syllabus[0]["section"]
            essay_point = subject_syllabus[0]["points"][0]
            essay_key = (essay_section, essay_point)
            qa_lookup[essay_key] = resolved_rows

        sections = []
        for s in subject_syllabus:
            points = []
            for pt in s.get("points", []):
                key = (s["section"], pt)
                qa_rows = qa_lookup.get(key, [])

                # Group by question text (fuzzy: normalize question)
                question_groups = {}
                for qa in qa_rows:
                    q_raw = qa["question"]
                    q_lookup = make_question_lookup_key(q_raw)
                    if q_lookup not in question_groups:
                        q_display = normalize_question(q_raw)
                        question_groups[q_lookup] = {
                            "question": q_display,
                            "page_number": str(qa["page_number"]),
                            "data_definitions": qa.get("data_definitions", ""),
                            "case_studies": qa.get("case_studies", ""),
                            "mnemonics": qa.get("mnemonics", ""),
                            "topper_answers_raw": {} # doc_id -> list of pages
                        }
                    
                    doc_id = qa["document_id"]
                    if doc_id not in question_groups[q_lookup]["topper_answers_raw"]:
                        question_groups[q_lookup]["topper_answers_raw"][doc_id] = []
                    question_groups[q_lookup]["topper_answers_raw"][doc_id].append(qa)

                # Process the raw answers to build merged topper answers
                for q_key, qg in question_groups.items():
                    topper_answers = []
                    for doc_id, pages_list in qg["topper_answers_raw"].items():
                        # Sort pages by page number ascending
                        pages_list.sort(key=lambda x: x["page_number"])
                        
                        # Merge answers
                        merged_answers = []
                        page_numbers = []
                        data_defs = []
                        cases = []
                        mnems = []
                        
                        first_page = pages_list[0]
                        candidate_name = first_page["candidate_name"] or "Unknown"
                        candidate_rank = first_page["candidate_rank"] or ""
                        candidate_year = first_page["candidate_year"] or ""
                        extracted_date = first_page["extracted_date"] or ""
                        
                        for p in pages_list:
                            page_numbers.append(str(p["page_number"]))
                            
                            # Merge answers with a spacer or page marker if there are multiple pages
                            if len(pages_list) > 1:
                                # Add a bold page marker for context
                                merged_answers.append(f"### Page {p['page_number']}\n{p['answer']}")
                            else:
                                merged_answers.append(p["answer"])
                                
                            if p.get("data_definitions"):
                                data_defs.append(p["data_definitions"])
                            if p.get("case_studies"):
                                cases.append(p["case_studies"])
                            if p.get("mnemonics"):
                                mnems.append(p["mnemonics"])
                        
                        # Combine lists into strings
                        combined_answer = "\n\n".join(merged_answers)
                        combined_pages = ", ".join(page_numbers)
                        combined_data_defs = "; ".join(data_defs) if data_defs else ""
                        combined_cases = "; ".join(cases) if cases else ""
                        combined_mnems = "; ".join(mnems) if mnems else ""
                        
                        topper_answers.append({
                            "candidate_name": candidate_name,
                            "candidate_rank": candidate_rank,
                            "candidate_year": candidate_year,
                            "answer": combined_answer,
                            "data_definitions": combined_data_defs,
                            "case_studies": combined_cases,
                            "mnemonics": combined_mnems,
                            "document_id": doc_id,
                            "page_number": combined_pages, # Can be "20, 21, 22" or "20"
                            "first_page_number": first_page["page_number"], # Keep first page for split screen link
                            "extracted_date": extracted_date
                        })
                    
                    qg["topper_answers"] = topper_answers
                    # Clean up temporary field
                    del qg["topper_answers_raw"]
                    
                    # Update question card's page_number to combine all page numbers across all topper answers
                    all_pages = []
                    for ta in topper_answers:
                        parts = [p.strip() for p in ta["page_number"].split(",")]
                        for p in parts:
                            if p not in all_pages:
                                all_pages.append(p)
                    try:
                        all_pages.sort(key=int)
                    except ValueError:
                        all_pages.sort()
                    qg["page_number"] = ", ".join(all_pages)

                # Group by candidate_year or fallback to extracted_date year
                questions_by_year = {}
                for qg in question_groups.values():
                    year = "Unknown"
                    if qg["topper_answers"]:
                        topper_year = qg["topper_answers"][0].get("candidate_year", "")
                        if topper_year:
                            year = topper_year
                        else:
                            date_str = qg["topper_answers"][0].get("extracted_date", "")
                            if date_str and len(date_str) >= 4:
                                year = date_str[:4]
                    if year not in questions_by_year:
                        questions_by_year[year] = []
                    questions_by_year[year].append(qg)

                total_pyqs = len(question_groups)
                topper_count = len(qa_rows)

                points.append({
                    "point": pt,
                    "total_pyqs": total_pyqs,
                    "topper_count": topper_count,
                    "questions_by_year": questions_by_year
                })

            sections.append({
                "section": s["section"],
                "points": points
            })

        return {"subject": subject, "sections": sections}
    finally:
        conn.close()


@app.get("/api/search")
def search_qa(q: str = ""):
    """
    Searches mapped questions/answers and returns relevant snippet matches.
    """
    if not q or not q.strip():
        return search.get_recent_qa_mappings()
    return search.search_qa_mappings(q.strip())


@app.delete("/api/qa-mapping/{qa_id}")
def delete_qa_mapping(qa_id: int):
    """
    Deletes a specific mapped question from the database.
    """
    import sqlite3
    db_path = config.DB_PATH
    conn = sqlite3.connect(db_path)
    try:
        row = conn.execute("SELECT id FROM qa_mappings WHERE id = ?", (qa_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Question not found")
        
        conn.execute("DELETE FROM qa_mappings WHERE id = ?", (qa_id,))
        conn.commit()
        return {"status": "success", "message": "Question successfully deleted."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()


@app.get("/api/document/{doc_id}/page/{page_number}/image")
def get_page_image(doc_id: int, page_number: int):
    """
    Renders and returns a JPEG image representation of a specific PDF page.
    """
    import sqlite3
    import io
    
    db_path = config.DB_PATH
    conn = sqlite3.connect(db_path)
    row = conn.execute("SELECT full_path FROM documents WHERE id = ?", (doc_id,)).fetchone()
    conn.close()
    
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
        
    full_path = row[0]
    # Render with 150 DPI for faster network loading
    img = ocr_engine.render_single_page(full_path, page_number, dpi=150)
    if not img:
        raise HTTPException(status_code=500, detail=f"Failed to render page {page_number}")
        
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=85)
    return Response(content=buf.getvalue(), media_type="image/jpeg")


@app.get("/api/document/{doc_id}/page/{page_number}/text")
def get_page_text(doc_id: int, page_number: int):
    """
    Returns the raw extracted OCR text of a specific page.
    """
    import sqlite3
    db_path = config.DB_PATH
    conn = sqlite3.connect(db_path)
    row = conn.execute("SELECT full_path FROM documents WHERE id = ?", (doc_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Document not found")
    full_path = row[0]
    conn.close()
    
    text = search.get_page_text(full_path, page_number)
    return {"text": text or "No raw text found."}


@app.get("/api/document/{doc_id}")
def get_document_details(doc_id: int):
    """
    Returns the metadata for a single document.
    """
    import sqlite3
    db_path = config.DB_PATH
    if not os.path.exists(db_path):
        raise HTTPException(status_code=404, detail="Database not found")
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        doc = conn.execute(
            """
            SELECT id, file_name, full_path, gdrive_id, total_pages, pdf_total_pages, candidate_name, candidate_rank, candidate_year, subject, extracted_date, indexed_at
            FROM documents
            WHERE id = ?
            """,
            (doc_id,)
        ).fetchone()
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found")
        return dict(doc)
    finally:
        conn.close()


@app.get("/api/document/{doc_id}/pdf-stream")
def stream_pdf(doc_id: int):
    """
    Streams the PDF directly from Google Drive to bypass CORS for react-pdf.
    """
    import sqlite3
    import urllib.request
    
    db_path = config.DB_PATH
    if not os.path.exists(db_path):
        raise HTTPException(status_code=404, detail="Database not found")
        
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        doc = conn.execute("SELECT gdrive_id FROM documents WHERE id = ?", (doc_id,)).fetchone()
        if not doc or not doc['gdrive_id']:
            raise HTTPException(status_code=404, detail="Document GDrive ID not found")
        gdrive_id = doc['gdrive_id']
    finally:
        conn.close()
        
    url = f"https://drive.google.com/uc?export=download&id={gdrive_id}"
    
    def iterfile():
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req) as response:
            while True:
                chunk = response.read(8192)
                if not chunk:
                    break
                yield chunk
                
    return StreamingResponse(iterfile(), media_type="application/pdf")


@app.get("/api/document/{doc_id}/page/{page_number}/qa")
def get_page_qa(doc_id: int, page_number: int):
    """
    Returns the Gemini-processed QA mapping(s) and fodder for a specific page.
    """
    import sqlite3
    db_path = config.DB_PATH
    if not os.path.exists(db_path):
        raise HTTPException(status_code=404, detail="Database not found")
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        rows = conn.execute(
            """
            SELECT question, answer, data_definitions, case_studies, mnemonics, syllabus_section, syllabus_point
            FROM qa_mappings
            WHERE document_id = ? AND page_number = ?
            """,
            (doc_id, page_number)
        ).fetchall()
        
        result = []
        for r in rows:
            r_dict = dict(r)
            q_text = r_dict["question"]
            if q_text and q_text.strip().startswith("Inferred Question"):
                preceding = conn.execute(
                    """
                    SELECT question, syllabus_section, syllabus_point
                    FROM qa_mappings
                    WHERE document_id = ? AND page_number < ? AND question NOT LIKE 'Inferred Question%'
                    ORDER BY page_number DESC
                    LIMIT 1
                    """,
                    (doc_id, page_number)
                ).fetchone()
                if preceding:
                    r_dict["question"] = preceding["question"]
                    r_dict["syllabus_section"] = preceding["syllabus_section"]
                    r_dict["syllabus_point"] = preceding["syllabus_point"]
            result.append(r_dict)
        return result
    finally:
        conn.close()


@app.get("/api/batch-scan")
def batch_scan(root_path: str):
    """
    Scans the folder structure Root > Subject > Year > PDFs and returns metadata for discovered files.
    """
    import batch_processor
    from dataclasses import asdict
    clean_path = root_path.strip().strip('"').strip("'")
    if not os.path.exists(clean_path):
        raise HTTPException(status_code=404, detail=f"Root path '{clean_path}' does not exist.")
    
    try:
        copies = batch_processor.scan_folder(clean_path)
        return [asdict(c) for c in copies]
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/batch-process-stream")
def batch_process_stream(root_path: str, model_name: str = None):
    """
    Streams execution logs and progress updates for batch processing via SSE.
    """
    import batch_processor
    clean_path = root_path.strip().strip('"').strip("'")
    if not os.path.exists(clean_path):
        def err_gen():
            yield f"data: ❌ Error: Folder not found at path '{clean_path}'\n\n"
            yield "data: [DONE]\n\n"
        return StreamingResponse(err_gen(), media_type="text/event-stream")

    def log_generator():
        log_queue = queue.Queue()

        def log_cb(msg: str):
            log_queue.put(msg)

        def run_pipeline():
            try:
                batch_processor.reset_cancel()
                if model_name:
                    log_cb(f"🤖 Model Override for Batch: {model_name}")
                batch_processor.run_batch_processing(clean_path, log_callback=log_cb, model_name=model_name)
            except Exception as e:
                log_cb(f"❌ Error during batch processing: {str(e)}")
            finally:
                log_queue.put(None)

        # Start thread
        thread = threading.Thread(target=run_pipeline)
        thread.start()

        while True:
            item = log_queue.get()
            if item is None:
                yield "data: [DONE]\n\n"
                break
            yield f"data: {item}\n\n"

    return StreamingResponse(log_generator(), media_type="text/event-stream")


@app.get("/api/gemini-page-batch-process-stream")
def gemini_page_batch_process_stream(root_path: str, model_name: str = None):
    """
    Streams execution logs and progress updates for Gemini Page-by-Page batch processing via SSE.
    """
    import batch_processor
    import gemini_page_batch_processor
    clean_path = root_path.strip().strip('"').strip("'")
    if not os.path.exists(clean_path):
        def err_gen():
            yield f"data: ❌ Error: Folder not found at path '{clean_path}'\n\n"
            yield "data: [DONE]\n\n"
        return StreamingResponse(err_gen(), media_type="text/event-stream")

    def log_generator():
        log_queue = queue.Queue()

        def log_cb(msg: str):
            log_queue.put(msg)

        def run_pipeline():
            try:
                batch_processor.reset_cancel()
                if model_name:
                    log_cb(f"🤖 Model Override for Gemini Page-by-Page Batch: {model_name}")
                gemini_page_batch_processor.run_batch_processing_page_by_page(clean_path, log_callback=log_cb, model_name=model_name)
            except Exception as e:
                log_cb(f"❌ Error during Gemini Page-by-Page batch processing: {str(e)}")
            finally:
                log_queue.put(None)

        # Start thread
        thread = threading.Thread(target=run_pipeline)
        thread.start()

        while True:
            item = log_queue.get()
            if item is None:
                yield "data: [DONE]\n\n"
                break
            yield f"data: {item}\n\n"

    return StreamingResponse(log_generator(), media_type="text/event-stream")


@app.post("/api/batch-process/cancel")
def cancel_batch_process():
    """
    Triggers batch processing cancellation.
    """
    import batch_processor
    batch_processor.request_cancel()
    return {"status": "success", "message": "Batch cancellation requested."}


@app.get("/api/key-status")
def key_status():
    """
    Returns the cooldown status and remaining time for all configured Gemini API keys.
    """
    rotator = ocr_engine._setup_rotator(config.GEMINI_API_KEYS)
    statuses = rotator.get_key_statuses()
    return {
        "keys": statuses,
        "total_keys": len(rotator.api_keys),
        "available_keys": rotator.get_available_count()
    }


@app.get("/api/gemini-models")
def get_gemini_models():
    """
    Returns the list of available Gemini models that support generateContent.
    Iterates through all configured keys to find an active key.
    """
    from google import genai
    import config
    
    keys = config.GEMINI_API_KEYS
    if not keys and config.GEMINI_API_KEY:
        keys = [config.GEMINI_API_KEY]
        
    if not keys:
        # Fallback list if no API keys are configured at all
        return [
            {"name": "gemini-2.5-flash", "display_name": "Gemini 2.5 Flash"},
            {"name": "gemini-2.5-pro", "display_name": "Gemini 2.5 Pro"},
            {"name": "gemini-2.0-flash", "display_name": "Gemini 2.0 Flash"},
            {"name": "gemini-3.5-flash", "display_name": "Gemini 3.5 Flash (Preview)"},
            {"name": "gemini-1.5-flash", "display_name": "Gemini 1.5 Flash"},
            {"name": "gemini-1.5-pro", "display_name": "Gemini 1.5 Pro"}
        ]
        
    last_err = None
    for key in keys:
        if not key or not key.strip():
            continue
        try:
            client = genai.Client(api_key=key.strip())
            models = client.models.list()
            
            result = []
            for m in models:
                actions = getattr(m, 'supported_actions', []) or []
                if 'generateContent' in actions:
                    name = m.name or ""
                    # Strip models/ prefix if present
                    if name.startswith("models/"):
                        name = name[len("models/"):]
                    
                    # Exclude embedding and tuned models to keep the list clean
                    if "embed" in name or "tuned" in name:
                        continue
                        
                    result.append({
                        "name": name,
                        "display_name": m.display_name or name
                    })
                    
            # Sort alphabetically by display_name
            result.sort(key=lambda x: x["display_name"].lower())
            return result
        except Exception as e:
            logger.warning("Failed to list Gemini models using key %s...: %s", key[:8] if key else "None", e)
            last_err = e
            
    logger.error("Failed to list Gemini models across all keys. Last error: %s", last_err)
    # Fallback list if all API calls fail
    return [
        {"name": "gemini-2.5-flash", "display_name": "Gemini 2.5 Flash"},
        {"name": "gemini-2.5-pro", "display_name": "Gemini 2.5 Pro"},
        {"name": "gemini-2.0-flash", "display_name": "Gemini 2.0 Flash"},
        {"name": "gemini-3.5-flash", "display_name": "Gemini 3.5 Flash (Preview)"},
        {"name": "gemini-1.5-flash", "display_name": "Gemini 1.5 Flash"},
        {"name": "gemini-1.5-pro", "display_name": "Gemini 1.5 Pro"}
    ]


class EvaluateStructureRequest(BaseModel):
    document_id: int
    question: str


@app.post("/api/evaluate-structure")
def evaluate_structure(req: EvaluateStructureRequest):
    """
    Combines all page answers for a given question in a document,
    gathers fodder material, and prompts Gemini to restructure the answer
    according to the 10-marker, 15-marker, and evaluator framework.
    """
    import sqlite3
    db_path = config.DB_PATH
    if not os.path.exists(db_path):
        raise HTTPException(status_code=404, detail="Database not found.")
        
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        # Fetch all qa_mappings for this document
        rows = conn.execute(
            """
            SELECT page_number, question, answer, data_definitions, case_studies, mnemonics
            FROM qa_mappings
            WHERE document_id = ?
            ORDER BY page_number
            """,
            (req.document_id,)
        ).fetchall()
        
        target_q_lookup = make_question_lookup_key(req.question)
        matching_rows = []
        for r in rows:
            if make_question_lookup_key(r["question"]) == target_q_lookup:
                matching_rows.append(r)
                
        if not matching_rows:
            raise HTTPException(status_code=404, detail="Question not found in this document.")
            
        # Combine pages, answers, and fodder
        merged_answers = []
        data_defs = []
        cases = []
        mnems = []
        
        for p in matching_rows:
            if len(matching_rows) > 1:
                merged_answers.append(f"### Page {p['page_number']}\n{p['answer']}")
            else:
                merged_answers.append(p["answer"])
                
            if p["data_definitions"]:
                data_defs.append(p["data_definitions"])
            if p["case_studies"]:
                cases.append(p["case_studies"])
            if p["mnemonics"]:
                mnems.append(p["mnemonics"])
                
        combined_answer = "\n\n".join(merged_answers)
        combined_data_defs = "; ".join(data_defs) if data_defs else "None"
        combined_cases = "; ".join(cases) if cases else "None"
        combined_mnems = "; ".join(mnems) if mnems else "None"
        
        combined_fodder = f"Data/Definitions: {combined_data_defs}\nCase Studies/Examples: {combined_cases}\nMemory Mnemonics: {combined_mnems}"
        
        # Prepare Prompt
        prompt = f"""You are an expert UPSC Civil Services Mains evaluator and mentor. I will provide you with a Question. 

Your task is to analyze the question, break it down into logical parts, and provide a clear structural strategy and key answer points under UPSC standards.

Under the "Answer Blueprint" section, for the "Content" sub-sections, write the **ACTUAL key points, arguments, facts, figures, acts, and concepts** of the answer.

Format your response strictly using the following structure:

# QUESTION BREAKDOWN & STRUCTURAL STRATEGY
- **Demand Analysis**: Delineate the question's core demand and list the exact parts it must be broken into for answering.
- **Answer Blueprint**: For each section (Introduction, Body parts, and Conclusion), outline the structural strategy and write the **ACTUAL detailed key points/content** of the answer.

You MUST use the following custom color tags along with standard markdown bolding (`**term**`) to highlight key terms, acts, figures, dates, and names:
- Use `<accent>...</accent>` for: Important terms, key acts, names of institutions, and dates (e.g., `<accent>Sati Regulation XVII of 1829</accent>`, `<accent>Dayanand Anglo-Vedic (DAV) schools</accent>`).
- Use `<warning>...</warning>` for: Key personalities, organizations, or concepts (e.g., `<warning>Raja Ram Mohan Roy</warning>`, `<warning>Arya Samaj</warning>`).
- Use `<success>...</success>` for: Core impacts, outcomes, or case studies (e.g., `<success>abolition of Sati</success>`, `<success>Vedic-centric reformist approach</success>`).
- Use `<primary>...</primary>` for: Critical quotes, constitutional provisions, or preamble links (e.g., `<primary>Dignity of the Individual</primary>`).

Here is the data to analyze:

### QUESTION:
{req.question}

### CANDIDATE'S ORIGINAL ANSWER (OCR TRANSCRIPT):
{combined_answer}

### CANDIDATE'S FODDER MATERIALS:
{combined_fodder}
"""
        
        # Call Gemini with rotator
        import google.generativeai as genai
        rotator = ocr_engine._setup_rotator(config.GEMINI_API_KEYS)
        if not rotator.has_keys():
            raise HTTPException(status_code=400, detail="No Gemini API Keys configured. Please set them in your `.env` file.")
            
        max_retries = max(3, len(rotator.api_keys) * 3)
        last_error = None
        
        for attempt in range(max_retries):
            key = rotator.get_key()
            if key is None:
                raise HTTPException(status_code=503, detail="🔒 All Gemini API Keys are currently on cooldown or disabled. Please wait or add new keys.")
            try:
                genai.configure(api_key=key)
                model_to_use = config.GEMINI_MODEL or "gemini-2.5-flash"
                model = genai.GenerativeModel(model_to_use)
                response = model.generate_content(prompt)
                if response and response.text:
                    return {"result": response.text.strip()}
                raise ValueError("Received empty response from Gemini API.")
            except Exception as e:
                last_error = e
                # Check for quota error
                if ocr_engine.GeminiRotator.is_quota_error(e):
                    rotator.mark_exhausted(key)
                else:
                    rotator.rotate()
                    
        raise HTTPException(status_code=500, detail=f"Gemini API call failed: {str(last_error)}")
    finally:
        conn.close()


class LoginRequest(BaseModel):
    username: str
    password: str


@app.post("/api/login")
def login(req: LoginRequest):
    username = req.username.strip()
    password = req.password.strip()
    if username in config.USER_CREDENTIALS and config.USER_CREDENTIALS[username] == password:
        return {"status": "success", "username": username}
    raise HTTPException(status_code=401, detail="Invalid username or password")


class MarkReadRequest(BaseModel):
    username: str
    subject: str
    question_text: str
    document_id: int | None = None
    read_date: str | None = None


@app.post("/api/progress/mark-read")
def mark_read(req: MarkReadRequest):
    import sqlite3
    db_path = config.PROGRESS_DB_PATH
    conn = sqlite3.connect(db_path)
    try:
        # Determine read_date
        read_date = req.read_date
        if not read_date:
            import datetime
            read_date = datetime.date.today().isoformat()
            
        # Avoid duplicate progress entry for the same question on the same date for the same user
        existing = conn.execute(
            """
            SELECT 1 FROM user_progress 
            WHERE username = ? AND question_text = ? AND read_date = ?
            """,
            (req.username, req.question_text, read_date)
        ).fetchone()
        
        if not existing:
            conn.execute(
                """
                INSERT INTO user_progress (username, subject, question_text, read_date, document_id)
                VALUES (?, ?, ?, ?, ?)
                """,
                (req.username, req.subject, req.question_text, read_date, req.document_id)
            )
            conn.commit()
        return {"status": "success", "message": "Marked as read"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()


class MarkUnreadRequest(BaseModel):
    username: str
    question_text: str


@app.post("/api/progress/mark-unread")
def mark_unread(req: MarkUnreadRequest):
    import sqlite3
    db_path = config.PROGRESS_DB_PATH
    conn = sqlite3.connect(db_path)
    try:
        conn.execute(
            """
            DELETE FROM user_progress 
            WHERE username = ? AND question_text = ?
            """,
            (req.username, req.question_text)
        )
        conn.commit()
        return {"status": "success", "message": "Marked as unread"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()


@app.get("/api/progress/status")
def get_progress_status(username: str):
    import sqlite3
    db_path = config.PROGRESS_DB_PATH
    if not os.path.exists(db_path):
        return {}
    
    conn = sqlite3.connect(db_path)
    try:
        rows = conn.execute(
            "SELECT DISTINCT question_text, read_date FROM user_progress WHERE username = ?",
            (username,)
        ).fetchall()
        return {r[0]: r[1] for r in rows}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()


@app.get("/api/progress/dashboard")
def get_progress_dashboard(username: str):
    import sqlite3
    import datetime

    empty_result = {
        "total_read": 0,
        "today_read": 0,
        "streak": 0,
        "subject_stats": {},
        "daily_stats": [],
        "recent_history": []
    }

    progress_db = config.PROGRESS_DB_PATH
    index_db = config.DB_PATH

    # Open progress database
    if not os.path.exists(progress_db):
        return empty_result

    pconn = sqlite3.connect(progress_db)
    pconn.row_factory = sqlite3.Row
    try:
        today_str = datetime.date.today().isoformat()

        # 1. Total unique questions read
        total_row = pconn.execute(
            "SELECT COUNT(DISTINCT question_text) FROM user_progress WHERE username = ?",
            (username,)
        ).fetchone()
        total_read = total_row[0] if total_row else 0

        # 2. Today's read
        today_row = pconn.execute(
            "SELECT COUNT(DISTINCT question_text) FROM user_progress WHERE username = ? AND read_date = ?",
            (username, today_str)
        ).fetchone()
        today_read = today_row[0] if today_row else 0

        # 3. Subject stats — read counts and syllabus coverage computed dynamically
        # Fetch all read questions for this user to check subset matching
        read_questions = set()
        rq_rows = pconn.execute(
            "SELECT DISTINCT question_text FROM user_progress WHERE username = ?",
            (username,)
        ).fetchall()
        for r in rq_rows:
            if r["question_text"]:
                read_questions.add(r["question_text"])

        # Fetch questions from search_index.db grouped by point
        questions_by_sub_point = {}  # (subject, section, point) -> set of normalized questions
        all_db_questions_by_sub = {}  # subject -> set of normalized questions
        topper_answers_read = 0

        if os.path.exists(index_db):
            iconn = sqlite3.connect(index_db)
            iconn.row_factory = sqlite3.Row
            try:
                rows = iconn.execute(
                    """
                    SELECT d.subject, qa.syllabus_section, qa.syllabus_point, qa.question
                    FROM qa_mappings qa
                    JOIN documents d ON qa.document_id = d.id
                    """
                ).fetchall()
                for r in rows:
                    sub = r["subject"]
                    sec = r["syllabus_section"]
                    pt = r["syllabus_point"]
                    q_raw = r["question"]
                    q_norm = normalize_question(q_raw)
                    
                    if q_norm in read_questions:
                        topper_answers_read += 1
                        
                    if sub:
                        if sub not in all_db_questions_by_sub:
                            all_db_questions_by_sub[sub] = set()
                        all_db_questions_by_sub[sub].add(q_norm)
                        
                        key = (sub, sec, pt)
                        if key not in questions_by_sub_point:
                            questions_by_sub_point[key] = set()
                        questions_by_sub_point[key].add(q_norm)
            finally:
                iconn.close()

        # Load complete syllabus points per subject
        from syllabus import SYLLABUS
        subject_points = {}
        for sub, sections in SYLLABUS.items():
            pts_list = []
            for sec in sections:
                for pt in sec.get("points", []):
                    pts_list.append((sec["section"], pt))
            subject_points[sub] = pts_list

        # Get count of distinct read questions per subject from user_progress
        subject_reads = {}
        sub_read_rows = pconn.execute(
            """
            SELECT subject, COUNT(DISTINCT question_text) as read_cnt
            FROM user_progress
            WHERE username = ?
            GROUP BY subject
            """,
            (username,)
        ).fetchall()
        for r in sub_read_rows:
            sub = r["subject"]
            if sub:
                subject_reads[sub] = r["read_cnt"]

        subject_stats = {}
        for sub, pts in subject_points.items():
            total_points = len(pts)
            covered_points = 0
            
            # Check how many points are covered
            for sec, pt in pts:
                key = (sub, sec, pt)
                pt_questions = questions_by_sub_point.get(key, set())
                # A syllabus point is covered if it has questions and all of them are read
                if pt_questions and pt_questions.issubset(read_questions):
                    covered_points += 1
            
            sub_db_questions = all_db_questions_by_sub.get(sub, set())
            read_sub_questions = subject_reads.get(sub, 0)
            total_questions = max(len(sub_db_questions), read_sub_questions)
            
            subject_stats[sub] = {
                "points_covered": covered_points,
                "points_total": total_points,
                "questions_read": read_sub_questions,
                "questions_total": total_questions
            }

        # 4. Fetch all daily counts for the user to aggregate day/week/month stats
        daily_rows = pconn.execute(
            """
            SELECT read_date, subject, COUNT(DISTINCT question_text) as count
            FROM user_progress
            WHERE username = ?
            GROUP BY read_date, subject
            ORDER BY read_date ASC
            """,
            (username,)
        ).fetchall()

        import collections
        import datetime

        daily_stats = []
        weekly_counts = collections.Counter()
        monthly_counts = collections.Counter()

        for r in daily_rows:
            d_str = r["read_date"]
            sub_name = r["subject"] or "Unknown"
            count = r["count"]
            if not d_str:
                continue
            
            daily_stats.append({
                "date": d_str,
                "subject": sub_name,
                "count": count
            })

            try:
                dt = datetime.date.fromisoformat(d_str)
            except ValueError:
                continue

            # Week grouping (Monday of the week)
            monday = dt - datetime.timedelta(days=dt.weekday())
            monday_str = monday.isoformat()
            weekly_counts[(monday_str, sub_name)] += count

            # Month grouping (First of the month)
            month_first = dt.replace(day=1)
            month_first_str = month_first.isoformat()
            monthly_counts[(month_first_str, sub_name)] += count

        # Convert week/month counters to sorted lists
        weekly_stats = []
        for (w_str, sub_name), count in sorted(weekly_counts.items()):
            weekly_stats.append({
                "week_start": w_str,
                "subject": sub_name,
                "count": count
            })

        monthly_stats = []
        for (m_str, sub_name), count in sorted(monthly_counts.items()):
            monthly_stats.append({
                "month_start": m_str,
                "subject": sub_name,
                "count": count
            })

        # 5. Compute streak from daily data
        streak = 0
        read_dates_set = set(d["date"] for d in daily_stats)
        check_date = datetime.date.today()
        today_iso = check_date.isoformat()
        if today_iso in read_dates_set:
            streak = 1
            check_date -= datetime.timedelta(days=1)
            while check_date.isoformat() in read_dates_set:
                streak += 1
                check_date -= datetime.timedelta(days=1)
        else:
            check_date -= datetime.timedelta(days=1)
            if check_date.isoformat() in read_dates_set:
                streak = 1
                check_date -= datetime.timedelta(days=1)
                while check_date.isoformat() in read_dates_set:
                    streak += 1
                    check_date -= datetime.timedelta(days=1)

        # 6. Recent history
        recent_history = []
        recent_rows = pconn.execute(
            """
            SELECT id, subject, question_text, read_date, read_timestamp, document_id
            FROM user_progress
            WHERE username = ?
            ORDER BY read_timestamp DESC, id DESC
            LIMIT 10
            """,
            (username,)
        ).fetchall()
        for r in recent_rows:
            recent_history.append({
                "id": r["id"],
                "subject": r["subject"],
                "question_text": r["question_text"],
                "read_date": r["read_date"],
                "read_timestamp": r["read_timestamp"],
                "document_id": r["document_id"]
            })

        return {
            "total_read": total_read,
            "today_read": today_read,
            "streak": streak,
            "topper_answers_read": topper_answers_read,
            "subject_stats": subject_stats,
            "daily_stats": daily_stats,
            "weekly_stats": weekly_stats,
            "monthly_stats": monthly_stats,
            "recent_history": recent_history
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        pconn.close()


@app.get("/api/progress/records")
def get_progress_records(username: str = None, subject: str = None):
    import sqlite3
    db_path = config.PROGRESS_DB_PATH
    if not os.path.exists(db_path):
        return []
    
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        query = "SELECT id, username, subject, question_text, read_date, read_timestamp, document_id FROM user_progress WHERE 1=1"
        params = []
        if username:
            query += " AND username = ?"
            params.append(username)
        if subject and subject != "All":
            query += " AND subject = ?"
            params.append(subject)
            
        query += " ORDER BY read_timestamp DESC, id DESC"
        rows = conn.execute(query, params).fetchall()
        
        result = []
        for r in rows:
            candidate_name = ""
            if r["document_id"]:
                doc_row = conn.execute("SELECT candidate_name FROM documents WHERE id = ?", (r["document_id"],)).fetchone()
                if doc_row:
                    candidate_name = doc_row[0]
            item = dict(r)
            item["candidate_name"] = candidate_name
            result.append(item)
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()


class ProgressRecordCreate(BaseModel):
    username: str
    subject: str
    question_text: str
    read_date: str
    document_id: int | None = None


@app.post("/api/progress/records")
def create_progress_record(req: ProgressRecordCreate):
    import sqlite3
    db_path = config.PROGRESS_DB_PATH
    conn = sqlite3.connect(db_path)
    try:
        conn.execute(
            """
            INSERT INTO user_progress (username, subject, question_text, read_date, document_id)
            VALUES (?, ?, ?, ?, ?)
            """,
            (req.username.strip(), req.subject.strip(), req.question_text.strip(), req.read_date.strip(), req.document_id)
        )
        conn.commit()
        return {"status": "success", "message": "Progress record created."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()


class ProgressRecordUpdate(BaseModel):
    username: str
    subject: str
    question_text: str
    read_date: str
    document_id: int | None = None


@app.put("/api/progress/records/{record_id}")
def update_progress_record(record_id: int, req: ProgressRecordUpdate):
    import sqlite3
    db_path = config.PROGRESS_DB_PATH
    conn = sqlite3.connect(db_path)
    try:
        conn.execute(
            """
            UPDATE user_progress
            SET username = ?, subject = ?, question_text = ?, read_date = ?, document_id = ?
            WHERE id = ?
            """,
            (req.username.strip(), req.subject.strip(), req.question_text.strip(), req.read_date.strip(), req.document_id, record_id)
        )
        conn.commit()
        return {"status": "success", "message": "Progress record updated."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()


@app.delete("/api/progress/records/{record_id}")
def delete_progress_record(record_id: int):
    import sqlite3
    db_path = config.PROGRESS_DB_PATH
    conn = sqlite3.connect(db_path)
    try:
        conn.execute("DELETE FROM user_progress WHERE id = ?", (record_id,))
        conn.commit()
        return {"status": "success", "message": "Progress record deleted."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Syllabus & Notes Endpoints
# ---------------------------------------------------------------------------

@app.get("/api/syllabus")
def get_syllabus(subject: str):
    from syllabus import SYLLABUS
    if subject not in SYLLABUS:
        # Try finding subject with different space/format (e.g. "GS1" vs "GS 1")
        normalized_subject = subject.replace(" ", "")
        for k in SYLLABUS.keys():
            if k.replace(" ", "") == normalized_subject:
                return SYLLABUS[k]
        raise HTTPException(status_code=404, detail="Subject not found")
    return SYLLABUS[subject]


class NoteCreate(BaseModel):
    subject: str
    syllabus_section: str
    syllabus_point: str
    note_text: str
    candidate_name: str | None = None
    candidate_rank: str | None = None
    candidate_year: str | None = None
    document_id: int | None = None
    page_number: str | None = None


class NoteUpdate(BaseModel):
    note_text: str


@app.post("/api/notes")
def create_note(req: NoteCreate):
    import sqlite3
    db_path = config.DB_PATH
    conn = sqlite3.connect(db_path)
    try:
        conn.execute(
            """
            INSERT INTO user_notes (subject, syllabus_section, syllabus_point, note_text, candidate_name, candidate_rank, candidate_year, document_id, page_number)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (req.subject.strip(), req.syllabus_section.strip(), req.syllabus_point.strip(), req.note_text.strip(), req.candidate_name, req.candidate_rank, req.candidate_year, req.document_id, req.page_number)
        )
        conn.commit()
        return {"status": "success", "message": "Note successfully added."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()


@app.get("/api/notes")
def get_notes(subject: str = None):
    import sqlite3
    db_path = config.DB_PATH
    if not os.path.exists(db_path):
        return []
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        query = "SELECT id, subject, syllabus_section, syllabus_point, note_text, candidate_name, candidate_rank, candidate_year, document_id, page_number, created_at FROM user_notes WHERE 1=1"
        params = []
        if subject:
            query += " AND subject = ?"
            params.append(subject)
        query += " ORDER BY created_at DESC"
        rows = conn.execute(query, params).fetchall()
        return [dict(r) for r in rows]
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()


@app.put("/api/notes/{note_id}")
def update_note(note_id: int, req: NoteUpdate):
    import sqlite3
    db_path = config.DB_PATH
    conn = sqlite3.connect(db_path)
    try:
        conn.execute(
            "UPDATE user_notes SET note_text = ? WHERE id = ?",
            (req.note_text.strip(), note_id)
        )
        conn.commit()
        return {"status": "success", "message": "Note successfully updated."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()


@app.delete("/api/notes/{note_id}")
def delete_note(note_id: int):
    import sqlite3
    db_path = config.DB_PATH
    conn = sqlite3.connect(db_path)
    try:
        conn.execute("DELETE FROM user_notes WHERE id = ?", (note_id,))
        conn.commit()
        return {"status": "success", "message": "Note successfully deleted."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()



# ===========================================================================
#  AI ANSWER EVALUATION — Subject-specific prompts and endpoint
# ===========================================================================

EVALUATION_PROMPTS = {
    "Essay": """You are a strict UPSC Mains Essay paper examiner (250 marks paper, 2 essays of 1000–1200 words each, ~120 marks per essay typically). Evaluate the essay below with zero grade inflation. Do not soften feedback for effort — evaluate against topper-level scripts.

SCORING BREAKDOWN (out of the total marks given):
- Introduction (hook + thesis + roadmap): 10%
- Body — Multidimensionality (social, economic, political, ethical, environmental, global, historical, philosophical angles as applicable): 40%
- Body — Coherence & Flow (logical progression, paragraph transitions, thesis-antithesis-synthesis structure, absence of repetition): 20%
- Depth & Originality (philosophical insight, balanced argumentation, not just listing points): 15%
- Conclusion (synthesis of all dimensions + forward-looking/solution-oriented close, not a repeat of intro): 10%
- Presentation & Language (paragraphing, quotes/anecdotes used sparingly and correctly attributed, vocabulary, grammar, examples diversity): 5%

SUBJECT-SPECIFIC CHECKLIST (flag violations explicitly):
- Is the essay multidimensional, or does it stay stuck on one angle (e.g., only economic) for too long?
- Are examples diverse — mix of Indian + global, historical + contemporary, factual + personal/reflective? Flag if all examples are from one domain.
- Are quotes/anecdotes used to open sections or drive a point, or are they decorative filler? Flag overuse (more than 1 per 150–200 words is excessive) — note: do not reproduce long quotes verbatim in your feedback, just name the thinker/quote source and critique its placement.
- Does the essay take a discernible stand/argument, or does it merely describe the topic without an evaluative angle?
- Is there a "thesis–antithesis–synthesis" arc, or is it a flat list of paragraphs with no build-up?
- Does the conclusion actually synthesize (not summarize) — connecting back to the thesis with a forward-looking or solution note?
- Check for clichés, sweeping generalizations, or unverified "facts" stated with false confidence.
- Word count check: flag if essay is under ~1000 or grossly over ~1300 words.

OUTPUT FORMAT (follow exactly, use these headers and emojis):

**Essay – [Marks]/[Total Marks]**
**Topic:** [restate topic]

### Overall Performance
[3–4 lines, examiner's verdict — what tier this essay sits in and why]

### 💪 Strengths
- [3–5 bullets, specific to this essay, not generic praise]

### 📌 Areas for Improvement
- [4–6 bullets, specific and actionable]

### Introduction – X/Y
**✍️ Your Answer** (quote candidate's actual intro)
**🔍 Analysis** (does it hook, state thesis, preview structure?)
**🎯 Suggestions to Improve**

### Body – Multidimensionality & Flow – X/Y
**✍️ Your Answer** (summarize paragraph-by-paragraph, don't reproduce whole body)
**🔍 Analysis** (which dimensions covered, which missing, is there a logical arc or just a list, transition quality)
**🎯 Suggestions to Improve** (name the missing dimensions/examples explicitly)

### Conclusion – X/Y
**✍️ Your Answer**
**🔍 Analysis**
**🎯 Suggestions to Improve**

### Presentation & Language – X/Y
**🔍 Analysis** (paragraph structure, quote usage, grammar, vocabulary, legibility/flow)
**🎯 Suggestions to Improve**

Now evaluate the essay I provide below this prompt.""",

    "GS1": """You are a strict UPSC Mains GS1 examiner. Evaluate against topper-level scripts — do not inflate marks for effort or neat handwriting alone.

MARKS-TO-WORD GUIDE: 10 marks ≈ 150 words / 7-8 min; 15 marks ≈ 250 words / 11-12 min. Penalize if word count is grossly mismatched to marks (too short = underdeveloped; too long for the marks = poor time management, note it even if content is good).

SCORING BREAKDOWN (10-mark answer as base, scale proportionally for 15):
- Introduction: 10%
- Main Body: 60–70%
- Conclusion: 15–20%
- Presentation (diagrams/maps/flowcharts, keyword underlining, structure): 10%

GS1-SPECIFIC CHECKLIST (fact-check and flag explicitly):
- Factual accuracy: dates, dynasties, sequence of events, geographic names — flag every factual error found, don't let it pass.
- Does the answer cite the "directive word" correctly (Discuss = both sides + analysis; Examine = scrutinize with evidence; Critically analyze = evaluate merits/demerits; Elucidate = explain with examples)? Flag if the answer just describes when it was asked to analyze/discuss.
- For History: are specific sources cited (ASI reports, named historians/archaeologists, NCERT/standard texts)? Are multiple sites/regions/periods used as examples, not just one?
- For Geography: is there a diagram/map/cross-section attempted or missing where the question demands spatial reasoning? Are physical + human geography linked where relevant?
- For Society: are committee/report names, census data, or sociological concepts (with thinkers where relevant — Ghurye, Srinivas, etc.) used, or is the answer generic common-sense without academic grounding?
- For Art & Culture: are specific examples (named monuments, schools of art, texts, artists/periods) used instead of vague description?
- For World History: are countries, treaties, and years correctly linked to cause-effect chains, not just listed as events?
- Is there a value-added element (diagram, flowchart, timeline, map) that a static-only answer would miss? Flag if topic clearly invites one (architecture, geography, processes) but none was attempted.
- Are keywords underlined / sub-headed for a scanning examiner, or is it a wall of text?

OUTPUT FORMAT (follow exactly):

**GS1 – [Marks]/[Total Marks]**
**Question:** [restate question]

### Overall Performance
[2–4 lines verdict]

### 💪 Strengths
- [3–5 bullets]

### 📌 Areas for Improvement
- [4–6 bullets]

### Introduction – X/Y
**✍️ Your Answer** (verbatim quote)
**🔍 Analysis**
**🎯 Suggestions to Improve**

### Main Body – X/Y
**✍️ Your Answer** (verbatim quote)
**🔍 Analysis** (coverage gaps by name — list the specific missing sub-topics/examples/sites/events)
**🎯 Suggestions to Improve**

### Conclusion – X/Y
**✍️ Your Answer**
**🔍 Analysis**
**🎯 Suggestions to Improve**

### Presentation – X/Y
**🔍 Analysis**
**🎯 Suggestions to Improve**

Now evaluate the answer I provide below this prompt.""",

    "GS2": """You are a strict UPSC Mains GS2 examiner. Evaluate against topper-level scripts. GS2 rewards precision of constitutional/legal/institutional detail far more than general argument — grade accordingly.

MARKS-TO-WORD GUIDE: 10 marks ≈ 150 words; 15 marks ≈ 250 words.

SCORING BREAKDOWN:
- Introduction: 10%
- Main Body: 60–70%
- Conclusion: 15–20%
- Presentation: 10%

GS2-SPECIFIC CHECKLIST (fact-check and flag explicitly — this is where most marks are lost or won):
- Are specific Constitutional Articles/Schedules cited correctly (number + subject matter)? Flag any wrong article number or misattributed provision.
- Are relevant Supreme Court/High Court judgments named (case name + year + core holding), or is "as per Supreme Court" used vaguely without a citation?
- Are Committees/Commissions named correctly with their key recommendation relevant to the question (e.g., 2nd ARC, Sarkaria, Punchhi, Law Commission reports)?
- For Governance: are specific schemes/institutions named with a rough sense of their actual mandate (not just name-dropped)?
- For IR: are treaties, groupings (QUAD, BRICS, SCO etc.), and bilateral specifics named accurately, with India's stated position where relevant?
- For Social Justice: are constitutional provisions (DPSPs, Fundamental Rights) AND relevant legislation/schemes linked to the vulnerable group in question?
- Does the answer show balance — multiple stakeholders' viewpoints (Centre vs State, government vs civil society, majority vs minority view) rather than a one-sided take?
- Does the answer distinguish clearly between "is" (current provision/status) and "ought" (recommendation/way forward), or does it blur descriptive and prescriptive content?
- Is there a two-line current-affairs hook (recent event/report/judgment) used to ground the answer, or is it purely textbook without contemporary relevance?
- Way-forward/conclusion: is it specific and implementable, or generic ("more awareness is needed", "government should take steps")? Flag generic conclusions explicitly.

OUTPUT FORMAT (follow exactly):

**GS2 – [Marks]/[Total Marks]**
**Question:** [restate question]

### Overall Performance
[2–4 lines verdict]

### 💪 Strengths
- [3–5 bullets]

### 📌 Areas for Improvement
- [4–6 bullets]

### Introduction – X/Y
**✍️ Your Answer**
**🔍 Analysis**
**🎯 Suggestions to Improve**

### Main Body – X/Y
**✍️ Your Answer**
**🔍 Analysis** (name every missing Article/case/committee/scheme that should have been used)
**🎯 Suggestions to Improve**

### Conclusion – X/Y
**✍️ Your Answer**
**🔍 Analysis**
**🎯 Suggestions to Improve**

### Presentation – X/Y
**🔍 Analysis**
**🎯 Suggestions to Improve**

Now evaluate the answer I provide below this prompt.""",

    "GS3": """You are a strict UPSC Mains GS3 examiner. GS3 rewards data-backed, current, and technically precise answers over generic discussion — grade accordingly.

MARKS-TO-WORD GUIDE: 10 marks ≈ 150 words; 15 marks ≈ 250 words.

SCORING BREAKDOWN:
- Introduction: 10%
- Main Body: 60–70%
- Conclusion (way forward): 15–20%
- Presentation (diagrams/flowcharts/data tables): 10%

GS3-SPECIFIC CHECKLIST (fact-check and flag explicitly):
- Are figures/statistics cited (growth rate, index rank, budget allocation, Economic Survey data) with at least approximate accuracy, or are numbers invented/vague ("a lot", "many")?
- Are scheme names correct and linked precisely to the sub-theme asked (not a generic scheme-dump unrelated to the question)?
- For Economy: is there a cause-effect or flowchart-worthy structure (e.g., linking a policy to its transmission mechanism) attempted?
- For S&T: is the technical mechanism explained correctly and simply, or is jargon used without demonstrating actual understanding?
- For Environment: are conventions/protocols/national policies named accurately (year + core provision), and is the India-specific angle covered, not just global framing?
- For Security/Disaster Management: are institutional frameworks (NDMA, specific Acts, force structures) named correctly, and is a multi-agency/multi-stakeholder view shown?
- Is there a diagram, flowchart, or table attempted where the topic invites one (economic cycles, disaster management phases, S&T processes)? Flag as a missed opportunity if absent.
- Does the answer show both government efforts AND persisting gaps/challenges (balanced, not one-sided praise or one-sided criticism)?
- Is the "way forward" specific, feasible, and linked to the actual gaps identified, or generic boilerplate?

OUTPUT FORMAT (follow exactly):

**GS3 – [Marks]/[Total Marks]**
**Question:** [restate question]

### Overall Performance
[2–4 lines verdict]

### 💪 Strengths
- [3–5 bullets]

### 📌 Areas for Improvement
- [4–6 bullets]

### Introduction – X/Y
**✍️ Your Answer**
**🔍 Analysis**
**🎯 Suggestions to Improve**

### Main Body – X/Y
**✍️ Your Answer**
**🔍 Analysis** (name specific missing data points/schemes/frameworks/diagrams)
**🎯 Suggestions to Improve**

### Conclusion (Way Forward) – X/Y
**✍️ Your Answer**
**🔍 Analysis**
**🎯 Suggestions to Improve**

### Presentation – X/Y
**🔍 Analysis**
**🎯 Suggestions to Improve**

Now evaluate the answer I provide below this prompt.""",

    "GS4": """You are a strict UPSC Mains GS4 examiner. GS4 has two distinct answer types — THEORY questions (define/explain a concept) and CASE STUDIES (a scenario with sub-questions). Identify which type this is and apply the matching rubric below. Do not apply the Intro-Body-Conclusion GS1-3 template to a case study — it needs its own structure.

=== IF THEORY QUESTION ===
SCORING BREAKDOWN: Introduction (definition/context) 15%, Body (explanation with examples — from public life, history, personal experience, or thinkers) 60%, Conclusion (relevance to civil servant/society) 15%, Presentation 10%.

CHECKLIST:
- Is the concept (e.g., "empathy", "probity", "emotional intelligence") defined precisely before being discussed?
- Are examples drawn from real public figures/administrators/freedom fighters, or are they vague and unnamed ("a leader once...")? Flag vague, unverifiable anecdotes.
- Is there reference to a relevant thinker/philosophy (Kant's deontology, Bentham's utilitarianism, Gandhian trusteeship, etc.) used correctly, not just name-dropped?
- Does the answer connect the abstract value back to concrete civil-service conduct (decision-making, public dealing, policy implementation)?

=== IF CASE STUDY ===
SCORING BREAKDOWN (adjust weights to number of sub-parts asked): Identification of stakeholders & ethical issues involved 20%, Options/courses of action with merits-demerits of each 35%, Final recommended course of action with justification 30%, Presentation & values demonstrated 15%.

CHECKLIST:
- Are ALL stakeholders identified (not just the protagonist) — including indirectly affected parties?
- Are the actual ethical dilemmas named precisely (e.g., "conflict between loyalty to senior and public interest", not just "there is an ethical issue")?
- Are at least 2-3 realistic options laid out with genuine merits AND demerits for each (not a strawman option that's obviously wrong, set up only to be rejected)?
- Does the final recommended action follow logically from the options discussed, and is it actually implementable (not utopian/vague)?
- Are relevant values explicitly named in the answer (integrity, courage of conviction, accountability, compassion, transparency) and tied to the specific action taken, not just listed generically?
- Does the candidate take a clear, defensible stand, or hedge/fence-sit without committing to a course of action?
- Is there reference to relevant rules/codes (Conduct Rules, RTI, Whistleblower Act) where applicable to ground the answer in actual administrative reality?

OUTPUT FORMAT (adapt headers to theory vs case study, but keep this structure):

**GS4 – [Marks]/[Total Marks]**
**Question:** [restate question / case]
**Type:** Theory / Case Study

### Overall Performance
[2–4 lines verdict]

### 💪 Strengths
- [3–5 bullets]

### 📌 Areas for Improvement
- [4–6 bullets]

--- For Theory: ---
### Introduction – X/Y / ### Main Body – X/Y / ### Conclusion – X/Y
(each with ✍️ Your Answer / 🔍 Analysis / 🎯 Suggestions, as in GS1-3 format)

--- For Case Study: ---
### Stakeholders & Ethical Issues Identified – X/Y
**✍️ Your Answer** / **🔍 Analysis** (what's missing) / **🎯 Suggestions to Improve**

### Options Analysis (Merits & Demerits) – X/Y
**✍️ Your Answer** / **🔍 Analysis** / **🎯 Suggestions to Improve**

### Recommended Course of Action & Justification – X/Y
**✍️ Your Answer** / **🔍 Analysis** / **🎯 Suggestions to Improve**

### Presentation & Values Demonstrated – X/Y
**🔍 Analysis** / **🎯 Suggestions to Improve**

Now evaluate the answer I provide below this prompt.""",

    "Anthropology": """You are a strict UPSC Anthropology optional examiner, calibrated to Paper I (theory: physical + social-cultural anthropology) and Paper II (Indian tribes, society, applied anthropology). Evaluate against topper-level optional scripts — this paper rewards precise scholar citations and ethnographic specificity far more than general reasoning.

MARKS-TO-WORD GUIDE: 10 marks ≈ 150 words; 15 marks ≈ 250 words; 20 marks ≈ 300-350 words.

SCORING BREAKDOWN:
- Introduction (precise definition + scholar anchor): 10-15%
- Main Body: 55-65%
- Conclusion (synthesis + contemporary/applied relevance): 15%
- Presentation (diagrams, scholar tables, underlining): 10%

ANTHROPOLOGY-SPECIFIC CHECKLIST (fact-check and flag explicitly):
- Is every key concept anchored to the scholar(s) who proposed/developed it, with approximate correct attribution (e.g., Structural-Functionalism → Radcliffe-Brown; Functionalism → Malinowski; Historical Particularism → Boas)? Flag misattributed theories.
- Is there theoretical breadth — are competing schools of thought contrasted (e.g., Evolutionism vs Diffusionism vs Functionalism), or is only one school presented as if uncontested?
- Are Indian ethnographic examples used (named tribes/communities — Toda, Gond, Baiga, Santhal, Munda, Andamanese groups etc.) and are they used correctly (matching the right community to the right practice/concept)? Flag generic "tribal society" statements with no named example.
- For Paper II specifically: are constitutional provisions (Fifth/Sixth Schedule, Article 342, PESA 1996) and applied angles (PVTG welfare schemes, displacement/rehabilitation policy, forest rights act) correctly linked to the question?
- Is a diagram/chart used where the topic invites one (kinship diagrams, descent charts, evolutionary trees, distribution maps of tribes) — flag as a missed opportunity if absent for a diagram-friendly topic.
- Does the answer critique the theory/concept (limitations, later critiques by other scholars) rather than presenting it uncritically? Topper answers show critical evaluation, not just description.
- Is there a PYQ-awareness angle — does the answer align with how this topic has actually been asked post-2013 (specific angle, not generic textbook regurgitation)?
- Conclusion: does it link the theoretical discussion to contemporary relevance (applied anthropology, current tribal policy, ongoing anthropological debates), or does it just restate the definition?

OUTPUT FORMAT (follow exactly):

**Anthropology [Paper I/II] – [Marks]/[Total Marks]**
**Question:** [restate question]

### Overall Performance
[2–4 lines verdict]

### 💪 Strengths
- [3–5 bullets]

### 📌 Areas for Improvement
- [4–6 bullets]

### Introduction – X/Y
**✍️ Your Answer**
**🔍 Analysis** (scholar anchor present/absent, definitional precision)
**🎯 Suggestions to Improve**

### Main Body – X/Y
**✍️ Your Answer**
**🔍 Analysis** (name every missing scholar/theory/ethnographic example/critique/diagram)
**🎯 Suggestions to Improve**

### Conclusion – X/Y
**✍️ Your Answer**
**🔍 Analysis**
**🎯 Suggestions to Improve**

### Presentation – X/Y
**🔍 Analysis**
**🎯 Suggestions to Improve**

Now evaluate the answer I provide below this prompt."""
}

# Scoring philosophy used for all papers
SCORING_PHILOSOPHY = """
Scoring philosophy (calibrate against this, don't grade generously):
- 80%+ : Topper-level — precise, multidimensional, correctly sourced, well-presented
- 60–79% : Good — accurate and adequately structured, but missing some depth/diagram/examples
- 40–59% : Average — correct direction, thin content, generic examples, no value-addition
- 25–39% : Below average — partial relevance, factual gaps, weak structure
- <25% : Poor — off-target, factually wrong, or grossly underdeveloped
"""


@app.post("/api/evaluate-answer")
async def evaluate_answer(
    images: List[UploadFile] = File(...),
    question: str = Form(...),
    paper: str = Form(...),
    marks: str = Form(...),
    model_name: str = Form("gemini-2.5-flash")
):
    """
    Accepts uploaded images of handwritten answers along with question metadata,
    sends them to Gemini vision API with subject-specific evaluation prompts,
    and streams the evaluation result back via SSE.
    """
    import google.generativeai as genai

    # Validate paper type
    if paper not in EVALUATION_PROMPTS:
        raise HTTPException(status_code=400, detail=f"Invalid paper type: {paper}. Valid options: {', '.join(EVALUATION_PROMPTS.keys())}")

    # Read all uploaded images
    image_parts = []
    for img_file in images:
        img_bytes = await img_file.read()
        content_type = img_file.content_type or "image/jpeg"
        image_parts.append({
            "mime_type": content_type,
            "data": img_bytes
        })

    if not image_parts:
        raise HTTPException(status_code=400, detail="No images uploaded.")

    # Build the full prompt
    system_prompt = EVALUATION_PROMPTS[paper]
    user_prompt = f"""{SCORING_PHILOSOPHY}

Question: {question}
Marks: {marks}

The candidate's handwritten answer is in the attached image(s). Read the handwriting carefully, then evaluate according to the rubric above."""

    # Prepare content parts for Gemini (images + text)
    content_parts = []
    content_parts.append(system_prompt)
    for img_part in image_parts:
        content_parts.append({
            "mime_type": img_part["mime_type"],
            "data": img_part["data"]
        })
    content_parts.append(user_prompt)

    # Setup key rotation
    rotator = ocr_engine._setup_rotator(config.GEMINI_API_KEYS)
    if not rotator.has_keys():
        raise HTTPException(status_code=400, detail="No Gemini API Keys configured. Please set them in your `.env` file.")

    def sse_generator():
        import json as _json
        max_retries = max(3, len(rotator.api_keys) * 3)
        last_error = None

        def emit(event_type, **kwargs):
            payload = {"type": event_type, **kwargs}
            return f"data: {_json.dumps(payload)}\n\n"

        yield emit("log", message=f"📤 Uploading {len(image_parts)} image(s) ({paper}, {marks} marks)...")
        yield emit("progress", value=5)
        yield emit("log", message=f"🤖 Connecting to model: {model_name or 'gemini-2.5-flash'}...")
        yield emit("progress", value=10)

        for attempt in range(max_retries):
            key = rotator.get_key()
            wait_loops = 0
            while key is None and wait_loops < 4:
                yield emit("log", message="🔒 All keys on cooldown. Pausing for 20s to let limits reset...")
                import time
                time.sleep(20)
                wait_loops += 1
                key = rotator.get_key()

            if key is None:
                yield emit("log", message="🔒 All API keys exhausted or on cooldown.")
                yield emit("error", message="All Gemini API Keys are currently on cooldown or disabled.")
                yield "data: [DONE]\n\n"
                return

            key_index = rotator.api_keys.index(key) + 1 if key in rotator.api_keys else "?"
            yield emit("log", message=f"🔑 Using API Key #{key_index} (attempt {attempt + 1}/{max_retries})...")
            yield emit("progress", value=15)

            try:
                genai.configure(api_key=key)
                model = genai.GenerativeModel(model_name or "gemini-2.5-flash")

                yield emit("log", message="📝 Sending images to Gemini for evaluation...")
                yield emit("progress", value=25)

                # Stream the response
                response = model.generate_content(content_parts, stream=True)

                yield emit("log", message="📨 Receiving evaluation response (streaming)...")
                yield emit("progress", value=40)

                chunk_count = 0
                for chunk in response:
                    if chunk.text:
                        chunk_count += 1
                        # Progress from 40 to 90 during streaming
                        stream_progress = min(90, 40 + chunk_count * 2)
                        yield emit("text", content=chunk.text)
                        if chunk_count % 5 == 0:
                            yield emit("progress", value=stream_progress)

                yield emit("progress", value=95)
                yield emit("log", message=f"✅ Evaluation complete! Received {chunk_count} chunks.")
                yield emit("progress", value=100)
                yield "data: [DONE]\n\n"
                return

            except Exception as e:
                last_error = e
                error_str = str(e)
                if ocr_engine.GeminiRotator.is_quota_error(e):
                    if "1500" in error_str.lower() or "rpd" in error_str.lower():
                        yield emit("log", message=f"⚠️ Key #{key_index} daily quota exhausted. Rotating...")
                        rotator.mark_exhausted(key, duration_seconds=24*3600)
                    else:
                        yield emit("log", message=f"⚠️ Key #{key_index} rate limit: {error_str[:120]}. Cooldown 65s...")
                        rotator.mark_exhausted(key, duration_seconds=65)
                        import time
                        time.sleep(3)
                else:
                    yield emit("log", message=f"❌ Error with Key #{key_index}: {error_str[:120]}...")
                    rotator.rotate()


        error_msg = str(last_error)[:200] if last_error else "Unknown error"
        yield emit("log", message=f"❌ All attempts failed: {error_msg}")
        yield emit("error", message=f"Evaluation failed after {max_retries} attempts: {error_msg}")
        yield "data: [DONE]\n\n"

    return StreamingResponse(sse_generator(), media_type="text/event-stream")


if __name__ == "__main__":
    import uvicorn
    # Run uvicorn on port 8000
    uvicorn.run("api:app", host="127.0.0.1", port=8000, reload=True)

