import React, { useState, useEffect, useRef, useMemo } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, useLocation, useNavigate } from 'react-router-dom';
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
  Info,
  ChevronRight,
  Eye,
  Award,
  BarChart3,
  Settings,
  HelpCircle,
  Bell,
  Sun,
  Moon,
  Shield,
  GraduationCap
} from 'lucide-react';

const API_BASE = "http://127.0.0.1:8000";

function AppInner() {
  const location = useLocation();
  const navigate = useNavigate();
  const [stats, setStats] = useState({ documents: 0, pages: 0 });

  // Lift subject state up
  const [subjects, setSubjects] = useState(["GS 1", "GS 2", "GS 3", "GS 4", "Essay"]);
  const [selectedSubject, setSelectedSubject] = useState('GS 1');

  // Fetch available subjects on mount
  useEffect(() => {
    const fetchSubjects = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/syllabus-subjects`);
        const data = await res.json();
        if (data && data.length > 0) {
          setSubjects(data);
        }
      } catch (err) {
        console.error("Failed to fetch subjects in AppInner:", err);
      }
    };
    fetchSubjects();
  }, []);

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
  const port = window.location.port;

  // Standalone pages
  if (currentPath === '/viewer' || currentPath === '/answers') {
    return (
      <main style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        <Routes>
          <Route path="/answers" element={<TopperAnswersCompare />} />
          <Route path="/viewer" element={<CopyViewer />} />
        </Routes>
      </main>
    );
  }

  return (
    <div className="app-layout">
      {/* Left Sidebar Panel */}
      <aside className="sidebar">
        {/* Logo and Brand */}
        <div className="logo-section">
          <img src="/favicon.svg" alt="UPSC Mains Prep Logo" style={{ width: '28px', height: '28px', filter: 'drop-shadow(0 0 8px rgba(199, 125, 255, 0.5))' }} />
          <div>
            <h1>UPSC Mains Prep</h1>
            <p>Smart Preparation. Better Results.</p>
          </div>
        </div>

        {/* Navigation Sections */}
        <div className="sidebar-menu">
          <div className="menu-group">
            <div className="menu-label">SUBJECTS</div>
            {subjects.map(sub => (
              <button
                key={sub}
                className={`menu-item-btn ${selectedSubject === sub && currentPath === '/' ? 'active' : ''}`}
                onClick={() => {
                  setSelectedSubject(sub);
                  if (currentPath !== '/') {
                    navigate('/');
                  }
                }}
              >
                <BookOpen size={18} />
                <span>{sub}</span>
              </button>
            ))}
          </div>

          <div className="menu-group">
            <div className="menu-label">TOOLS</div>
            <Link to="/search" className={`menu-item ${currentPath === '/search' ? 'active' : ''}`}>
              <Search size={18} />
              <span>Global Search</span>
            </Link>
            <Link to="/dataprocessing" className={`menu-item ${currentPath === '/dataprocessing' || currentPath === '/processing' ? 'active' : ''}`}>
              <Play size={18} />
              <span>Indexing Portal</span>
            </Link>
            <Link to="/database" className={`menu-item ${currentPath === '/database' ? 'active' : ''}`}>
              <Database size={18} />
              <span>Database Manager</span>
            </Link>
          </div>

          <div className="menu-group">
            <div className="menu-label">ACCOUNT</div>
            <button className="menu-item-btn" onClick={() => alert("Settings coming soon!")}>
              <Settings size={18} />
              <span>Settings</span>
            </button>
            <button className="menu-item-btn" onClick={() => alert("Help & Support coming soon!")}>
              <HelpCircle size={18} />
              <span>Help & Support</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="main-content">
        {/* Top Header */}
        <header className="top-header">
          <div style={{ flex: 1 }} />

          <div className="header-actions">
            <div className="theme-toggle">
              <button className="theme-btn" title="Light Theme"><Sun size={15} /></button>
              <button className="theme-btn active" title="Dark Theme"><Moon size={15} /></button>
            </div>
            <button className="icon-action-btn" title="Notifications">
              <Bell size={18} />
            </button>
          </div>
        </header>

        {/* Content Portal */}
        <div className="content-portal">
          <Routes>
            <Route 
              path="/" 
              element={
                <PYQDashboard 
                  selectedSubject={selectedSubject} 
                  setSelectedSubject={setSelectedSubject} 
                  subjects={subjects} 
                  setSubjects={setSubjects} 
                />
              } 
            />
            <Route path="/search" element={<SearchPortal />} />
            <Route path="/dataprocessing" element={<ProcessingPortal onProcessComplete={fetchStats} />} />
            <Route path="/processing" element={<ProcessingPortal onProcessComplete={fetchStats} />} />
            <Route path="/database" element={<DatabasePortal />} />
          </Routes>
        </div>

      </div>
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
   PYQ DASHBOARD — Main Landing Page
   =========================================================================== */
function PYQDashboard({ selectedSubject, setSelectedSubject, subjects, setSubjects }) {
  const [dashboardData, setDashboardData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [expandedPoints, setExpandedPoints] = useState({}); // key: `${sIdx}-${pIdx}` -> bool

  // Fetch dashboard data when subject changes
  useEffect(() => {
    const fetchDashboard = async () => {
      setIsLoading(true);
      setExpandedPoints({});
      try {
        const res = await fetch(`${API_BASE}/api/pyq-dashboard?subject=${encodeURIComponent(selectedSubject)}`);
        const data = await res.json();
        setDashboardData(data);
      } catch (err) {
        console.error("Failed to fetch dashboard data:", err);
      } finally {
        setIsLoading(false);
      }
    };
    fetchDashboard();
  }, [selectedSubject]);

  const togglePoint = (key) => {
    setExpandedPoints(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const getInitials = (name) => {
    if (!name) return '?';
    return name.split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase();
  };

  return (
    <div className="dashboard-container" style={{ padding: '1.5rem' }}>
      {isLoading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '6rem' }}>
          <Loader size={36} className="animate-spin" color="var(--primary)" />
        </div>
      ) : !dashboardData || !dashboardData.sections ? (
        <div className="pyq-empty-state">
          <div className="pyq-empty-icon">🔍</div>
          <div className="pyq-empty-title">No Syllabus Data Found</div>
          <div className="pyq-empty-subtitle">Please index topper copies in the Indexing Portal to populate syllabus dashboard.</div>
        </div>
      ) : (
        <div className="syllabus-accordion-container" style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
          {dashboardData.sections.map((section, sIdx) => (
            <div key={sIdx} className="section-group" style={{ background: 'rgba(17, 18, 27, 0.2)', padding: '1.5rem', borderRadius: '12px', border: '1px solid var(--glass-border)' }}>
              {/* Section Header */}
              <h3 style={{ margin: '0 0 1.25rem 0', color: 'var(--warning)', fontSize: '1.2rem', fontWeight: '700', borderBottom: '2px solid rgba(245, 158, 11, 0.25)', paddingBottom: '0.5rem' }}>
                📂 {section.section}
              </h3>

              {/* Points inside Section */}
              <div className="points-list" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {section.points.map((pt, pIdx) => {
                  const key = `${sIdx}-${pIdx}`;
                  const isExpanded = expandedPoints[key];
                  
                  return (
                    <div key={pIdx} className="point-accordion-item" style={{ background: 'rgba(7, 8, 12, 0.4)', borderRadius: '8px', border: '1px solid var(--border)', overflow: 'hidden' }}>
                      {/* Accordion Header (Clickable point row) */}
                      <div 
                        onClick={() => togglePoint(key)}
                        style={{ 
                          padding: '1rem 1.25rem', 
                          display: 'flex', 
                          alignItems: 'center', 
                          justifyContent: 'space-between', 
                          gap: '1.5rem', 
                          cursor: 'pointer',
                          background: isExpanded ? 'rgba(157, 78, 221, 0.08)' : 'transparent',
                          transition: 'background 0.2s ease'
                        }}
                      >
                        <div style={{ flex: 1, fontSize: '0.96rem', fontWeight: '500', color: isExpanded ? '#fff' : 'var(--text)', lineHeight: '1.5' }}>
                          {pt.point}
                        </div>
                        
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexShrink: 0 }}>
                          <span className="pyq-count-badge">{pt.total_pyqs} Questions</span>
                          <span style={{ color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}>
                            {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                          </span>
                        </div>
                      </div>

                      {/* Accordion Body (Render questions and answers below) */}
                      {isExpanded && (
                        <div style={{ padding: '1.5rem', borderTop: '1px solid var(--border)', background: 'rgba(0,0,0,0.2)' }}>
                          {pt.total_pyqs === 0 ? (
                            <div style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.9rem', fontStyle: 'italic' }}>
                              No questions mapped to this syllabus point yet.
                            </div>
                          ) : (
                            Object.entries(pt.questions_by_year)
                              .sort(([a], [b]) => b.localeCompare(a)) // Sort years descending
                              .map(([year, questions]) => (
                                <div key={year} style={{ marginBottom: '1.5rem' }}>
                                  <div className="year-divider" style={{ margin: '1rem 0' }}>
                                    <span className="year-label">{year}</span>
                                  </div>

                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                                    {questions.map((q, qIdx) => (
                                      <div key={qIdx} className="pyq-card" style={{ background: 'rgba(7, 8, 12, 0.6)', border: '1px solid rgba(157, 78, 221, 0.15)', borderRadius: '8px', padding: '1.25rem' }}>
                                        {/* Question Type Badge */}
                                        <div className="pyq-card-type">
                                          <Bookmark size={11} />
                                          Question
                                        </div>

                                        {/* Question Text */}
                                        <div className="pyq-card-question" style={{ fontSize: '1.02rem', fontWeight: '600', color: '#fff', margin: '0.5rem 0' }}>
                                          Q. {q.question}
                                        </div>

                                        {/* Meta Tags */}
                                        <div className="pyq-card-meta" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
                                          <span className="pyq-meta-tag">📄 Page {q.page_number}</span>
                                          <span className="pyq-meta-tag">{q.topper_answers?.length || 0} Topper Answer{(q.topper_answers?.length || 0) !== 1 ? 's' : ''}</span>
                                          
                                          {q.topper_answers && q.topper_answers.length > 0 && (
                                            <a
                                              href={`/answers?subject=${encodeURIComponent(selectedSubject)}&question=${encodeURIComponent(q.question)}`}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="pyq-meta-tag compare-link-btn"
                                              style={{
                                                marginLeft: 'auto',
                                                color: 'var(--accent)',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '0.3rem',
                                                cursor: 'pointer',
                                                textDecoration: 'none',
                                                fontWeight: '600'
                                              }}
                                            >
                                              <ExternalLink size={12} /> Read Toppers Answers
                                            </a>
                                          )}
                                        </div>

                                        {/* Topper Answers Cards */}
                                        {q.topper_answers && q.topper_answers.length > 0 && (
                                          <div className="topper-section" style={{ marginTop: '1.25rem' }}>
                                            <div className="topper-section-title" style={{ fontSize: '0.85rem', fontWeight: '700', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '0.75rem' }}>
                                              Topper Answers ({q.topper_answers.length})
                                            </div>

                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                                              {q.topper_answers.map((topper, tIdx) => (
                                                <div key={tIdx} className="compare-answer-card" style={{ padding: '1rem 1.25rem', background: 'rgba(17, 18, 27, 0.4)', borderRadius: '6px' }}>
                                                  <div className="compare-topper-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                                    <div className="compare-topper-profile" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                                      <div className="topper-avatar" style={{ margin: 0, width: '32px', height: '32px', fontSize: '0.85rem' }}>
                                                        {getInitials(topper.candidate_name)}
                                                      </div>
                                                      <div>
                                                        <div className="compare-topper-name" style={{ fontSize: '0.92rem', fontWeight: '600' }}>{topper.candidate_name}</div>
                                                        <div className="compare-topper-rank" style={{ fontSize: '0.78rem' }}>
                                                          {topper.candidate_rank ? `Rank #${topper.candidate_rank}` : 'Rank not specified'}
                                                          {topper.candidate_year && ` (${topper.candidate_year})`}
                                                        </div>
                                                      </div>
                                                    </div>
                                                    
                                                    <div className="viewer-header-meta" style={{ fontSize: '0.8rem' }}>
                                                      Page {topper.page_number}
                                                    </div>
                                                  </div>

                                                  <div className="compare-answer-actions" style={{ marginTop: '0.75rem' }}>
                                                    <a 
                                                      href={`/viewer?docId=${topper.document_id}&page=${topper.first_page_number || topper.page_number}&topper=${encodeURIComponent(topper.candidate_name)}&rank=${encodeURIComponent(topper.candidate_rank)}&year=${encodeURIComponent(topper.candidate_year || '')}&question=${encodeURIComponent(q.question)}`}
                                                      target="_blank"
                                                      rel="noopener noreferrer"
                                                      className="viewer-btn"
                                                      style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', width: '100%', justifyContent: 'center', padding: '0.45rem', fontSize: '0.85rem' }}
                                                    >
                                                      <Eye size={13} /> View Answer
                                                    </a>
                                                  </div>
                                                </div>
                                              ))}
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}


