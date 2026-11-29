import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, Film, Loader2, Search } from 'lucide-react';
import { useReports } from '../lib/store';
import { analyseCached } from '../lib/hooks';
import { fmtDate, fmtTime } from '../lib/format';
import { ScorePill, EmptyState } from '../components/ui';
import { sourceLabel, Thumb } from '../components/ReelRow';
import { STEPS } from '../lib/jobs';

type Sort = 'new' | 'old' | 'high' | 'low';
type Filter = 'all' | 'mine' | 'competitor';

export default function HistoryPage() {
  const reports = useReports();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('new');
  const [filter, setFilter] = useState<Filter>('all');

  const rows = useMemo(() => {
    const list = reports
      .filter((r) => (filter === 'all' ? true : filter === 'competitor' ? r.options.analysis.competitor : !r.options.analysis.competitor))
      .filter((r) => r.title.toLowerCase().includes(q.trim().toLowerCase()))
      .map((r) => ({ r, res: analyseCached(r) }));
    const score = (x: (typeof list)[number]) => x.res?.overall ?? -1;
    return list.sort((a, b) => (sort === 'new' ? b.r.createdAt - a.r.createdAt : sort === 'old' ? a.r.createdAt - b.r.createdAt : sort === 'high' ? score(b) - score(a) : score(a) - score(b)));
  }, [reports, q, sort, filter]);

  return (
    <>
      <div className="page-head">
        <div className="titles">
          <h1>History</h1>
          <p className="muted">{reports.length} Reel{reports.length === 1 ? '' : 's'} analyzed.</p>
        </div>
        {reports.filter((r) => r.status === 'done').length >= 2 && (
          <div className="actions">
            <Link to="/insights" className="btn btn-secondary btn-sm">
              <BarChart3 size={16} aria-hidden="true" /> Trends & compare
            </Link>
          </div>
        )}
      </div>

      <div className="card card-pad">
        <div className="lib-toolbar" role="search">
          <div className="search">
            <Search size={18} aria-hidden="true" />
            <label htmlFor="lib-q" className="sr-only">Search Reels</label>
            <input id="lib-q" className="input" type="search" placeholder="Search by title" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" />
          </div>
          {reports.some((r) => r.options.analysis.competitor) && (
            <>
              <label htmlFor="lib-filter" className="sr-only">Show</label>
              <select id="lib-filter" className="select" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
                <option value="all">All Reels</option>
                <option value="mine">My Reels</option>
                <option value="competitor">Competitors</option>
              </select>
            </>
          )}
          <label htmlFor="lib-sort" className="sr-only">Sort</label>
          <select id="lib-sort" className="select" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="new">Newest first</option>
            <option value="old">Oldest first</option>
            <option value="high">Highest score</option>
            <option value="low">Lowest score</option>
          </select>
        </div>

        {rows.length ? (
          <table className="lib">
            <thead>
              <tr>
                <th scope="col">Reel</th>
                <th scope="col">Score</th>
                <th scope="col">Hook</th>
                <th scope="col">Length</th>
                <th scope="col">Source</th>
                <th scope="col">Analyzed</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ r, res }) => (
                <tr key={r.id}>
                  <td className="c-title">
                    <div className="title-cell">
                      <Thumb r={r} />
                      <div className="stack" style={{ minWidth: 0 }}>
                        <Link to={`/report/${r.id}`} className="truncate">{r.title}</Link>
                        {r.options.analysis.competitor && <span className="xsmall subtle">Competitor</span>}
                        {r.status === 'processing' && <span className="xsmall subtle">{STEPS[r.progress?.step ?? 0]}…</span>}
                        {r.status === 'error' && <span className="xsmall" style={{ color: 'var(--bad-text)' }}>Failed</span>}
                      </div>
                    </div>
                  </td>
                  <td className="c-score">{r.status === 'processing' ? <Loader2 size={18} className="spin subtle" aria-label="Analyzing" /> : <ScorePill score={res?.overall ?? null} label={r.title} />}</td>
                  <td className="c-hide-sm tnum">{res?.sections.hook.score ?? '—'}</td>
                  <td className="c-meta tnum">
                    <span className="only-desktop">{fmtTime(r.signals?.duration ?? 0)}</span>
                    <span className="only-mobile">
                      {fmtTime(r.signals?.duration ?? 0)} · {sourceLabel(r)} · {fmtDate(r.createdAt)}
                      {res?.sections.hook.score != null && ` · Hook ${res.sections.hook.score}`}
                    </span>
                  </td>
                  <td className="c-hide-sm">{sourceLabel(r)}</td>
                  <td className="c-hide-sm">{fmtDate(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <EmptyState
            icon={<Film size={24} />}
            title={reports.length ? 'No matches' : 'No Reels yet'}
            body={reports.length ? 'Try a different search or filter.' : 'Analyze your first Reel to start building your library.'}
            action={!reports.length && <Link to="/" className="btn btn-primary">Analyze a Reel</Link>}
          />
        )}
      </div>
    </>
  );
}
