import { useEffect, useRef, type ReactNode } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import { BarChart3, Home, Library, Plus, Settings, Sparkles } from 'lucide-react';
import { useKeyboardOpen } from '../lib/hooks';

const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/library', label: 'Library', icon: Library },
  { to: '/insights', label: 'Insights', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg width="14" height="14" viewBox="0 0 14 14">
        <path d="M3.5 1.8v10.4L12 7z" fill="currentColor" />
      </svg>
    </span>
  );
}

export function AppShell({ children, topbarAction }: { children: ReactNode; topbarAction?: ReactNode }) {
  const kb = useKeyboardOpen();
  const loc = useLocation();
  useEffect(() => {
    document.documentElement.classList.toggle('keyboard-open', kb);
  }, [kb]);
  const prevPath = useRef(loc.pathname);
  useEffect(() => {
    if (prevPath.current === loc.pathname) return;
    prevPath.current = loc.pathname;
    window.scrollTo({ top: 0 });
    // Move focus to main content for keyboard and screen-reader users on route change.
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [loc.pathname]);

  return (
    <div className="app">
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          // Hash routing owns the URL fragment, so move focus manually.
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        Skip to content
      </a>

      <aside className="sidebar" aria-label="Primary">
        <Link to="/" className="brand">
          <BrandMark />
          ReelScope
        </Link>
        <Link to="/new" className="btn btn-primary btn-block">
          <Plus size={18} aria-hidden="true" />
          Analyze a Reel
        </Link>
        <nav aria-label="Main">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end}>
              <Icon size={18} aria-hidden="true" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="callout" style={{ fontSize: '0.8125rem' }}>
            <Sparkles size={16} aria-hidden="true" />
            <span>Analysis runs in your browser. Videos never leave this device.</span>
          </div>
        </div>
      </aside>

      <header className="topbar">
        <Link to="/" className="brand" aria-label="ReelScope home">
          <BrandMark />
          ReelScope
        </Link>
        <span className="spacer" />
        {topbarAction}
      </header>

      <main id="main" className="main" tabIndex={-1} style={{ outline: 'none' }}>
        {children}
      </main>

      <nav className="bottom-nav" aria-label="Main">
        <NavLink to="/" end>
          <Home size={22} aria-hidden="true" />
          Home
        </NavLink>
        <NavLink to="/library">
          <Library size={22} aria-hidden="true" />
          Library
        </NavLink>
        <NavLink to="/new" className="nav-analyze" aria-label="Analyze a Reel">
          <span className="fab">
            <Plus size={22} aria-hidden="true" />
          </span>
          Analyze
        </NavLink>
        <NavLink to="/insights">
          <BarChart3 size={22} aria-hidden="true" />
          Insights
        </NavLink>
        <NavLink to="/settings">
          <Settings size={22} aria-hidden="true" />
          Settings
        </NavLink>
      </nav>
    </div>
  );
}