/* ===========================================================================
   PORTAL 1: Processing and Syllabus Mapping
   =========================================================================== */
function ProcessingPortal({ onProcessComplete }) {
  const [filePath, setFilePath] = useState('');
  const [candidateName, setCandidateName] = useState('');
  const [candidateRank, setCandidateRank] = useState('');
  const [candidateYear, setCandidateYear] = useState('');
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
    const url = `${API_BASE}/api/process-stream?file_path=${encodeURIComponent(filePath)}&subject=${encodeURIComponent(subject)}&candidate_name=${encodeURIComponent(candidateName)}&candidate_rank=${encodeURIComponent(candidateRank)}&candidate_year=${encodeURIComponent(candidateYear)}`;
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
            <label className="input-label">Candidate Year</label>
            <input 
              type="text" 
              className="text-input" 
              placeholder="e.g. 2025"
              value={candidateYear}
              onChange={(e) => setCandidateYear(e.target.value)}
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
   PORTAL 3: Database Manager
   =========================================================================== */
function DatabasePortal() {
  const [documents, setDocuments] = useState([]);
  const [expandedDoc, setExpandedDoc] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  // Filters state
  const [filterName, setFilterName] = useState('');
  const [filterYear, setFilterYear] = useState('All');
  const [filterSubject, setFilterSubject] = useState('All');

  // Compute unique years from indexed documents
  const uniqueYears = useMemo(() => {
    const years = new Set();
    documents.forEach(doc => {
      if (doc.candidate_year) {
        years.add(doc.candidate_year.toString());
      }
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [documents]);

  // Compute unique subjects from indexed documents
  const uniqueSubjects = useMemo(() => {
    const subs = new Set();
    documents.forEach(doc => {
      if (doc.subject) {
        subs.add(doc.subject);
      }
    });
    return Array.from(subs).sort();
  }, [documents]);

  // Filter documents based on inputs
  const filteredDocuments = useMemo(() => {
    return documents.filter(doc => {
      const matchesName = !filterName || doc.candidate_name.toLowerCase().includes(filterName.toLowerCase());
      const matchesYear = filterYear === 'All' || (doc.candidate_year && doc.candidate_year.toString() === filterYear);
      const matchesSubject = filterSubject === 'All' || doc.subject === filterSubject;
      return matchesName && matchesYear && matchesSubject;
    });
  }, [documents, filterName, filterYear, filterSubject]);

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
        <>
          {/* Filters Row */}
          <div className="filter-bar" style={{ display: 'flex', gap: '1rem', marginBottom: '1.5rem', flexWrap: 'wrap', background: 'rgba(255, 255, 255, 0.02)', padding: '1rem', borderRadius: '12px', border: '1px solid var(--glass-border)' }}>
            {/* Search by Topper Name */}
            <div className="input-group" style={{ flex: '1 1 200px', marginBottom: 0 }}>
              <label className="input-label" style={{ fontSize: '0.75rem', marginBottom: '0.35rem' }}>Topper Name</label>
              <input
                type="text"
                className="text-input"
                placeholder="Search topper name..."
                value={filterName}
                onChange={(e) => setFilterName(e.target.value)}
                style={{ padding: '0.55rem 0.75rem', fontSize: '0.85rem' }}
              />
            </div>

            {/* Filter by Subject */}
            <div className="input-group" style={{ flex: '1 1 150px', marginBottom: 0 }}>
              <label className="input-label" style={{ fontSize: '0.75rem', marginBottom: '0.35rem' }}>Subject</label>
              <select
                className="select-input"
                value={filterSubject}
                onChange={(e) => setFilterSubject(e.target.value)}
                style={{ padding: '0.55rem 0.75rem', fontSize: '0.85rem', background: 'rgba(0, 0, 0, 0.4)' }}
              >
                <option value="All">All Subjects</option>
                {uniqueSubjects.map(sub => (
                  <option key={sub} value={sub}>{sub}</option>
                ))}
              </select>
            </div>

            {/* Filter by Year */}
            <div className="input-group" style={{ flex: '1 1 120px', marginBottom: 0 }}>
              <label className="input-label" style={{ fontSize: '0.75rem', marginBottom: '0.35rem' }}>Year</label>
              <select
                className="select-input"
                value={filterYear}
                onChange={(e) => setFilterYear(e.target.value)}
                style={{ padding: '0.55rem 0.75rem', fontSize: '0.85rem', background: 'rgba(0, 0, 0, 0.4)' }}
              >
                <option value="All">All Years</option>
                {uniqueYears.map(yr => (
                  <option key={yr} value={yr}>{yr}</option>
                ))}
              </select>
            </div>

            {/* Reset Button */}
            {(filterName || filterSubject !== 'All' || filterYear !== 'All') && (
              <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                <button
                  className="viewer-btn"
                  onClick={() => {
                    setFilterName('');
                    setFilterSubject('All');
                    setFilterYear('All');
                  }}
                  style={{ padding: '0.55rem 1rem', fontSize: '0.85rem', height: '36px', borderRadius: '10px' }}
                >
                  Reset
                </button>
              </div>
            )}
          </div>

          {filteredDocuments.length === 0 ? (
            <div className="empty-view" style={{ padding: '3rem 1rem' }}>
              <div className="empty-icon">🔍</div>
              <div className="empty-title">No Matching Records</div>
              <p>No indexed topper copies match your filters. Try resetting or adjusting your search.</p>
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
                  {filteredDocuments.map((doc) => (
                    <React.Fragment key={doc.id}>
                      <tr>
                        <td><b>👤 {doc.candidate_name} {doc.candidate_rank ? `(Rank ${doc.candidate_rank})` : ''} {doc.candidate_year ? `(${doc.candidate_year})` : ''}</b></td>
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
        </>
      )}
    </div>
  );
}

function parseBold(text) {
  if (!text) return '';
  // Normalize LaTeX arrow variations: $\rightarrow$, \rightarrow, $ightarrow$, $ightarrow, ightarrow, etc.
  let normalized = text
    .replace(/\$\\rightarrow\$/g, '→')
    .replace(/\\rightarrow/g, '→')
    .replace(/\$ightarrow\$/g, '→')
    .replace(/\$ightarrow/g, '→')
    .replace(/ightarrow/g, '→');

  // Clean up unbalanced stars like *Word** or **Word* to be **Word**
  let cleaned = normalized.replace(/\*+([^*]+?)\*+/g, '**$1**');
  
  const parts = cleaned.split('**');
  return parts.map((part, index) => {
    // Alternate between normal text and bold text (every odd index is bold)
    if (index % 2 === 1) {
      return <strong key={index} style={{ color: '#fff', fontWeight: '700' }}>{part}</strong>;
    }
    return part;
  });
}

function FormatAnswer({ text }) {
  if (!text) return null;
  
  const lines = text.split('\n');
  const processedLines = [];

  // Pre-process raw text to split combined lists (e.g. "1) ... 2) ...") on separate lines
  for (let line of lines) {
    if (!line.trim()) {
      processedLines.push('');
      continue;
    }
    
    // Normalize -> to →
    let normalized = line.replace(/->/g, '→');
    
    // Replace "1)" with newline + "1)" to split them
    let processed = normalized
      .replace(/([^\s-*•→])\s*([1-9]\)\s+)/g, '$1\n$2')
      .replace(/([^\s-*•→])\s*(Relevance today:\s*|Contemporary relevance:\s*)/g, '$1\n$2')
      .replace(/([^\s-*•→])\s*(Ex:\s*|Example:\s*)/g, '$1\n$2');
      
    const subLines = processed.split('\n');
    processedLines.push(...subLines);
  }
  
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', lineHeight: '1.65', fontSize: '0.94rem' }}>
      {processedLines.map((line, idx) => {
        let trimmed = line.trim();
        if (!trimmed) return <div key={idx} style={{ height: '0.25rem' }} />;
        
        // Strip leading arrow or bullet if it's followed by a number (e.g. "→ 2)" -> "2)", "- 3." -> "3.")
        trimmed = trimmed.replace(/^[-*•→\s]*([1-9]\d*[\.\)])/, '$1');
        
        // 1. Heading 3: "### Heading" or "## Heading" or "#### Heading"
        if (trimmed.startsWith('###') || trimmed.startsWith('##') || trimmed.startsWith('####')) {
          const cleanText = trimmed.replace(/^#+\s*/, '');
          return (
            <h5 
              key={idx} 
              style={{ 
                margin: '0.75rem 0 0.25rem 0', 
                fontWeight: '700', 
                color: 'var(--warning)', 
                fontSize: '0.96rem',
                borderBottom: '1px solid rgba(245, 158, 11, 0.15)',
                paddingBottom: '0.2rem'
              }}
            >
              {parseBold(cleanText)}
            </h5>
          );
        }
        
        // 2. Example: starts with "Ex:" or "Example:" or "└─" or matches formatting with bullets/stars
        const exMatch = trimmed.match(/^(?:[-*•→\s]|└─)*(\*?)Ex:(\*?)\s*(.*)/i);
        if (exMatch || trimmed.startsWith('Example:') || trimmed.startsWith('└─')) {
          const cleanText = exMatch ? exMatch[3] : trimmed.replace(/^(?:Example:|└─\s*)/, '').trim();
          return (
            <p 
              key={idx} 
              style={{ 
                margin: '0.1rem 0 0.1rem 0.5rem', 
                paddingLeft: '1.25rem', 
                color: 'var(--accent)', 
                opacity: 0.95, 
                fontSize: '0.88rem' 
              }}
            >
              └─ <b>Ex:</b> {parseBold(cleanText)}
            </p>
          );
        }
        
        // 3. Numbered points: starts with "1.", "1)", "2.", "2)", etc.
        const numMatch = trimmed.match(/^([1-9]\d*[\.\)])\s*(.*)/);
        if (numMatch) {
          return (
            <p 
              key={idx} 
              style={{ 
                margin: '0.25rem 0', 
                paddingLeft: '0.75rem',
                borderLeft: '2px solid rgba(76, 201, 240, 0.35)',
                color: 'var(--text)'
              }}
            >
              <b>{numMatch[1]}</b> {parseBold(numMatch[2])}
            </p>
          );
        }

        // 4. Bullet points: starts with "-", "*", "•", "→"
        if (trimmed.startsWith('-') || trimmed.startsWith('*') || trimmed.startsWith('•') || trimmed.startsWith('→')) {
          const cleanText = trimmed.replace(/^[-*•→]\s*/, '').trim();
          return (
            <p 
              key={idx} 
              style={{ 
                margin: '0.25rem 0', 
                paddingLeft: '0.75rem',
                borderLeft: '2px solid rgba(157, 78, 221, 0.35)',
                color: 'var(--text)'
              }}
            >
              • {parseBold(cleanText)}
            </p>
          );
        }
        
        // 5. Bold headings: ends with ":" (like "Contemporary relevance:")
        if (trimmed.endsWith(':') && trimmed.length < 50) {
          return (
            <h6 
              key={idx} 
              style={{ 
                margin: '0.6rem 0 0.2rem 0', 
                fontWeight: '700', 
                color: 'var(--warning)', 
                fontSize: '0.92rem' 
              }}
            >
              {parseBold(trimmed)}
            </h6>
          );
        }
        
        // 6. General text
        return (
          <p key={idx} style={{ margin: 0, color: 'var(--text)' }}>
            {parseBold(line)}
          </p>
        );
      })}
    </div>
  );
}

/* ===========================================================================
   PORTAL 2: Full-Text Global Search
   =========================================================================== */
function SearchPortal() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  const handleSearch = async (e) => {
    if (e) e.preventDefault();
    if (!query.trim()) return;

    setIsLoading(true);
    setHasSearched(true);
    try {
      const res = await fetch(`${API_BASE}/api/search?q=${encodeURIComponent(query.trim())}`);
      const data = await res.json();
      setResults(data);
    } catch (err) {
      console.error("Failed to perform search:", err);
      setResults([]);
    } finally {
      setIsLoading(false);
    }
  };

  const getInitials = (name) => {
    if (!name) return '?';
    return name.split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase();
  };

  // Helper to highlight matching terms or fallback to plain text parsing
  const renderSnippet = (snippetText, fallbackText) => {
    if (!snippetText) return parseBold(fallbackText);
    
    // FTS5 snippets wrap matches in '**'. We replace '**' with highlight tags.
    const cleanStars = snippetText.replace(/\*+([^*]+?)\*+/g, '**$1**');
    const parts = cleanStars.split('**');
    return parts.map((part, index) => {
      if (index % 2 === 1) {
        return <mark key={index} style={{ background: 'rgba(157, 78, 221, 0.35)', color: '#fff', padding: '0.1rem 0.2rem', borderRadius: '4px', fontWeight: '600' }}>{part}</mark>;
      }
      return part;
    });
  };

  return (
    <div className="panel">
      <h2 className="portal-title">🔍 Global Full-Text Search</h2>
      <p className="portal-subtitle">Search for keywords, phrases, or specific topper names across all indexed Q&A mappings and syllabus points.</p>

      <form onSubmit={handleSearch} style={{ display: 'flex', gap: '0.75rem', marginBottom: '2rem' }}>
        <input 
          type="text" 
          className="text-input" 
          placeholder="Type search terms (e.g. 'Modernity', 'Srujana Gudelli', 'B.S. Guha')..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ flex: 1, fontSize: '1rem', padding: '0.8rem 1.2rem' }}
        />
        <button type="submit" className="btn-primary" style={{ padding: '0 2rem' }} disabled={isLoading}>
          {isLoading ? <Loader size={18} className="animate-spin" /> : 'Search'}
        </button>
      </form>

      {isLoading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '4rem' }}>
          <Loader size={36} className="animate-spin" color="var(--primary)" />
        </div>
      ) : results.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>
            Found <b>{results.length}</b> matches for your query.
          </div>
          {results.map((res, idx) => (
            <div key={idx} className="compare-answer-card" style={{ padding: '1.5rem', background: 'rgba(17, 18, 27, 0.4)' }}>
              <div className="compare-topper-header" style={{ marginBottom: '0.75rem' }}>
                <div className="compare-topper-profile">
                  <div className="topper-avatar" style={{ margin: 0 }}>
                    {getInitials(res.candidate_name)}
                  </div>
                  <div>
                    <div className="compare-topper-name">{res.candidate_name}</div>
                    <div className="compare-topper-rank">
                      {res.candidate_rank ? `Rank #${res.candidate_rank}` : 'Rank not specified'}
                      <span className="subject-badge" style={{ marginLeft: '0.5rem', fontSize: '0.75rem', padding: '0.1rem 0.4rem' }}>{res.subject}</span>
                    </div>
                  </div>
                </div>
                
                <div className="viewer-header-meta">
                  Page {res.page_number}
                </div>
              </div>

              <div style={{ fontSize: '0.78rem', color: 'var(--accent)', fontWeight: 700, textTransform: 'uppercase', marginBottom: '0.75rem', borderBottom: '1px solid rgba(157,78,221,0.1)', paddingBottom: '0.4rem' }}>
                📍 {res.syllabus_section} — {res.syllabus_point}
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <div style={{ fontWeight: 600, color: '#fff', fontSize: '0.95rem', marginBottom: '0.4rem' }}>Question:</div>
                <div className="db-q-text" style={{ fontSize: '0.92rem', padding: '0.5rem 0.75rem', background: 'rgba(0,0,0,0.2)', borderRadius: '6px' }}>
                  {renderSnippet(res.question_snippet, res.question)}
                </div>
              </div>

              <div style={{ marginBottom: '1.25rem' }}>
                <div style={{ fontWeight: 600, color: '#fff', fontSize: '0.95rem', marginBottom: '0.4rem' }}>Answer snippet:</div>
                <div className="db-a-text" style={{ fontSize: '0.92rem', padding: '0.75rem', background: 'rgba(0,0,0,0.25)', borderRadius: '6px', borderLeft: '3px solid var(--primary)' }}>
                  {renderSnippet(res.answer_snippet, res.answer)}
                </div>
              </div>

              <div className="compare-answer-actions" style={{ marginTop: '0.75rem' }}>
                <a 
                  href={`/viewer?docId=${res.document_id}&page=${res.page_number}&topper=${encodeURIComponent(res.candidate_name)}&rank=${encodeURIComponent(res.candidate_rank)}&question=${encodeURIComponent(res.question)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="viewer-btn"
                  style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', width: '100%', justifyContent: 'center', padding: '0.55rem' }}
                >
                  <Eye size={14} /> View Answer
                </a>
              </div>
            </div>
          ))}
        </div>
      ) : hasSearched ? (
        <div className="empty-view">
          <div className="empty-icon">🔍</div>
          <div className="empty-title">No matches found</div>
          <p>Try searching for different keywords or phrases.</p>
        </div>
      ) : (
        <div className="empty-view">
          <div className="empty-icon">🔍</div>
          <div className="empty-title">Start a Search</div>
          <p>Enter search terms above to query the full-text FTS5 database index.</p>
        </div>
      )}
    </div>
  );
}

/* ===========================================================================
   TOPPER ANSWERS COMPARE PAGE (STANDALONE)
   =========================================================================== */
function TopperAnswersCompare() {
  const location = useLocation();
  
  // Parse query params
  const queryParams = new URLSearchParams(location.search);
  const subject = queryParams.get('subject') || '';
  const questionText = queryParams.get('question') || '';

  const [topperAnswers, setTopperAnswers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!subject || !questionText) {
      setError("Missing subject or question parameters.");
      setIsLoading(false);
      return;
    }

    const fetchAnswers = async () => {
      setIsLoading(true);
      try {
        const res = await fetch(`${API_BASE}/api/pyq-dashboard?subject=${encodeURIComponent(subject)}`);
        const data = await res.json();
        
        // Find matching question
        let foundAnswers = [];
        const normQ = questionText.trim().toLowerCase();
        
        if (data && data.sections) {
          for (const sec of data.sections) {
            for (const pt of sec.points) {
              if (pt.questions_by_year) {
                for (const [year, questions] of Object.entries(pt.questions_by_year)) {
                  for (const q of questions) {
                    if (q.question.trim().toLowerCase() === normQ) {
                      foundAnswers = q.topper_answers || [];
                      break;
                    }
                  }
                  if (foundAnswers.length > 0) break;
                }
              }
              if (foundAnswers.length > 0) break;
            }
            if (foundAnswers.length > 0) break;
          }
        }

        setTopperAnswers(foundAnswers);
      } catch (err) {
        console.error("Error fetching compare answers:", err);
        setError("Failed to load topper answers.");
      } finally {
        setIsLoading(false);
      }
    };

    fetchAnswers();
  }, [subject, questionText]);

  const getInitials = (name) => {
    if (!name) return '?';
    return name.split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase();
  };

  return (
    <div className="compare-container">
      {/* Back button or header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', margin: '1rem 0 0.5rem 0' }}>
        <BookOpen size={20} color="var(--primary)" />
        <span style={{ fontSize: '0.9rem', color: 'var(--text-muted)', fontWeight: 600 }}>
          {subject} / Topper Answer Comparison Portal
        </span>
      </div>

      <div className="compare-header-card">
        <div className="compare-title-tag">Question under comparison</div>
        <h2 className="compare-question-text">Q. {questionText}</h2>
      </div>

      {isLoading ? (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '6rem', gap: '1rem' }}>
          <Loader size={36} className="animate-spin" color="var(--primary)" />
          <span style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>Searching all index copies for answers...</span>
        </div>
      ) : error ? (
        <div className="pyq-empty-state" style={{ margin: '2rem 0' }}>
          <div className="pyq-empty-icon">❌</div>
          <div className="pyq-empty-title">An Error Occurred</div>
          <div className="pyq-empty-subtitle">{error}</div>
        </div>
      ) : topperAnswers.length === 0 ? (
        <div className="pyq-empty-state" style={{ margin: '2rem 0' }}>
          <div className="pyq-empty-icon">🔍</div>
          <div className="pyq-empty-title">No Topper Answers Found</div>
          <div className="pyq-empty-subtitle">
            No copies containing answers to this exact question were found in the database.
          </div>
        </div>
      ) : (
        <div className="compare-answers-grid">
          {topperAnswers.map((topper, idx) => (
            <div key={idx} className="compare-answer-card">
              <div className="compare-topper-header" style={{ marginBottom: '0.75rem' }}>
                <div className="compare-topper-profile">
                  <div className="topper-avatar" style={{ margin: 0 }}>
                    {getInitials(topper.candidate_name)}
                  </div>
                  <div>
                    <div className="compare-topper-name">{topper.candidate_name}</div>
                    <div className="compare-topper-rank">
                      {topper.candidate_rank ? `Rank #${topper.candidate_rank}` : 'Rank not specified'}
                      {topper.candidate_year && ` (${topper.candidate_year})`}
                    </div>
                  </div>
                </div>
                
                <div className="viewer-header-meta">
                  Page {topper.page_number}
                </div>
              </div>

              <div className="compare-answer-actions" style={{ marginTop: '0.75rem' }}>
                <a 
                  href={`/viewer?docId=${topper.document_id}&page=${topper.first_page_number || topper.page_number}&topper=${encodeURIComponent(topper.candidate_name)}&rank=${encodeURIComponent(topper.candidate_rank)}&year=${encodeURIComponent(topper.candidate_year || '')}&question=${encodeURIComponent(questionText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="viewer-btn"
                  style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', width: '100%', justifyContent: 'center', padding: '0.55rem' }}
                >
                  <Eye size={14} /> View Answer
                </a>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ===========================================================================
   SPLIT SCREEN COPY VIEWER (STANDALONE)
   =========================================================================== */
function CopyViewer() {
  const location = useLocation();
  const queryParams = new URLSearchParams(location.search);
  const docId = queryParams.get('docId') || '';
  const initialPage = parseInt(queryParams.get('page') || '1', 10);
  const urlTopper = queryParams.get('topper') || '';
  const urlRank = queryParams.get('rank') || '';
  const urlYear = queryParams.get('year') || '';
  const urlQuestion = queryParams.get('question') || '';

  const [docInfo, setDocInfo] = useState(null);
  const [currentPage, setCurrentPage] = useState(initialPage);
  const [qaData, setQaData] = useState([]);
  const [ocrText, setOcrText] = useState('');
  
  const [zoom, setZoom] = useState(1);
  const [isLoadingContent, setIsLoadingContent] = useState(true);
  const [imageError, setImageError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState('gemini'); // 'gemini' | 'raw'

  // Fetch document details on mount
  useEffect(() => {
    if (!docId) return;
    const fetchDocInfo = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/document/${docId}`);
        if (res.ok) {
          const data = await res.json();
          setDocInfo(data);
        }
      } catch (err) {
        console.error("Failed to fetch doc info:", err);
      }
    };
    fetchDocInfo();
  }, [docId]);

  // Fetch QA mappings and raw OCR text on page change
  useEffect(() => {
    if (!docId || !currentPage) return;
    
    const fetchPageContent = async () => {
      setIsLoadingContent(true);
      setImageError(false); // Reset image error when changing pages
      try {
        // 1. Fetch QA mappings
        const qaRes = await fetch(`${API_BASE}/api/document/${docId}/page/${currentPage}/qa`);
        const qaJson = await qaRes.json();
        setQaData(qaJson);

        // 2. Fetch Raw OCR Text
        const ocrRes = await fetch(`${API_BASE}/api/document/${docId}/page/${currentPage}/text`);
        const ocrJson = await ocrRes.json();
        setOcrText(ocrJson.text || 'No raw text content available.');

        // If QA mappings exist, show them by default, otherwise fallback to raw OCR text
        if (qaJson && qaJson.length > 0) {
          setActiveTab('gemini');
        } else {
          setActiveTab('raw');
        }
      } catch (err) {
        console.error("Error fetching page content:", err);
        setQaData([]);
        setOcrText('Failed to load extracted page text.');
        setActiveTab('raw');
      } finally {
        setIsLoadingContent(false);
      }
    };

    fetchPageContent();
  }, [docId, currentPage]);

  const handleZoomIn = () => setZoom(z => Math.min(2.5, z + 0.15));
  const handleZoomOut = () => setZoom(z => Math.max(0.6, z - 0.15));
  const handleResetZoom = () => setZoom(1);

  const handleCopyText = () => {
    const textToCopy = activeTab === 'gemini' 
      ? qaData.map(q => `Question: ${q.question}\nAnswer: ${q.answer}\n`).join('\n')
      : ocrText;
    navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const imageSrc = `${API_BASE}/api/document/${docId}/page/${currentPage}/image`;

  // Determine topper display metadata
  const topperName = docInfo?.candidate_name || urlTopper || 'Unknown Topper';
  const topperRank = docInfo?.candidate_rank || urlRank || '';
  const topperYear = docInfo?.candidate_year || urlYear || '';
  const totalPages = docInfo?.total_pages || 1;

  // Generate options for page selector
  const pageOptions = useMemo(() => {
    const options = [];
    for (let i = 1; i <= totalPages; i++) {
      options.push(i);
    }
    return options;
  }, [totalPages]);

  return (
    <div className="viewer-container">
      {/* Header bar */}
      <header className="viewer-header">
        <div className="viewer-header-info">
          <BookOpen size={20} color="var(--primary)" />
          <div className="viewer-header-topper">
            <span className="viewer-header-title">{topperName}</span>
            {topperRank && <span className="viewer-header-meta">Rank #{topperRank}</span>}
            {topperYear && <span className="viewer-header-meta">({topperYear})</span>}
            <span className="viewer-header-meta">Page {currentPage} of {totalPages}</span>
          </div>
        </div>

        {/* Global Page Navigator in Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <button 
            className="viewer-btn" 
            onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
            disabled={currentPage <= 1}
          >
            ← Previous Page
          </button>
          
          <select 
            className="select-input" 
            value={currentPage} 
            onChange={(e) => setCurrentPage(parseInt(e.target.value, 10))}
            style={{ padding: '0.4rem 0.6rem', background: 'rgba(0,0,0,0.5)', fontSize: '0.85rem' }}
          >
            {pageOptions.map(pNum => (
              <option key={pNum} value={pNum}>Page {pNum}</option>
            ))}
          </select>

          <button 
            className="viewer-btn" 
            onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
            disabled={currentPage >= totalPages}
          >
            Next Page →
          </button>
        </div>

        {urlQuestion && (
          <div style={{ 
            fontSize: '0.85rem', 
            color: 'var(--text-muted)', 
            maxWidth: '35%', 
            overflow: 'hidden', 
            textOverflow: 'ellipsis', 
            whiteSpace: 'nowrap',
            borderLeft: '1px solid var(--border)',
            paddingLeft: '1rem'
          }} title={urlQuestion}>
            <b>Target Q:</b> {urlQuestion}
          </div>
        )}

        <div>
          <button className="viewer-btn" onClick={() => window.close()}>
            Close Window
          </button>
        </div>
      </header>

      {/* Split screen content */}
      <div className="viewer-split-layout">
        {/* Left pane: PDF page image */}
        <div className="viewer-pane left">
          <div className="viewer-pane-header">
            <span className="viewer-pane-title">🖼️ Original Handwritten Copy</span>
            <div className="viewer-controls-group">
              <button className="viewer-btn" onClick={handleZoomOut} title="Zoom Out">-</button>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', minWidth: '40px', textAlign: 'center' }}>
                {Math.round(zoom * 100)}%
              </span>
              <button className="viewer-btn" onClick={handleZoomIn} title="Zoom In">+</button>
              <button className="viewer-btn" onClick={handleResetZoom}>Reset</button>
            </div>
          </div>

          <div className="viewer-content-area">
            {imageError ? (
              <div className="viewer-loading-state">
                <div style={{ fontSize: '2rem' }}>⚠️</div>
                <div style={{ textAlign: 'center', maxWidth: '300px' }}>
                  Failed to render page image.<br/>
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    (Check if PDF exists at {docInfo?.full_path})
                  </span>
                </div>
              </div>
            ) : (
              <div className="viewer-image-wrapper" style={{ transform: `scale(${zoom})` }}>
                <img 
                  src={imageSrc} 
                  alt={`Topper answer sheet page ${currentPage}`} 
                  className="viewer-pdf-img"
                  onError={() => setImageError(true)}
                />
              </div>
            )}
          </div>
        </div>

        {/* Right pane: Gemini Processed QA or Raw OCR text */}
        <div className="viewer-pane right">
          <div className="viewer-pane-header" style={{ padding: '0 0.5rem 0 1.25rem' }}>
            {/* Tab switchers */}
            <div style={{ display: 'flex', gap: '0.25rem' }}>
              <button 
                className={`viewer-btn ${activeTab === 'gemini' ? 'active' : ''}`}
                onClick={() => setActiveTab('gemini')}
                style={{
                  borderBottomLeftRadius: 0,
                  borderBottomRightRadius: 0,
                  background: activeTab === 'gemini' ? 'var(--panel-bg)' : 'transparent',
                  borderColor: activeTab === 'gemini' ? 'var(--glass-border)' : 'transparent',
                  fontWeight: 600
                }}
              >
                🤖 Gemini Cleaned Answer {qaData.length > 0 && `(${qaData.length})`}
              </button>
              <button 
                className={`viewer-btn ${activeTab === 'raw' ? 'active' : ''}`}
                onClick={() => setActiveTab('raw')}
                style={{
                  borderBottomLeftRadius: 0,
                  borderBottomRightRadius: 0,
                  background: activeTab === 'raw' ? 'var(--panel-bg)' : 'transparent',
                  borderColor: activeTab === 'raw' ? 'var(--glass-border)' : 'transparent',
                  fontWeight: 600
                }}
              >
                📄 Raw OCR Text
              </button>
            </div>

            <div className="viewer-controls-group" style={{ marginRight: '0.75rem' }}>
              <button className="viewer-btn" onClick={handleCopyText}>
                {copied ? 'Copied!' : 'Copy Page Text'}
              </button>
            </div>
          </div>

          <div className="viewer-content-area" style={{ background: '#07080c', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start' }}>
            {isLoadingContent ? (
              <div className="viewer-loading-state" style={{ height: '100%' }}>
                <Loader size={24} className="animate-spin" color="var(--primary)" />
                <span>Loading page contents...</span>
              </div>
            ) : activeTab === 'gemini' ? (
              qaData.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', width: '100%' }}>
                  {qaData.map((qa, index) => (
                    <div key={index} className="panel" style={{ background: 'rgba(17, 18, 27, 0.4)', borderColor: 'rgba(157, 78, 221, 0.25)', padding: '1.25rem' }}>
                      <div style={{ fontSize: '0.78rem', color: 'var(--accent)', fontWeight: 700, textTransform: 'uppercase', marginBottom: '0.5rem' }}>
                        📍 {qa.syllabus_section}
                        {qa.syllabus_point && ` — ${qa.syllabus_point.substring(0, 100)}${qa.syllabus_point.length > 100 ? '...' : ''}`}
                      </div>
                      
                      <h4 style={{ color: '#fff', fontSize: '1rem', fontWeight: 600, margin: '0 0 0.75rem 0', lineHeight: '1.5' }}>
                        Q. {qa.question}
                      </h4>

                      <div style={{ 
                        background: 'rgba(0,0,0,0.25)', 
                        padding: '1.25rem', 
                        borderRadius: '8px', 
                        borderLeft: '3px solid var(--primary)',
                        color: 'var(--text)', 
                        fontSize: '0.94rem', 
                        marginBottom: '1rem'
                      }}>
                        <FormatAnswer text={qa.answer} />
                      </div>

                      {/* Fodder details */}
                      {(qa.data_definitions || qa.case_studies || qa.mnemonics) && (
                        <div className="topper-fodder-grid" style={{ background: 'rgba(255,255,255,0.02)', padding: '0.75rem', borderRadius: '8px' }}>
                          {qa.data_definitions && (
                            <div className="fodder-mini-card" style={{ margin: 0 }}>
                              <div className="fodder-mini-label" style={{ fontSize: '0.75rem' }}>📊 Key Data & Definitions</div>
                              <div className="fodder-mini-content" style={{ fontSize: '0.8rem' }}>{qa.data_definitions}</div>
                            </div>
                          )}
                          {qa.case_studies && (
                            <div className="fodder-mini-card" style={{ margin: 0 }}>
                              <div className="fodder-mini-label" style={{ fontSize: '0.75rem' }}>💡 Case Studies & Value Adds</div>
                              <div className="fodder-mini-content" style={{ fontSize: '0.8rem' }}>{qa.case_studies}</div>
                            </div>
                          )}
                          {qa.mnemonics && (
                            <div className="fodder-mini-card" style={{ margin: 0 }}>
                              <div className="fodder-mini-label" style={{ fontSize: '0.75rem' }}>🧠 Memory Mnemonics</div>
                              <div className="fodder-mini-content" style={{ fontSize: '0.8rem', fontStyle: 'italic' }}>{qa.mnemonics}</div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="viewer-loading-state" style={{ height: '100%', padding: '2rem 0' }}>
                  <div style={{ fontSize: '2rem' }}>🔍</div>
                  <div style={{ fontWeight: 600 }}>No Syllabus-Mapped Question on Page {currentPage}</div>
                  <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', textAlign: 'center', maxWidth: '280px', marginTop: '0.5rem' }}>
                    Gemini did not identify any mains syllabus questions mapped to this page. Showing raw transcript instead.
                  </p>
                  <button 
                    className="viewer-btn" 
                    onClick={() => setActiveTab('raw')}
                    style={{ marginTop: '0.75rem', background: 'var(--primary)' }}
                  >
                    View Raw OCR Text
                  </button>
                </div>
              )
            ) : (
              <div className="viewer-formatted-raw" style={{ height: '100%' }}>
                <FormatAnswer text={ocrText} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
