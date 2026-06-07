# api.py — FastAPI Backend service

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, Response
from pydantic import BaseModel
import os
import json
import time
import queue
import threading
import datetime
from pathlib import Path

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

# Initialize Database Schema
indexer.init_db()


class ProcessRequest(BaseModel):
    file_path: str
    subject: str
    candidate_name: str
    candidate_rank: str


@app.get("/api/process-stream")
def process_stream(file_path: str, subject: str, candidate_name: str, candidate_rank: str, candidate_year: str):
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
                    log_callback=log_cb
                )

                if not raw_pages:
                    raise ValueError("OCR returned no text content.")

                # 3. Save JSON Schema file
                log_cb("💾 Serializing syllabus-mapped JSON file...")
                today_str = datetime.date.today().isoformat()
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
            SELECT id, file_name, full_path, total_pages, candidate_name, candidate_rank, candidate_year, subject, extracted_date, indexed_at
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
            doc_dict["qa_mappings"] = [dict(m) for m in mappings]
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
    # Remove trailing "(Contd.)", "(Contd)", "(contd.)", "(contd)", "(Continued)", "(continued)", "(Cont)", "(cont)"
    cleaned = re.sub(r'\s*\(\s*[Cc]ont(?:d|inued)?\.?\s*\)\s*$', '', q)
    # Also strip trailing dots or spaces
    cleaned = cleaned.strip().rstrip('.').strip()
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

        # Build a lookup: (section, point) → list of qa rows
        qa_lookup = {}
        for row in rows:
            key = (row["syllabus_section"], row["syllabus_point"])
            if key not in qa_lookup:
                qa_lookup[key] = []
            qa_lookup[key].append(dict(row))

        sections = []
        for s in subject_syllabus:
            points = []
            for pt in s.get("points", []):
                key = (s["section"], pt)
                qa_rows = qa_lookup.get(key, [])

                # Group by question text (fuzzy: normalize question)
                question_groups = {}
                for qa in qa_rows:
                    q_key = normalize_question(qa["question"])
                    if q_key not in question_groups:
                        question_groups[q_key] = {
                            "question": q_key, # Use normalized question text for the header
                            "page_number": str(qa["page_number"]),
                            "data_definitions": qa.get("data_definitions", ""),
                            "case_studies": qa.get("case_studies", ""),
                            "mnemonics": qa.get("mnemonics", ""),
                            "topper_answers_raw": {} # doc_id -> list of pages
                        }
                    
                    doc_id = qa["document_id"]
                    if doc_id not in question_groups[q_key]["topper_answers_raw"]:
                        question_groups[q_key]["topper_answers_raw"][doc_id] = []
                    question_groups[q_key]["topper_answers_raw"][doc_id].append(qa)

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
def search_qa(q: str):
    """
    Searches mapped questions/answers and returns relevant snippet matches.
    """
    if not q or not q.strip():
        return []
    return search.search_qa_mappings(q.strip())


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
            SELECT id, file_name, full_path, total_pages, candidate_name, candidate_rank, candidate_year, subject, extracted_date, indexed_at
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
        return [dict(r) for r in rows]
    finally:
        conn.close()


if __name__ == "__main__":
    import uvicorn
    # Run uvicorn on port 8000
    uvicorn.run("api:app", host="127.0.0.1", port=8000, reload=True)
