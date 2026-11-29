import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useReports } from '../lib/store';
import { AnalyzeForm } from '../components/AnalyzeForm';
import { ReelRow } from '../components/ReelRow';

export default function Dashboard() {
  const reports = useReports();
  const recent = [...reports].sort((a, b) => b.createdAt - a.createdAt).slice(0, 4);

  return (
    <div className="home">
      <div className="home-hero">
        <h1>Analyze a Reel</h1>
        <p className="muted">See what’s working, what to fix, and exactly how to fix it.</p>
      </div>

      <AnalyzeForm />

      {recent.length > 0 && (
        <section className="home-recent" aria-labelledby="recent-h">
          <div className="section-head">
            <h2 id="recent-h">Your Reels</h2>
            <Link to="/history" className="btn btn-ghost btn-sm">
              See all
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
          <div className="card card-pad" style={{ paddingTop: 6, paddingBottom: 6 }}>
            <div className="reel-list">
              {recent.map((r) => (
                <ReelRow key={r.id} r={r} />
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
