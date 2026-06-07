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
def process_stream(file_path: str, subject: str, candidate_name: str, candidate_rank: str):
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

                # 1. Setup API rotator
                rotator = ocr_engine._setup_rotator(config.GEMINI_API_KEYS)
                if not rotator.has_keys():
                    raise ValueError("No Gemini API Keys configured. Please check your `.env` file.")

                # 2. Extract PDF Text (Files API)
                log_cb("🔄 Initiating PDF OCR via Gemini Files API...")
                raw_pages = ocr_engine.ocr_pdf_gemini_files_api(
                    pdf_path=clean_path,
                    rotator=rotator,
                    log_callback=log_cb
                )

                if not raw_pages:
                    raise ValueError("OCR returned no text content.")

                # Combine text with page markers for syllabus mapping prompt
                combined_text = ""
                for page_num, text in raw_pages:
                    combined_text += f"\n=== PAGE {page_num} ===\n{text}\n"

                # 3. Map Questions to Syllabus
                log_cb(f"🤖 Generating question syllabus mappings using gemini-3.5-flash...")
                mappings = ocr_engine.map_questions_to_syllabus(
                    full_text=combined_text,
                    subject=subject,
                    rotator=rotator,
                    log_callback=log_cb
                )

                # 4. Save JSON Schema file
                log_cb("💾 Serializing syllabus-mapped JSON file...")
                today_str = datetime.date.today().isoformat()
                json_path = ocr_engine.save_processed_json(
                    candidate_name=candidate_name,
                    candidate_rank=candidate_rank,
                    subject=subject,
                    local_file_path=clean_path,
                    extracted_date=today_str,
                    processed_documents=mappings
                )
                log_cb(f"✅ Processed JSON file successfully written to disk at: {json_path}")

                # 5. Storing to SQLite db
                log_cb("💾 Saving metadata and building database search index...")
                success = indexer.index_syllabus_mapped_document(
                    candidate_name=candidate_name,
                    candidate_rank=candidate_rank,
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
            SELECT id, file_name, full_path, total_pages, candidate_name, candidate_rank, subject, extracted_date, indexed_at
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


if __name__ == "__main__":
    import uvicorn
    # Run uvicorn on port 8000
    uvicorn.run("api:app", host="127.0.0.1", port=8000, reload=True)
