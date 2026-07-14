import React, { useState, useEffect, useRef, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { BrowserRouter as Router, Routes, Route, Link, useLocation, useNavigate } from 'react-router-dom';
import { pdfjs, Document, Page } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();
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
  ChevronLeft,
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
  Cloud,
  Layers,
  Key,
  RefreshCw,
  CheckCircle,
  AlertCircle,
  LogOut,
  PenTool,
  Globe,
  Scale,
  TrendingUp,
  Heart,
  Users,
  Filter,
  X,
  UserCheck,
  Upload,
  Square
} from 'lucide-react';

const API_BASE = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' 
  ? "http://127.0.0.1:8000" 
  : "";

// Global utility to recursively strip Hindi (Devanagari) characters from all text
function removeHindi(text) {
  if (!text || typeof text !== 'string') return text;
  // Replace literal '\n', '\t', '\r' sequences with actual control characters
  let cleanText = text.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\r/g, '\r');
  // Replaces any Devanagari character and all subsequent non-English characters (excluding newlines) with a single space.
  return cleanText.replace(/[\u0900-\u097F][^a-zA-Z\r\n]*/g, ' ').replace(/[^\S\r\n]+/g, ' ').trim();
}

function cleanObject(obj) {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === 'string') return removeHindi(obj);
  if (Array.isArray(obj)) return obj.map(cleanObject);
  if (typeof obj === 'object') {
    const next = {};
    for (const key in obj) {
      next[key] = cleanObject(obj[key]);
    }
    return next;
  }
  return obj;
}

// Intercept all JSON responses to automatically strip Hindi text from the entire app
const originalJson = Response.prototype.json;
Response.prototype.json = async function () {
  const data = await originalJson.call(this);
  return cleanObject(data);
};

