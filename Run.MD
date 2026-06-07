# UPSC Mains Prep Tool — Setup & Execution Guide

Follow these steps to run the complete application (FastAPI Backend + Vite/React Frontend).

---

## Step 1: Start the FastAPI Backend
The backend handles PDF OCR transcription, syllabus mapping, and SQLite indexing.

1. Open a new terminal window.
2. Navigate to the `upsc_search_app` directory:
   ```powershell
   cd "d:\UPSC 2026\Toppers Copies\upsc_search_app"
   ```
3. Run the python API script:
   ```powershell
   py api.py
   ```
   *The backend will start running locally at `http://127.0.0.1:8000`.*

---

## Step 2: Start the React Frontend
The frontend provides the main study dashboard, index manager, and indexing tools.

1. Open a second terminal window.
2. Navigate to the frontend directory:
   ```powershell
   cd "d:\UPSC 2026\Toppers Copies\upsc_search_app\frontend"
   ```
3. Install dependencies (only required on first setup):
   ```powershell
   npm install
   ```
4. Start the frontend development server:
   ```powershell
   npm run dev
   ```
   *The Vite dev server will start running at `http://localhost:5173`.*

---

## Step 3: Access the Application
- Open your web browser and go to: **[http://localhost:5173](http://localhost:5173)**
- **Subjects Dashboard**: Select subjects (Essay, GS 1, GS 2, GS 3, GS 4, etc.) directly from the left sidebar links to view syllabus-mapped PYQs.
- **Indexing Portal**: Click the Indexing Portal link under the `TOOLS` section in the Left Sidebar (or navigate to `/dataprocessing`).
- **Database Manager**: Click the Database Manager link under the `TOOLS` section in the Left Sidebar (or navigate to `/database`).

---

> [!NOTE]
> Ensure both the backend (`py api.py`) and frontend (`npm run dev`) terminal windows are kept open and running while using the app.