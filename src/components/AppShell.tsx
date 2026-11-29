import { useEffect, useRef, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { History, Plus, Settings } from 'lucide-react';
import { useKeyboardOpen } from '../lib/hooks';

export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg width="14" height="14" viewBox="0 0 14 14">
        <path d="M3.5 1.8v10.4L12 7z" fill="currentColor" />
      </svg>
    </span>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const kb = useKeyboardOpen();
  const loc = useLocation();
  const onHome = loc.pathname === '/';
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

      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand" aria-label="ReelScope home">
            <BrandMark />
            <span>ReelScope</span>
          </Link>
          <span className="spacer" />
          <nav className="topnav" aria-label="Main">
            {!onHome && (
              <Link to="/" className="btn btn-primary btn-sm topnav-new">
                <Plus size={16} aria-hidden="true" />
                <span className="hide-xs">New analysis</span>
                <span className="sr-only show-xs-sr">New analysis</span>
              </Link>
            )}
            <NavLink to="/history" className="topnav-link" aria-label="History">
              <History size={20} aria-hidden="true" />
              <span className="hide-xs">History</span>
            </NavLink>
            <NavLink to="/settings" className="topnav-link" aria-label="Settings">
              <Settings size={20} aria-hidden="true" />
              <span className="hide-xs">Settings</span>
            </NavLink>
          </nav>
        </div>
      </header>

      <main id="main" className="main" tabIndex={-1} style={{ outline: 'none' }}>
        {children}
      </main>
    </div>
  );
}