function AppInner() {
  const location = useLocation();
  const navigate = useNavigate();
  const [stats, setStats] = useState({ documents: 0, pages: 0 });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // User session and progress tracking states
  const [currentUser, setCurrentUser] = useState(() => localStorage.getItem("upsc_current_user") || "");
  const [readQuestions, setReadQuestions] = useState({});
  const [profileOpen, setProfileOpen] = useState(false);

  const fetchProgressStatus = async () => {
    if (!currentUser) return;
    try {
      const res = await fetch(`${API_BASE}/api/progress/status?username=${encodeURIComponent(currentUser)}`);
      if (res.ok) {
        const data = await res.json();
        setReadQuestions(data);
      }
    } catch (err) {
      console.error("Failed to fetch progress status:", err);
    }
  };
  useEffect(() => {
    fetchProgressStatus();
    const channel = new BroadcastChannel('upsc_progress_channel');
    channel.onmessage = (event) => {
      if (event.data === 'update') {
        fetchProgressStatus();
      }
    };
    return () => {
      channel.close();
    };
  }, [currentUser]);

  const toggleQuestionRead = async (questionText, subject, docId = null) => {
    const isRead = !!readQuestions[questionText];
    const endpoint = isRead ? '/api/progress/mark-unread' : '/api/progress/mark-read';
    const payload = isRead
      ? { username: currentUser, question_text: questionText }
      : { username: currentUser, subject, question_text: questionText, document_id: docId };

    try {
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        setReadQuestions(prev => {
          const next = { ...prev };
          if (isRead) {
            delete next[questionText];
          } else {
            const today = new Date().toISOString().split('T')[0];
            next[questionText] = today;
          }
          return next;
        });

        // Broadcast the update to other tabs (like CopyViewer)
        const channel = new BroadcastChannel('upsc_progress_channel');
        channel.postMessage('update');
        channel.close();
      } else {
        console.error("Failed to toggle read state:", await res.text());
      }
    } catch (err) {
      console.error("Failed to toggle read state:", err);
    }
  };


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

  // Gate app access for unauthenticated users
  if (!currentUser) {
    return (
      <main style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        <LoginScreen onLoginSuccess={(username) => {
          localStorage.setItem("upsc_current_user", username);
          setCurrentUser(username);
        }} />
      </main>
    );
  }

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

  // Helper to get specific icons for subjects
  const getSubjectIcon = (subject) => {
    if (subject.includes('Essay')) return <PenTool size={18} />;
    if (subject.includes('GS 1')) return <Globe size={18} />;
    if (subject.includes('GS 2')) return <Scale size={18} />;
    if (subject.includes('GS 3')) return <TrendingUp size={18} />;
    if (subject.includes('GS 4')) return <Heart size={18} />;
    if (subject.includes('Anthropology')) return <Users size={18} />;
    return <BookOpen size={18} />;
  };

  return (
    <div className="app-layout">
      {/* Left Sidebar Panel */}
      <aside className={`sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <button
          className="sidebar-toggle"
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          title={sidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
        >
          {sidebarCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>

        {/* Logo and Brand */}
        <div className="logo-section">
          <img src="/favicon.svg" alt="UPSC Mains Prep Logo" style={{ width: '28px', height: '28px', filter: 'drop-shadow(0 0 8px rgba(199, 125, 255, 0.5))', flexShrink: 0 }} />
          <div className="logo-text">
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
                title={sub}
              >
                {getSubjectIcon(sub)}
                <span className="sidebar-text">{sub}</span>
              </button>
            ))}
          </div>

          <div className="menu-group">
            <div className="menu-label">TOOLS</div>
            <Link to="/search" className={`menu-item ${currentPath === '/search' ? 'active' : ''}`} title="Global Search">
              <Search size={18} />
              <span className="sidebar-text">Global Search</span>
            </Link>
            <Link to="/progress" className={`menu-item ${currentPath === '/progress' ? 'active' : ''}`} title="Progress Dashboard">
              <BarChart3 size={18} />
              <span className="sidebar-text">Progress Dashboard</span>
            </Link>
            <Link to="/notes" className={`menu-item ${currentPath === '/notes' ? 'active' : ''}`} title="My Notes">
              <PenTool size={18} />
              <span className="sidebar-text">My Notes</span>
            </Link>
            <Link to="/dataprocessing" className={`menu-item ${currentPath === '/dataprocessing' || currentPath === '/processing' ? 'active' : ''}`} title="Indexing Portal">
              <Play size={18} />
              <span className="sidebar-text">Indexing Portal</span>
            </Link>
            <Link to="/database" className={`menu-item ${currentPath === '/database' ? 'active' : ''}`} title="Database Manager">
              <Database size={18} />
              <span className="sidebar-text">Database Manager</span>
            </Link>
            <Link to="/evaluate" className={`menu-item ${currentPath === '/evaluate' ? 'active' : ''}`} title="AI Evaluation">
              <Sparkles size={18} />
              <span className="sidebar-text">AI Evaluation</span>
            </Link>
          </div>

        </div>
      </aside>

      {/* Main Content Area */}
      <div className="main-content">
        {/* Top Header */}
        <header className="top-header" style={{ position: 'relative' }}>
          <div style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>
            Welcome back, <span style={{ color: 'var(--primary)', fontWeight: 600 }}>{currentUser === 'admin' ? 'Aarav Sharma' : currentUser}</span>
          </div>

          <div className="header-actions" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
            <div className="theme-toggle">
              <button className="theme-btn" title="Light Theme"><Sun size={15} /></button>
              <button className="theme-btn active" title="Dark Theme"><Moon size={15} /></button>
            </div>

            <button className="icon-action-btn" title="Notifications" style={{ background: 'transparent', border: 'none', color: 'var(--text)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Bell size={18} />
            </button>

            {/* Vertical separator */}
            <div style={{ height: '24px', width: '1px', background: 'var(--glass-border)' }} />

            {/* Profile Section */}
            <div
              className="header-profile"
              onClick={() => setProfileOpen(!profileOpen)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem',
                cursor: 'pointer',
                userSelect: 'none',
                padding: '0.25rem 0.5rem',
                borderRadius: '8px',
                transition: 'background 0.2s',
              }}
            >
              {/* Avatar circle */}
              <div style={{
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                background: 'linear-gradient(135deg, var(--primary), var(--secondary))',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: '1rem',
                boxShadow: '0 0 10px rgba(157, 78, 221, 0.2)'
              }}>
                {(currentUser || 'A')[0].toUpperCase()}
              </div>

              {/* User text details */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem', textAlign: 'left' }}>
                <span style={{ fontSize: '0.88rem', fontWeight: 700, color: '#fff' }}>
                  {currentUser === 'admin' ? 'Aarav Sharma' : currentUser}
                </span>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  IAS Aspirant
                </span>
              </div>

              {/* Chevron */}
              <ChevronDown size={14} style={{ color: 'var(--text-muted)', transform: profileOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
            </div>

            {/* Dropdown Menu */}
            {profileOpen && (
              <div style={{
                position: 'absolute',
                top: '100%',
                right: '2rem',
                marginTop: '0.5rem',
                background: 'rgba(15, 16, 25, 0.98)',
                border: '1px solid var(--glass-border)',
                borderRadius: '8px',
                boxShadow: '0 8px 32px 0 rgba(0, 0, 0, 0.5)',
                padding: '0.5rem',
                minWidth: '160px',
                zIndex: 100,
                display: 'flex',
                flexDirection: 'column',
                gap: '0.25rem'
              }}>
                <div style={{ padding: '0.5rem 0.75rem', fontSize: '0.78rem', color: 'var(--text-muted)', borderBottom: '1px solid rgba(255,255,255,0.05)', marginBottom: '0.25rem' }}>
                  Logged in as <b>{currentUser}</b>
                </div>
                <button
                  onClick={() => {
                    localStorage.removeItem("upsc_current_user");
                    setCurrentUser("");
                    setProfileOpen(false);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.6rem 0.75rem',
                    background: 'transparent',
                    border: 'none',
                    borderRadius: '6px',
                    color: 'var(--danger)',
                    cursor: 'pointer',
                    width: '100%',
                    textAlign: 'left',
                    fontFamily: 'var(--sans)',
                    fontSize: '0.85rem',
                    fontWeight: 600,
                    transition: 'background 0.2s'
                  }}
                >
                  <LogOut size={14} />
                  <span>Sign Out</span>
                </button>
              </div>
            )}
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
                  readQuestions={readQuestions}
                  toggleQuestionRead={toggleQuestionRead}
                />
              }
            />
            <Route
              path="/search"
              element={
                <SearchPortal
                  readQuestions={readQuestions}
                  toggleQuestionRead={toggleQuestionRead}
                />
              }
            />
            <Route
              path="/progress"
              element={
                <ProgressDashboard
                  currentUser={currentUser}
                  readQuestions={readQuestions}
                  fetchProgressStatus={fetchProgressStatus}
                />
              }
            />
            <Route path="/dataprocessing" element={<ProcessingPortal onProcessComplete={fetchStats} />} />
            <Route path="/processing" element={<ProcessingPortal onProcessComplete={fetchStats} />} />
            <Route path="/database" element={<DatabasePortal />} />
            <Route path="/notes" element={<NotesDashboard subjects={subjects} />} />
            <Route path="/evaluate" element={<AIEvaluationPortal />} />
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
   TOPPER FILTER DROPDOWN — Multi-select dropdown for filtering by topper
   =========================================================================== */
function TopperFilterDropdown({ toppers, selectedToppers, onToggle, onClear, label = "Filter by Topper", alignRight = true }) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const dropdownRef = useRef(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredToppers = useMemo(() => {
    if (!searchTerm.trim()) return toppers;
    const lower = searchTerm.toLowerCase();
    return toppers.filter(t =>
      t.name.toLowerCase().includes(lower) ||
      (t.rank && t.rank.toString().includes(lower)) ||
      (t.year && t.year.toString().includes(lower))
    );
  }, [toppers, searchTerm]);

  const activeCount = selectedToppers.length;

  return (
    <div className="topper-filter-dropdown" ref={dropdownRef} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        className="topper-filter-trigger"
        onClick={(e) => { e.stopPropagation(); setIsOpen(!isOpen); }}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.4rem',
          padding: '0.35rem 0.75rem',
          fontSize: '0.78rem',
          fontWeight: 600,
          fontFamily: 'var(--sans)',
          background: activeCount > 0 ? 'rgba(157, 78, 221, 0.15)' : 'rgba(255,255,255,0.04)',
          color: activeCount > 0 ? 'var(--primary)' : 'var(--text-muted)',
          border: activeCount > 0 ? '1px solid rgba(157, 78, 221, 0.4)' : '1px solid var(--glass-border)',
          borderRadius: '6px',
          cursor: 'pointer',
          transition: 'all 0.2s ease',
          whiteSpace: 'nowrap'
        }}
      >
        <Filter size={12} />
        {activeCount > 0 ? `${activeCount} Topper${activeCount > 1 ? 's' : ''} Selected` : label}
        <ChevronDown size={12} style={{ transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
      </button>

      {activeCount > 0 && (
        <button
          onClick={(e) => { e.stopPropagation(); onClear(); }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginLeft: '0.35rem',
            padding: '0.25rem',
            background: 'rgba(239, 68, 68, 0.12)',
            color: 'var(--danger)',
            border: '1px solid rgba(239, 68, 68, 0.25)',
            borderRadius: '50%',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            width: '22px',
            height: '22px'
          }}
          title="Clear filter"
        >
          <X size={10} />
        </button>
      )}

      {isOpen && (
        <div
          className="topper-filter-panel"
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            ...(alignRight ? { right: 0 } : { left: 0 }),
            zIndex: 200,
            minWidth: '300px',
            maxHeight: '380px',
            background: 'rgba(12, 13, 20, 0.98)',
            border: '1px solid var(--glass-border)',
            borderRadius: '10px',
            boxShadow: '0 12px 40px rgba(0, 0, 0, 0.6)',
            overflow: 'hidden',
            animation: 'fadeInDown 0.2s ease'
          }}
        >
          {/* Search input */}
          <div style={{ padding: '0.65rem 0.75rem', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
            <input
              type="text"
              placeholder="Search toppers..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{
                width: '100%',
                padding: '0.45rem 0.6rem',
                fontSize: '0.82rem',
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid var(--glass-border)',
                borderRadius: '6px',
                color: '#fff',
                outline: 'none',
                fontFamily: 'var(--sans)'
              }}
            />
          </div>

          {/* Toppers list */}
          <div style={{ maxHeight: '280px', overflowY: 'auto', padding: '0.4rem' }}>
            {filteredToppers.length === 0 ? (
              <div style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                No toppers found
              </div>
            ) : (
              filteredToppers.map((t, idx) => {
                const topperKey = `${t.name}__${t.year}__${t.rank}`;
                const isSelected = selectedToppers.includes(topperKey);
                return (
                  <button
                    key={idx}
                    onClick={() => onToggle(topperKey)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.6rem',
                      width: '100%',
                      padding: '0.55rem 0.65rem',
                      background: isSelected ? 'rgba(157, 78, 221, 0.12)' : 'transparent',
                      border: 'none',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      textAlign: 'left',
                      fontFamily: 'var(--sans)',
                      transition: 'background 0.15s ease',
                      color: '#fff'
                    }}
                    onMouseEnter={(e) => { if (!isSelected) e.currentTarget.style.background = 'rgba(255,255,255,0.04)'; }}
                    onMouseLeave={(e) => { if (!isSelected) e.currentTarget.style.background = 'transparent'; }}
                  >
                    {/* Checkbox */}
                    <div style={{
                      width: '18px',
                      height: '18px',
                      borderRadius: '4px',
                      border: isSelected ? '2px solid var(--primary)' : '2px solid rgba(255,255,255,0.2)',
                      background: isSelected ? 'var(--primary)' : 'transparent',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      transition: 'all 0.15s ease'
                    }}>
                      {isSelected && <CheckCircle size={11} color="#fff" />}
                    </div>

                    {/* Avatar */}
                    <div style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '50%',
                      background: isSelected
                        ? 'linear-gradient(135deg, var(--primary), var(--secondary))'
                        : 'rgba(255,255,255,0.08)',
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 700,
                      fontSize: '0.7rem',
                      flexShrink: 0
                    }}>
                      {t.name ? t.name.split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase() : '?'}
                    </div>

                    {/* Info */}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '0.84rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {t.name}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                        {t.rank ? `Rank #${t.rank}` : 'Rank N/A'}
                        {t.year && ` · ${t.year}`}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Footer with count & clear */}
          {activeCount > 0 && (
            <div style={{
              padding: '0.5rem 0.75rem',
              borderTop: '1px solid rgba(255,255,255,0.06)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {activeCount} selected
              </span>
              <button
                onClick={() => onClear()}
                style={{
                  fontSize: '0.75rem',
                  color: 'var(--danger)',
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  fontFamily: 'var(--sans)',
                  fontWeight: 600
                }}
              >
                Clear All
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}


/* ===========================================================================
   PYQ DASHBOARD — Main Landing Page
   =========================================================================== */
function PYQDashboard({ selectedSubject, setSelectedSubject, subjects, setSubjects, readQuestions, toggleQuestionRead }) {
  const [dashboardData, setDashboardData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [expandedPoints, setExpandedPoints] = useState({}); // key: `${sIdx}-${pIdx}` -> bool

  // Topper filter state: global (subject-level) and per-section
  const [globalTopperFilter, setGlobalTopperFilter] = useState([]); // array of topperKey strings
  const [sectionTopperFilters, setSectionTopperFilters] = useState({}); // key: sIdx -> array of topperKey strings

  // Fetch dashboard data when subject changes
  useEffect(() => {
    const fetchDashboard = async () => {
      setIsLoading(true);
      setExpandedPoints({});
      setGlobalTopperFilter([]);
      setSectionTopperFilters({});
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

  // Extract all unique toppers from entire dashboard data (for the global filter)
  const allToppers = useMemo(() => {
    if (!dashboardData || !dashboardData.sections) return [];
    const topperMap = new Map();
    dashboardData.sections.forEach(section => {
      section.points.forEach(pt => {
        if (pt.questions_by_year) {
          Object.values(pt.questions_by_year).forEach(questions => {
            questions.forEach(q => {
              if (q.topper_answers) {
                q.topper_answers.forEach(ta => {
                  const key = `${ta.candidate_name}__${ta.candidate_year}__${ta.candidate_rank}`;
                  if (!topperMap.has(key)) {
                    topperMap.set(key, {
                      name: ta.candidate_name,
                      rank: ta.candidate_rank,
                      year: ta.candidate_year
                    });
                  }
                });
              }
            });
          });
        }
      });
    });
    return Array.from(topperMap.values()).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [dashboardData]);

  // Extract unique toppers per section
  const sectionToppers = useMemo(() => {
    if (!dashboardData || !dashboardData.sections) return {};
    const result = {};
    dashboardData.sections.forEach((section, sIdx) => {
      const topperMap = new Map();
      section.points.forEach(pt => {
        if (pt.questions_by_year) {
          Object.values(pt.questions_by_year).forEach(questions => {
            questions.forEach(q => {
              if (q.topper_answers) {
                q.topper_answers.forEach(ta => {
                  const key = `${ta.candidate_name}__${ta.candidate_year}__${ta.candidate_rank}`;
                  if (!topperMap.has(key)) {
                    topperMap.set(key, {
                      name: ta.candidate_name,
                      rank: ta.candidate_rank,
                      year: ta.candidate_year
                    });
                  }
                });
              }
            });
          });
        }
      });
      result[sIdx] = Array.from(topperMap.values()).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    });
    return result;
  }, [dashboardData]);

  // Helper: check if a topper answer matches the active filters (global + section)
  const topperMatchesFilter = (ta, sIdx) => {
    const sectionFilter = sectionTopperFilters[sIdx] || [];
    const activeFilters = sectionFilter.length > 0 ? sectionFilter : globalTopperFilter;
    if (activeFilters.length === 0) return true; // No filter active = show all
    const topperKey = `${ta.candidate_name}__${ta.candidate_year}__${ta.candidate_rank}`;
    return activeFilters.includes(topperKey);
  };

  // Helper: filter questions to only those with at least one matching topper answer
  const filterQuestions = (questions, sIdx) => {
    const sectionFilter = sectionTopperFilters[sIdx] || [];
    const activeFilters = sectionFilter.length > 0 ? sectionFilter : globalTopperFilter;
    if (activeFilters.length === 0) return questions; // No filter = show all
    return questions.filter(q => {
      if (!q.topper_answers || q.topper_answers.length === 0) return false;
      return q.topper_answers.some(ta => {
        const topperKey = `${ta.candidate_name}__${ta.candidate_year}__${ta.candidate_rank}`;
        return activeFilters.includes(topperKey);
      });
    });
  };

  // Global filter handlers
  const toggleGlobalTopper = (topperKey) => {
    setGlobalTopperFilter(prev =>
      prev.includes(topperKey) ? prev.filter(k => k !== topperKey) : [...prev, topperKey]
    );
  };
  const clearGlobalFilter = () => setGlobalTopperFilter([]);

  // Section filter handlers
  const toggleSectionTopper = (sIdx, topperKey) => {
    setSectionTopperFilters(prev => {
      const current = prev[sIdx] || [];
      const updated = current.includes(topperKey)
        ? current.filter(k => k !== topperKey)
        : [...current, topperKey];
      return { ...prev, [sIdx]: updated };
    });
  };
  const clearSectionFilter = (sIdx) => {
    setSectionTopperFilters(prev => ({ ...prev, [sIdx]: [] }));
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

          {/* Global Topper Filter Bar */}
          {allToppers.length > 0 && (
            <div className="global-topper-filter-bar" style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              padding: '0.75rem 1rem',
              background: 'rgba(17, 18, 27, 0.4)',
              borderRadius: '10px',
              border: '1px solid var(--glass-border)',
              flexWrap: 'wrap'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--text-muted)', fontSize: '0.82rem', fontWeight: 600, flexShrink: 0 }}>
                <UserCheck size={14} />
                <span>Filter All Sections:</span>
              </div>
              <TopperFilterDropdown
                toppers={allToppers}
                selectedToppers={globalTopperFilter}
                onToggle={toggleGlobalTopper}
                onClear={clearGlobalFilter}
                label="All Toppers"
                alignRight={false}
              />
              {/* Show selected topper chips */}
              {globalTopperFilter.length > 0 && (
                <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginLeft: '0.25rem' }}>
                  {globalTopperFilter.map(key => {
                    const parts = key.split('__');
                    return (
                      <span key={key} className="topper-chip" style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                        padding: '0.2rem 0.5rem',
                        fontSize: '0.72rem',
                        fontWeight: 600,
                        background: 'rgba(157, 78, 221, 0.12)',
                        color: 'var(--primary)',
                        border: '1px solid rgba(157, 78, 221, 0.25)',
                        borderRadius: '12px',
                        whiteSpace: 'nowrap'
                      }}>
                        {parts[0]}
                        {parts[1] && <span style={{ color: 'var(--text-muted)', fontSize: '0.68rem' }}>({parts[1]})</span>}
                        <button
                          onClick={() => toggleGlobalTopper(key)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            color: 'var(--primary)',
                            padding: 0,
                            marginLeft: '0.1rem'
                          }}
                        >
                          <X size={10} />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {dashboardData.sections.map((section, sIdx) => (
            <div key={sIdx} className="section-group" style={{ background: 'rgba(17, 18, 27, 0.2)', padding: '1.5rem', borderRadius: '12px', border: '1px solid var(--glass-border)' }}>
              {/* Section Header */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', margin: '0 0 1.25rem 0', borderBottom: '2px solid rgba(245, 158, 11, 0.25)', paddingBottom: '0.5rem', flexWrap: 'wrap' }}>
                <h3 style={{ margin: 0, color: 'var(--warning)', fontSize: '1.2rem', fontWeight: '700' }}>
                  📂 {section.section}
                </h3>
                {/* Section-level topper filter */}
                {(sectionToppers[sIdx] || []).length > 0 && (
                  <TopperFilterDropdown
                    toppers={sectionToppers[sIdx] || []}
                    selectedToppers={sectionTopperFilters[sIdx] || []}
                    onToggle={(key) => toggleSectionTopper(sIdx, key)}
                    onClear={() => clearSectionFilter(sIdx)}
                    label="Filter Section"
                  />
                )}
              </div>

              {/* Points inside Section */}
              <div className="points-list" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {section.points.map((pt, pIdx) => {
                  const key = `${sIdx}-${pIdx}`;
                  const isExpanded = expandedPoints[key];

                  // Compute coverage: count read questions under this point
                  const allQuestionsInPoint = [];
                  if (pt.questions_by_year) {
                    Object.values(pt.questions_by_year).forEach(questions => {
                      questions.forEach(q => {
                        if (q.question) allQuestionsInPoint.push(q.question);
                      });
                    });
                  }
                  const totalQs = allQuestionsInPoint.length;
                  const doneQs = allQuestionsInPoint.filter(q => !!readQuestions[q]).length;
                  const isCovered = totalQs > 0 && doneQs === totalQs;

                  // Compute filtered question count for this point
                  const hasActivePointFilter = ((sectionTopperFilters[sIdx] || []).length > 0 || globalTopperFilter.length > 0);
                  let filteredQCount = pt.total_pyqs;
                  if (hasActivePointFilter && pt.questions_by_year) {
                    filteredQCount = 0;
                    Object.values(pt.questions_by_year).forEach(questions => {
                      filteredQCount += filterQuestions(questions, sIdx).length;
                    });
                  }

                  return (
                    <div key={pIdx} className="point-accordion-item" style={{ background: isCovered ? 'rgba(16, 185, 129, 0.04)' : 'rgba(7, 8, 12, 0.4)', borderRadius: '8px', border: isCovered ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid var(--border)', overflow: 'hidden', transition: 'all 0.3s ease' }}>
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
                          {isCovered && <span style={{ marginRight: '0.5rem' }}>✅</span>}
                          {pt.point}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexShrink: 0 }}>
                          {totalQs > 0 && (
                            <span style={{
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              padding: '0.15rem 0.55rem',
                              borderRadius: '6px',
                              background: isCovered ? 'rgba(16, 185, 129, 0.15)' : (doneQs > 0 ? 'rgba(245, 158, 11, 0.12)' : 'rgba(255,255,255,0.04)'),
                              color: isCovered ? 'var(--success)' : (doneQs > 0 ? 'var(--warning)' : 'var(--text-muted)')
                            }}>
                              {isCovered ? 'Covered' : `${doneQs}/${totalQs} Done`}
                            </span>
                          )}
                          {hasActivePointFilter && filteredQCount !== pt.total_pyqs ? (
                            <span className="pyq-count-badge" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                              <span style={{ color: 'var(--primary)', fontWeight: 800 }}>{filteredQCount}</span>
                              <span style={{ color: 'var(--text-muted)', fontSize: '0.68rem' }}>of</span>
                              <span>{pt.total_pyqs}</span>
                              <span>Questions</span>
                            </span>
                          ) : (
                            <span className="pyq-count-badge">{pt.total_pyqs} Questions</span>
                          )}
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
                              .map(([year, questions]) => {
                                const filteredQuestions = filterQuestions(questions, sIdx);
                                if (filteredQuestions.length === 0) return null;
                                return (
                                <div key={year} style={{ marginBottom: '1.5rem' }}>
                                  <div className="year-divider" style={{ margin: '1rem 0' }}>
                                    <span className="year-label">{year}</span>
                                  </div>

                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                                    {filteredQuestions.map((q, qIdx) => (
                                      <div
                                        key={qIdx}
                                        className="pyq-card"
                                        style={{
                                          background: readQuestions[q.question] ? 'rgba(16, 185, 129, 0.04)' : 'rgba(7, 8, 12, 0.6)',
                                          border: readQuestions[q.question] ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid rgba(157, 78, 221, 0.15)',
                                          borderRadius: '8px',
                                          padding: '1.25rem',
                                          boxShadow: readQuestions[q.question] ? '0 0 15px rgba(16, 185, 129, 0.08)' : 'none',
                                          transition: 'all 0.2s ease'
                                        }}
                                      >
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                          {/* Question Type Badge */}
                                          <div className="pyq-card-type">
                                            <Bookmark size={11} />
                                            Question
                                          </div>

                                          {/* Circular checkbox toggle */}
                                          <button
                                            onClick={() => toggleQuestionRead(q.question, selectedSubject)}
                                            style={{
                                              background: readQuestions[q.question] ? 'var(--success)' : 'transparent',
                                              border: `2px solid ${readQuestions[q.question] ? 'var(--success)' : 'var(--text-muted)'}`,
                                              borderRadius: '50%',
                                              width: '20px',
                                              height: '20px',
                                              display: 'flex',
                                              alignItems: 'center',
                                              justifyContent: 'center',
                                              cursor: 'pointer',
                                              padding: 0,
                                              color: '#fff',
                                              transition: 'all 0.2s ease'
                                            }}
                                            title={readQuestions[q.question] ? "Mark as Unread" : "Mark as Read"}
                                          >
                                            {readQuestions[q.question] && <CheckCircle size={12} />}
                                          </button>
                                        </div>

                                        {/* Question Text */}
                                        <div className="pyq-card-question" style={{ fontSize: '1.02rem', fontWeight: '600', color: '#fff', margin: '0.5rem 0' }}>
                                          Q. {q.question}
                                        </div>


                                        {/* Meta Tags */}
                                        {(() => {
                                          const filteredTAs = q.topper_answers ? q.topper_answers.filter(ta => topperMatchesFilter(ta, sIdx)) : [];
                                          const filteredCount = filteredTAs.length;
                                          const totalCount = q.topper_answers?.length || 0;
                                          const hasActiveFilter = (sectionTopperFilters[sIdx] || []).length > 0 || globalTopperFilter.length > 0;
                                          return (
                                        <div className="pyq-card-meta" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
                                          <span className="pyq-meta-tag">📄 Page {q.page_number}</span>
                                          <span className="pyq-meta-tag">
                                            {hasActiveFilter ? `${filteredCount}/${totalCount}` : totalCount} Topper Answer{(hasActiveFilter ? filteredCount : totalCount) !== 1 ? 's' : ''}
                                            {hasActiveFilter && filteredCount < totalCount && <span style={{ color: 'var(--warning)', marginLeft: '0.25rem' }}>(filtered)</span>}
                                          </span>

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
                                          );
                                        })()}

                                        {/* Topper Answers Cards */}
                                        {q.topper_answers && q.topper_answers.length > 0 && (() => {
                                          const visibleToppers = q.topper_answers.filter(ta => topperMatchesFilter(ta, sIdx));
                                          if (visibleToppers.length === 0) return null;
                                          return (
                                          <div className="topper-section" style={{ marginTop: '1.25rem' }}>
                                            <div className="topper-section-title" style={{ fontSize: '0.85rem', fontWeight: '700', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '0.75rem' }}>
                                              Topper Answers ({visibleToppers.length})
                                            </div>

                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                                              {visibleToppers.map((topper, tIdx) => (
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

                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                                      <div className="viewer-header-meta" style={{ fontSize: '0.8rem' }}>
                                                        Page {topper.page_number}
                                                      </div>
                                                      <a
                                                        href={`/viewer?docId=${topper.document_id}&page=${topper.first_page_number || topper.page_number}&topper=${encodeURIComponent(topper.candidate_name)}&rank=${encodeURIComponent(topper.candidate_rank)}&year=${encodeURIComponent(topper.candidate_year || '')}&question=${encodeURIComponent(q.question)}`}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="viewer-btn"
                                                        style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
                                                      >
                                                        <Eye size={12} /> View Answer
                                                      </a>
                                                    </div>
                                                  </div>
                                                </div>
                                              ))}
                                            </div>
                                          </div>
                                          );
                                        })()}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                                );
                              })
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
        const MAX_SIZE_MB = 50;
        const mapped = data.map(c => ({
          ...c,
          status: c.is_indexed ? 'Indexed' : (c.file_size_mb > MAX_SIZE_MB ? 'Skipped' : 'Pending')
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

    const url = activePortalTab === 'gemini-page'
      ? `${API_BASE}/api/gemini-page-batch-process-stream?root_path=${encodeURIComponent(batchRootPath)}&model_name=${encodeURIComponent(selectedModel)}`
      : `${API_BASE}/api/batch-process-stream?root_path=${encodeURIComponent(batchRootPath)}&model_name=${encodeURIComponent(selectedModel)}`;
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
      } else if (data.includes("SKIPPED (Size:")) {
        // Extract filename from the SKIPPED log to update table status
        const match = data.match(/SKIPPED.*?:\s*(.+)$/);
        if (match) {
          const filename = match[1].trim();
          setBatchCopies(prev => prev.map(c =>
            c.filename === filename ? { ...c, status: 'Skipped' } : c
          ));
        }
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
                  border: `1px solid ${keyInfo.disabled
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
        <button
          className={`viewer-tab-btn ${activePortalTab === 'gemini-page' ? 'active' : ''}`}
          onClick={() => setActivePortalTab('gemini-page')}
          style={{ fontSize: '1rem', paddingBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
        >
          <Sparkles size={18} />
          Gemini Page-by-Page Processor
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
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: '1rem' }}>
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
                  {batchCopies.filter(c => !c.is_indexed && c.status !== 'Skipped').length}
                </div>
              </div>
              <div style={{ background: 'rgba(239, 68, 68, 0.04)', border: '1px solid rgba(239, 68, 68, 0.2)', padding: '1rem', borderRadius: '10px', textAlign: 'center' }}>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>Skipped (&gt;50 MB)</div>
                <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--danger)', marginTop: '0.25rem' }}>
                  {batchCopies.filter(c => c.status === 'Skipped').length}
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
                          {activePortalTab === 'gemini-page' ? <Sparkles size={16} /> : <Play size={16} />}
                          ⚡ Start {activePortalTab === 'gemini-page' ? 'Page-by-Page' : ''} Batch Indexing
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
                              {copy.file_size_mb > 0 && (
                                <span style={{ marginLeft: '0.5rem', color: copy.status === 'Skipped' ? 'var(--danger)' : 'var(--text-muted)', fontWeight: copy.status === 'Skipped' ? 600 : 400 }}>
                                  ({copy.file_size_mb.toFixed(1)} MB)
                                </span>
                              )}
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
                            ) : copy.status === 'Skipped' ? (
                              <span style={{
                                color: '#f59e0b',
                                background: 'rgba(245, 158, 11, 0.08)',
                                padding: '0.2rem 0.5rem',
                                borderRadius: '6px',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem'
                              }}>
                                ⏭️ Too Large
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
  const [dbTab, setDbTab] = useState('copies'); // 'copies' | 'progress'

  // Copies State (existing)
  const [documents, setDocuments] = useState([]);
  const [expandedDoc, setExpandedDoc] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [filterName, setFilterName] = useState('');
  const [filterYear, setFilterYear] = useState('All');
  const [filterSubject, setFilterSubject] = useState('All');
  const [selectedDocIds, setSelectedDocIds] = useState([]);
  const [sortField, setSortField] = useState('indexed_at');
  const [sortOrder, setSortOrder] = useState('desc');

  // Progress Records State
  const [progressRecords, setProgressRecords] = useState([]);
  const [isProgressLoading, setIsProgressLoading] = useState(false);
  const [filterProgressUser, setFilterProgressUser] = useState('');
  const [filterProgressSubject, setFilterProgressSubject] = useState('All');

  // Create progress record state
  const [isCreatingProgress, setIsCreatingProgress] = useState(false);
  const [createUsername, setCreateUsername] = useState('admin');
  const [createSubject, setCreateSubject] = useState('GS 1');
  const [createQuestion, setCreateQuestion] = useState('');
  const [createDate, setCreateDate] = useState(() => new Date().toISOString().split('T')[0]);

  // Edit progress record state
  const [editingRecord, setEditingRecord] = useState(null);
  const [editUsername, setEditUsername] = useState('');
  const [editSubject, setEditSubject] = useState('GS 1');
  const [editQuestion, setEditQuestion] = useState('');
  const [editDate, setEditDate] = useState('');

  // Questions State
  const [questionsList, setQuestionsList] = useState([]);
  const [isQuestionsLoading, setIsQuestionsLoading] = useState(false);
  const [questionSearchQuery, setQuestionSearchQuery] = useState('');

  const groupedQuestionsList = useMemo(() => {
    const map = new Map();
    questionsList.forEach(qa => {
      const key = qa.question + "|" + qa.document_id;
      if (!map.has(key)) {
        map.set(key, { ...qa, all_qa_ids: [qa.qa_id], pages: [qa.page_number] });
      } else {
        const existing = map.get(key);
        existing.all_qa_ids.push(qa.qa_id);
        if (!existing.pages.includes(qa.page_number)) {
          existing.pages.push(qa.page_number);
        }
      }
    });
    return Array.from(map.values());
  }, [questionsList]);

  const fetchQuestions = async () => {
    setIsQuestionsLoading(true);
    try {
      const url = questionSearchQuery.trim()
        ? `${API_BASE}/api/search?q=${encodeURIComponent(questionSearchQuery)}`
        : `${API_BASE}/api/search?q=`;
      const res = await fetch(url);
      const data = await res.json();
      setQuestionsList(data || []);
    } catch (err) {
      console.error("Failed to fetch questions:", err);
    } finally {
      setIsQuestionsLoading(false);
    }
  };

  useEffect(() => {
    if (dbTab === 'questions') {
      fetchQuestions();
    }
  }, [dbTab, questionSearchQuery]);

  const handleDeleteQuestion = async (qa_ids) => {
    if (!confirm("Are you sure you want to delete this question mapping? It will be deleted across all mapped pages.")) return;
    try {
      for (const qa_id of qa_ids) {
        await fetch(`${API_BASE}/api/qa-mapping/${qa_id}`, { method: 'DELETE' });
      }
      fetchQuestions();
    } catch (err) {
      console.error("Delete question failed:", err);
    }
  };

  // Fetch copies
  const fetchDocuments = async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/documents`);
      const data = await res.json();
      setDocuments(data);
      setSelectedDocIds([]);
    } catch (err) {
      console.error("Failed to fetch documents:", err);
    } finally {
      setIsLoading(false);
    }
  };

  // Fetch progress records
  const fetchProgressRecords = async () => {
    setIsProgressLoading(true);
    try {
      let url = `${API_BASE}/api/progress/records?`;
      if (filterProgressUser) url += `username=${encodeURIComponent(filterProgressUser)}&`;
      if (filterProgressSubject && filterProgressSubject !== 'All') url += `subject=${encodeURIComponent(filterProgressSubject)}&`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setProgressRecords(data);
      }
    } catch (err) {
      console.error("Failed to fetch progress records:", err);
    } finally {
      setIsProgressLoading(false);
    }
  };

  useEffect(() => {
    fetchDocuments();
  }, []);

  useEffect(() => {
    if (dbTab === 'progress') {
      fetchProgressRecords();
    }
  }, [dbTab, filterProgressUser, filterProgressSubject]);

  useEffect(() => {
    const channel = new BroadcastChannel('upsc_progress_channel');
    channel.onmessage = (event) => {
      if (event.data === 'update') {
        if (dbTab === 'progress') {
          fetchProgressRecords();
        }
      }
    };
    return () => {
      channel.close();
    };
  }, [dbTab, filterProgressUser, filterProgressSubject]);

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
    }
  };
  const handleProgressDelete = async (id) => {
    if (!confirm("Are you sure you want to delete this preparation progress record?")) {
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/api/progress/records/${id}`, { method: 'DELETE' });
      if (res.ok) {
        fetchProgressRecords();
        const channel = new BroadcastChannel('upsc_progress_channel');
        channel.postMessage('update');
        channel.close();
      } else {
        alert("Delete failed: " + await res.text());
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (!createQuestion.trim() || !createUsername.trim()) {
      alert("Please fill in all fields!");
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/api/progress/records`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: createUsername.trim(),
          subject: createSubject,
          question_text: createQuestion.trim(),
          read_date: createDate
        })
      });
      if (res.ok) {
        setIsCreatingProgress(false);
        setCreateQuestion('');
        fetchProgressRecords();
        const channel = new BroadcastChannel('upsc_progress_channel');
        channel.postMessage('update');
        channel.close();
      } else {
        alert("Failed to create record: " + await res.text());
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editQuestion.trim() || !editUsername.trim()) {
      alert("Please fill in all fields!");
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/api/progress/records/${editingRecord.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: editUsername.trim(),
          subject: editSubject,
          question_text: editQuestion.trim(),
          read_date: editDate,
          document_id: editingRecord.document_id
        })
      });
      if (res.ok) {
        setEditingRecord(null);
        fetchProgressRecords();
        const channel = new BroadcastChannel('upsc_progress_channel');
        channel.postMessage('update');
        channel.close();
      } else {
        alert("Failed to update record: " + await res.text());
      }
    } catch (err) {
      console.error(err);
    }
  };

  const startEdit = (rec) => {
    setEditingRecord(rec);
    setEditUsername(rec.username);
    setEditSubject(rec.subject);
    setEditQuestion(rec.question_text);
    setEditDate(rec.read_date);
  };

  const uniqueYears = useMemo(() => {
    const years = new Set();
    documents.forEach(doc => {
      if (doc.candidate_year) {
        years.add(doc.candidate_year.toString());
      }
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [documents]);

  const uniqueSubjects = useMemo(() => {
    const subs = new Set();
    documents.forEach(doc => {
      if (doc.subject) {
        subs.add(doc.subject);
      }
    });
    return Array.from(subs).sort();
  }, [documents]);

  const filteredDocuments = useMemo(() => {
    return documents.filter(doc => {
      const matchesName = !filterName || doc.candidate_name.toLowerCase().includes(filterName.toLowerCase());
      const matchesYear = filterYear === 'All' || (doc.candidate_year && doc.candidate_year.toString() === filterYear);
      const matchesSubject = filterSubject === 'All' || doc.subject === filterSubject;
      return matchesName && matchesYear && matchesSubject;
    });
  }, [documents, filterName, filterYear, filterSubject]);

  const getDisplayDate = (doc) => {
    if (!doc) return '';
    const extDate = doc.extracted_date || '';
    if (extDate.includes(' ') && extDate.length > 10) {
      return extDate;
    }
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
        return sortOrder === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
      } else {
        return sortOrder === 'asc' ? valA - valB : valB - valA;
      }
    });
    return sorted;
  }, [filteredDocuments, sortField, sortOrder]);

  const handleSelectAll = (e) => {
    if (e.target.checked) {
      setSelectedDocIds(filteredDocuments.map(doc => doc.id));
    } else {
      setSelectedDocIds([]);
    }
  };

  const handleSelectDoc = (id) => {
    setSelectedDocIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const handleSort = (field) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  const toggleExpand = (id) => {
    setExpandedDoc(expandedDoc === id ? null : id);
  };

  const isAllSelected = filteredDocuments.length > 0 && selectedDocIds.length === filteredDocuments.length;

  return (
    <div className="panel">
      {/* Tab Switcher Headers */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
        <div>
          <h2 className="portal-title">📊 Database Portal</h2>
          <p className="portal-subtitle">Manage raw indexed copies and user preparation progress logs.</p>
        </div>

        {dbTab === 'copies' && selectedDocIds.length > 0 && (
          <button className="btn-icon-danger" onClick={handleBatchDelete} style={{ width: 'auto', height: 'auto', padding: '0.6rem 1.2rem', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem', fontWeight: '600', marginTop: 0 }}>
            <Trash2 size={16} /> Delete Selected ({selectedDocIds.length})
          </button>
        )}

        {dbTab === 'progress' && (
          <button className="btn-primary" onClick={() => setIsCreatingProgress(true)} style={{ width: 'auto', height: 'auto', padding: '0.6rem 1.2rem', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem', fontWeight: '600', marginTop: 0 }}>
            Log Manual Progress
          </button>
        )}
      </div>

      {/* Sub tabs row */}
      <div style={{ display: 'flex', gap: '1.5rem', borderBottom: '1px solid var(--glass-border)', paddingBottom: '0.75rem', marginBottom: '1.5rem' }}>
        <button
          className={`viewer-tab-btn ${dbTab === 'copies' ? 'active' : ''}`}
          onClick={() => setDbTab('copies')}
          style={{ fontSize: '0.96rem', paddingBottom: '0.5rem', cursor: 'pointer' }}
        >
          📚 Indexed Topper Copies ({documents.length})
        </button>

        <button
          className={`viewer-tab-btn ${dbTab === 'questions' ? 'active' : ''}`}
          onClick={() => setDbTab('questions')}
          style={{ fontSize: '0.96rem', paddingBottom: '0.5rem', cursor: 'pointer' }}
        >
          📝 Questions/Answers
        </button>
      </div>

      {dbTab === 'copies' ? (
        isLoading ? (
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
              <div className="input-group" style={{ flex: '1 1 200px', marginBottom: 0 }}>
                <label className="input-label" style={{ fontSize: '0.75rem', marginBottom: '0.35rem' }}>Topper Name</label>
                <input type="text" className="text-input" placeholder="Search topper name..." value={filterName} onChange={(e) => setFilterName(e.target.value)} style={{ padding: '0.55rem 0.75rem', fontSize: '0.85rem' }} />
              </div>
              <div className="input-group" style={{ flex: '1 1 150px', marginBottom: 0 }}>
                <label className="input-label" style={{ fontSize: '0.75rem', marginBottom: '0.35rem' }}>Subject</label>
                <select className="select-input" value={filterSubject} onChange={(e) => setFilterSubject(e.target.value)} style={{ padding: '0.55rem 0.75rem', fontSize: '0.85rem', background: 'rgba(0, 0, 0, 0.4)' }}>
                  <option value="All">All Subjects</option>
                  {uniqueSubjects.map(sub => <option key={sub} value={sub}>{sub}</option>)}
                </select>
              </div>
              <div className="input-group" style={{ flex: '1 1 120px', marginBottom: 0 }}>
                <label className="input-label" style={{ fontSize: '0.75rem', marginBottom: '0.35rem' }}>Year</label>
                <select className="select-input" value={filterYear} onChange={(e) => setFilterYear(e.target.value)} style={{ padding: '0.55rem 0.75rem', fontSize: '0.85rem', background: 'rgba(0, 0, 0, 0.4)' }}>
                  <option value="All">All Years</option>
                  {uniqueYears.map(yr => <option key={yr} value={yr}>{yr}</option>)}
                </select>
              </div>
              {(filterName || filterSubject !== 'All' || filterYear !== 'All') && (
                <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                  <button className="viewer-btn" onClick={() => { setFilterName(''); setFilterSubject('All'); setFilterYear('All'); }} style={{ padding: '0.55rem 1rem', fontSize: '0.85rem', height: '36px', borderRadius: '10px' }}>Reset</button>
                </div>
              )}
            </div>

            {sortedDocuments.length === 0 ? (
              <div className="empty-view" style={{ padding: '3rem 1rem' }}>
                <div className="empty-icon">🔍</div>
                <div className="empty-title">No Matching Records</div>
                <p>No indexed topper copies match your filters.</p>
              </div>
            ) : (
              <div className="db-table-wrapper">
                <table className="db-table">
                  <thead>
                    <tr>
                      <th style={{ width: '40px', padding: '1rem 0.5rem 1rem 1.25rem' }}><input type="checkbox" checked={isAllSelected} onChange={handleSelectAll} style={{ cursor: 'pointer', scale: '1.15' }} /></th>
                      <th onClick={() => handleSort('candidate_name')} style={{ cursor: 'pointer', userSelect: 'none' }}>Candidate Name {sortField === 'candidate_name' ? (sortOrder === 'asc' ? '▲' : '▼') : '↕'}</th>
                      <th onClick={() => handleSort('subject')} style={{ cursor: 'pointer', userSelect: 'none' }}>Subject {sortField === 'subject' ? (sortOrder === 'asc' ? '▲' : '▼') : '↕'}</th>
                      <th onClick={() => handleSort('file_name')} style={{ cursor: 'pointer', userSelect: 'none' }}>File Name {sortField === 'file_name' ? (sortOrder === 'asc' ? '▲' : '▼') : '↕'}</th>
                      <th>Scanned Pages</th>
                      <th>Total Pages</th>
                      <th onClick={() => handleSort('extracted_date')} style={{ cursor: 'pointer', userSelect: 'none' }}>Extracted Date {sortField === 'extracted_date' ? (sortOrder === 'asc' ? '▲' : '▼') : '↕'}</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedDocuments.map((doc) => (
                      <React.Fragment key={doc.id}>
                        <tr>
                          <td style={{ padding: '1rem 0.5rem 1rem 1.25rem' }}><input type="checkbox" checked={selectedDocIds.includes(doc.id)} onChange={() => handleSelectDoc(doc.id)} style={{ cursor: 'pointer', scale: '1.1' }} /></td>
                          <td><b>👤 {doc.candidate_name} {doc.candidate_rank ? `(Rank ${doc.candidate_rank})` : ''} {doc.candidate_year ? `(${doc.candidate_year})` : ''}</b></td>
                          <td><span className="subject-badge">{doc.subject}</span></td>
                          <td style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{doc.file_name}</td>
                          <td>📃 {doc.total_pages} pages</td>
                          <td>📄 {doc.pdf_total_pages || doc.total_pages || '?'} pages</td>
                          <td>{getDisplayDate(doc)}</td>
                          <td style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', borderBottom: 'none', padding: '0.75rem 1.25rem' }}>
                            <button className="nav-btn" style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} onClick={() => toggleExpand(doc.id)}>
                              {expandedDoc === doc.id ? <><ChevronUp size={12} /> Hide Mappings</> : <><ChevronDown size={12} /> View Mappings ({doc.qa_mappings?.length || 0})</>}
                            </button>
                            <button className="btn-icon-danger" onClick={() => handleDelete(doc.id, doc.candidate_name)} title="Delete index"><Trash2 size={14} /></button>
                          </td>
                        </tr>
                        {expandedDoc === doc.id && (
                          <tr className="expanded-row">
                            <td colSpan={8} style={{ padding: '1rem 2rem' }}>
                              <div className="db-details-panel">
                                <h5 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: '#fff', marginBottom: '1rem' }}>📚 UPSC Syllabus Question-to-Point Mappings</h5>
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
                                ) : <div style={{ fontStyle: 'italic', color: 'var(--text-muted)' }}>No question mappings extracted.</div>}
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
        )
      ) : (
        /* Questions Tab Content */
        isQuestionsLoading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '4rem' }}>
            <Loader size={36} className="animate-spin" color="var(--primary)" />
          </div>
        ) : (
          <>
            <div className="filter-bar" style={{ display: 'flex', gap: '1rem', marginBottom: '1.5rem', flexWrap: 'wrap', background: 'rgba(255, 255, 255, 0.02)', padding: '1rem', borderRadius: '12px', border: '1px solid var(--glass-border)' }}>
              <div className="input-group" style={{ flex: '1 1 100%', marginBottom: 0 }}>
                <label className="input-label" style={{ fontSize: '0.75rem', marginBottom: '0.35rem' }}>Search Keywords</label>
                <input
                  type="text"
                  className="text-input"
                  placeholder="Enter keywords to search questions..."
                  value={questionSearchQuery}
                  onChange={(e) => setQuestionSearchQuery(e.target.value)}
                  style={{ padding: '0.55rem 0.75rem', fontSize: '0.85rem' }}
                />
              </div>
            </div>

            {questionsList.length === 0 ? (
              <div className="empty-view" style={{ padding: '3rem 1rem' }}>
                <div className="empty-icon">📝</div>
                <div className="empty-title">No Questions Found</div>
                <p>No questions match your keyword search.</p>
              </div>
            ) : (
              <div className="db-table-wrapper">
                <table className="db-table">
                  <thead>
                    <tr>
                      <th style={{ width: '60%' }}>Question</th>
                      <th>Subject</th>
                      <th>Topper Name</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupedQuestionsList.map((qa) => (
                      <React.Fragment key={qa.all_qa_ids[0]}>
                        <tr>
                          <td style={{ fontSize: '0.85rem', padding: '1rem 0.5rem 1rem 1.25rem' }}>
                            <div style={{ fontWeight: 600, color: '#fff', marginBottom: '0.25rem', lineHeight: '1.4' }}>{qa.question_snippet ? parseBold(qa.question_snippet) : parseBold(qa.question)}</div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                              📍 {qa.syllabus_section} — {qa.syllabus_point}
                              {qa.pages.length > 1 && ` (Pages: ${qa.pages.join(', ')})`}
                            </div>
                          </td>
                          <td><span className="subject-badge">{qa.subject}</span></td>
                          <td><b>👤 {qa.candidate_name}</b> {qa.candidate_rank && `(Rank ${qa.candidate_rank})`}</td>
                          <td style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', borderBottom: 'none', padding: '0.75rem 1.25rem' }}>
                            <a
                              href={`/viewer?docId=${qa.document_id}&page=${qa.pages[0]}&topper=${encodeURIComponent(qa.candidate_name)}&rank=${encodeURIComponent(qa.candidate_rank || '')}&question=${encodeURIComponent(qa.question)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="viewer-btn"
                              style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
                            >
                              <Eye size={12} /> View Answer
                            </a>
                            <button className="btn-icon-danger" onClick={() => handleDeleteQuestion(qa.all_qa_ids)} title="Delete Question"><Trash2 size={14} /></button>
                          </td>
                        </tr>
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )
      )}

      {/* Manual log overlay modal */}
      {isCreatingProgress && (
        <div className="modal-overlay" style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.85)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 1000,
          backdropFilter: 'blur(8px)'
        }}>
          <div className="panel" style={{ width: '90%', maxWidth: '550px', background: 'var(--bg)', border: '1px solid rgba(157, 78, 221, 0.35)', padding: '2rem', borderRadius: '12px' }}>
            <h3 style={{ margin: '0 0 1.25rem 0', color: '#fff', fontSize: '1.1rem', fontWeight: 700 }}>➕ Add Progress Record</h3>
            <form onSubmit={handleCreateSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label className="input-label">User</label>
                  <input type="text" className="text-input" value={createUsername} onChange={(e) => setCreateUsername(e.target.value)} required />
                </div>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label className="input-label">Subject</label>
                  <select className="select-input" value={createSubject} onChange={(e) => setCreateSubject(e.target.value)}>
                    <option value="GS 1">GS 1</option>
                    <option value="GS 2">GS 2</option>
                    <option value="GS 3">GS 3</option>
                    <option value="GS 4">GS 4</option>
                    <option value="Essay">Essay</option>
                    <option value="Anthropology Paper 1">Anthropology Paper 1</option>
                    <option value="Anthropology Paper 2">Anthropology Paper 2</option>
                  </select>
                </div>
              </div>
              <div className="input-group" style={{ marginBottom: 0 }}>
                <label className="input-label">Read Date</label>
                <input type="date" className="text-input" value={createDate} onChange={(e) => setCreateDate(e.target.value)} required />
              </div>
              <div className="input-group" style={{ marginBottom: 0 }}>
                <label className="input-label">Question Text</label>
                <textarea className="text-input" rows={4} value={createQuestion} onChange={(e) => setCreateQuestion(e.target.value)} required placeholder="Type question details..." style={{ fontFamily: 'var(--sans)', resize: 'vertical' }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem' }}>
                <button type="button" className="viewer-btn" onClick={() => setIsCreatingProgress(false)}>Cancel</button>
                <button type="submit" className="btn-primary" style={{ marginTop: 0 }}>Log Record</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit overlay modal */}
      {editingRecord && (
        <div className="modal-overlay" style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.85)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 1000,
          backdropFilter: 'blur(8px)'
        }}>
          <div className="panel" style={{ width: '90%', maxWidth: '550px', background: 'var(--bg)', border: '1px solid rgba(76, 201, 240, 0.35)', padding: '2rem', borderRadius: '12px' }}>
            <h3 style={{ margin: '0 0 1.25rem 0', color: '#fff', fontSize: '1.1rem', fontWeight: 700 }}>✏️ Edit Progress Record</h3>
            <form onSubmit={handleEditSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label className="input-label">User</label>
                  <input type="text" className="text-input" value={editUsername} onChange={(e) => setEditUsername(e.target.value)} required />
                </div>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label className="input-label">Subject</label>
                  <select className="select-input" value={editSubject} onChange={(e) => setEditSubject(e.target.value)}>
                    <option value="GS 1">GS 1</option>
                    <option value="GS 2">GS 2</option>
                    <option value="GS 3">GS 3</option>
                    <option value="GS 4">GS 4</option>
                    <option value="Essay">Essay</option>
                    <option value="Anthropology Paper 1">Anthropology Paper 1</option>
                    <option value="Anthropology Paper 2">Anthropology Paper 2</option>
                  </select>
                </div>
              </div>
              <div className="input-group" style={{ marginBottom: 0 }}>
                <label className="input-label">Read Date</label>
                <input type="date" className="text-input" value={editDate} onChange={(e) => setEditDate(e.target.value)} required />
              </div>
              <div className="input-group" style={{ marginBottom: 0 }}>
                <label className="input-label">Question Text</label>
                <textarea className="text-input" rows={4} value={editQuestion} onChange={(e) => setEditQuestion(e.target.value)} required style={{ fontFamily: 'var(--sans)', resize: 'vertical' }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem' }}>
                <button type="button" className="viewer-btn" onClick={() => setEditingRecord(null)}>Cancel</button>
                <button type="submit" className="btn-primary" style={{ marginTop: 0 }}>Save Changes</button>
              </div>
            </form>
          </div>
        </div>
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

function parseCustomTags(text) {
  if (typeof text !== 'string') return text;

  // Normalize LaTeX arrow variations: $\rightarrow$, \rightarrow, $ightarrow$, $ightarrow, ightarrow, etc.
  let cleaned = text
    .replace(/\$\\rightarrow\$/g, '→')
    .replace(/\\rightarrow/g, '→')
    .replace(/\$ightarrow\$/g, '→')
    .replace(/\$ightarrow/g, '→')
    .replace(/ightarrow/g, '→');

  const regex = /(<primary>|<\/primary>|<accent>|<\/accent>|<warning>|<\/warning>|<success>|<\/success>)/g;
  const parts = cleaned.split(regex);

  let currentColor = null;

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
    }

    if (!part) return null;

    if (currentColor) {
      return (
        <span key={index} style={{ color: currentColor, fontWeight: '700' }}>
          {part}
        </span>
      );
    }

    return part;
  }).filter(p => p !== null);
}

function processChildren(children) {
  return React.Children.map(children, (child) => {
    if (typeof child === 'string') {
      return parseCustomTags(child);
    }
    if (React.isValidElement(child) && child.props && child.props.children) {
      return React.cloneElement(child, {
        children: processChildren(child.props.children)
      });
    }
    return child;
  });
}

function splitInlineListItems(text) {
  if (!text) return "";

  // Normalize -> to →
  let processed = text.replace(/->/g, '→');

  // Match list items / headings inside text and prepend with a newline (using horizontal space only)
  const pattern = /([a-zA-Z0-9\.\?!:;'"\]\)>])[^\S\r\n]+((?:[-*•→][^\S\r\n]+)?(?:###?[^\S\r\n]+|\[[A-Z]\][^\S\r\n]+|\([a-zA-Z0-9]\)\s*|\([ivxIVX]{1,4}\)\s*|\b\d{1,2}[\.\)]\s+|\b[ivxIVX]{1,4}[\.\)]\s+|(?:Ex|Eg|Example)\s*:\s*))/gi;

  processed = processed.replace(pattern, (match, before, marker) => {
    const cleanMarker = marker.trim().toLowerCase();
    if (cleanMarker === 'e.g.' || cleanMarker === 'i.e.' || cleanMarker === 'viz.') {
      return match;
    }
    return before + '\n' + marker;
  });

  return processed;
}

function FormatAnswer({ text }) {
  if (!text) return null;

  let cleanText = typeof text === 'string' ? text : String(text);
  // Replace literal '\n', '\t', '\r' sequences with actual control characters
  cleanText = cleanText.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\r/g, '\r');

  // Fix bold markers (**...**) that span across newlines — join them onto one line
  cleanText = cleanText.replace(/(\*\*[^*\n]+)\n+([^*\n]*\*\*)/g, '$1 $2');

  // Fix heading markers (### ...) that break across lines — join continuation onto same line
  cleanText = cleanText.replace(/(#{2,6}\s+[^\n]+)\n+([^\n#()\d-][^\n]{0,40}(?:\*\*)?)\s*\n/g, '$1 $2\n');

  const preprocessed = splitInlineListItems(cleanText);

  const customComponents = {
    p: ({ children }) => {
      // Convert children tree to string to test regex matching
      const rawText = React.Children.toArray(children).map(c => typeof c === 'string' ? c : '').join('').trim();

      // Numbered list matcher: starts with (1), 1., 1), (i), i., etc.
      const numMatch = rawText.match(/^(\([a-zA-Z0-9]{1,2}\)|[1-9]\d{0,1}[\.\)]|\([ivxIVX]{1,4}\)|[ivxIVX]{1,4}[\.\)]|[a-zA-Z][\.\)])\s*(.*)/);
      if (numMatch) {
        const marker = numMatch[1];
        let remainingChildren = children;
        if (Array.isArray(children)) {
          remainingChildren = children.map((c, idx) => {
            if (idx === 0 && typeof c === 'string') {
              return c.replace(/^(\([a-zA-Z0-9]{1,2}\)|[1-9]\d{0,1}[\.\)]|\([ivxIVX]{1,4}\)|[ivxIVX]{1,4}[\.\)]|[a-zA-Z][\.\)])\s*/, '');
            }
            return c;
          });
        } else if (typeof children === 'string') {
          remainingChildren = children.replace(/^(\([a-zA-Z0-9]{1,2}\)|[1-9]\d{0,1}[\.\)]|\([ivxIVX]{1,4}\)|[ivxIVX]{1,4}[\.\)]|[a-zA-Z][\.\)])\s*/, '');
        }

        return (
          <div style={{
            margin: '0.35rem 0',
            paddingLeft: '1rem',
            borderLeft: '2px solid rgba(76, 201, 240, 0.4)',
            color: 'var(--text)',
            display: 'flex',
            gap: '0.5rem',
            fontFamily: 'Kalam, cursive'
          }}>
            <b style={{ color: 'var(--primary)', flexShrink: 0, minWidth: '1.8rem', paddingTop: '0.1rem' }}>{marker}</b>
            <span style={{ flex: 1, lineHeight: '1.75' }}>{processChildren(remainingChildren)}</span>
          </div>
        );
      }

      // Example match: Ex: or Eg: or Example: or starts with └─
      const exMatch = rawText.match(/^(?:[-*•→\s]|└─)*(?:Ex|Eg|Example)\s*:\s*(.*)/i);
      if (exMatch || rawText.startsWith('Example:') || rawText.startsWith('└─')) {
        let remainingChildren = children;
        if (Array.isArray(children)) {
          remainingChildren = children.map((c, idx) => {
            if (idx === 0 && typeof c === 'string') {
              return c.replace(/^(?:[-*•→\s]|└─)*(?:Ex|Eg|Example)\s*:\s*/i, '').replace(/^(?:Example:|└─\s*)/i, '');
            }
            return c;
          });
        } else if (typeof children === 'string') {
          remainingChildren = children.replace(/^(?:[-*•→\s]|└─)*(?:Ex|Eg|Example)\s*:\s*/i, '').replace(/^(?:Example:|└─\s*)/i, '');
        }
        return (
          <p style={{
            margin: '0.2rem 0 0.2rem 0.5rem',
            color: 'var(--accent)',
            opacity: 0.95,
            fontSize: '1.05rem',
            background: 'rgba(157, 78, 221, 0.05)',
            borderLeft: '2px solid rgba(157, 78, 221, 0.3)',
            padding: '0.3rem 0.5rem 0.3rem 0.75rem',
            borderRadius: '0 4px 4px 0',
            lineHeight: '1.75',
            fontFamily: 'Kalam, cursive'
          }}>
            └─ <b>Ex:</b> {processChildren(remainingChildren)}
          </p>
        );
      }

      // Bullet matches (e.g. starts with - or * or • or →)
      if (rawText.startsWith('-') || rawText.startsWith('*') || rawText.startsWith('•') || rawText.startsWith('→')) {
        let remainingChildren = children;
        if (Array.isArray(children)) {
          remainingChildren = children.map((c, idx) => {
            if (idx === 0 && typeof c === 'string') {
              return c.replace(/^[-*•→]\s*/, '');
            }
            return c;
          });
        } else if (typeof children === 'string') {
          remainingChildren = children.replace(/^[-*•→]\s*/, '');
        }
        return (
          <div style={{
            margin: '0.3rem 0',
            paddingLeft: '1rem',
            color: 'var(--text)',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.5rem',
            fontFamily: 'Kalam, cursive'
          }}>
            <span style={{ color: 'var(--accent)', flexShrink: 0, paddingTop: '0.1rem' }}>•</span>
            <span style={{ flex: 1, lineHeight: '1.75' }}>{processChildren(remainingChildren)}</span>
          </div>
        );
      }

      // Bold headings ending in :
      if (rawText.endsWith(':') && rawText.length < 60) {
        return (
          <h6 style={{ margin: '0.8rem 0 0.3rem 0', fontWeight: '700', color: 'var(--warning)', fontSize: '1.12rem', fontFamily: 'Kalam, cursive' }}>
            {processChildren(children)}
          </h6>
        );
      }

      return (
        <p style={{ margin: 0, color: 'var(--text)', lineHeight: '1.75', fontFamily: 'Kalam, cursive' }}>
          {processChildren(children)}
        </p>
      );
    },
    h3: ({ children }) => (
      <h5 style={{ margin: '1.4rem 0 0.6rem 0', fontWeight: '700', color: 'var(--warning)', fontSize: '1.25rem', borderBottom: '1px solid rgba(245, 158, 11, 0.15)', paddingBottom: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.5px', fontFamily: 'Kalam, cursive' }}>
        {processChildren(children)}
      </h5>
    ),
    h4: ({ children }) => (
      <h6 style={{ margin: '1.2rem 0 0.5rem 0', fontWeight: '700', color: 'var(--accent)', fontSize: '1.18rem', letterSpacing: '0.5px', fontFamily: 'Kalam, cursive' }}>
        {processChildren(children)}
      </h6>
    ),
    h5: ({ children }) => (
      <h6 style={{ margin: '1rem 0 0.4rem 0', fontWeight: '700', color: 'var(--text-muted)', fontSize: '1.12rem', fontFamily: 'Kalam, cursive' }}>
        {processChildren(children)}
      </h6>
    ),
    h6: ({ children }) => (
      <h6 style={{ margin: '1rem 0 0.4rem 0', fontWeight: '700', color: 'var(--text-muted)', fontSize: '1.08rem', fontFamily: 'Kalam, cursive' }}>
        {processChildren(children)}
      </h6>
    ),
    ul: ({ children }) => (
      <ul style={{ margin: '0.4rem 0', paddingLeft: '1.5rem', listStyleType: 'disc', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
        {processChildren(children)}
      </ul>
    ),
    ol: ({ children }) => (
      <ol style={{ margin: '0.4rem 0', paddingLeft: '1.5rem', listStyleType: 'decimal', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
        {processChildren(children)}
      </ol>
    ),
    li: ({ children }) => (
      <li style={{ color: 'var(--text)', lineHeight: '1.75', paddingLeft: '0.2rem', marginBottom: '0.25rem', fontFamily: 'Kalam, cursive' }}>
        {processChildren(children)}
      </li>
    ),
    strong: ({ children }) => (
      <strong style={{ fontWeight: '700', color: '#fff' }}>
        {processChildren(children)}
      </strong>
    )
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', lineHeight: '1.75', fontSize: '1.12rem', fontFamily: 'Kalam, cursive' }}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={customComponents}>
        {preprocessed}
      </ReactMarkdown>
    </div>
  );
}

/* ===========================================================================
   PORTAL 2: Full-Text Global Search
   =========================================================================== */
function SearchPortal({ readQuestions, toggleQuestionRead }) {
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
                                    background: readQuestions[mapping.question] ? 'rgba(16, 185, 129, 0.02)' : 'rgba(0, 0, 0, 0.2)',
                                    border: readQuestions[mapping.question] ? '1px solid rgba(16, 185, 129, 0.25)' : '1px solid rgba(255, 255, 255, 0.03)',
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
                                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', flex: 1 }}>
                                      {/* Circular checkmark toggle button */}
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          toggleQuestionRead(mapping.question, doc.subject || "GS 1", doc.id);
                                        }}
                                        style={{
                                          background: readQuestions[mapping.question] ? 'var(--success)' : 'transparent',
                                          border: `2px solid ${readQuestions[mapping.question] ? 'var(--success)' : 'var(--text-muted)'}`,
                                          borderRadius: '50%',
                                          width: '18px',
                                          height: '18px',
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          cursor: 'pointer',
                                          padding: 0,
                                          marginTop: '0.15rem',
                                          color: '#fff',
                                          flexShrink: 0,
                                          transition: 'all 0.2s ease'
                                        }}
                                        title={readQuestions[mapping.question] ? "Mark as Unread" : "Mark as Read"}
                                      >
                                        {readQuestions[mapping.question] && <CheckCircle size={10} />}
                                      </button>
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
              <div className="compare-topper-header" style={{ marginBottom: '0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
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

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <div className="viewer-header-meta">
                    Page {topper.page_number}
                  </div>
                  <a
                    href={`/viewer?docId=${topper.document_id}&page=${topper.first_page_number || topper.page_number}&topper=${encodeURIComponent(topper.candidate_name)}&rank=${encodeURIComponent(topper.candidate_rank)}&year=${encodeURIComponent(topper.candidate_year || '')}&question=${encodeURIComponent(questionText)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="viewer-btn"
                    style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
                  >
                    <Eye size={12} /> View Answer
                  </a>
                </div>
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
  const [isQuestionRead, setIsQuestionRead] = useState(false);

  // States for Note taking selection
  const [selectedText, setSelectedText] = useState('');
  const [floatingCoords, setFloatingCoords] = useState(null);
  const [notePopoverOpen, setNotePopoverOpen] = useState(false);
  const [detectedSection, setDetectedSection] = useState('');
  const [detectedPoint, setDetectedPoint] = useState('');

  const handleTextSelection = (e) => {
    if (e.target.closest('.note-popover-container') || e.target.closest('.floating-note-btn')) {
      return;
    }
    const selection = window.getSelection();
    const text = selection.toString().trim();

    if (text) {
      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      let sectionVal = '';
      let pointVal = '';
      let node = range.commonAncestorContainer;
      if (node.nodeType === 3) node = node.parentNode;

      const qaCard = node.closest('.panel');
      if (qaCard) {
        const questionEl = qaCard.querySelector('h4');
        if (questionEl) {
          const qText = questionEl.innerText.replace(/^Q\.\s*/i, '').trim();
          const match = qaData.find(qa => normalizeQuestionText(qa.question) === normalizeQuestionText(qText));
          if (match) {
            sectionVal = match.syllabus_section;
            pointVal = match.syllabus_point;
          }
        }
      }
      if (!sectionVal && qaData.length > 0) {
        sectionVal = qaData[0].syllabus_section;
        pointVal = qaData[0].syllabus_point;
      }
      setDetectedSection(sectionVal || 'General');
      setDetectedPoint(pointVal || 'General Points');
      setSelectedText(text);
      setFloatingCoords({
        top: rect.top + window.scrollY - 38,
        left: rect.left + window.scrollX + rect.width / 2
      });
      setNotePopoverOpen(false);
    } else {
      if (!notePopoverOpen) {
        setSelectedText('');
        setFloatingCoords(null);
      }
    }
  };

  const handleSaveNote = async () => {
    if (!selectedText.trim()) return;
    const payload = {
      subject: docInfo?.subject || 'GS 1',
      syllabus_section: detectedSection || 'General',
      syllabus_point: detectedPoint || 'General Points',
      note_text: selectedText.trim(),
      candidate_name: topperName,
      candidate_rank: topperRank,
      candidate_year: topperYear,
      document_id: docId ? parseInt(docId, 10) : null,
      page_number: String(currentPage)
    };
    try {
      const res = await fetch(`${API_BASE}/api/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        alert("Note saved successfully!");
        setFloatingCoords(null);
        setNotePopoverOpen(false);
        setSelectedText('');
        window.getSelection().removeAllRanges();
      } else {
        alert("Failed to save note: " + await res.text());
      }
    } catch (err) {
      console.error("Failed to save note:", err);
      alert("Error saving note: " + err.message);
    }
  };

  const checkReadStatus = async () => {
    if (!urlQuestion) return;
    try {
      const username = localStorage.getItem("upsc_current_user") || "admin";
      const res = await fetch(`${API_BASE}/api/progress/status?username=${encodeURIComponent(username)}`);
      if (res.ok) {
        const data = await res.json();
        const qNorm = urlQuestion.trim();
        const hasMatch = Object.keys(data).some(qText => {
          const k1 = qText.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
          const k2 = qNorm.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
          return k1 === k2;
        });
        setIsQuestionRead(hasMatch);
      }
    } catch (err) {
      console.error("Failed to check question read status:", err);
    }
  };

  useEffect(() => {
    checkReadStatus();

    const channel = new BroadcastChannel('upsc_progress_channel');
    channel.onmessage = (event) => {
      if (event.data === 'update') {
        checkReadStatus();
      }
    };
    return () => {
      channel.close();
    };
  }, [urlQuestion]);

  const toggleQuestionRead = async () => {
    if (!urlQuestion) return;
    const username = localStorage.getItem("upsc_current_user") || "admin";
    const endpoint = isQuestionRead ? '/api/progress/mark-unread' : '/api/progress/mark-read';
    const subject = docInfo?.subject || 'GS 1';

    const payload = isQuestionRead
      ? { username, question_text: urlQuestion }
      : { username, subject, question_text: urlQuestion, document_id: docId ? parseInt(docId, 10) : null };

    try {
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        setIsQuestionRead(!isQuestionRead);

        // Broadcast the update to other tabs (like the main tab)
        const channel = new BroadcastChannel('upsc_progress_channel');
        channel.postMessage('update');
        channel.close();
      } else {
        console.error("Failed to toggle read state in CopyViewer:", await res.text());
      }
    } catch (err) {
      console.error("Failed to toggle read state in CopyViewer:", err);
    }
  };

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

  function normalizeQuestionText(q) {
    if (!q) return "";
    let s = q.trim();
    // Strip Hindi characters
    s = s.replace(/[\u0900-\u097F][^a-zA-Z]*/g, ' ');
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
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <button
              onClick={toggleQuestionRead}
              style={{
                background: isQuestionRead ? 'var(--success)' : 'transparent',
                border: `2px solid ${isQuestionRead ? 'var(--success)' : 'var(--text-muted)'}`,
                color: isQuestionRead ? '#fff' : 'var(--text)',
                padding: '0.25rem 0.6rem',
                borderRadius: '6px',
                cursor: 'pointer',
                fontSize: '0.75rem',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                whiteSpace: 'nowrap',
                transition: 'all 0.2s ease',
                flexShrink: 0
              }}
            >
              {isQuestionRead ? <CheckCircle size={12} /> : null}
              {isQuestionRead ? 'Marked ✅' : 'Mark as Done'}
            </button>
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
                  Failed to render page image.<br />
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    (Check if PDF exists at {docInfo?.full_path})
                  </span>
                </div>
              </div>
            ) : (
              docInfo?.gdrive_id ? (
                <div className="viewer-image-wrapper" style={{ transform: `scale(${zoom})` }}>
                  <Document
                    file={`${API_BASE}/api/document/${docId}/pdf-stream`}
                    loading={<div style={{padding: '2rem', color: 'var(--text-muted)'}}>Loading Document...</div>}
                    error={<div style={{padding: '2rem', color: 'var(--danger)'}}>Failed to load Document.</div>}
                  >
                    <Page 
                      pageNumber={currentPage} 
                      renderTextLayer={false}
                      renderAnnotationLayer={false}
                      className="viewer-pdf-img"
                      loading={null}
                    />
                  </Document>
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
              )
            )}
          </div>
        </div>

        {/* Right pane: Gemini Processed QA or Raw OCR text */}
        <div className="viewer-pane right" onMouseUp={handleTextSelection}>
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

      {/* Floating Notes button */}
      {floatingCoords && !notePopoverOpen && (
        <button
          className="floating-note-btn"
          onClick={() => setNotePopoverOpen(true)}
          style={{
            position: 'absolute',
            top: `${floatingCoords.top}px`,
            left: `${floatingCoords.left}px`,
            transform: 'translateX(-50%)',
            zIndex: 1000,
            background: 'linear-gradient(135deg, var(--primary) 0%, var(--secondary) 100%)',
            color: '#fff',
            border: 'none',
            borderRadius: '20px',
            padding: '6px 12px',
            fontSize: '0.8rem',
            fontWeight: 700,
            cursor: 'pointer',
            boxShadow: '0 4px 15px rgba(157, 78, 221, 0.4)',
            display: 'flex',
            alignItems: 'center',
            gap: '4px'
          }}
        >
          <PenTool size={12} /> Add to {docInfo?.subject || 'Notes'}
        </button>
      )}

      {/* Floating Notes Confirmation Popover */}
      {floatingCoords && notePopoverOpen && (
        <div
          className="note-popover-container"
          style={{
            position: 'absolute',
            top: `${floatingCoords.top + 35}px`,
            left: `${floatingCoords.left}px`,
            transform: 'translateX(-50%)',
            zIndex: 1000,
            background: 'rgba(20, 21, 33, 0.98)',
            border: '1px solid var(--glass-border)',
            borderRadius: '10px',
            padding: '1rem',
            width: '320px',
            boxShadow: '0 10px 30px rgba(0, 0, 0, 0.5)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.75rem'
          }}
        >
          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <PenTool size={14} /> Add New Note
          </div>

          <div>
            <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>Note Text</label>
            <textarea
              className="text-input"
              value={selectedText}
              onChange={(e) => setSelectedText(e.target.value)}
              style={{ width: '100%', minHeight: '60px', fontSize: '0.82rem', padding: '6px', background: 'rgba(0,0,0,0.3)', resize: 'vertical', border: '1px solid var(--glass-border)', borderRadius: '4px', color: '#fff' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <div>
              <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>Syllabus Section</label>
              <input
                type="text"
                className="text-input"
                value={detectedSection}
                onChange={(e) => setDetectedSection(e.target.value)}
                style={{ width: '100%', fontSize: '0.8rem', padding: '4px 6px', background: 'rgba(0,0,0,0.2)', border: '1px solid var(--glass-border)', borderRadius: '4px', color: '#fff' }}
              />
            </div>
            <div>
              <label style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>Syllabus Point</label>
              <textarea
                className="text-input"
                value={detectedPoint}
                onChange={(e) => setDetectedPoint(e.target.value)}
                style={{ width: '100%', minHeight: '40px', fontSize: '0.78rem', padding: '4px 6px', background: 'rgba(0,0,0,0.2)', resize: 'vertical', border: '1px solid var(--glass-border)', borderRadius: '4px', color: '#fff' }}
              />
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '4px' }}>
            <button
              className="viewer-btn"
              onClick={() => {
                setFloatingCoords(null);
                setNotePopoverOpen(false);
                setSelectedText('');
              }}
              style={{ padding: '4px 10px', fontSize: '0.75rem' }}
            >
              Cancel
            </button>
            <button
              className="viewer-btn"
              onClick={handleSaveNote}
              style={{ padding: '4px 12px', fontSize: '0.75rem', background: 'var(--primary)', color: '#fff' }}
            >
              Save Note
            </button>
          </div>
        </div>
      )}
    </div>
  );
}


/* ===========================================================================
   LOGIN COMPONENT
   =========================================================================== */
function LoginScreen({ onLoginSuccess }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password.trim()) {
      setError("Please fill in all fields.");
      return;
    }
    setError('');
    setIsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      if (res.ok) {
        const data = await res.json();
        onLoginSuccess(data.username);
      } else {
        const errData = await res.json();
        setError(errData.detail || "Invalid credentials.");
      }
    } catch (err) {
      setError("Server connection failed.");
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="login-wrapper">
      <div className="login-card">
        <div className="login-logo">
          <img src="/favicon.svg" alt="UPSC Prep Logo" style={{ width: '48px', height: '48px', marginBottom: '1rem', filter: 'drop-shadow(0 0 12px rgba(157, 78, 221, 0.6))' }} />
          <h2>UPSC Toppers Copies Portal</h2>
          <p>Login to track progress & analyze questions</p>
        </div>

        {error && (
          <div className="login-error">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div className="input-group">
            <label className="input-label">Username</label>
            <input
              type="text"
              className="text-input"
              placeholder="Enter username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={isLoading}
              required
            />
          </div>

          <div className="input-group">
            <label className="input-label">Password</label>
            <input
              type="password"
              className="text-input"
              placeholder="Enter password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isLoading}
              required
            />
          </div>

          <button type="submit" className="login-btn" disabled={isLoading}>
            {isLoading ? <Loader size={18} className="animate-spin" /> : "Sign In"}
          </button>
        </form>

        <div className="login-footer">
          <Info size={14} />
          <span>Use credentials pre-configured in your <code>.env</code> file.</span>
        </div>
      </div>
    </div>
  );
}


/* ===========================================================================
   STUDY PROGRESS DASHBOARD COMPONENT
   =========================================================================== */
function ProgressDashboard({ currentUser, readQuestions, fetchProgressStatus }) {
  const [stats, setStats] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [subjectFilter, setSubjectFilter] = useState('All');
  const [trendType, setTrendType] = useState('day'); // 'day' | 'week' | 'month'
  const [trendOffset, setTrendOffset] = useState(0); // 0 = current window, 1 = previous, etc.
  const [overallRange, setOverallRange] = useState('last_30'); // time range for Overall Progress

  const fetchDashboardStats = async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/progress/dashboard?username=${encodeURIComponent(currentUser)}`);
      if (res.ok) {
        const data = await res.json();
        setStats(data);
      }
    } catch (err) {
      console.error("Failed to fetch progress stats:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardStats();
  }, [currentUser, readQuestions]);



  // Calculate study streak
  const calculateStreak = (dailyStats) => {
    if (!dailyStats || dailyStats.length === 0) return 0;
    const readDates = new Set(dailyStats.map(d => d.date));
    let streak = 0;
    let checkDate = new Date();

    // Check today
    let todayStr = checkDate.toISOString().split('T')[0];
    if (readDates.has(todayStr)) {
      streak = 1;
      checkDate.setDate(checkDate.getDate() - 1);
      while (readDates.has(checkDate.toISOString().split('T')[0])) {
        streak++;
        checkDate.setDate(checkDate.getDate() - 1);
      }
    } else {
      // Check yesterday
      checkDate.setDate(checkDate.getDate() - 1);
      let yesterdayStr = checkDate.toISOString().split('T')[0];
      if (readDates.has(yesterdayStr)) {
        streak = 1;
        checkDate.setDate(checkDate.getDate() - 1);
        while (readDates.has(checkDate.toISOString().split('T')[0])) {
          streak++;
          checkDate.setDate(checkDate.getDate() - 1);
        }
      }
    }
    return streak;
  };

  const streak = stats ? calculateStreak(stats.daily_stats) : 0;

  const navigate = useNavigate();

  if (isLoading && !stats) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: '6rem' }}>
        <Loader size={36} className="animate-spin" color="var(--primary)" />
      </div>
    );
  }

  // Reusable Sparkline Component
  const Sparkline = ({ points, color }) => {
    const width = 100;
    const height = 30;
    if (!points || points.length === 0) return null;
    const min = Math.min(...points);
    const max = Math.max(...points);
    const range = max - min || 1;
    const pathPoints = points.map((val, idx) => {
      const x = (idx / (points.length - 1)) * width;
      const y = height - ((val - min) / range) * (height - 6) - 3;
      return `${x},${y}`;
    });

    return (
      <svg width={width} height={height} style={{ overflow: 'visible' }}>
        <polyline
          fill="none"
          stroke={color}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={pathPoints.join(' ')}
        />
      </svg>
    );
  };

  // Reusable Mini Circular Ring for Subject Table
  const MiniProgressRing = ({ percentage, color }) => {
    const r = 8;
    const c = 2 * Math.PI * r;
    const offset = c - (percentage / 100) * c;
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
        <svg width="20" height="20" viewBox="0 0 20 20" style={{ transform: 'rotate(-90deg)', flexShrink: 0 }}>
          <circle cx="10" cy="10" r={r} fill="transparent" stroke={color} strokeWidth="2.5" strokeDasharray={c} strokeDashoffset={offset} strokeLinecap="round" />
        </svg>
        <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#fff' }}>{percentage}%</span>
      </div>
    );
  };

  // Reusable SVG Trend Chart Component with navigation
  const TrendChart = () => {
    const getTrendData = () => {
      const counts = [];
      const labels = [];

      const toISOFormat = (date) => {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
      };

      const offsetShift = trendOffset;

      if (trendType === 'day') {
        const windowSize = 7;
        for (let i = windowSize - 1; i >= 0; i--) {
          const d = new Date();
          d.setDate(d.getDate() - i - (offsetShift * windowSize));
          const dateStr = toISOFormat(d);
          const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
          labels.push(label);
          const matches = stats?.daily_stats?.filter(x => x.date === dateStr && (subjectFilter === 'All' || x.subject === subjectFilter)) || [];
          counts.push(matches.reduce((sum, x) => sum + x.count, 0));
        }
      } else if (trendType === 'week') {
        const windowSize = 6;
        for (let i = windowSize - 1; i >= 0; i--) {
          const d = new Date();
          const day = d.getDay();
          const diff = d.getDate() - day + (day === 0 ? -6 : 1) - ((i + offsetShift * windowSize) * 7);
          const monday = new Date(d.setDate(diff));
          const dateStr = toISOFormat(monday);
          const label = monday.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
          labels.push(`W/o ${label}`);
          const matches = stats?.weekly_stats?.filter(x => x.week_start === dateStr && (subjectFilter === 'All' || x.subject === subjectFilter)) || [];
          counts.push(matches.reduce((sum, x) => sum + x.count, 0));
        }
      } else if (trendType === 'month') {
        const windowSize = 6;
        for (let i = windowSize - 1; i >= 0; i--) {
          const d = new Date();
          d.setMonth(d.getMonth() - i - (offsetShift * windowSize));
          d.setDate(1);
          const dateStr = toISOFormat(d);
          const label = d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
          labels.push(label);
          const matches = stats?.monthly_stats?.filter(x => x.month_start === dateStr && (subjectFilter === 'All' || x.subject === subjectFilter)) || [];
          counts.push(matches.reduce((sum, x) => sum + x.count, 0));
        }
      }
      return { counts, labels };
    };

    const { counts, labels } = getTrendData();
    const totalInWindow = counts.reduce((a, b) => a + b, 0);
    const width = 500;
    const height = 150;
    const paddingLeft = 30;
    const paddingRight = 15;
    const paddingTop = 15;
    const paddingBottom = 25;

    const chartWidth = width - paddingLeft - paddingRight;
    const chartHeight = height - paddingTop - paddingBottom;

    const maxCount = Math.max(...counts, 4);

    const ticks = [];
    for (let i = 0; i <= 4; i++) {
      ticks.push(Math.round((maxCount / 4) * i));
    }

    // Navigation label
    const navLabel = trendOffset === 0 ? 'Current' : `${trendOffset} ${trendOffset === 1 ? 'period' : 'periods'} ago`;

    return (
      <div style={{ position: 'relative', width: '100%', marginTop: '0.5rem' }}>
        {/* Navigation Controls */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', padding: '0 0.25rem' }}>
          <button
            onClick={() => setTrendOffset(prev => prev + 1)}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
              background: 'rgba(255,255,255,0.04)', border: '1px solid var(--glass-border)',
              borderRadius: '6px', padding: '0.3rem 0.65rem', color: 'var(--text-muted)',
              fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer', fontFamily: 'var(--sans)',
              transition: 'all 0.2s ease'
            }}
          >
            <ChevronLeft size={12} /> Older
          </button>
          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>
            {navLabel} · <span style={{ color: 'var(--accent)' }}>{totalInWindow} solved</span>
          </span>
          <button
            onClick={() => setTrendOffset(prev => Math.max(0, prev - 1))}
            disabled={trendOffset === 0}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
              background: trendOffset === 0 ? 'transparent' : 'rgba(255,255,255,0.04)',
              border: '1px solid var(--glass-border)',
              borderRadius: '6px', padding: '0.3rem 0.65rem',
              color: trendOffset === 0 ? 'rgba(255,255,255,0.15)' : 'var(--text-muted)',
              fontSize: '0.72rem', fontWeight: 600,
              cursor: trendOffset === 0 ? 'not-allowed' : 'pointer',
              fontFamily: 'var(--sans)', transition: 'all 0.2s ease'
            }}
          >
            Newer <ChevronRight size={12} />
          </button>
        </div>

        <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="180px" style={{ display: 'block', overflow: 'visible' }}>
          {ticks.map((tick, idx) => {
            const y = paddingTop + chartHeight - (tick / maxCount) * chartHeight;
            return (
              <g key={idx}>
                <line
                  x1={paddingLeft}
                  y1={y}
                  x2={width - paddingRight}
                  y2={y}
                  stroke="rgba(255, 255, 255, 0.05)"
                  strokeWidth="1"
                  strokeDasharray="4 4"
                />
                <text
                  x={paddingLeft - 8}
                  y={y + 3}
                  fill="var(--text-muted)"
                  fontSize="9"
                  textAnchor="end"
                  style={{ fontFamily: 'var(--mono)' }}
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {counts.map((val, idx) => {
            const barWidth = 24;
            const x = paddingLeft + (idx / (counts.length - 1)) * (chartWidth - barWidth) + barWidth / 2;
            const barHeight = (val / maxCount) * chartHeight;
            const y = paddingTop + chartHeight - barHeight;

            return (
              <g key={idx}>
                <rect
                  x={x - barWidth / 2}
                  y={y}
                  width={barWidth}
                  height={Math.max(barHeight, 2)}
                  rx="4"
                  fill="url(#trendBarGrad)"
                  opacity={val > 0 ? 0.85 : 0.15}
                  style={{ transition: 'all 0.3s ease' }}
                />
                <text
                  x={x}
                  y={height - 5}
                  fill="var(--text-muted)"
                  fontSize="9"
                  textAnchor="middle"
                  style={{ fontFamily: 'var(--sans)' }}
                >
                  {labels[idx]}
                </text>
              </g>
            );
          })}

          <defs>
            <linearGradient id="trendBarGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="var(--primary)" />
              <stop offset="100%" stopColor="var(--accent)" />
            </linearGradient>
          </defs>
        </svg>
      </div>
    );
  };





  // Helper to resolve dynamic metrics from DB per subject
  const getSubjectMetrics = (subKey) => {
    const s = stats?.subject_stats?.[subKey] || { points_covered: 0, points_total: 0, questions_read: 0, questions_total: 0 };
    const pctCovered = s.points_total > 0 ? Math.round((s.points_covered / s.points_total) * 100) : 0;
    const pyqsPct = s.questions_total > 0 ? Math.round((s.questions_read / s.questions_total) * 100) : 0;

    return {
      pctCovered,
      pyqsSolvedText: `${s.questions_read}/${s.questions_total}`,
      pyqsPct,
      score: pyqsPct > 0 ? 65 : 0
    };
  };

  const tableData = [
    { name: 'GS 1', ...getSubjectMetrics('GS 1') },
    { name: 'GS 2', ...getSubjectMetrics('GS 2') },
    { name: 'GS 3', ...getSubjectMetrics('GS 3') },
    { name: 'GS 4', ...getSubjectMetrics('GS 4') },
    { name: 'Essay', ...getSubjectMetrics('Essay') },
    { name: 'Anthropology Paper 1', ...getSubjectMetrics('Anthropology Paper 1') },
    { name: 'Anthropology Paper 2', ...getSubjectMetrics('Anthropology Paper 2') },
  ];

  // Dynamic statistics calculations
  const getFilteredPyqsSolved = () => {
    if (overallRange === 'all') {
      return subjectFilter === 'All'
        ? (stats?.total_read || 0)
        : (stats?.subject_stats?.[subjectFilter]?.questions_read || 0);
    }
    
    if (!stats || !stats.daily_stats) return 0;
    
    const today = new Date();
    today.setHours(0,0,0,0);
    
    let sum = 0;
    stats.daily_stats.forEach(d => {
      if (subjectFilter !== 'All' && d.subject !== subjectFilter) return;
      
      const dDate = new Date(d.date);
      dDate.setHours(0,0,0,0);
      const diffTime = today - dDate;
      const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
      
      let include = false;
      if (overallRange === 'today' && diffDays === 0) include = true;
      else if (overallRange === 'yesterday' && diffDays === 1) include = true;
      else if (overallRange === 'last_3' && diffDays < 3) include = true;
      else if (overallRange === 'last_7' && diffDays < 7) include = true;
      else if (overallRange === 'last_14' && diffDays < 14) include = true;
      else if (overallRange === 'last_30' && diffDays < 30) include = true;
      else if (overallRange === 'last_3m' && diffDays < 90) include = true;
      else if (overallRange === 'last_6m' && diffDays < 180) include = true;
      else if (overallRange === 'last_year' && diffDays < 365) include = true;
      
      if (include) sum += d.count;
    });
    return sum;
  };

  const pyqsSolved = getFilteredPyqsSolved();

  const totalQuestions = subjectFilter === 'All'
    ? Object.values(stats?.subject_stats || {}).reduce((acc, curr) => acc + (curr.questions_total || 0), 0)
    : (stats?.subject_stats?.[subjectFilter]?.questions_total || 0);

  const progressPercentage = totalQuestions > 0 ? Math.round((pyqsSolved / totalQuestions) * 100) : 0;

  // Circular doughnut properties
  const circRadius = 54;
  const circCircumference = 2 * Math.PI * circRadius;
  const circOffset = circCircumference - (progressPercentage / 100) * circCircumference;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
      {/* Top Header Selector Row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1.5rem' }}>
        <div>
          <h2 className="portal-title">📈 Progress Dashboard</h2>
          <p className="portal-subtitle" style={{ margin: 0 }}>Track your preparation journey and analyze performance.</p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
          {/* Subject Selector */}
          <div style={{ display: 'flex', alignItems: 'center', background: 'rgba(0, 0, 0, 0.4)', border: '1px solid var(--glass-border)', borderRadius: '10px', padding: '0 0.75rem', height: '42px' }}>
            <BookOpen size={16} color="var(--primary)" style={{ marginRight: '0.5rem' }} />
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              style={{ background: 'transparent', border: 'none', color: '#fff', fontSize: '0.88rem', fontWeight: 600, outline: 'none', cursor: 'pointer', fontFamily: 'var(--sans)' }}
            >
              <option value="All">All Subjects</option>
              <option value="GS 1">GS 1</option>
              <option value="GS 2">GS 2</option>
              <option value="GS 3">GS 3</option>
              <option value="GS 4">GS 4</option>
              <option value="Essay">Essay</option>
              <option value="Anthropology Paper 1">Anthropology Paper 1</option>
              <option value="Anthropology Paper 2">Anthropology Paper 2</option>
            </select>
          </div>
        </div>
      </div>

      {/* 2 Stats Cards Row */}
      <div className="stats-overview" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '1.25rem' }}>
        {/* PYQs Solved Card */}
        <div className="stat-card" style={{ display: 'flex', gap: '1rem', flexDirection: 'column', background: 'rgba(17, 18, 27, 0.45)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
              <span className="stat-label">PYQs Solved</span>
              <span className="stat-value" style={{ color: '#fff' }}>{pyqsSolved}</span>
              <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Total Questions</span>
            </div>
            <div style={{ background: 'rgba(76, 201, 240, 0.08)', border: '1px solid rgba(76, 201, 240, 0.2)', borderRadius: '10px', width: '40px', height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <FileText size={18} color="var(--accent)" />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: '0.25rem' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
              <span>Total questions read</span>
            </div>
          </div>
        </div>

        {/* Study Streak Card */}
        <div className="stat-card" style={{ display: 'flex', gap: '1rem', flexDirection: 'column', background: 'rgba(17, 18, 27, 0.45)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
              <span className="stat-label">Study Streak</span>
              <span className="stat-value" style={{ color: '#fff' }}>{stats?.streak || 0} Day{stats?.streak !== 1 ? 's' : ''}</span>
              <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Consecutive Days</span>
            </div>
            <div style={{ background: 'rgba(245, 158, 11, 0.08)', border: '1px solid rgba(245, 158, 11, 0.2)', borderRadius: '10px', width: '40px', height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Award size={18} color="var(--warning)" />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: '0.25rem' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
              <span>Keep the momentum up!</span>
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Overall Progress & Trend Chart */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.6fr', gap: '1.5rem' }}>
        {/* Overall Progress Circle */}
        <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', position: 'relative' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, color: '#fff', fontSize: '1.05rem', fontWeight: 700 }}>Overall Progress</h3>
            <select
              value={overallRange}
              onChange={(e) => setOverallRange(e.target.value)}
              style={{ background: 'rgba(0,0,0,0.3)', border: '1px solid var(--glass-border)', borderRadius: '6px', color: 'var(--text-muted)', fontSize: '0.75rem', padding: '0.2rem 0.5rem', outline: 'none', cursor: 'pointer' }}
            >
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="last_3">Last 3 Days</option>
              <option value="last_7">Last 7 Days</option>
              <option value="last_14">Last 14 Days</option>
              <option value="last_30">Last 30 Days</option>
              <option value="last_3m">Last 3 Months</option>
              <option value="last_6m">Last 6 Months</option>
              <option value="last_year">Last Year</option>
              <option value="all">All Time</option>
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '2rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', width: '130px', height: '130px', flexShrink: 0 }}>
              <svg width="130" height="130" viewBox="0 0 130 130" style={{ transform: 'rotate(-90deg)' }}>
                <circle
                  cx="65"
                  cy="65"
                  r={circRadius}
                  fill="transparent"
                  stroke="rgba(255, 255, 255, 0.04)"
                  strokeWidth="10"
                />
                <circle
                  cx="65"
                  cy="65"
                  r={circRadius}
                  fill="transparent"
                  stroke="url(#doughnutGrad)"
                  strokeWidth="10"
                  strokeDasharray={circCircumference}
                  strokeDashoffset={circOffset}
                  strokeLinecap="round"
                />
                <defs>
                  <linearGradient id="doughnutGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="var(--primary)" />
                    <stop offset="100%" stopColor="var(--accent)" />
                  </linearGradient>
                </defs>
              </svg>
              <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}>
                <span style={{ fontSize: '1.5rem', fontWeight: 800, color: '#fff' }}>{progressPercentage}%</span>
                <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)', textAlign: 'center', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Overall</span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', flex: 1, minWidth: '140px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--accent)' }} />
                  <span style={{ color: 'var(--text-muted)' }}>PYQs Solved</span>
                </div>
                <span style={{ fontWeight: 700, color: '#fff' }}>{pyqsSolved}/{totalQuestions}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--success)' }} />
                  <span style={{ color: 'var(--text-muted)' }}>Study Streak</span>
                </div>
                <span style={{ fontWeight: 700, color: '#fff' }}>{stats?.streak || 0} Day{stats?.streak !== 1 ? 's' : ''}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Progress Trend Chart */}
        <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, color: '#fff', fontSize: '1.05rem', fontWeight: 700 }}>Progress Trend</h3>
            <select
              value={trendType}
              onChange={(e) => setTrendType(e.target.value)}
              style={{ background: 'rgba(0,0,0,0.3)', border: '1px solid var(--glass-border)', borderRadius: '6px', color: 'var(--text-muted)', fontSize: '0.75rem', padding: '0.2rem 0.5rem', outline: 'none', cursor: 'pointer' }}
            >
              <option value="day">Day-wise</option>
              <option value="week">Week-wise</option>
              <option value="month">Month-wise</option>
            </select>
          </div>

          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', fontSize: '0.7rem', color: 'var(--text-muted)', marginBottom: '0.5rem', borderBottom: '1px solid rgba(255,255,255,0.03)', paddingBottom: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
              <span style={{ width: '12px', height: '12px', background: 'var(--primary)', borderRadius: '3px' }} />
              <span>Questions Solved ({trendType === 'day' ? 'Daily' : trendType === 'week' ? 'Weekly' : 'Monthly'})</span>
            </div>
          </div>

          <TrendChart />
        </div>
      </div>

      {/* Row 3: Subject-wise progress */}
      <div className="panel" style={{ padding: '1.25rem 1.5rem' }}>
        <h3 style={{ margin: '0 0 1.25rem 0', color: '#fff', fontSize: '1.05rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Layers size={18} color="var(--primary)" />
          Subject-wise Progress
        </h3>
        <div className="db-table-wrapper" style={{ margin: 0 }}>
          <table className="db-table" style={{ fontSize: '0.85rem' }}>
            <thead>
              <tr>
                <th style={{ padding: '0.75rem 0.5rem', width: '40%' }}>Subject / Paper</th>
                <th style={{ padding: '0.75rem 0.5rem', width: '60%' }}>PYQs Solved</th>
              </tr>
            </thead>
            <tbody>
              {tableData.map((row) => (
                <tr key={row.name} style={{ background: row.name === subjectFilter ? 'rgba(157, 78, 221, 0.04)' : 'transparent' }}>
                  <td style={{ padding: '0.85rem 0.5rem', fontWeight: 600, color: '#fff' }}>{row.name}</td>
                  <td style={{ padding: '0.85rem 0.5rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <div style={{ flex: 1, background: 'rgba(255,255,255,0.03)', height: '6px', borderRadius: '3px', overflow: 'hidden' }}>
                        <div style={{ width: `${row.pyqsPct}%`, height: '100%', background: 'var(--accent)', borderRadius: '3px' }} />
                      </div>
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', width: '65px', textAlign: 'right' }}>{row.pyqsSolvedText} ({row.pyqsPct}%)</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}


/* ===========================================================================
   NOTES DASHBOARD COMPONENT
   =========================================================================== */
function NotesDashboard({ subjects }) {
  const [selectedSub, setSelectedSub] = useState(subjects[0] || 'GS 1');
  const [notes, setNotes] = useState([]);
  const [syllabus, setSyllabus] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  // Editing state
  const [editingNoteId, setEditingNoteId] = useState(null);
  const [editingText, setEditingText] = useState('');

  const loadData = async () => {
    setIsLoading(true);
    try {
      // Fetch notes
      const notesRes = await fetch(`${API_BASE}/api/notes?subject=${encodeURIComponent(selectedSub)}`);
      const notesData = await notesRes.json();
      setNotes(notesData);

      // Fetch syllabus
      const syllabusRes = await fetch(`${API_BASE}/api/syllabus?subject=${encodeURIComponent(selectedSub)}`);
      const syllabusData = await syllabusRes.json();
      setSyllabus(syllabusData);
    } catch (err) {
      console.error("Failed to load notes dashboard data:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [selectedSub]);

  const handleEditClick = (note) => {
    setEditingNoteId(note.id);
    setEditingText(note.note_text);
  };

  const handleSaveEdit = async (noteId) => {
    try {
      const res = await fetch(`${API_BASE}/api/notes/${noteId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note_text: editingText })
      });
      if (res.ok) {
        setNotes(prev => prev.map(n => n.id === noteId ? { ...n, note_text: editingText } : n));
        setEditingNoteId(null);
      } else {
        alert("Failed to save edited note.");
      }
    } catch (err) {
      console.error("Failed to edit note:", err);
    }
  };

  const handleDeleteNote = async (noteId) => {
    if (!window.confirm("Are you sure you want to delete this note?")) return;
    try {
      const res = await fetch(`${API_BASE}/api/notes/${noteId}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        setNotes(prev => prev.filter(n => n.id !== noteId));
      } else {
        alert("Failed to delete note.");
      }
    } catch (err) {
      console.error("Failed to delete note:", err);
    }
  };

  const handleDownloadPDF = () => {
    // Create print container
    const printEl = document.createElement('div');
    printEl.style.padding = '20mm';
    printEl.style.color = '#111';
    printEl.style.fontFamily = 'Georgia, serif';
    printEl.style.backgroundColor = '#fff';
    printEl.style.lineHeight = '1.6';

    // Header Title
    const headerTitle = document.createElement('h1');
    headerTitle.innerText = `${selectedSub} Notes - UPSC Toppers Copies`;
    headerTitle.style.borderBottom = '2px solid #2980b9';
    headerTitle.style.paddingBottom = '10px';
    headerTitle.style.color = '#2c3e50';
    headerTitle.style.fontSize = '24px';
    headerTitle.style.fontFamily = 'Helvetica, Arial, sans-serif';
    printEl.appendChild(headerTitle);

    let hasAnyNotes = false;

    // Loop through syllabus mapping
    syllabus.forEach(sec => {
      let hasSecNotes = false;
      const secContainer = document.createElement('div');
      secContainer.style.marginTop = '25px';

      const secHeader = document.createElement('h2');
      secHeader.innerText = `Section: ${sec.section}`;
      secHeader.style.color = '#2980b9';
      secHeader.style.fontSize = '18px';
      secHeader.style.borderBottom = '1px solid #ddd';
      secHeader.style.paddingBottom = '5px';
      secHeader.style.fontFamily = 'Helvetica, Arial, sans-serif';
      secContainer.appendChild(secHeader);

      sec.points.forEach(pt => {
        const ptNotes = notes.filter(n => n.syllabus_section === sec.section && n.syllabus_point === pt);
        if (ptNotes.length > 0) {
          hasSecNotes = true;
          hasAnyNotes = true;

          const ptHeader = document.createElement('h3');
          ptHeader.innerText = pt;
          ptHeader.style.color = '#2c3e50';
          ptHeader.style.fontSize = '13px';
          ptHeader.style.marginTop = '15px';
          ptHeader.style.fontWeight = 'bold';
          ptHeader.style.fontStyle = 'italic';
          secContainer.appendChild(ptHeader);

          const ul = document.createElement('ul');
          ul.style.paddingLeft = '20px';
          ul.style.marginTop = '5px';

          ptNotes.forEach(note => {
            const li = document.createElement('li');
            li.style.marginBottom = '12px';
            li.style.fontSize = '12px';

            const textNode = document.createTextNode(note.note_text + " ");
            li.appendChild(textNode);

            const refSpan = document.createElement('strong');
            const refText = `[${note.candidate_name || 'Topper'}${note.candidate_rank ? `, Rank ${note.candidate_rank}` : ''}${note.candidate_year ? `, ${note.candidate_year}` : ''}]`;
            refSpan.innerText = refText;
            refSpan.style.color = '#7f8c8d';
            refSpan.style.fontFamily = 'Helvetica, Arial, sans-serif';
            li.appendChild(refSpan);

            ul.appendChild(li);
          });
          secContainer.appendChild(ul);
        }
      });

      if (hasSecNotes) {
        printEl.appendChild(secContainer);
      }
    });

    // Check General Notes
    const mappedNoteIds = new Set();
    syllabus.forEach(sec => {
      sec.points.forEach(pt => {
        notes.filter(n => n.syllabus_section === sec.section && n.syllabus_point === pt).forEach(n => mappedNoteIds.add(n.id));
      });
    });

    const generalNotes = notes.filter(n => !mappedNoteIds.has(n.id));
    if (generalNotes.length > 0) {
      hasAnyNotes = true;
      const secContainer = document.createElement('div');
      secContainer.style.marginTop = '25px';

      const secHeader = document.createElement('h2');
      secHeader.innerText = `General & Miscellaneous Notes`;
      secHeader.style.color = '#2980b9';
      secHeader.style.fontSize = '18px';
      secHeader.style.borderBottom = '1px solid #ddd';
      secHeader.style.paddingBottom = '5px';
      secHeader.style.fontFamily = 'Helvetica, Arial, sans-serif';
      secContainer.appendChild(secHeader);

      const ul = document.createElement('ul');
      ul.style.paddingLeft = '20px';
      ul.style.marginTop = '10px';

      generalNotes.forEach(note => {
        const li = document.createElement('li');
        li.style.marginBottom = '12px';
        li.style.fontSize = '12px';

        const textNode = document.createTextNode(note.note_text + " ");
        li.appendChild(textNode);

        const refSpan = document.createElement('strong');
        const refText = `[${note.candidate_name || 'Topper'}${note.candidate_rank ? `, Rank ${note.candidate_rank}` : ''}${note.candidate_year ? `, ${note.candidate_year}` : ''}]`;
        refSpan.innerText = refText;
        refSpan.style.color = '#7f8c8d';
        refSpan.style.fontFamily = 'Helvetica, Arial, sans-serif';
        li.appendChild(refSpan);

        ul.appendChild(li);
      });
      secContainer.appendChild(ul);
      printEl.appendChild(secContainer);
    }

    if (!hasAnyNotes) {
      alert("No notes available to download for this subject.");
      return;
    }

    const opt = {
      margin: [15, 15, 15, 15],
      filename: `${selectedSub.replace(/\s+/g, '_')}_Notes.pdf`,
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: { scale: 2, useCORS: true, letterRendering: true },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
    };

    window.html2pdf().set(opt).from(printEl).save();
  };

  // Check if a point has notes
  const getPointNotes = (secName, ptName) => {
    return notes.filter(n => n.syllabus_section === secName && n.syllabus_point === ptName);
  };

  // Check if a section has any notes in any of its points
  const sectionHasNotes = (sec) => {
    return sec.points.some(pt => getPointNotes(sec.section, pt).length > 0);
  };

  // Find general/unmapped notes
  const getGeneralNotes = () => {
    const mappedNoteIds = new Set();
    syllabus.forEach(sec => {
      sec.points.forEach(pt => {
        notes.filter(n => n.syllabus_section === sec.section && n.syllabus_point === pt).forEach(n => mappedNoteIds.add(n.id));
      });
    });
    return notes.filter(n => !mappedNoteIds.has(n.id));
  };

  const generalNotesList = getGeneralNotes();

  return (
    <div className="dashboard-container" style={{ padding: '1.5rem' }}>
      {/* Page Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
        <div>
          <h2 style={{ margin: 0, color: '#fff', fontSize: '1.5rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <PenTool size={24} color="var(--primary)" />
            Syllabus Notes Repository
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem', margin: '0.25rem 0 0 0' }}>
            Manage study notes captured directly from topper copies organized by syllabus.
          </p>
        </div>

        <button
          className="viewer-btn"
          onClick={handleDownloadPDF}
          style={{
            background: 'linear-gradient(135deg, var(--primary) 0%, var(--secondary) 100%)',
            color: '#fff',
            border: 'none',
            padding: '0.6rem 1.25rem',
            borderRadius: '8px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            cursor: 'pointer',
            boxShadow: 'var(--glow)'
          }}
        >
          <Sparkles size={16} /> Download Notes PDF
        </button>
      </div>

      {/* Subject Tabs */}
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.5rem', flexWrap: 'wrap', borderBottom: '1px solid var(--glass-border)', paddingBottom: '0.75rem' }}>
        {subjects.map(sub => (
          <button
            key={sub}
            onClick={() => setSelectedSub(sub)}
            className={`viewer-btn ${selectedSub === sub ? 'active' : ''}`}
            style={{
              padding: '0.5rem 1rem',
              fontSize: '0.85rem',
              background: selectedSub === sub ? 'var(--primary)' : 'rgba(255, 255, 255, 0.02)',
              color: '#fff',
              border: '1px solid ' + (selectedSub === sub ? 'var(--primary)' : 'var(--glass-border)'),
              borderRadius: '6px'
            }}
          >
            {sub}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '6rem' }}>
          <Loader size={36} className="animate-spin" color="var(--primary)" />
        </div>
      ) : notes.length === 0 ? (
        <div className="pyq-empty-state">
          <div className="pyq-empty-icon">📝</div>
          <div className="pyq-empty-title">No Notes Taken Yet</div>
          <div className="pyq-empty-subtitle">
            Open a topper copy in the split-screen Viewer, select any key sentence, and click "Add to Notes" to start building your study notes.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>

          {/* Syllabus Organized Sections */}
          {syllabus.map((sec, secIdx) => {
            const hasNotes = sectionHasNotes(sec);
            if (!hasNotes) return null; // Only show sections with notes

            return (
              <div key={secIdx} className="section-group" style={{ background: 'rgba(17, 18, 27, 0.2)', padding: '1.5rem', borderRadius: '12px', border: '1px solid var(--glass-border)' }}>
                <h3 style={{ margin: '0 0 1.25rem 0', color: 'var(--warning)', fontSize: '1.15rem', fontWeight: '700', borderBottom: '2px solid rgba(245, 158, 11, 0.2)', paddingBottom: '0.5rem' }}>
                  📂 {sec.section}
                </h3>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                  {sec.points.map((pt, ptIdx) => {
                    const ptNotes = getPointNotes(sec.section, pt);
                    if (ptNotes.length === 0) return null; // Only show points with notes

                    return (
                      <div key={ptIdx} style={{ background: 'rgba(7, 8, 12, 0.3)', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border)' }}>
                        <div style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--accent)', marginBottom: '0.75rem', lineHeight: '1.4' }}>
                          📌 {pt}
                        </div>

                        <ul style={{ paddingLeft: '1.25rem', margin: 0, display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                          {ptNotes.map(note => (
                            <li key={note.id} style={{ color: 'var(--text)', fontSize: '0.92rem', lineHeight: '1.5', listStyleType: 'disc' }}>

                              {/* Inline Edit form */}
                              {editingNoteId === note.id ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.5rem' }}>
                                  <textarea
                                    className="text-input"
                                    value={editingText}
                                    onChange={(e) => setEditingText(e.target.value)}
                                    style={{ width: '100%', minHeight: '80px', color: '#fff', background: 'rgba(0,0,0,0.5)', padding: '8px', border: '1px solid var(--glass-border)', borderRadius: '6px' }}
                                  />
                                  <div style={{ display: 'flex', gap: '0.5rem', alignSelf: 'flex-end' }}>
                                    <button className="viewer-btn" onClick={() => setEditingNoteId(null)} style={{ padding: '0.3rem 0.75rem', fontSize: '0.75rem' }}>Cancel</button>
                                    <button className="viewer-btn" onClick={() => handleSaveEdit(note.id)} style={{ padding: '0.3rem 1rem', fontSize: '0.75rem', background: 'var(--primary)', color: '#fff' }}>Save</button>
                                  </div>
                                </div>
                              ) : (
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                                  <div style={{ flex: 1 }}>
                                    <span>{note.note_text}</span>
                                    {" "}
                                    <a
                                      href={`/viewer?docId=${note.document_id}&page=${note.page_number}&topper=${encodeURIComponent(note.candidate_name)}&rank=${encodeURIComponent(note.candidate_rank)}&year=${encodeURIComponent(note.candidate_year)}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      style={{
                                        color: 'var(--primary)',
                                        fontWeight: 700,
                                        marginLeft: '0.5rem',
                                        textDecoration: 'none',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '0.2rem'
                                      }}
                                      title="Open Topper Copy Reference"
                                    >
                                      [{note.candidate_name || 'Topper'}{note.candidate_rank ? `, Rank ${note.candidate_rank}` : ''}{note.candidate_year ? `, ${note.candidate_year}` : ''}]
                                    </a>
                                  </div>

                                  {/* Edit/Delete Actions */}
                                  <div style={{ display: 'inline-flex', gap: '0.5rem', marginLeft: '0.75rem', flexShrink: 0 }}>
                                    <button
                                      onClick={() => handleEditClick(note)}
                                      style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 0 }}
                                      title="Edit Note"
                                    >
                                      ✏️
                                    </button>
                                    <button
                                      onClick={() => handleDeleteNote(note.id)}
                                      style={{ background: 'transparent', border: 'none', color: 'var(--danger)', cursor: 'pointer', padding: 0 }}
                                      title="Delete Note"
                                    >
                                      🗑️
                                    </button>
                                  </div>
                                </div>
                              )}

                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* General / Unmapped Notes */}
          {generalNotesList.length > 0 && (
            <div className="section-group" style={{ background: 'rgba(17, 18, 27, 0.2)', padding: '1.5rem', borderRadius: '12px', border: '1px solid var(--glass-border)' }}>
              <h3 style={{ margin: '0 0 1.25rem 0', color: 'var(--warning)', fontSize: '1.15rem', fontWeight: '700', borderBottom: '2px solid rgba(245, 158, 11, 0.2)', paddingBottom: '0.5rem' }}>
                📂 General & Miscellaneous Notes
              </h3>

              <div style={{ background: 'rgba(7, 8, 12, 0.3)', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border)' }}>
                <ul style={{ paddingLeft: '1.25rem', margin: 0, display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {generalNotesList.map(note => (
                    <li key={note.id} style={{ color: 'var(--text)', fontSize: '0.92rem', lineHeight: '1.5', listStyleType: 'disc' }}>

                      {editingNoteId === note.id ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.5rem' }}>
                          <textarea
                            className="text-input"
                            value={editingText}
                            onChange={(e) => setEditingText(e.target.value)}
                            style={{ width: '100%', minHeight: '80px', color: '#fff', background: 'rgba(0,0,0,0.5)', padding: '8px', border: '1px solid var(--glass-border)', borderRadius: '6px' }}
                          />
                          <div style={{ display: 'flex', gap: '0.5rem', alignSelf: 'flex-end' }}>
                            <button className="viewer-btn" onClick={() => setEditingNoteId(null)} style={{ padding: '0.3rem 0.75rem', fontSize: '0.75rem' }}>Cancel</button>
                            <button className="viewer-btn" onClick={() => handleSaveEdit(note.id)} style={{ padding: '0.3rem 1rem', fontSize: '0.75rem', background: 'var(--primary)', color: '#fff' }}>Save</button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                          <div style={{ flex: 1 }}>
                            <span>{note.note_text}</span>
                            {" "}
                            <a
                              href={`/viewer?docId=${note.document_id}&page=${note.page_number}&topper=${encodeURIComponent(note.candidate_name)}&rank=${encodeURIComponent(note.candidate_rank)}&year=${encodeURIComponent(note.candidate_year)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{
                                color: 'var(--primary)',
                                fontWeight: 700,
                                marginLeft: '0.5rem',
                                textDecoration: 'none',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.2rem'
                              }}
                              title="Open Topper Copy Reference"
                            >
                              [{note.candidate_name || 'Topper'}{note.candidate_rank ? `, Rank ${note.candidate_rank}` : ''}{note.candidate_year ? `, ${note.candidate_year}` : ''}]
                            </a>
                          </div>

                          <div style={{ display: 'inline-flex', gap: '0.5rem', marginLeft: '0.75rem', flexShrink: 0 }}>
                            <button
                              onClick={() => handleEditClick(note)}
                              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 0 }}
                              title="Edit Note"
                            >
                              ✏️
                            </button>
                            <button
                              onClick={() => handleDeleteNote(note.id)}
                              style={{ background: 'transparent', border: 'none', color: 'var(--danger)', cursor: 'pointer', padding: 0 }}
                              title="Delete Note"
                            >
                              🗑️
                            </button>
                          </div>
                        </div>
                      )}

                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

        </div>
      )}
    </div>
  );
}


/* ===========================================================================
   Parsed Evaluation Result Renderer (Streaming compatible)
   =========================================================================== */
function ParsedEvalResult({ content }) {
  if (!content) return null;

  // We split the raw text into sections based on '### '
  // The first chunk (index 0) will be the Header info (before any '### ')
  const chunks = content.split('### ');
  const headerRaw = chunks[0];
  
  // Extract marks and paper from header (e.g. "**GS1 – 4/10**" or "**Essay – 125/250**")
  let paperMatch = headerRaw.match(/\*\*([A-Za-z0-9\s]+)\s*–/i);
  let marksMatch = headerRaw.match(/–\s*([0-9\.]+)\/([0-9]+)\*\*/);
  let qMatch = headerRaw.match(/\*\*Question:\*\*\s*([\s\S]*?)(?=\*\*|$)/i);
  if (!qMatch) qMatch = headerRaw.match(/\*\*Topic:\*\*\s*([\s\S]*?)(?=\*\*|$)/i);

  const paperName = paperMatch ? paperMatch[1].trim() : 'Evaluation';
  const score = marksMatch ? marksMatch[1].trim() : '?';
  const maxScore = marksMatch ? marksMatch[2].trim() : '?';
  const qText = qMatch ? qMatch[1].trim() : '';

  // Calculate gauge percentage
  let pct = 0;
  let strokeDasharray = "0 251.2";
  if (score !== '?' && maxScore !== '?') {
    pct = (parseFloat(score) / parseFloat(maxScore)) * 100;
    const circumference = 2 * Math.PI * 36; // r=36
    strokeDasharray = `${(pct / 100) * circumference} ${circumference}`;
  }
  const isGood = pct >= 60;
  const isAvg = pct >= 40 && pct < 60;
  const gaugeColor = isGood ? 'var(--success)' : (isAvg ? 'var(--warning)' : 'var(--danger)');

  return (
    <div className="eval-parsed-results">
      {/* Header Card */}
      {marksMatch && (
        <div className="eval-card-header">
          <div className="eval-card-badges">
            <span className="eval-badge paper">{paperName}</span>
            <span className="eval-badge marks">{maxScore} Marks</span>
          </div>
          {qText && (
            <div>
              <div className="eval-q-label">Question</div>
              <div className="eval-q-text">{qText}</div>
            </div>
          )}
        </div>
      )}

      {/* Sections */}
      {chunks.slice(1).map((chunk, idx) => {
        const firstLineEnd = chunk.indexOf('\n');
        const titleLine = firstLineEnd > -1 ? chunk.substring(0, firstLineEnd).trim() : chunk.trim();
        const bodyText = firstLineEnd > -1 ? chunk.substring(firstLineEnd).trim() : '';
        
        const lowerTitle = titleLine.toLowerCase();

        // Overall Performance Card
        if (lowerTitle.includes('overall performance')) {
          return (
            <div key={idx} className="eval-card-overall">
              <div className="eval-score-gauge">
                <svg viewBox="0 0 80 80">
                  <circle className="gauge-bg" cx="40" cy="40" r="36" />
                  <circle 
                    className="gauge-fill" 
                    cx="40" cy="40" r="36" 
                    style={{ stroke: gaugeColor, strokeDasharray }} 
                  />
                </svg>
                <div className="eval-score-value" style={{ color: gaugeColor }}>
                  {score}/{maxScore}
                </div>
              </div>
              <div className="overall-text">
                <h3>Overall Performance</h3>
                <p>{bodyText}</p>
              </div>
            </div>
          );
        }

        // Standard Section Cards (Strengths, Improvements)
        let cardClass = "";
        let TitleIcon = null;
        if (lowerTitle.includes('strengths')) {
          cardClass = "strengths";
        } else if (lowerTitle.includes('areas for improvement')) {
          cardClass = "improvements";
        } else if (titleLine) {
          // Component section like "Introduction - 0.5/1"
          const scoreSplit = titleLine.split('–');
          const compName = scoreSplit[0].trim();
          const compScore = scoreSplit.length > 1 ? scoreSplit[1].trim() : '';

          // For these, we break down the bodyText further by bold markers (Your Answer, Analysis, Suggestions)
          const parts = bodyText.split(/\*\*(.*?)\*\*/);
          
          return (
            <div key={idx} className="eval-component-section">
              <div className="eval-component-heading">
                {compName} {compScore && <span className="score-tag">{compScore}</span>}
              </div>
              
              <div className="eval-component-body">
                {parts.map((p, i) => {
                  if (i % 2 === 1) { // The bold header text
                    const pLower = p.toLowerCase();
                    let partClass = "analysis";
                    if (pLower.includes('your answer')) partClass = "your-answer";
                    else if (pLower.includes('suggestions')) partClass = "suggestions";
                    
                    return (
                      <div key={i} className={`eval-section-card ${partClass}`}>
                        <h4>{p.replace(/[\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF]/g, '').trim()}</h4>
                        <div className={partClass === 'your-answer' ? 'answer-text' : ''}>
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{parts[i+1] || ''}</ReactMarkdown>
                        </div>
                      </div>
                    );
                  }
                  return null; // The text content is handled inside the bold header render
                })}
                {/* Fallback if no bold markers found in streaming yet */}
                {parts.length === 1 && bodyText && (
                  <div className="eval-result-content">
                     <ReactMarkdown remarkPlugins={[remarkGfm]}>{bodyText}</ReactMarkdown>
                  </div>
                )}
              </div>
            </div>
          );
        }

        return (
          <div key={idx} className={`eval-section-card ${cardClass}`}>
            <h4>{titleLine.replace(/[\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF]/g, '').trim()}</h4>
            <div className="eval-result-content">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{bodyText}</ReactMarkdown>
            </div>
          </div>
        );
      })}
      
      {/* If chunks is just 1 (streaming hasn't hit a header yet), just render plain */}
      {chunks.length === 1 && !marksMatch && (
         <div className="eval-result-content">
           <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
         </div>
      )}
    </div>
  );
}

/* ===========================================================================
   AI EVALUATION PORTAL — Evaluate handwritten answers using Gemini Vision
   =========================================================================== */
function AIEvaluationPortal() {
  const [question, setQuestion] = useState('');
  const [images, setImages] = useState([]); // [{file, preview, name, size}]
  const [paper, setPaper] = useState('GS1');
  const [marks, setMarks] = useState('10');
  const [modelName, setModelName] = useState('gemini-2.5-flash');
  const [models, setModels] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [logs, setLogs] = useState([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [showResultView, setShowResultView] = useState(false);
  
  const fileInputRef = useRef(null);
  const resultRef = useRef(null);
  const logRef = useRef(null);
  const abortControllerRef = useRef(null);

  const paperOptions = [
    { value: 'Essay', label: 'Essay' },
    { value: 'GS1', label: 'GS 1 — History, Geography, Society' },
    { value: 'GS2', label: 'GS 2 — Polity, Governance, IR' },
    { value: 'GS3', label: 'GS 3 — Economy, S&T, Environment' },
    { value: 'GS4', label: 'GS 4 — Ethics, Integrity & Aptitude' },
    { value: 'Anthropology', label: 'Anthropology Optional' },
  ];

  // Fetch available Gemini models
  useEffect(() => {
    const fetchModels = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/gemini-models`);
        const data = await res.json();
        if (data && data.length > 0) {
          setModels(data);
        }
      } catch (err) {
        console.error('Failed to fetch Gemini models:', err);
        setModels([
          { name: 'gemini-2.5-flash', display_name: 'Gemini 2.5 Flash' },
          { name: 'gemini-2.5-pro', display_name: 'Gemini 2.5 Pro' },
        ]);
      }
    };
    fetchModels();
  }, []);

  const formatFileSize = (bytes) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
  };

  const addFiles = (files) => {
    const validFiles = Array.from(files).filter(f =>
      f.type.startsWith('image/') || f.type === 'application/pdf'
    );
    const remaining = 15 - images.length;
    const toAdd = validFiles.slice(0, remaining);

    const newImages = toAdd.map(file => ({
      file,
      preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
      name: file.name,
      size: file.size
    }));

    setImages(prev => [...prev, ...newImages]);
  };

  const removeImage = (index) => {
    setImages(prev => {
      const updated = [...prev];
      if (updated[index].preview) URL.revokeObjectURL(updated[index].preview);
      updated.splice(index, 1);
      return updated;
    });
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    addFiles(e.dataTransfer.files);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleFileInput = (e) => {
    if (e.target.files) addFiles(e.target.files);
    e.target.value = '';
  };

  const handleSubmit = async () => {
    if (!question.trim()) { setError('Please enter a question.'); return; }
    if (images.length === 0) { setError('Please upload at least one image.'); return; }
    if (!marks.trim()) { setError('Please enter marks.'); return; }

    setIsLoading(true);
    setResult('');
    setError('');
    setProgress(0);
    setShowResultView(true);
    setLogs([{ time: new Date().toLocaleTimeString(), msg: '🚀 Starting evaluation pipeline...', type: 'log' }]);

    const formData = new FormData();
    formData.append('question', question);
    formData.append('paper', paper);
    formData.append('marks', marks);
    formData.append('model_name', modelName);
    images.forEach(img => formData.append('images', img.file));

    // Create AbortController for this request
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const response = await fetch(`${API_BASE}/api/evaluate-answer`, {
        method: 'POST',
        body: formData,
        signal: controller.signal
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({ detail: 'Server error' }));
        throw new Error(errData.detail || 'Failed to start evaluation');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let accumulated = '';
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          if (buffer) {
            // process any remaining buffer if needed
          }
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop(); // keep the last incomplete line in the buffer

        for (const line of lines) {
          if (!line.trim() || !line.startsWith('data: ')) continue;
          const data = line.slice(6).trim();
          if (data === '[DONE]') {
            setProgress(100);
            setIsLoading(false);
            continue;
          }

          try {
            const parsed = JSON.parse(data);
            
            if (parsed.type === 'error') {
              setError(parsed.message);
              setLogs(prev => [...prev, { time: new Date().toLocaleTimeString(), msg: parsed.message, type: 'error' }]);
              setIsLoading(false);
              return;
            }
            
            if (parsed.type === 'progress') {
              setProgress(parsed.value);
            }
            
            if (parsed.type === 'log') {
              let logType = 'log';
              if (parsed.message.includes('❌')) logType = 'error';
              else if (parsed.message.includes('⚠️')) logType = 'warning';
              
              setLogs(prev => [...prev, { 
                time: new Date().toLocaleTimeString(), 
                msg: parsed.message, 
                type: logType 
              }]);
            }
            
            if (parsed.type === 'text') {
              accumulated += parsed.content;
              setResult(accumulated);
            }
            
            // Legacy fallback if backend doesn't send structured type
            if (parsed.error && !parsed.type) {
              setError(parsed.error);
              setIsLoading(false);
              return;
            }
            if (parsed.text && !parsed.type) {
              const text = parsed.text.replace(/\\n/g, '\n');
              accumulated += text;
              setResult(accumulated);
            }
            
          } catch (parseErr) {
            console.error("Failed to parse SSE JSON:", data, parseErr);
            // skip unparseable chunks
          }
        }
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        setLogs(prev => [...prev, { time: new Date().toLocaleTimeString(), msg: '🛑 Evaluation stopped by user.', type: 'warning' }]);
      } else {
        setError(err.message || 'An unexpected error occurred.');
        setLogs(prev => [...prev, { time: new Date().toLocaleTimeString(), msg: err.message, type: 'error' }]);
      }
    } finally {
      setIsLoading(false);
      abortControllerRef.current = null;
    }
  };

  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      setIsLoading(false);
      setProgress(prev => prev); // freeze progress
      setLogs(prev => [...prev, { time: new Date().toLocaleTimeString(), msg: '🛑 Evaluation stopped by user.', type: 'warning' }]);
    }
  };

  // Scroll result into view as content streams in
  useEffect(() => {
    if (result && resultRef.current) {
      resultRef.current.scrollTop = resultRef.current.scrollHeight;
    }
  }, [result]);

  // Scroll logs to bottom
  useEffect(() => {
    if (logs.length > 0 && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [logs]);

  // Cleanup previews on unmount
  useEffect(() => {
    return () => {
      images.forEach(img => { if (img.preview) URL.revokeObjectURL(img.preview); });
    };
  }, []);

  return (
    <div className="eval-portal">
      {/* Header */}
      {!showResultView && (
        <div className="eval-header">
          <h2><Sparkles size={22} /> AI Answer Evaluation</h2>
          <p>Upload your handwritten answer images and get AI-powered evaluation with detailed feedback</p>
        </div>
      )}

      <div className="eval-layout" style={showResultView ? { display: 'block' } : {}}>
        {/* Left: Form */}
        <div className="eval-form-panel" style={showResultView ? { display: 'none' } : {}}>
          {/* Question */}
          <div className="input-group">
            <label className="input-label">Question</label>
            <textarea
              className="text-input"
              placeholder="Enter your question here"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              id="eval-question-input"
            />
          </div>

          {/* Upload Zone */}
          <div className="input-group">
            <label className="input-label">Upload your handwritten answer for evaluation</label>
            <div
              className={`eval-upload-zone ${isDragOver ? 'dragover' : ''}`}
              onClick={() => fileInputRef.current?.click()}
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              id="eval-upload-zone"
            >
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileInput}
                multiple
                accept="image/*,application/pdf"
                style={{ display: 'none' }}
              />
              <div className="upload-icon">
                <Upload size={24} />
              </div>
              <div className="upload-text">
                <span>Click to upload</span> or drag and drop
              </div>
              <div className="upload-hint">
                PNG, JPG, PDF up to 20MB each (max 15 files)
              </div>
            </div>

            {/* Thumbnails */}
            {images.length > 0 && (
              <div className="eval-thumbnails">
                {images.map((img, i) => (
                  <div key={i} className="eval-thumbnail">
                    {img.preview ? (
                      <img src={img.preview} alt={img.name} />
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-muted)' }}>
                        <FileText size={28} />
                      </div>
                    )}
                    <button
                      className="thumb-remove"
                      onClick={(e) => { e.stopPropagation(); removeImage(i); }}
                      title="Remove"
                    >
                      <X size={12} />
                    </button>
                    <div className="thumb-info">{formatFileSize(img.size)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Paper / Marks / Model Selectors */}
          <div className="eval-form-grid">
            <div className="input-group">
              <label className="input-label">Select Paper</label>
              <select
                className="select-input"
                value={paper}
                onChange={(e) => setPaper(e.target.value)}
                id="eval-paper-select"
              >
                {paperOptions.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>

            <div className="input-group">
              <label className="input-label">Marks</label>
              <input
                type="number"
                className="text-input"
                value={marks}
                onChange={(e) => setMarks(e.target.value)}
                placeholder="e.g. 10, 15, 20, 125"
                min="1"
                id="eval-marks-input"
              />
            </div>

            <div className="input-group eval-form-full">
              <label className="input-label">AI Model</label>
              <select
                className="select-input"
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                id="eval-model-select"
              >
                {models.length > 0 ? (
                  models.map(m => (
                    <option key={m.name} value={m.name}>{m.display_name}</option>
                  ))
                ) : (
                  <>
                    <option value="gemini-2.5-flash">Gemini 2.5 Flash</option>
                    <option value="gemini-2.5-pro">Gemini 2.5 Pro</option>
                  </>
                )}
              </select>
            </div>
          </div>

          {/* Submit */}
          <button
            className="eval-submit-btn"
            onClick={handleSubmit}
            disabled={isLoading || images.length === 0 || !question.trim()}
            id="eval-submit-btn"
          >
            {isLoading ? (
              <><Loader size={18} className="spin" /> Evaluating...</>
            ) : (
              <><Sparkles size={18} /> Get AI Evaluation</>
            )}
          </button>
        </div>

        {/* Right: Result Panel */}
        <div className="eval-result-panel" ref={resultRef} style={showResultView ? { width: '100%', minHeight: '80vh', display: 'block' } : {}}>
          
          {/* Back Button */}
          {showResultView && (
            <div style={{ marginBottom: '1.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <button 
                  onClick={() => setShowResultView(false)}
                  className="eval-back-btn"
                  id="eval-back-btn"
                >
                  <ChevronLeft size={16} /> Back to Evaluation Form
                </button>
                {isLoading && (
                  <button
                    onClick={handleStop}
                    className="eval-stop-btn"
                    id="eval-stop-btn"
                    title="Stop Evaluation"
                  >
                    <Square size={14} /> Stop
                  </button>
                )}
              </div>
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--primary)' }}>
                 <Sparkles size={18} /> Evaluation Results
              </h3>
            </div>
          )}

          {/* Progress & Logs */}
          {showResultView && (isLoading || logs.length > 0) && (
            <div className="eval-progress-section" style={{ marginBottom: '1.5rem' }}>
              <div className="eval-progress-header">
                <span className="eval-progress-label">Evaluation Progress</span>
                <span className="eval-progress-percent">{progress}%</span>
              </div>
              <div className="eval-progress-track">
                <div 
                  className="eval-progress-fill" 
                  style={{ width: `${progress}%` }}
                />
              </div>
              
              <div className="eval-log-console" ref={logRef}>
                {logs.map((log, i) => (
                  <div key={i} className={`eval-log-line ${log.type}`}>
                    <span className="log-time">[{log.time}]</span>
                    <span className="log-msg">{log.msg}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="eval-error">
              <AlertCircle size={18} />
              <div>{error}</div>
            </div>
          )}

          {isLoading && !result && (
            <div className="eval-loading">
              <div className="eval-loading-spinner" />
              <p>Analyzing your handwritten answer...</p>
            </div>
          )}

          {result ? (
             <ParsedEvalResult content={result} />
          ) : !isLoading && !error ? (
            <div className="eval-result-empty">
              <div className="empty-icon-wrap">
                <Sparkles size={28} />
              </div>
              <h3>AI Evaluation Results</h3>
              <p>Upload your answer images and click "Get AI Evaluation" to see detailed feedback here</p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}


export default App;


