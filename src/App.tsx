import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { ToastProvider } from './components/ui';
import { usePrefs } from './lib/store';
import Dashboard from './pages/Dashboard';
import HistoryPage from './pages/History';
import InstagramPage from './pages/Instagram';
import InsightsPage from './pages/Insights';
import SettingsPage from './pages/Settings';
import ReportPage from './pages/report/Report';
import NotFound from './pages/NotFound';

function useThemeSync() {
  const prefs = usePrefs();
  useEffect(() => {
    const apply = () => {
      const dark = prefs.theme === 'dark' || (prefs.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.querySelector('meta[name="theme-color"]:not([media])')?.remove();
      const m = document.createElement('meta');
      m.name = 'theme-color';
      m.content = dark ? '#111110' : '#f7f7f5';
      document.head.appendChild(m);
    };
    apply();
    if (prefs.theme !== 'system') return;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [prefs.theme]);
  useEffect(() => {
    if (prefs.motion === 'reduce') document.documentElement.dataset.motion = 'reduce';
    else delete document.documentElement.dataset.motion;
  }, [prefs.motion]);
}

export default function App() {
  useThemeSync();
  return (
    <ToastProvider>
      <AppShell>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/new" element={<Navigate to="/" replace />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/library" element={<Navigate to="/history" replace />} />
          <Route path="/instagram" element={<InstagramPage />} />
          <Route path="/insights" element={<InsightsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/report/:id" element={<ReportPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </AppShell>
    </ToastProvider>
  );
}
