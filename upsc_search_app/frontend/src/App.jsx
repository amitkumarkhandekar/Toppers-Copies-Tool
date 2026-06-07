import React, { useState, useEffect, useRef } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, useLocation } from 'react-router-dom';
import { 
  Play, 
  Search, 
  Database, 
  BookOpen, 
  Trash2, 
  ChevronDown, 
  ChevronUp, 
  ExternalLink,
  Loader,
  Image as ImageIcon,
  FileText,
  Bookmark,
  Sparkles,
  Info
} from 'lucide-react';

const API_BASE = "http://127.0.0.1:8000";

function AppInner() {
  const location = useLocation();
  const [stats, setStats] = useState({ documents: 0, pages: 0 });

  // Fetch index stats
  const fetchStats = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/documents`);
      const data = await res.json();
      const docCount = data.length;
      const pageCount = data.reduce((acc, curr) => acc + (curr.total_pages || 0), 0);
      setStats({ documents: docCount, pages: pageCount });
    } catch (err) {
      console.error("Failed to fetch statistics:", err);
    }
  };

  useEffect(() => {
    fetchStats();
  }, [location.pathname]);

  const currentPath = location.pathname;

  return (
    <div className="app-container">
      {/* Header section */}
      <header className="header">
        <div className="logo-section">
          <BookOpen size={28} color="#9d4edd" />
          <div>
            <h1>UPSC Topper Copy Search</h1>
            <p>Handwriting OCR, Syllabus Mapping & Mains Fodder Extraction</p>
          </div>
        </div>
        
        {/* Navigation Portals */}
        <nav className="portal-nav">
          <Link 
            to="/search"
            className={`nav-btn ${currentPath === '/' || currentPath === '/search' ? 'active' : ''}`}
          >
            <Search size={16} />
            🔍 Search & View Portal
          </Link>
          <Link 
            to="/processing"
            className={`nav-btn ${currentPath === '/processing' || currentPath === '/proccsing' ? 'active' : ''}`}
          >
            <Play size={16} />
            ⚙️ Indexing Portal
          </Link>
          <Link 
            to="/database"
            className={`nav-btn ${currentPath === '/database' ? 'active' : ''}`}
          >
            <Database size={16} />
            📊 Database Manager
          </Link>
        </nav>
      </header>

      {/* Main portal render */}
      <main style={{ flexGrow: 1 }}>
        <Routes>
          <Route path="/" element={<SearchPortal />} />
          <Route path="/search" element={<SearchPortal />} />
          <Route path="/processing" element={<ProcessingPortal onProcessComplete={fetchStats} />} />
          <Route path="/proccsing" element={<ProcessingPortal onProcessComplete={fetchStats} />} />
          <Route path="/database" element={<DatabasePortal />} />
        </Routes>
      </main>

      {/* Database status footer card */}
      <footer style={{ marginTop: '2rem', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
        <p>Database Status: <b>{stats.documents}</b> Documents Mapped | <b>{stats.pages}</b> Pages Scanned | Local API Port 8000</p>
      </footer>
    </div>
  );
}

function App() {
  return (
    <Router>
      <AppInner />
    </Router>
  );
}

/* ===========================================================================
   PORTAL 1: Processing and Syllabus Mapping
   =========================================================================== */
function ProcessingPortal({ onProcessComplete }) {
  const [filePath, setFilePath] = useState('');
  const [candidateName, setCandidateName] = useState('');
  const [candidateRank, setCandidateRank] = useState('');
  const [subject, setSubject] = useState('GS 1');
  const [logs, setLogs] = useState([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [fileProgress, setFileProgress] = useState(0);
  const [pageProgress, setPageProgress] = useState(0);
  const [pageProgressText, setPageProgressText] = useState('');

  const consoleEndRef = useRef(null);

  useEffect(() => {
    if (consoleEndRef.current) {
      consoleEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs]);

  const handleStartProcessing = () => {
    if (!filePath || !candidateName) {
      alert("Please fill in both the file path and candidate name!");
      return;
    }

    setLogs([]);
    setIsProcessing(true);
    setFileProgress(0.1);
    setPageProgress(0);
    setPageProgressText('');

    // Establish Server-Sent Events streaming connection to backend
    const url = `${API_BASE}/api/process-stream?file_path=${encodeURIComponent(filePath)}&subject=${encodeURIComponent(subject)}&candidate_name=${encodeURIComponent(candidateName)}&candidate_rank=${encodeURIComponent(candidateRank)}`;
    const eventSource = new EventSource(url);

    eventSource.onmessage = (event) => {
      const data = event.data;
      
      if (data === "[DONE]") {
        eventSource.close();
        setIsProcessing(false);
        setFileProgress(1.0);
        setPageProgress(1.0);
        onProcessComplete();
        return;
      }

      setLogs(prev => [...prev, data]);

      // Parse progress markers from log messages
      if (data.includes("Initiating PDF OCR")) {
        setFileProgress(0.35);
      } else if (data.includes("OCR page")) {
        // e.g. OCR page 5/45
        const match = data.match(/page\s+(\d+)\/(\d+)/i);
        if (match) {
          const current = parseInt(match[1]);
          const total = parseInt(match[2]);
          setPageProgress(current / total);
          setPageProgressText(`OCR page ${current} of ${total}`);
        }
      } else if (data.includes("Generating question syllabus mappings")) {
        setFileProgress(0.7);
        setPageProgress(0.5);
        setPageProgressText("Gemini Syllabus Mapping...");
      } else if (data.includes("Serializing syllabus-mapped JSON")) {
        setFileProgress(0.85);
        setPageProgress(0.9);
      } else if (data.includes("complete")) {
        setFileProgress(1.0);
        setPageProgress(1.0);
        setPageProgressText("Processing complete!");
      }
    };

    eventSource.onerror = (err) => {
      setLogs(prev => [...prev, "❌ SSE Connection error. Pipeline terminated."]);
      eventSource.close();
      setIsProcessing(false);
    };
  };

  const subjectOptions = [
    "GS 1", "GS 2", "GS 3", "GS 4", "Essay", "Anthropology Paper 1", "Anthropology Paper 2"
  ];

  return (
    <div className="panel">
      <h2 className="portal-title">⚙️ Indexing & Syllabus Mapping Portal</h2>
      <p className="portal-subtitle">Process handwriting copies one by one, transcribing pages and mapping answers to specific UPSC syllabus points.</p>
      
      <div className="process-grid">
        {/* Left Side: Forms */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div className="input-group">
            <label className="input-label">Local PDF File Path</label>
            <input 
              type="text" 
              className="text-input" 
              placeholder="e.g. d:/UPSC 2026/Toppers Copies/GS 4 - Ethics/diksha-joshi_rank19 GS 4.pdf"
              value={filePath}
              onChange={(e) => setFilePath(e.target.value)}
              disabled={isProcessing}
            />
          </div>

          <div className="input-group">
            <label className="input-label">Candidate Name</label>
            <input 
              type="text" 
              className="text-input" 
              placeholder="e.g. Anjali Sharma"
              value={candidateName}
              onChange={(e) => setCandidateName(e.target.value)}
              disabled={isProcessing}
            />
          </div>

          <div className="input-group">
            <label className="input-label">Candidate Rank</label>
            <input 
              type="text" 
              className="text-input" 
              placeholder="e.g. Rank 10 (or just 10)"
              value={candidateRank}
              onChange={(e) => setCandidateRank(e.target.value)}
              disabled={isProcessing}
            />
          </div>

          <div className="input-group">
            <label className="input-label">Syllabus Subject Model</label>
            <select 
              className="select-input"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              disabled={isProcessing}
            >
              {subjectOptions.map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>

          <button 
            className="btn-primary"
            onClick={handleStartProcessing}
            disabled={isProcessing}
          >
            {isProcessing ? (
              <>
                <Loader size={18} className="animate-spin" />
                Processing Copy...
              </>
            ) : (
              <>
                <Play size={18} />
                ⚡ Start Scan & Syllabus Mapping
              </>
            )}
          </button>
        </div>

        {/* Right Side: Console Logs & Progress */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {isProcessing && (
            <div className="progress-section">
              <div className="progress-header">
                <span>📁 Overall Document Progress</span>
                <span>{Math.round(fileProgress * 100)}%</span>
              </div>
              <div className="progress-bar-container">
                <div className="progress-bar" style={{ width: `${fileProgress * 100}%` }}></div>
              </div>

              {pageProgressText && (
                <>
                  <div className="progress-header">
                    <span>📄 {pageProgressText}</span>
                    <span>{Math.round(pageProgress * 100)}%</span>
                  </div>
                  <div className="progress-bar-container" style={{ marginBottom: 0 }}>
                    <div className="progress-bar" style={{ width: `${pageProgress * 100}%`, background: 'linear-gradient(90deg, #4cc9f0, #9d4edd)' }}></div>
                  </div>
                </>
              )}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <label className="input-label">🔌 Execution Console Logs</label>
            <div className="console-box">
              {logs.length === 0 ? (
                <div style={{ color: 'var(--text-muted)', fontStyle: 'italic', textAlign: 'center', marginTop: '7rem' }}>
                  Logs console idle. Start a scan to view real-time API streaming output...
                </div>
              ) : (
                logs.map((log, idx) => (
                  <div key={idx} className="console-line">{log}</div>
                ))
              )}
              <div ref={consoleEndRef} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ===========================================================================
   PORTAL 2: Keyword Search & split-screen viewer
   =========================================================================== */
function SearchPortal() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [selectedResult, setSelectedResult] = useState(null);
  const [activeViewerTab, setActiveViewerTab] = useState('mapped'); // 'image' | 'mapped' | 'raw'
  const [rawPageText, setRawPageText] = useState('');
  const [isLoadingText, setIsLoadingText] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  const handleSearch = async (e) => {
    if (e) e.preventDefault();
    if (!query.trim()) return;

    setHasSearched(true);
    try {
      const res = await fetch(`${API_BASE}/api/search?q=${encodeURIComponent(query)}`);
      const data = await res.json();
      setResults(data);
      if (data.length > 0) {
        setSelectedResult(data[0]);
      } else {
        setSelectedResult(null);
      }
    } catch (err) {
      console.error("Search failed:", err);
    }
  };

  // Fetch raw page OCR text when selection changes or raw tab selected
  useEffect(() => {
    if (selectedResult && activeViewerTab === 'raw') {
      const fetchRawText = async () => {
        setIsLoadingText(true);
        try {
          const res = await fetch(`${API_BASE}/api/document/${selectedResult.document_id}/page/${selectedResult.page_number}/text`);
          const data = await res.json();
          setRawPageText(data.text);
        } catch (err) {
          console.error("Failed to fetch raw text:", err);
        } finally {
          setIsLoadingText(false);
        }
      };
      fetchRawText();
    }
  }, [selectedResult, activeViewerTab]);

  const renderSnippet = (snippet) => {
    // Converts **term** to highlighted HTML
    const parts = snippet.split('**');
    return parts.map((part, idx) => {
      if (idx % 2 === 1) {
        return <b key={idx}>{part}</b>;
      }
      return part;
    });
  };

  return (
    <div className="panel">
      <h2 className="portal-title">🔍 Search & Answer Viewer</h2>
      <p className="portal-subtitle">Query topper copies for topics and view highlighted questions, answers, and UPSC syllabus mappings.</p>

      {/* Search Input Box */}
      <form className="search-wrapper" onSubmit={handleSearch}>
        <div className="search-input-box">
          <input 
            type="text"
            className="search-bar"
            placeholder="Search questions, answers, syllabus points... e.g. Mauryan architecture, Fiscal deficit, case studies"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="btn-primary" style={{ marginTop: 0 }} type="submit">
            <Search size={18} />
            Search
          </button>
        </div>
      </form>

      {hasSearched && results.length === 0 ? (
        <div className="empty-view">
          <div className="empty-icon">🔎</div>
          <div className="empty-title">No search results found</div>
          <p>Try matching different keywords, or check if the copy contains the topic.</p>
        </div>
      ) : hasSearched ? (
        <div className="search-grid">
          {/* Left Side: Cards */}
          <div className="results-list">
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              Found {results.length} result(s)
            </p>
            {results.map((r, idx) => (
              <div 
                key={idx}
                className={`result-card ${selectedResult === r ? 'active' : ''}`}
                onClick={() => setSelectedResult(r)}
              >
                <div className="card-header">
                  <span className="candidate-badge">👤 {r.candidate_name} {r.candidate_rank ? `(Rank ${r.candidate_rank})` : ''}</span>
                  <span className="subject-badge">{r.subject}</span>
                </div>
                <div className="meta-details">
                  📃 Page {r.page_number} | 📍 <b>{r.syllabus_section}</b>: {r.syllabus_point}
                </div>
                <div className="snippet-block" style={{ marginBottom: '0.5rem', fontWeight: 600, color: '#fff' }}>
                  Q: {renderSnippet(r.question_snippet || r.question.substring(0, 100))}
                </div>
                <div className="snippet-block" style={{ borderLeftColor: 'var(--accent)' }}>
                  A: {renderSnippet(r.answer_snippet || r.answer.substring(0, 200) + '...')}
                </div>
              </div>
            ))}
          </div>

          {/* Right Side: Split-screen Viewer */}
          {selectedResult && (
            <div className="viewer-panel panel" style={{ background: 'rgba(0,0,0,0.15)', padding: '1.25rem' }}>
              <div className="viewer-header">
                <div>
                  <h4>📄 {selectedResult.file_name}</h4>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Page {selectedResult.page_number}</span>
                </div>
                <button 
                  className="nav-btn" 
                  style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
                  onClick={() => window.open(`${API_BASE}/api/document/${selectedResult.document_id}/page/${selectedResult.page_number}/image`, '_blank')}
                >
                  <ExternalLink size={12} />
                  Fullscreen Image
                </button>
              </div>

              {/* Tabs for viewer */}
              <div className="viewer-tabs">
                <button 
                  className={`viewer-tab-btn ${activeViewerTab === 'mapped' ? 'active' : ''}`}
                  onClick={() => setActiveViewerTab('mapped')}
                >
                  <Sparkles size={13} style={{ marginRight: '4px', display: 'inline' }} />
                  Mapped QA & Fodder
                </button>
                <button 
                  className={`viewer-tab-btn ${activeViewerTab === 'image' ? 'active' : ''}`}
                  onClick={() => setActiveViewerTab('image')}
                >
                  <ImageIcon size={13} style={{ marginRight: '4px', display: 'inline' }} />
                  Page Image
                </button>
                <button 
                  className={`viewer-tab-btn ${activeViewerTab === 'raw' ? 'active' : ''}`}
                  onClick={() => setActiveViewerTab('raw')}
                >
                  <FileText size={13} style={{ marginRight: '4px', display: 'inline' }} />
                  Raw OCR Text
                </button>
              </div>

              {/* Tab views */}
              <div className="viewer-body">
                {activeViewerTab === 'mapped' && (
                  <div style={{ textAlign: 'left', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <div className="fodder-card" style={{ borderLeft: '3px solid var(--primary)', background: 'rgba(157, 78, 221, 0.03)' }}>
                      <div className="fodder-section-title">📌 Syllabus Mapping</div>
                      <div className="fodder-content" style={{ fontWeight: 600 }}>
                        {selectedResult.syllabus_section} — {selectedResult.syllabus_point}
                      </div>
                    </div>

                    <div className="fodder-card" style={{ borderLeft: '3px solid #fff' }}>
                      <div className="fodder-section-title" style={{ color: '#fff' }}>❓ Extracted Question</div>
                      <div className="fodder-content" style={{ fontWeight: 700 }}>
                        {selectedResult.question}
                      </div>
                    </div>

                    <div className="fodder-card" style={{ borderLeft: '3px solid var(--text-muted)' }}>
                      <div className="fodder-section-title" style={{ color: 'var(--text-muted)' }}>✍️ Extracted Answer</div>
                      <div className="fodder-content" style={{ whiteSpace: 'pre-wrap' }}>
                        {selectedResult.answer}
                      </div>
                    </div>

                    {/* Fodder materials card */}
                    <div className="fodder-card" style={{ borderLeft: '3px solid var(--accent)', background: 'rgba(76, 201, 240, 0.03)' }}>
                      <div className="fodder-section-title" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <Sparkles size={12} />
                        Mains Answer Fodder Materials
                      </div>
                      
                      <div style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                        <div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--accent)', fontWeight: 600 }}>📊 Data Points / Definitions</div>
                          <div style={{ fontSize: '0.84rem', marginTop: '0.15rem' }}>
                            {selectedResult.data_definitions || "No specific data points extracted."}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--accent)', fontWeight: 600 }}>💡 Case Studies / Commissions</div>
                          <div style={{ fontSize: '0.84rem', marginTop: '0.15rem' }}>
                            {selectedResult.case_studies || "No specific case studies mentioned."}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--accent)', fontWeight: 600 }}>🧠 Memory Aids / Acronyms / Mnemonics</div>
                          <div style={{ fontSize: '0.84rem', marginTop: '0.15rem', fontStyle: 'italic' }}>
                            {selectedResult.mnemonics || "No mnemonics available."}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {activeViewerTab === 'image' && (
                  <img 
                    src={`${API_BASE}/api/document/${selectedResult.document_id}/page/${selectedResult.page_number}/image`} 
                    alt={`Page ${selectedResult.page_number}`}
                    className="pdf-page-img"
                  />
                )}

                {activeViewerTab === 'raw' && (
                  <div style={{ textAlign: 'left' }}>
                    {isLoadingText ? (
                      <div style={{ display: 'flex', justifyContent: 'center', padding: '3rem' }}>
                        <Loader size={24} className="animate-spin" />
                      </div>
                    ) : (
                      <div className="console-box" style={{ background: 'rgba(0,0,0,0.35)', color: 'var(--text)', height: '400px' }}>
                        {rawPageText}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="empty-view">
          <div className="empty-icon">✨</div>
          <div className="empty-title">Ready to search</div>
          <p>Type keywords or candidate names in the search box above to retrieve UPSC mappings.</p>
        </div>
      )}
    </div>
  );
}

/* ===========================================================================
   PORTAL 3: Database Manager
   =========================================================================== */
function DatabasePortal() {
  const [documents, setDocuments] = useState([]);
  const [expandedDoc, setExpandedDoc] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchDocuments = async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/documents`);
      const data = await res.json();
      setDocuments(data);
    } catch (err) {
      console.error("Failed to fetch documents:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchDocuments();
  }, []);

  const handleDelete = async (id, name) => {
    if (!confirm(`Are you sure you want to delete the index for candidate "${name}"?`)) {
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/api/documents/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.status === 'success') {
        alert("Index deleted successfully!");
        fetchDocuments();
      } else {
        alert("Delete failed: " + data.detail);
      }
    } catch (err) {
      console.error("Delete call failed:", err);
    }
  };

  const toggleExpand = (id) => {
    if (expandedDoc === id) {
      setExpandedDoc(null);
    } else {
      setExpandedDoc(id);
    }
  };

  return (
    <div className="panel">
      <h2 className="portal-title">📊 Database Index Manager</h2>
      <p className="portal-subtitle">Browse all processed UPSC copies, examine their question mappings, and delete index files.</p>
      
      {isLoading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '4rem' }}>
          <Loader size={36} className="animate-spin" color="var(--primary)" />
        </div>
      ) : documents.length === 0 ? (
        <div className="empty-view">
          <div className="empty-icon">📊</div>
          <div className="empty-title">No documents indexed yet</div>
          <p>Navigate to the <b>⚙️ Indexing Portal</b> tab to process your first topper copy.</p>
        </div>
      ) : (
        <div className="db-table-wrapper">
          <table className="db-table">
            <thead>
              <tr>
                <th>Candidate Name</th>
                <th>Subject</th>
                <th>File Name</th>
                <th>Scanned Pages</th>
                <th>Extracted Date</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {documents.map((doc) => (
                <React.Fragment key={doc.id}>
                  <tr>
                    <td><b>👤 {doc.candidate_name} {doc.candidate_rank ? `(Rank ${doc.candidate_rank})` : ''}</b></td>
                    <td><span className="subject-badge">{doc.subject}</span></td>
                    <td style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{doc.file_name}</td>
                    <td>📃 {doc.total_pages} pages</td>
                    <td>{doc.extracted_date}</td>
                    <td style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', borderBottom: 'none', padding: '0.75rem 1.25rem' }}>
                      <button 
                        className="nav-btn"
                        style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
                        onClick={() => toggleExpand(doc.id)}
                      >
                        {expandedDoc === doc.id ? (
                          <>
                            <ChevronUp size={12} /> Hide Mappings
                          </>
                        ) : (
                          <>
                            <ChevronDown size={12} /> View Mappings ({doc.qa_mappings?.length || 0})
                          </>
                        )}
                      </button>
                      <button 
                        className="btn-icon-danger"
                        onClick={() => handleDelete(doc.id, doc.candidate_name)}
                        title="Delete index"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>

                  {/* Expanded view for mappings */}
                  {expandedDoc === doc.id && (
                    <tr className="expanded-row">
                      <td colSpan={6} style={{ padding: '1rem 2rem' }}>
                        <div className="db-details-panel">
                          <h5 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: '#fff' }}>
                            📚 UPSC Syllabus Question-to-Point Mappings
                          </h5>
                          
                          {doc.qa_mappings && doc.qa_mappings.length > 0 ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                              {doc.qa_mappings.map((qa, index) => (
                                <div key={index} className="db-qa-item">
                                  <div className="db-qa-header">
                                    <span>📃 Page {qa.page_number}</span>
                                    <span>📍 {qa.syllabus_section} — {qa.syllabus_point}</span>
                                  </div>
                                  <div className="db-q-text">Q: {qa.question}</div>
                                  <div className="db-a-text">A: {qa.answer}</div>
                                  
                                  {/* Fodder details */}
                                  <div style={{ background: 'rgba(76, 201, 240, 0.02)', padding: '0.75rem', borderRadius: '8px', borderLeft: '2px solid var(--accent)', fontSize: '0.82rem' }}>
                                    <div style={{ marginBottom: '0.4rem', color: 'var(--accent)', fontWeight: 600 }}>📝 Mains Fodder:</div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                                      <div><b>Definitions/Data:</b> {qa.data_definitions || "N/A"}</div>
                                      <div><b>Case Studies:</b> {qa.case_studies || "N/A"}</div>
                                      <div><b>Mnemonics:</b> <i>{qa.mnemonics || "N/A"}</i></div>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div style={{ fontStyle: 'italic', color: 'var(--text-muted)' }}>
                              No question mappings extracted. Try re-indexing with the Gemini API to construct mappings.
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default App;
