import { Link } from 'react-router-dom';
import { ArrowRight, Film, Lightbulb, Target, TrendingUp, Trophy } from 'lucide-react';
import { useMemo } from 'react';
import { useReports, usePrefs } from '../lib/store';
import { greeting } from '../lib/format';
import { AnalyzeForm } from '../components/AnalyzeForm';
import { ReelRow } from '../components/ReelRow';
import { EmptyState } from '../components/ui';
import { portfolioInsights, scoredReports, sectionAverages } from '../lib/portfolio';
import { SECTION_META } from '../lib/options';

export default function Dashboard() {
  const reports = useReports();
  const prefs = usePrefs();
  const mine = useMemo(() => scoredReports(reports), [reports]);
  const insights = useMemo(() => portfolioInsights(mine).slice(0, 3), [mine]);
  const recent = [...reports].sort((a, b) => b.createdAt - a.createdAt).slice(0, 5);

  const avg = mine.length ? Math.round(mine.reduce((a, x) => a + x.res.overall, 0) / mine.length) : null;
  const sorted = [...mine].sort((a, b) => a.r.createdAt - b.r.createdAt);
  const last = sorted[sorted.length - 1];
  const prevAvg = sorted.length > 1 ? Math.round(sorted.slice(0, -1).reduce((a, x) => a + x.res.overall, 0) / (sorted.length - 1)) : null;
  const delta = last && prevAvg != null ? last.res.overall - prevAvg : null;
  const hookVals = mine.map((x) => x.res.sections.hook.score).filter((v): v is number => v != null);
  const hookAvg = hookVals.length ? Math.round(hookVals.reduce((a, b) => a + b, 0) / hookVals.length) : null;
  const weakest = sectionAverages(mine).sort((a, b) => a.avg - b.avg)[0];

  return (
    <>
      <div className="page-head">
        <div className="titles">
          <h1>{greeting()}{prefs.name ? `, ${prefs.name}` : ''}</h1>
          <p className="muted">Upload a Reel to see what’s working, what to fix, and how to fix it.</p>
        </div>
      </div>

      <div className="dash-grid">
        <div className="stack gap-16" style={{ minWidth: 0 }}>
          <AnalyzeForm />

          <section aria-labelledby="stats-h">
            <h2 id="stats-h" className="sr-only">Your numbers</h2>
            <div className="stat-grid">
              <div className="card stat">
                <span className="k">Reels analyzed</span>
                <span className="v">{mine.length}</span>
                <span className="d">{reports.filter((r) => r.options.analysis.competitor).length} competitor</span>
              </div>
              <div className="card stat">
                <span className="k">Average score</span>
                <span className="v">{avg ?? '—'}</span>
                <span className="d">{delta == null ? 'Across your Reels' : `Latest ${delta >= 0 ? '+' : '−'}${Math.abs(delta)} vs. average`}</span>
              </div>
              <div className="card stat">
                <span className="k">Average hook</span>
                <span className="v">{hookAvg ?? '—'}</span>
                <span className="d">First 3 seconds</span>
              </div>
              <div className="card stat">
                <span className="k">Focus area</span>
                <span className="v" style={{ fontSize: '1.125rem', paddingTop: 4 }}>{weakest ? SECTION_META[weakest.key].title : '—'}</span>
                <span className="d">{weakest ? `Avg ${weakest.avg}` : 'Analyze a Reel'}</span>
              </div>
            </div>
          </section>
        </div>

        <div className="stack gap-16 dash-side" style={{ minWidth: 0 }}>
          <section className="card card-pad" aria-labelledby="recent-h">
            <div className="card-head">
              <h2 id="recent-h">Recent Reels</h2>
              {reports.length > 0 && (
                <Link to="/library" className="btn btn-ghost btn-sm">
                  View all
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              )}
            </div>
            {recent.length ? (
              <div className="reel-list">
                {recent.map((r) => (
                  <ReelRow key={r.id} r={r} />
                ))}
              </div>
            ) : (
              <EmptyState icon={<Film size={24} />} title="No Reels yet" body="Your analyzed Reels will show up here." />
            )}
          </section>

          <section className="card card-pad" aria-labelledby="ai-h">
            <div className="card-head">
              <h2 id="ai-h">Insights</h2>
              {insights.length > 0 && (
                <Link to="/insights" className="btn btn-ghost btn-sm">
                  More
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              )}
            </div>
            {insights.length ? (
              <div>
                {insights.map((i) => (
                  <div className="insight" key={i.id}>
                    <span className="ico" aria-hidden="true">
                      {i.kind === 'focus' ? <Target size={16} /> : i.kind === 'win' ? <Trophy size={16} /> : i.id === 'length' ? <TrendingUp size={16} /> : <Lightbulb size={16} />}
                    </span>
                    <div className="stack gap-4" style={{ minWidth: 0 }}>
                      <strong style={{ fontWeight: 600 }}>{i.title}</strong>
                      <span className="muted small">{i.body}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted small">Insights appear after your first analysis.</p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
