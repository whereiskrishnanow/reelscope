import { Link } from 'react-router-dom';
import { AnalyzeForm } from '../components/AnalyzeForm';
import { useReports } from '../lib/store';

export default function NewAnalysis() {
  const sample = useReports().find((r) => r.source.kind === 'sample' && r.status === 'done');
  return (
    <div style={{ maxWidth: 640, margin: '0 auto' }}>
      <div className="page-head">
        <div className="titles">
          <h1>New analysis</h1>
          <p className="muted">Default settings work for most Reels. Open Advanced options to fine-tune.</p>
        </div>
      </div>
      <AnalyzeForm autoFocus compactTitle />
      {sample && (
        <p className="muted small" style={{ textAlign: 'center', marginTop: 16 }}>
          Just exploring? <Link to={`/report/${sample.id}`}>Open a sample report</Link>
        </p>
      )}
    </div>
  );
}
