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
  GraduationCap,
  Folder,
  Layers,
  Key,
  RefreshCw,
  CheckCircle,
  AlertCircle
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

  // Tab state
  const [activePortalTab, setActivePortalTab] = useState('single'); // 'single' | 'batch'

  // Batch state
  const [batchRootPath, setBatchRootPath] = useState('');
  const [batchCopies, setBatchCopies] = useState([]);
  const [isScanningBatch, setIsScanningBatch] = useState(false);
  const [isProcessingBatch, setIsProcessingBatch] = useState(false);
  const [batchLogs, setBatchLogs] = useState([]);
  const [batchProgress, setBatchProgress] = useState({ total: 0, processed: 0, skipped: 0, failed: 0 });

  // Key status state
  const [keyStatuses, setKeyStatuses] = useState({ keys: [], total_keys: 0, available_keys: 0 });

  // Gemini model selection state
  const [selectedModel, setSelectedModel] = useState('gemini-2.5-flash');
  const [availableModels, setAvailableModels] = useState([]);

  const batchConsoleEndRef = useRef(null);
  const eventSourceRef = useRef(null);

  // Auto scroll batch logs
  useEffect(() => {
    if (batchConsoleEndRef.current) {
      batchConsoleEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [batchLogs]);

  useEffect(() => {
    if (consoleEndRef.current) {
      consoleEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs]);

  // Fetch key status
  const fetchKeyStatus = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/key-status`);
      if (res.ok) {
        const data = await res.json();
        setKeyStatuses(data);
      }
    } catch (err) {
      console.error("Failed to fetch key status:", err);
    }
  };

  const handleEnableKey = async (index) => {
    try {
      const res = await fetch(`${API_BASE}/api/key-status/enable`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ index })
      });
      if (res.ok) {
        fetchKeyStatus();
      } else {
        const error = await res.json();
        alert("Failed to enable key: " + (error.detail || "Unknown error"));
      }
    } catch (err) {
      console.error("Failed to enable key:", err);
    }
  };

  const handleToggleDisableKey = async (index) => {
    try {
      const res = await fetch(`${API_BASE}/api/key-status/toggle-disable`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ index })
      });
      if (res.ok) {
        fetchKeyStatus();
      } else {
        const error = await res.json();
        alert("Failed to toggle key status: " + (error.detail || "Unknown error"));
      }
    } catch (err) {
      console.error("Failed to toggle key status:", err);
    }
  };

  useEffect(() => {
    fetchKeyStatus();
    const interval = setInterval(fetchKeyStatus, 15000);
    return () => clearInterval(interval);
  }, []);

  // Fetch available Gemini models on mount
  useEffect(() => {
    const fetchModels = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/gemini-models`);
        if (res.ok) {
          const data = await res.json();
          setAvailableModels(data);
          // Default selection if available
          if (data && data.length > 0) {
            const hasDefault = data.some(m => m.name === 'gemini-2.5-flash');
            if (!hasDefault) {
              setSelectedModel(data[0].name);
            }
          }
        }
      } catch (err) {
        console.error("Failed to fetch available Gemini models:", err);
      }
    };
    fetchModels();
  }, []);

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

    const url = `${API_BASE}/api/process-stream?file_path=${encodeURIComponent(filePath)}&subject=${encodeURIComponent(subject)}&candidate_name=${encodeURIComponent(candidateName)}&candidate_rank=${encodeURIComponent(candidateRank)}&candidate_year=${encodeURIComponent(candidateYear)}&model_name=${encodeURIComponent(selectedModel)}`;
    const eventSource = new EventSource(url);

    eventSource.onmessage = (event) => {
      const data = event.data;
      
      if (data === "[DONE]") {
        eventSource.close();
        setIsProcessing(false);
        setFileProgress(1.0);
        setPageProgress(1.0);
        onProcessComplete();
        fetchKeyStatus();
        return;
      }

      setLogs(prev => [...prev, data]);

      if (data.includes("Initiating PDF OCR") || data.includes("combined OCR")) {
        setFileProgress(0.35);
      } else if (data.includes("OCR page")) {
        const match = data.match(/page\s+(\d+)\/(\d+)/i);
        if (match) {
          const current = parseInt(match[1]);
          const total = parseInt(match[2]);
          setPageProgress(current / total);
          setPageProgressText(`OCR page ${current} of ${total}`);
        }
      } else if (data.includes("Generating question syllabus mappings") || data.includes("syllabus mapping")) {
        setFileProgress(0.7);
        setPageProgress(0.5);
        setPageProgressText("Gemini Syllabus Mapping...");
      } else if (data.includes("Serializing syllabus-mapped JSON")) {
        setFileProgress(0.85);
        setPageProgress(0.9);
      } else if (data.includes("complete") || data.includes("indexed")) {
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

  const handleBatchScan = async () => {
    if (!batchRootPath) {
      alert("Please specify the Root Folder Path!");
      return;
    }
    setIsScanningBatch(true);
    setBatchCopies([]);
    try {
      const res = await fetch(`${API_BASE}/api/batch-scan?root_path=${encodeURIComponent(batchRootPath)}`);
      if (res.ok) {
        const data = await res.json();
        const mapped = data.map(c => ({
          ...c,
          status: c.is_indexed ? 'Indexed' : 'Pending'
        }));
        setBatchCopies(mapped);
      } else {
        const error = await res.json();
        alert("Scan failed: " + (error.detail || "Unknown error"));
      }
    } catch (err) {
      console.error("Scan error:", err);
      alert("Error scanning folder: " + err.message);
    } finally {
      setIsScanningBatch(false);
    }
  };

  const handleStartBatchProcessing = () => {
    if (batchCopies.length === 0) {
      alert("Please scan a folder first to discover copies!");
      return;
    }
    setIsProcessingBatch(true);
    setBatchLogs([]);
    setBatchProgress({
      total: batchCopies.length,
      processed: 0,
      skipped: batchCopies.filter(c => c.is_indexed).length,
      failed: 0
    });

    const url = `${API_BASE}/api/batch-process-stream?root_path=${encodeURIComponent(batchRootPath)}&model_name=${encodeURIComponent(selectedModel)}`;
    const eventSource = new EventSource(url);
    eventSourceRef.current = eventSource;

    eventSource.onmessage = (event) => {
      const data = event.data;

      if (data === "[DONE]") {
        eventSource.close();
        eventSourceRef.current = null;
        setIsProcessingBatch(false);
        onProcessComplete();
        fetchKeyStatus();
        handleBatchScan(); // Re-scan to update indexing statuses in UI
        return;
      }

      setBatchLogs(prev => [...prev, data]);

      if (data.includes("Processing: ")) {
        const prefix = "Processing: ";
        const idx = data.indexOf(prefix);
        if (idx !== -1) {
          const filename = data.substring(idx + prefix.length).trim();
          setBatchCopies(prev => prev.map(c => 
            c.filename === filename ? { ...c, status: 'Processing' } : c
          ));
        }
      } else if (data.includes("Successfully processed and indexed:")) {
        const prefix = "Successfully processed and indexed: ";
        const idx = data.indexOf(prefix);
        if (idx !== -1) {
          const filename = data.substring(idx + prefix.length).trim();
          setBatchCopies(prev => prev.map(c => 
            c.filename === filename ? { ...c, is_indexed: true, status: 'Indexed' } : c
          ));
        }
        setBatchProgress(prev => ({ ...prev, processed: prev.processed + 1 }));
      } else if (data.includes("Failed to index:") || data.includes("Error processing") || data.includes("Unexpected error")) {
        const prefix = "Failed to index: ";
        const idx = data.indexOf(prefix);
        if (idx !== -1) {
          const filename = data.substring(idx + prefix.length).trim();
          setBatchCopies(prev => prev.map(c => 
            c.filename === filename ? { ...c, status: 'Failed' } : c
          ));
        }
        setBatchProgress(prev => ({ ...prev, failed: prev.failed + 1 }));
      } else if (data.includes("All API keys are on cooldown") || data.includes("All API keys exhausted")) {
        fetchKeyStatus();
      }
    };

    eventSource.onerror = (err) => {
      setBatchLogs(prev => [...prev, "❌ SSE Connection error. Batch pipeline terminated."]);
      eventSource.close();
      eventSourceRef.current = null;
      setIsProcessingBatch(false);
      fetchKeyStatus();
    };
  };

  const handleStopBatchProcessing = async () => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    setIsProcessingBatch(false);
    
    setBatchLogs(prev => [...prev, "🛑 Stop processing requested by user. Aborting..."]);
    
    try {
      await fetch(`${API_BASE}/api/batch-process/cancel`, { method: 'POST' });
    } catch (err) {
      console.error("Failed to send cancel signal to backend:", err);
    }
    
    // Refresh states after cancellation
    fetchKeyStatus();
    handleBatchScan();
  };

  const subjectOptions = [
    "GS 1", "GS 2", "GS 3", "GS 4", "Essay", "Anthropology Paper 1", "Anthropology Paper 2"
  ];

  return (
    <div className="panel">
      <h2 className="portal-title">⚙️ Indexing & Syllabus Mapping Portal</h2>
      <p className="portal-subtitle">Process handwriting copies, transcribing pages and mapping answers to specific UPSC syllabus points.</p>
      
      {/* API Key Status Panel */}
      <div style={{ 
        background: 'rgba(0, 0, 0, 0.35)', 
        border: '1px solid var(--glass-border)', 
        borderRadius: '12px', 
        padding: '1rem', 
        marginBottom: '2rem'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, fontSize: '0.9rem' }}>
            <Key size={16} color="var(--primary)" />
            <span>Gemini API Key Rotation Status ({keyStatuses.available_keys}/{keyStatuses.total_keys} Available)</span>
          </div>
          <button 
            className="viewer-btn" 
            onClick={fetchKeyStatus}
            style={{ padding: '0.25rem 0.5rem', display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.75rem' }}
          >
            <RefreshCw size={12} /> Refresh
          </button>
        </div>

        {keyStatuses.keys && keyStatuses.keys.length > 0 ? (
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            {keyStatuses.keys.map((keyInfo, index) => (
              <div 
                key={index} 
                style={{ 
                  background: keyInfo.disabled 
                    ? 'rgba(255, 255, 255, 0.03)' 
                    : keyInfo.status === 'active' 
                      ? 'rgba(16, 185, 129, 0.08)' 
                      : 'rgba(239, 68, 68, 0.08)',
                  border: `1px solid ${
                    keyInfo.disabled 
                      ? 'rgba(255, 255, 255, 0.1)' 
                      : keyInfo.status === 'active' 
                        ? 'rgba(16, 185, 129, 0.2)' 
                        : 'rgba(239, 68, 68, 0.2)'
                  }`,
                  padding: '0.5rem 0.75rem', 
                  borderRadius: '8px',
                  display: 'flex', 
                  alignItems: 'center', 
                  gap: '0.75rem',
                  fontSize: '0.82rem',
                  opacity: keyInfo.disabled ? 0.6 : 1,
                  transition: 'all 0.2s ease'
                }}
              >
                <span style={{ 
                  width: '6px', 
                  height: '6px', 
                  borderRadius: '50%', 
                  background: keyInfo.disabled 
                    ? '#888' 
                    : keyInfo.status === 'active' 
                      ? 'var(--success)' 
                      : 'var(--danger)' 
                }} />
                
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <span style={{ fontWeight: 600, color: '#fff' }}>Key #{keyInfo.index + 1}</span>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>({keyInfo.key_preview})</span>
                  </div>
                  <div style={{ fontSize: '0.72rem', fontWeight: 500 }}>
                    {keyInfo.disabled ? (
                      <span style={{ color: 'var(--text-muted)' }}>Disabled</span>
                    ) : keyInfo.status === 'active' ? (
                      <span style={{ color: 'var(--success)' }}>Active</span>
                    ) : (
                      <span style={{ color: 'var(--danger)' }}>Cooldown ({keyInfo.cooldown_remaining})</span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginLeft: '0.5rem' }}>
                  {/* Cooldown Clear Button */}
                  {!keyInfo.disabled && keyInfo.status === 'exhausted' && (
                    <button 
                      onClick={() => handleEnableKey(keyInfo.index)}
                      className="viewer-btn"
                      title="Clear Cooldown"
                      style={{ 
                        padding: '0.2rem 0.4rem', 
                        fontSize: '0.7rem', 
                        background: 'rgba(16, 185, 129, 0.15)', 
                        border: '1px solid rgba(16, 185, 129, 0.3)', 
                        color: 'var(--success)',
                        borderRadius: '4px',
                        cursor: 'pointer',
                        fontWeight: '600'
                      }}
                    >
                      Clear Cooldown
                    </button>
                  )}
                  
                  {/* Enable/Disable Toggle Button */}
                  <button 
                    onClick={() => handleToggleDisableKey(keyInfo.index)}
                    className="viewer-btn"
                    style={{ 
                      padding: '0.2rem 0.4rem', 
                      fontSize: '0.7rem', 
                      background: keyInfo.disabled ? 'rgba(59, 130, 246, 0.15)' : 'rgba(239, 68, 68, 0.15)', 
                      border: `1px solid ${keyInfo.disabled ? 'rgba(59, 130, 246, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`, 
                      color: keyInfo.disabled ? 'var(--primary)' : 'var(--danger)',
                      borderRadius: '4px',
                      cursor: 'pointer',
                      fontWeight: '600'
                    }}
                  >
                    {keyInfo.disabled ? 'Enable' : 'Disable'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem', fontStyle: 'italic' }}>
            No API Keys loaded in config. Check your backend `.env` file.
          </div>
        )}
      </div>

      {/* Model Selection Panel */}
      <div style={{ 
        background: 'rgba(255, 255, 255, 0.02)', 
        border: '1px solid var(--glass-border)', 
        borderRadius: '12px', 
        padding: '1.25rem', 
        marginBottom: '2rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '2rem'
      }}>
        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, fontSize: '0.95rem', color: '#fff', marginBottom: '0.25rem' }}>
            <Sparkles size={16} color="var(--primary)" />
            <span>Select Active Gemini Model</span>
          </div>
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Choose which Gemini model to use for transcription, syllabus mapping, and question generation. The list is fetched dynamically from your API keys.
          </p>
        </div>
        <div style={{ minWidth: '280px' }}>
          <select 
            className="select-input"
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            disabled={isProcessing || isProcessingBatch}
            style={{ width: '100%', height: '42px', borderRadius: '8px', padding: '0 0.75rem', cursor: 'pointer' }}
          >
            {availableModels.length > 0 ? (
              availableModels.map(model => (
                <option key={model.name} value={model.name}>
                  {model.display_name} ({model.name})
                </option>
              ))
            ) : (
              <>
                <option value="gemini-2.5-flash">Gemini 2.5 Flash</option>
                <option value="gemini-2.5-pro">Gemini 2.5 Pro</option>
                <option value="gemini-2.0-flash">Gemini 2.0 Flash</option>
                <option value="gemini-3.5-flash">Gemini 3.5 Flash (Preview)</option>
                <option value="gemini-1.5-flash">Gemini 1.5 Flash</option>
                <option value="gemini-1.5-pro">Gemini 1.5 Pro</option>
              </>
            )}
          </select>
        </div>
      </div>

      {/* Tabs Row */}
      <div style={{ display: 'flex', borderBottom: '1px solid var(--glass-border)', gap: '1.5rem', marginBottom: '2rem' }}>
        <button 
          className={`viewer-tab-btn ${activePortalTab === 'single' ? 'active' : ''}`}
          onClick={() => setActivePortalTab('single')}
          style={{ fontSize: '1rem', paddingBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
        >
          <FileText size={18} />
          Single PDF Processor
        </button>
        <button 
          className={`viewer-tab-btn ${activePortalTab === 'batch' ? 'active' : ''}`}
          onClick={() => setActivePortalTab('batch')}
          style={{ fontSize: '1rem', paddingBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
        >
          <Folder size={18} />
          Batch Folder Processor
        </button>
      </div>

      {activePortalTab === 'single' ? (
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
                placeholder="e.g. 10 (or Rank 10)"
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
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
          {/* Batch Scan Input */}
          <div style={{ 
            background: 'rgba(255,255,255,0.01)', 
            border: '1px solid var(--glass-border)', 
            borderRadius: '12px', 
            padding: '1.25rem',
            display: 'flex',
            gap: '1rem',
            alignItems: 'flex-end'
          }}>
            <div className="input-group" style={{ flex: 1, marginBottom: 0 }}>
              <label className="input-label">Main Topper Copies Root Folder Path</label>
              <input 
                type="text" 
                className="text-input" 
                placeholder="e.g. d:/UPSC 2026/Toppers Copies/Topper Copies"
                value={batchRootPath}
                onChange={(e) => setBatchRootPath(e.target.value)}
                disabled={isProcessingBatch}
              />
            </div>
            <button 
              className="btn-primary" 
              onClick={handleBatchScan}
              disabled={isScanningBatch || isProcessingBatch}
              style={{ marginTop: 0, height: '46px', padding: '0 1.5rem', borderRadius: '10px' }}
            >
              {isScanningBatch ? (
                <>
                  <Loader size={18} className="animate-spin" />
                  Scanning...
                </>
              ) : (
                <>
                  <Search size={18} />
                  Scan Folder
                </>
              )}
            </button>
          </div>

          {/* Batch Discovered Copies Summary Cards */}
          {batchCopies.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '1rem' }}>
              <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--glass-border)', padding: '1rem', borderRadius: '10px', textAlign: 'center' }}>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>Total Copies Discovered</div>
                <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#fff', marginTop: '0.25rem' }}>{batchCopies.length}</div>
              </div>
              <div style={{ background: 'rgba(16, 185, 129, 0.04)', border: '1px solid rgba(16, 185, 129, 0.2)', padding: '1rem', borderRadius: '10px', textAlign: 'center' }}>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>Already Indexed</div>
                <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--success)', marginTop: '0.25rem' }}>
                  {batchCopies.filter(c => c.is_indexed).length}
                </div>
              </div>
              <div style={{ background: 'rgba(245, 158, 11, 0.04)', border: '1px solid rgba(245, 158, 11, 0.2)', padding: '1rem', borderRadius: '10px', textAlign: 'center' }}>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>New Copies to Process</div>
                <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--warning)', marginTop: '0.25rem' }}>
                  {batchCopies.filter(c => !c.is_indexed).length}
                </div>
              </div>
            </div>
          )}

          {/* Batch Progress and Controls */}
          {batchCopies.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '2rem' }}>
              
              {/* Discovered Copies list */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="input-label">📋 Discovered Topper Answer Copies</label>
                  {batchCopies.filter(c => !c.is_indexed).length > 0 && (
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      {isProcessingBatch ? (
                        <>
                          <button 
                            className="btn-primary" 
                            disabled={true}
                            style={{ marginTop: 0, padding: '0.5rem 1.25rem', fontSize: '0.9rem' }}
                          >
                            <Loader size={16} className="animate-spin" />
                            Processing Batch...
                          </button>
                          <button 
                            className="btn-primary" 
                            onClick={handleStopBatchProcessing}
                            style={{ 
                              marginTop: 0, 
                              padding: '0.5rem 1.25rem', 
                              fontSize: '0.9rem',
                              background: 'rgba(239, 68, 68, 0.2)', 
                              border: '1px solid rgba(239, 68, 68, 0.4)', 
                              color: '#ef4444',
                              cursor: 'pointer'
                            }}
                            onMouseOver={(e) => {
                              e.currentTarget.style.background = '#ef4444';
                              e.currentTarget.style.color = '#fff';
                            }}
                            onMouseOut={(e) => {
                              e.currentTarget.style.background = 'rgba(239, 68, 68, 0.2)';
                              e.currentTarget.style.color = '#ef4444';
                            }}
                          >
                            🛑 Stop Indexing
                          </button>
                        </>
                      ) : (
                        <button 
                          className="btn-primary" 
                          onClick={handleStartBatchProcessing}
                          style={{ marginTop: 0, padding: '0.5rem 1.25rem', fontSize: '0.9rem' }}
                        >
                          <Play size={16} />
                          ⚡ Start Batch Indexing
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div style={{ 
                  maxHeight: '400px', 
                  overflowY: 'auto', 
                  border: '1px solid var(--glass-border)', 
                  borderRadius: '12px',
                  background: 'rgba(0, 0, 0, 0.2)' 
                }}>
                  <table className="db-table" style={{ fontSize: '0.85rem' }}>
                    <thead>
                      <tr>
                        <th>Candidate Name & Rank</th>
                        <th>Subject</th>
                        <th>Year</th>
                        <th style={{ textAlign: 'right' }}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {batchCopies.map((copy, index) => (
                        <tr key={index}>
                          <td>
                            <b>{copy.candidate_name || 'N/A'}</b> {copy.candidate_rank && `(Rank ${copy.candidate_rank})`}
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                              {copy.filename}
                            </div>
                          </td>
                          <td><span className="subject-badge" style={{ fontSize: '0.68rem', padding: '0.15rem 0.45rem' }}>{copy.subject}</span></td>
                          <td>{copy.year}</td>
                          <td style={{ textAlign: 'right' }}>
                            {copy.status === 'Indexed' || copy.is_indexed ? (
                              <span style={{ 
                                color: 'var(--success)', 
                                background: 'rgba(16, 185, 129, 0.08)', 
                                padding: '0.2rem 0.5rem', 
                                borderRadius: '6px',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem'
                              }}>
                                <CheckCircle size={12} /> Indexed
                              </span>
                            ) : copy.status === 'Processing' ? (
                              <span style={{ 
                                color: 'var(--accent)', 
                                background: 'rgba(76, 201, 240, 0.08)', 
                                padding: '0.2rem 0.5rem', 
                                borderRadius: '6px',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem'
                              }}>
                                <Loader size={12} className="animate-spin" /> Processing
                              </span>
                            ) : copy.status === 'Failed' ? (
                              <span style={{ 
                                color: 'var(--danger)', 
                                background: 'rgba(239, 68, 68, 0.08)', 
                                padding: '0.2rem 0.5rem', 
                                borderRadius: '6px',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem'
                              }}>
                                <AlertCircle size={12} /> Failed
                              </span>
                            ) : (
                              <span style={{ 
                                color: 'var(--text-muted)', 
                                background: 'rgba(255, 255, 255, 0.04)', 
                                padding: '0.2rem 0.5rem', 
                                borderRadius: '6px',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem'
                              }}>
                                <AlertCircle size={12} /> Pending
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Progress and batch console logs */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {isProcessingBatch && (
                  <div className="progress-section" style={{ marginBottom: 0 }}>
                    <div className="progress-header">
                      <span>📁 Batch Indexing Progress ({batchProgress.processed + batchProgress.failed} / {batchProgress.total - batchProgress.skipped} files)</span>
                      <span>
                        {Math.round(((batchProgress.processed + batchProgress.failed) / (batchProgress.total - batchProgress.skipped)) * 100) || 0}%
                      </span>
                    </div>
                    <div className="progress-bar-container" style={{ marginBottom: '0.5rem' }}>
                      <div 
                        className="progress-bar" 
                        style={{ width: `${((batchProgress.processed + batchProgress.failed) / (batchProgress.total - batchProgress.skipped)) * 100 || 0}%` }}
                      ></div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      <span>Processed: {batchProgress.processed}</span>
                      <span>Failed: {batchProgress.failed}</span>
                      <span>Skipped: {batchProgress.skipped}</span>
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <label className="input-label">🔌 Batch Execution Logs</label>
                  <div className="console-box" style={{ height: '340px' }}>
                    {batchLogs.length === 0 ? (
                      <div style={{ color: 'var(--text-muted)', fontStyle: 'italic', textAlign: 'center', marginTop: '6rem' }}>
                        Logs console idle. Start batch indexing to view output...
                      </div>
                    ) : (
                      batchLogs.map((log, idx) => (
                        <div key={idx} className="console-line">{log}</div>
                      ))
                    )}
                    <div ref={batchConsoleEndRef} />
                  </div>
                </div>
              </div>

            </div>
          )}

          {batchCopies.length === 0 && !isScanningBatch && (
            <div className="empty-view" style={{ padding: '6rem 2rem' }}>
              <div className="empty-icon">📂</div>
              <div className="empty-title">Scan folder to load topper copies</div>
              <p style={{ maxWidth: '400px', margin: '0.5rem auto 0', lineHeight: 1.5 }}>
                Enter the path to your topper copies folder above. The app will auto-discover PDFs nested inside <b>Subject/Year/file.pdf</b>.
              </p>
            </div>
          )}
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

  // Filters state
  const [filterName, setFilterName] = useState('');
  const [filterYear, setFilterYear] = useState('All');
  const [filterSubject, setFilterSubject] = useState('All');

  // Multi-select state
  const [selectedDocIds, setSelectedDocIds] = useState([]);

  // Sorting state
  const [sortField, setSortField] = useState('indexed_at');
  const [sortOrder, setSortOrder] = useState('desc');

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

  // Helper to format/fall back date and time to show both date and time
  const getDisplayDate = (doc) => {
    if (!doc) return '';
    const extDate = doc.extracted_date || '';
    // If extracted_date already contains both date and time (e.g. from new scans)
    if (extDate.includes(' ') && extDate.length > 10) {
      return extDate;
    }
    // Otherwise, convert SQLite's UTC indexed_at to local time
    if (doc.indexed_at) {
      const utcStr = doc.indexed_at;
      const match = utcStr.match(/^(\d{4})-(\d{2})-(\d{2})\s(\d{2}):(\d{2}):(\d{2})$/);
      if (match) {
        const [_, year, month, day, hour, minute, second] = match;
        const date = new Date(Date.UTC(parseInt(year), parseInt(month) - 1, parseInt(day), parseInt(hour), parseInt(minute), parseInt(second)));
        if (!isNaN(date.getTime())) {
          const pad = (num) => String(num).padStart(2, '0');
          return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
        }
      }
      return doc.indexed_at;
    }
    return extDate;
  };

  // Sort filtered documents
  const sortedDocuments = useMemo(() => {
    const sorted = [...filteredDocuments];
    sorted.sort((a, b) => {
      let valA, valB;
      if (sortField === 'candidate_name') {
        valA = a.candidate_name || '';
        valB = b.candidate_name || '';
      } else if (sortField === 'subject') {
        valA = a.subject || '';
        valB = b.subject || '';
      } else if (sortField === 'file_name') {
        valA = a.file_name || '';
        valB = b.file_name || '';
      } else if (sortField === 'total_pages') {
        valA = a.total_pages || 0;
        valB = b.total_pages || 0;
      } else if (sortField === 'pdf_total_pages') {
        valA = a.pdf_total_pages || a.total_pages || 0;
        valB = b.pdf_total_pages || b.total_pages || 0;
      } else if (sortField === 'extracted_date') {
        valA = getDisplayDate(a);
        valB = getDisplayDate(b);
      } else {
        valA = a.indexed_at || '';
        valB = b.indexed_at || '';
      }

      if (typeof valA === 'string') {
        return sortOrder === 'asc' 
          ? valA.localeCompare(valB) 
          : valB.localeCompare(valA);
      } else {
        return sortOrder === 'asc' 
          ? valA - valB 
          : valB - valA;
      }
    });
    return sorted;
  }, [filteredDocuments, sortField, sortOrder]);

  const fetchDocuments = async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/documents`);
      const data = await res.json();
      setDocuments(data);
      setSelectedDocIds([]); // Clear selection when records reload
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

  const handleBatchDelete = async () => {
    if (selectedDocIds.length === 0) {
      alert("No documents selected!");
      return;
    }
    
    if (!confirm(`Are you sure you want to delete the selected ${selectedDocIds.length} copies?`)) {
      return;
    }
    
    try {
      const res = await fetch(`${API_BASE}/api/documents/batch-delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ doc_ids: selectedDocIds })
      });
      const data = await res.json();
      if (res.ok && data.status === 'success') {
        alert(data.message);
        fetchDocuments();
      } else {
        alert("Batch deletion failed: " + (data.detail || "Unknown error"));
      }
    } catch (err) {
      console.error("Batch delete call failed:", err);
      alert("Error deleting documents: " + err.message);
    }
  };

  const handleSelectAll = (e) => {
    if (e.target.checked) {
      const allFilteredIds = filteredDocuments.map(doc => doc.id);
      setSelectedDocIds(allFilteredIds);
    } else {
      setSelectedDocIds([]);
    }
  };

  const handleSelectDoc = (id) => {
    setSelectedDocIds(prev => 
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleSort = (field) => {
    if (sortField === field) {
      sortOrder === 'asc' ? setSortOrder('desc') : setSortOrder('asc');
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  const toggleExpand = (id) => {
    if (expandedDoc === id) {
      setExpandedDoc(null);
    } else {
      setExpandedDoc(id);
    }
  };

  const isAllSelected = filteredDocuments.length > 0 && selectedDocIds.length === filteredDocuments.length;

  return (
    <div className="panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h2 className="portal-title">📊 Database Index Manager</h2>
          <p className="portal-subtitle">Browse all processed UPSC copies, examine their question mappings, and delete index files.</p>
        </div>
        {selectedDocIds.length > 0 && (
          <button 
            className="btn-icon-danger" 
            onClick={handleBatchDelete}
            style={{ 
              width: 'auto', 
              height: 'auto', 
              padding: '0.6rem 1.2rem', 
              display: 'flex', 
              alignItems: 'center', 
              gap: '0.5rem',
              fontSize: '0.9rem',
              fontWeight: '600'
            }}
          >
            <Trash2 size={16} />
            Delete Selected ({selectedDocIds.length})
          </button>
        )}
      </div>
      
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

          {sortedDocuments.length === 0 ? (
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
                    <th style={{ width: '40px', padding: '1rem 0.5rem 1rem 1.25rem' }}>
                      <input 
                        type="checkbox" 
                        checked={isAllSelected}
                        onChange={handleSelectAll}
                        style={{ cursor: 'pointer', scale: '1.15' }}
                      />
                    </th>
                    <th 
                      onClick={() => handleSort('candidate_name')} 
                      style={{ cursor: 'pointer', userSelect: 'none' }}
                    >
                      Candidate Name {sortField === 'candidate_name' ? (sortOrder === 'asc' ? '▲' : '▼') : '↕'}
                    </th>
                    <th 
                      onClick={() => handleSort('subject')} 
                      style={{ cursor: 'pointer', userSelect: 'none' }}
                    >
                      Subject {sortField === 'subject' ? (sortOrder === 'asc' ? '▲' : '▼') : '↕'}
                    </th>
                    <th 
                      onClick={() => handleSort('file_name')} 
                      style={{ cursor: 'pointer', userSelect: 'none' }}
                    >
                      File Name {sortField === 'file_name' ? (sortOrder === 'asc' ? '▲' : '▼') : '↕'}
                    </th>
                    <th 
                      onClick={() => handleSort('total_pages')} 
                      style={{ cursor: 'pointer', userSelect: 'none' }}
                    >
                      Scanned Pages {sortField === 'total_pages' ? (sortOrder === 'asc' ? '▲' : '▼') : '↕'}
                    </th>
                    <th 
                      onClick={() => handleSort('pdf_total_pages')} 
                      style={{ cursor: 'pointer', userSelect: 'none' }}
                    >
                      Total Pages {sortField === 'pdf_total_pages' ? (sortOrder === 'asc' ? '▲' : '▼') : '↕'}
                    </th>
                    <th 
                      onClick={() => handleSort('extracted_date')} 
                      style={{ cursor: 'pointer', userSelect: 'none' }}
                    >
                      Extracted Date {sortField === 'extracted_date' ? (sortOrder === 'asc' ? '▲' : '▼') : '↕'}
                    </th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedDocuments.map((doc) => (
                    <React.Fragment key={doc.id}>
                      <tr>
                        <td style={{ padding: '1rem 0.5rem 1rem 1.25rem' }}>
                          <input 
                            type="checkbox" 
                            checked={selectedDocIds.includes(doc.id)}
                            onChange={() => handleSelectDoc(doc.id)}
                            style={{ cursor: 'pointer', scale: '1.1' }}
                          />
                        </td>
                        <td><b>👤 {doc.candidate_name} {doc.candidate_rank ? `(Rank ${doc.candidate_rank})` : ''} {doc.candidate_year ? `(${doc.candidate_year})` : ''}</b></td>
                        <td><span className="subject-badge">{doc.subject}</span></td>
                        <td style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{doc.file_name}</td>
                        <td>📃 {doc.total_pages} pages</td>
                        <td>📄 {doc.pdf_total_pages || doc.total_pages || '?'} pages</td>
                        <td>{getDisplayDate(doc)}</td>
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
                          <td colSpan={7} style={{ padding: '1rem 2rem' }}>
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
  
  const regex = /(<primary>|<\/primary>|<accent>|<\/accent>|<warning>|<\/warning>|<success>|<\/success>|\*\*)/g;
  const parts = cleaned.split(regex);
  
  let currentColor = null;
  let isBold = false;
  
  return parts.map((part, index) => {
    if (part === '<primary>') {
      currentColor = 'var(--primary)';
      return null;
    } else if (part === '</primary>') {
      currentColor = null;
      return null;
    } else if (part === '<accent>') {
      currentColor = 'var(--accent)';
      return null;
    } else if (part === '</accent>') {
      currentColor = null;
      return null;
    } else if (part === '<warning>') {
      currentColor = 'var(--warning)';
      return null;
    } else if (part === '</warning>') {
      currentColor = null;
      return null;
    } else if (part === '<success>') {
      currentColor = 'var(--success)';
      return null;
    } else if (part === '</success>') {
      currentColor = null;
      return null;
    } else if (part === '**') {
      isBold = !isBold;
      return null;
    }
    
    if (!part) return null;
    
    const style = {};
    if (currentColor) {
      style.color = currentColor;
      style.fontWeight = '700';
    }
    if (isBold) {
      style.fontWeight = '700';
      if (!currentColor) {
        style.color = '#fff';
      }
    }
    
    return <span key={index} style={style}>{part}</span>;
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
        
        // 5.5 Math Block: starts with "$$" and ends with "$$"
        if (trimmed.startsWith('$$') && trimmed.endsWith('$$')) {
          return (
            <div 
              key={idx} 
              style={{ 
                margin: '0.6rem 0', 
                padding: '0.75rem', 
                background: 'rgba(76, 201, 240, 0.04)', 
                border: '1px solid rgba(76, 201, 240, 0.15)', 
                borderRadius: '6px', 
                fontFamily: 'var(--mono)', 
                fontSize: '0.85rem', 
                textAlign: 'center', 
                color: 'var(--accent)',
                overflowX: 'auto',
                whiteSpace: 'nowrap'
              }}
            >
              {trimmed}
            </div>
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

  // Topper Search state
  const [topperQuery, setTopperQuery] = useState('');
  const [allToppers, setAllToppers] = useState([]);
  const [topperSuggestions, setTopperSuggestions] = useState([]);
  const [topperResults, setTopperResults] = useState([]);
  const [isTopperLoading, setIsTopperLoading] = useState(false);
  const [hasTopperSearched, setHasTopperSearched] = useState(false);
  const [expandedQuestions, setExpandedQuestions] = useState({});
  const [expandedPapers, setExpandedPapers] = useState({});

  const togglePaper = (docId) => {
    setExpandedPapers(prev => ({
      ...prev,
      [docId]: !prev[docId]
    }));
  };

  useEffect(() => {
    const fetchAllToppers = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/toppers`);
        if (res.ok) {
          const data = await res.json();
          setAllToppers(data);
        }
      } catch (err) {
        console.error("Failed to fetch toppers list:", err);
      }
    };
    fetchAllToppers();
  }, []);

  const handleTopperQueryChange = (val) => {
    setTopperQuery(val);
    if (!val.trim()) {
      setTopperSuggestions([]);
      return;
    }
    const filtered = allToppers.filter(t => 
      t.candidate_name.toLowerCase().includes(val.toLowerCase())
    );
    setTopperSuggestions(filtered.slice(0, 10));
  };

  const handleTopperSearch = async (nameToSearch) => {
    const searchName = nameToSearch !== undefined ? nameToSearch : topperQuery;
    if (!searchName.trim()) return;

    setIsTopperLoading(true);
    setHasTopperSearched(true);
    setTopperSuggestions([]);
    try {
      const res = await fetch(`${API_BASE}/api/topper-details?name=${encodeURIComponent(searchName.trim())}`);
      if (res.ok) {
        const data = await res.json();
        setTopperResults(data);
      } else {
        setTopperResults([]);
      }
    } catch (err) {
      console.error("Failed to fetch topper details:", err);
      setTopperResults([]);
    } finally {
      setIsTopperLoading(false);
    }
  };

  const groupedTopperResults = useMemo(() => {
    const groups = {};
    topperResults.forEach(doc => {
      const sub = doc.subject || "Other";
      if (!groups[sub]) {
        groups[sub] = [];
      }
      groups[sub].push(doc);
    });
    return groups;
  }, [topperResults]);

  const toggleQuestion = (docId, pageNumber, qIndex) => {
    const key = `${docId}-${pageNumber}-${qIndex}`;
    setExpandedQuestions(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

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

  const renderSnippet = (snippetText, fallbackText) => {
    if (!snippetText) return parseBold(fallbackText);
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
      {/* Existing Global Full-Text Search Panel */}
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
            style={{ flex: 1, fontSize: '1rem', padding: '0.8rem 1.2rem', boxSizing: 'border-box' }}
          />
          <button type="submit" className="btn-primary" style={{ padding: '0 2rem', marginTop: 0 }} disabled={isLoading}>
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

      {/* Topper Search Panel */}
      <div className="panel">
        <h2 className="portal-title">🎓 Topper Search</h2>
        <p className="portal-subtitle">Search for a topper's name to view their copies organized subject-wise and explore their mapped answers.</p>

        <div style={{ position: 'relative', display: 'flex', gap: '0.75rem', marginBottom: '2rem' }}>
          <div style={{ flex: 1, position: 'relative' }}>
            <input 
              type="text" 
              className="text-input" 
              placeholder="Search by topper name (e.g. 'Diksha Joshi', 'Anjali Sharma')..."
              value={topperQuery}
              onChange={(e) => handleTopperQueryChange(e.target.value)}
              style={{ width: '100%', fontSize: '1rem', padding: '0.8rem 1.2rem', boxSizing: 'border-box' }}
            />
            {topperSuggestions.length > 0 && (
              <div style={{ 
                position: 'absolute', 
                top: '100%', 
                left: 0, 
                right: 0, 
                background: 'rgba(15, 16, 25, 0.98)', 
                border: '1px solid var(--glass-border)', 
                borderRadius: '8px', 
                marginTop: '0.25rem', 
                zIndex: 10,
                boxShadow: '0 8px 32px 0 rgba(0, 0, 0, 0.5)',
                maxHeight: '200px',
                overflowY: 'auto'
              }}>
                {topperSuggestions.map((suggestion, sIdx) => (
                  <div 
                    key={sIdx}
                    onClick={() => {
                      setTopperQuery(suggestion.candidate_name);
                      handleTopperSearch(suggestion.candidate_name);
                    }}
                    style={{ 
                      padding: '0.75rem 1.2rem', 
                      cursor: 'pointer', 
                      borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center'
                    }}
                    onMouseOver={(e) => e.currentTarget.style.background = 'rgba(157, 78, 221, 0.15)'}
                    onMouseOut={(e) => e.currentTarget.style.background = 'transparent'}
                  >
                    <span style={{ fontWeight: 600, color: '#fff' }}>{suggestion.candidate_name}</span>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {suggestion.candidate_rank ? `Rank ${suggestion.candidate_rank}` : ''} {suggestion.candidate_year ? `(${suggestion.candidate_year})` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <button 
            type="button" 
            className="btn-primary" 
            style={{ padding: '0 2rem', marginTop: 0 }} 
            disabled={isTopperLoading}
            onClick={() => handleTopperSearch()}
          >
            {isTopperLoading ? <Loader size={18} className="animate-spin" /> : 'Search'}
          </button>
        </div>

        {isTopperLoading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '4rem' }}>
            <Loader size={36} className="animate-spin" color="var(--primary)" />
          </div>
        ) : topperResults.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
            {Object.entries(groupedTopperResults).map(([subjectName, docs]) => (
              <div key={subjectName} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <h3 style={{ 
                  fontSize: '1.1rem', 
                  color: 'var(--primary)', 
                  borderBottom: '2px solid rgba(157, 78, 221, 0.3)', 
                  paddingBottom: '0.5rem', 
                  marginBottom: '0.5rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem'
                }}>
                  <GraduationCap size={20} />
                  {subjectName} ({docs.length} copies)
                </h3>
                
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                  {docs.map((doc, docIdx) => {
                    const isPaperExpanded = !!expandedPapers[doc.id];
                    return (
                      <div 
                        key={docIdx} 
                        style={{ 
                          background: 'rgba(255, 255, 255, 0.01)', 
                          border: '1px solid var(--glass-border)', 
                          borderRadius: '12px', 
                          padding: '1.25rem',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '1rem',
                          transition: 'all 0.2s ease'
                        }}
                      >
                        {/* Expandable Paper Header */}
                        <div 
                          onClick={() => togglePaper(doc.id)}
                          style={{ 
                            display: 'flex', 
                            justifyContent: 'space-between', 
                            alignItems: 'center', 
                            flexWrap: 'wrap', 
                            gap: '1rem',
                            cursor: 'pointer'
                          }}
                        >
                          <div>
                            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#fff' }}>
                              {doc.candidate_name} {doc.candidate_rank ? `(Rank ${doc.candidate_rank})` : ''} — {doc.candidate_year || 'N/A'}
                            </div>
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                              📁 {doc.file_name} ({doc.total_pages} indexed pages)
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                              Indexed on {doc.extracted_date ? doc.extracted_date.split(' ')[0] : 'N/A'}
                            </span>
                            {isPaperExpanded ? <ChevronUp size={16} color="var(--primary)" /> : <ChevronDown size={16} color="var(--text-muted)" />}
                          </div>
                        </div>

                        {/* Mapped Questions list (rendered only when paper is expanded) */}
                        {isPaperExpanded && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '0.5rem', borderTop: '1px solid rgba(255, 255, 255, 0.05)', paddingTop: '1rem' }}>
                            <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.25rem' }}>
                              Mapped Questions ({doc.qa_mappings.length}):
                            </div>
                            
                            {doc.qa_mappings.map((mapping, mapIdx) => {
                              const isExpanded = !!expandedQuestions[`${doc.id}-${mapping.page_number}-${mapIdx}`];
                              return (
                                <div 
                                  key={mapIdx} 
                                  style={{ 
                                    background: 'rgba(0, 0, 0, 0.2)', 
                                    border: '1px solid rgba(255, 255, 255, 0.03)', 
                                    borderRadius: '8px', 
                                    overflow: 'hidden' 
                                  }}
                                >
                                  {/* Question Header */}
                                  <div 
                                    onClick={() => toggleQuestion(doc.id, mapping.page_number, mapIdx)}
                                    style={{ 
                                      padding: '0.75rem 1rem', 
                                      cursor: 'pointer', 
                                      display: 'flex', 
                                      alignItems: 'center', 
                                      justifyContent: 'space-between',
                                      gap: '1.5rem',
                                      background: isExpanded ? 'rgba(157, 78, 221, 0.08)' : 'transparent',
                                      transition: 'all 0.2s ease'
                                    }}
                                  >
                                    <div style={{ flex: 1 }}>
                                      <div style={{ fontWeight: 600, color: '#fff', fontSize: '0.88rem' }}>
                                        {mapping.question}
                                      </div>
                                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.25rem', fontSize: '0.72rem' }}>
                                        <span style={{ color: 'var(--text-muted)' }}>
                                          📍 {mapping.syllabus_section} ({mapping.syllabus_point})
                                        </span>
                                      </div>
                                    </div>
                                    
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexShrink: 0 }}>
                                      <span style={{ 
                                        color: 'var(--accent)', 
                                        fontWeight: 600, 
                                        fontSize: '0.75rem',
                                        background: 'rgba(76, 201, 240, 0.1)',
                                        padding: '0.15rem 0.45rem',
                                        borderRadius: '4px'
                                      }}>
                                        Pages: {mapping.page_number}
                                      </span>
                                      {isExpanded ? <ChevronUp size={16} color="var(--primary)" /> : <ChevronDown size={16} color="var(--text-muted)" />}
                                    </div>
                                  </div>

                                  {/* Expanded Answer content */}
                                  {isExpanded && (
                                    <div style={{ padding: '1.25rem', borderTop: '1px solid rgba(255,255,255,0.05)', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                                      
                                      {/* Answer Text */}
                                      <div>
                                        <div style={{ fontWeight: 600, color: '#fff', fontSize: '0.85rem', marginBottom: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                          Answer Transcript:
                                        </div>
                                        <div 
                                          className="db-a-text" 
                                          style={{ 
                                            fontSize: '0.88rem', 
                                            padding: '0.85rem', 
                                            background: 'rgba(0,0,0,0.3)', 
                                            borderRadius: '6px', 
                                            borderLeft: '3px solid var(--primary)',
                                            whiteSpace: 'pre-wrap'
                                          }}
                                        >
                                          {parseBold(mapping.answer)}
                                        </div>
                                      </div>

                                      {/* Fodder Material */}
                                      {(mapping.data_definitions || mapping.case_studies || mapping.mnemonics) && (
                                        <div>
                                          <div style={{ fontWeight: 600, color: '#fff', fontSize: '0.85rem', marginBottom: '0.6rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                            Fodder Material:
                                          </div>
                                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem' }}>
                                            {mapping.data_definitions && (
                                              <div style={{ background: 'rgba(76, 201, 240, 0.05)', border: '1px solid rgba(76, 201, 240, 0.15)', padding: '0.75rem', borderRadius: '6px' }}>
                                                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent)', marginBottom: '0.25rem' }}>Data & Definitions</div>
                                                <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.9)' }}>{mapping.data_definitions}</div>
                                              </div>
                                            )}
                                            {mapping.case_studies && (
                                              <div style={{ background: 'rgba(157, 78, 221, 0.05)', border: '1px solid rgba(157, 78, 221, 0.15)', padding: '0.75rem', borderRadius: '6px' }}>
                                                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--primary)', marginBottom: '0.25rem' }}>Case Studies / Examples</div>
                                                <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.9)' }}>{mapping.case_studies}</div>
                                              </div>
                                            )}
                                            {mapping.mnemonics && (
                                              <div style={{ background: 'rgba(16, 185, 129, 0.05)', border: '1px solid rgba(16, 185, 129, 0.15)', padding: '0.75rem', borderRadius: '6px' }}>
                                                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--success)', marginBottom: '0.25rem' }}>Memory Mnemonics</div>
                                                <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.9)' }}>{mapping.mnemonics}</div>
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                      )}

                                      {/* Action Links */}
                                      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.25rem' }}>
                                        <a 
                                          href={`/viewer?docId=${doc.id}&page=${mapping.first_page_number || mapping.page_number}&topper=${encodeURIComponent(doc.candidate_name)}&rank=${encodeURIComponent(doc.candidate_rank || '')}&question=${encodeURIComponent(mapping.question)}`}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="viewer-btn"
                                          style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.45rem 1rem', fontSize: '0.8rem' }}
                                        >
                                          <Eye size={13} /> View Copy & Answer
                                        </a>
                                      </div>

                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                        
                        {!isPaperExpanded && doc.qa_mappings && doc.qa_mappings.length > 0 && (
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontStyle: 'italic', marginTop: '0.25rem', borderTop: '1px solid rgba(255, 255, 255, 0.03)', paddingTop: '0.5rem' }}>
                            💡 Click card to expand and view {doc.qa_mappings.length} questions.
                          </div>
                        )}

                        {(!doc.qa_mappings || doc.qa_mappings.length === 0) && (
                          <div style={{ fontSize: '0.82rem', fontStyle: 'italic', color: 'var(--text-muted)' }}>
                            No QA mappings generated for this document.
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : hasTopperSearched ? (
          <div className="empty-view">
            <div className="empty-icon">🎓</div>
            <div className="empty-title">No copies found</div>
            <p>Try searching for a different topper's name.</p>
          </div>
        ) : (
          <div className="empty-view">
            <div className="empty-icon">🎓</div>
            <div className="empty-title">Search a Topper</div>
            <p>Enter a candidate's name to explore their subject-wise copies and answers.</p>
          </div>
        )}
      </div>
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
  const [evaluations, setEvaluations] = useState({});

  // Drag to scroll state & ref for image viewer
  const containerRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [startX, setStartX] = useState(0);
  const [startY, setStartY] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);

  const handleMouseDown = (e) => {
    if (e.button !== 0) return; // Left click only
    setIsDragging(true);
    if (containerRef.current) {
      setStartX(e.pageX - containerRef.current.offsetLeft);
      setStartY(e.pageY - containerRef.current.offsetTop);
      setScrollLeft(containerRef.current.scrollLeft);
      setScrollTop(containerRef.current.scrollTop);
    }
  };

  const handleMouseLeave = () => {
    setIsDragging(false);
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleMouseMove = (e) => {
    if (!isDragging) return;
    e.preventDefault();
    if (containerRef.current) {
      const x = e.pageX - containerRef.current.offsetLeft;
      const y = e.pageY - containerRef.current.offsetTop;
      const walkX = (x - startX) * 1.5; // Scroll speed modifier
      const walkY = (y - startY) * 1.5;
      containerRef.current.scrollLeft = scrollLeft - walkX;
      containerRef.current.scrollTop = scrollTop - walkY;
    }
  };

  // Reset scroll to top-left when page changes
  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = 0;
      containerRef.current.scrollLeft = 0;
    }
  }, [currentPage]);

  // Bind mouse wheel event for scroll-to-zoom (non-passive listener)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleWheelZoom = (e) => {
      e.preventDefault();
      if (e.deltaY < 0) {
        // Scroll up -> Zoom in
        setZoom(z => Math.min(2.5, z + 0.1));
      } else if (e.deltaY > 0) {
        // Scroll down -> Zoom out
        setZoom(z => Math.max(0.6, z - 0.1));
      }
    };

    container.addEventListener('wheel', handleWheelZoom, { passive: false });
    return () => {
      container.removeEventListener('wheel', handleWheelZoom);
    };
  }, [isLoadingContent]);

  const normalizeQuestionText = (q) => {
    if (!q) return "";
    let s = q.trim();
    s = s.replace(/^(Q\s*\.?\s*\d+\s*[\.\)]*|\d+\s*[\.\)]+)\s*/i, '');
    s = s.replace(/\(?\s*Contd\.?\s*\)?/gi, '');
    s = s.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    return s;
  };

  const handleEvaluateStructure = async (questionText) => {
    const qNorm = normalizeQuestionText(questionText);
    const evalKey = `${docId}-${qNorm}`;
    setEvaluations(prev => ({
      ...prev,
      [evalKey]: { loading: true, result: null, error: null }
    }));
    
    try {
      const res = await fetch(`${API_BASE}/api/evaluate-structure`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          document_id: parseInt(docId, 10),
          question: questionText
        })
      });
      
      if (res.ok) {
        const data = await res.json();
        setEvaluations(prev => ({
          ...prev,
          [evalKey]: { loading: false, result: data.result, error: null }
        }));
      } else {
        const errData = await res.json();
        throw new Error(errData.detail || "Failed to evaluate question structure.");
      }
    } catch (err) {
      console.error("Evaluation structure call failed:", err);
      setEvaluations(prev => ({
        ...prev,
        [evalKey]: { loading: false, result: null, error: err.message }
      }));
    }
  };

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

          <div 
            ref={containerRef}
            className="viewer-content-area"
            onMouseDown={handleMouseDown}
            onMouseLeave={handleMouseLeave}
            onMouseUp={handleMouseUp}
            onMouseMove={handleMouseMove}
            style={{ 
              cursor: isDragging ? 'grabbing' : 'grab',
              userSelect: 'none'
            }}
          >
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
                  draggable={false}
                  onError={() => setImageError(true)}
                  style={{ pointerEvents: 'none' }}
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

                      {/* AI Restructure Evaluator Button */}
                      <div style={{ marginTop: '1rem' }}>
                        <button
                          type="button"
                          onClick={() => handleEvaluateStructure(qa.question)}
                          disabled={evaluations[`${docId}-${normalizeQuestionText(qa.question)}`]?.loading}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.5rem',
                            background: 'linear-gradient(135deg, var(--primary) 0%, var(--secondary) 100%)',
                            color: '#fff',
                            border: 'none',
                            borderRadius: '8px',
                            padding: '0.55rem 1.1rem',
                            fontSize: '0.82rem',
                            fontWeight: 600,
                            cursor: evaluations[`${docId}-${normalizeQuestionText(qa.question)}`]?.loading ? 'not-allowed' : 'pointer',
                            boxShadow: 'var(--glow)',
                            opacity: evaluations[`${docId}-${normalizeQuestionText(qa.question)}`]?.loading ? 0.7 : 1,
                            transition: 'all 0.2s ease'
                          }}
                        >
                          <Sparkles size={14} />
                          {evaluations[`${docId}-${normalizeQuestionText(qa.question)}`]?.loading ? 'Analyzing Structure...' : '✨ Restructure Answer (AI UPSC Evaluator)'}
                        </button>
                      </div>

                      {/* AI Restructure Output Window */}
                      {evaluations[`${docId}-${normalizeQuestionText(qa.question)}`] && (
                        <div style={{ marginTop: '1.25rem' }}>
                          {evaluations[`${docId}-${normalizeQuestionText(qa.question)}`].loading && (
                            <div style={{
                              background: 'rgba(157, 78, 221, 0.04)',
                              border: '1px solid rgba(157, 78, 221, 0.25)',
                              borderRadius: '8px',
                              padding: '1.5rem',
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              gap: '0.75rem'
                            }}>
                              <Loader size={24} className="animate-spin" color="var(--primary)" />
                              <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                                Gemini is analyzing topper answers across pages and restructuring...
                              </span>
                            </div>
                          )}

                          {evaluations[`${docId}-${normalizeQuestionText(qa.question)}`].error && (
                            <div style={{
                              background: 'rgba(239, 68, 68, 0.05)',
                              border: '1px solid rgba(239, 68, 68, 0.25)',
                              borderRadius: '8px',
                              padding: '1rem 1.25rem',
                              color: 'var(--danger)',
                              fontSize: '0.85rem'
                            }}>
                              ⚠️ Error: {evaluations[`${docId}-${normalizeQuestionText(qa.question)}`].error}
                            </div>
                          )}

                          {evaluations[`${docId}-${normalizeQuestionText(qa.question)}`].result && (
                            <div style={{
                              background: 'rgba(157, 78, 221, 0.04)',
                              border: '1px solid rgba(157, 78, 221, 0.25)',
                              borderRadius: '8px',
                              padding: '1.25rem'
                            }}>
                              <div style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.5rem',
                                marginBottom: '1rem',
                                borderBottom: '1px solid rgba(157, 78, 221, 0.15)',
                                paddingBottom: '0.5rem'
                              }}>
                                <Sparkles size={16} color="var(--primary)" />
                                <span style={{ fontSize: '0.88rem', fontWeight: 700, color: '#fff', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                  AI UPSC Evaluation & Restructure
                                </span>
                              </div>
                              <FormatAnswer text={evaluations[`${docId}-${normalizeQuestionText(qa.question)}`].result} />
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
