import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, Lightbulb, Target, Trophy } from 'lucide-react';
import { useReports } from '../lib/store';
import { portfolioInsights, scoredReports, sectionAverages, type Scored } from '../lib/portfolio';
import { SECTION_META, SECTION_ORDER } from '../lib/options';
import { fmtTime } from '../lib/format';
import { EmptyState, Meter, SelectField, Tabs, TabPanel } from '../components/ui';
import { TrendChart } from '../components/charts';
import type { SectionKey } from '../lib/types';

export default function InsightsPage() {
  const reports = useReports();
  const [tab, setTab] = useState<'trends' | 'compare'>('trends');
  const mine = useMemo(() => scoredReports(reports), [reports]);
  const all = useMemo(() => scoredReports(reports, { includeCompetitors: true }), [reports]);

  return (
    <>
      <div className="page-head">
        <div className="titles">
          <h1>Insights</h1>
          <p className="muted">Patterns across your Reels, and side-by-side comparisons.</p>
        </div>
      </div>
      <Tabs idBase="ins" label="Insights views" value={tab} onChange={setTab} tabs={[{ value: 'trends', label: 'Trends' }, { value: 'compare', label: 'Compare' }]} />
      <div style={{ paddingTop: 16 }}>
        {tab === 'trends' ? (
          <TabPanel idBase="ins" value="trends">
            <Trends list={mine} />
          </TabPanel>
        ) : (
          <TabPanel idBase="ins" value="compare">
            <Compare list={all} />
          </TabPanel>
        )}
      </div>
    </>
  );
}

function Trends({ list }: { list: Scored[] }) {
  if (!list.length)
    return (
      <div className="card">
        <EmptyState icon={<BarChart3 size={24} />} title="Nothing to show yet" body="Analyze a Reel and your trends will appear here." action={<Link className="btn btn-primary" to="/new">Analyze a Reel</Link>} />
      </div>
    );
  const sorted = [...list].sort((a, b) => a.r.createdAt - b.r.createdAt);
  const avgs = sectionAverages(list).sort((a, b) => b.avg - a.avg);
  const insights = portfolioInsights(list);
  return (
    <div className="dash-grid">
      <div className="stack gap-16" style={{ minWidth: 0 }}>
        <section className="card card-pad" aria-labelledby="trend-h">
          <h2 id="trend-h" style={{ marginBottom: 4 }}>Overall score over time</h2>
          <p className="small subtle" style={{ marginBottom: 12 }}>Your Reels in the order you analyzed them.</p>
          <TrendChart points={sorted.map((x) => ({ label: x.r.title, v: x.res.overall, date: new Date(x.r.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' }) }))} />
        </section>
        <section className="card card-pad" aria-labelledby="avg-h">
          <h2 id="avg-h" style={{ marginBottom: 12 }}>Average by area</h2>
          <div className="stack gap-12">
            {avgs.map((a) => (
              <div className="dim" key={a.key} style={{ gridTemplateColumns: 'minmax(120px, 160px) 1fr 32px' }}>
                <span className="muted">{SECTION_META[a.key].title}</span>
                <Meter value={a.avg} label={SECTION_META[a.key].title} />
                <b>{a.avg}</b>
              </div>
            ))}
          </div>
        </section>
      </div>
      <section className="card card-pad" aria-labelledby="pat-h">
        <h2 id="pat-h" style={{ marginBottom: 4 }}>What we’re seeing</h2>
        {insights.map((i) => (
          <div className="insight" key={i.id}>
            <span className="ico" aria-hidden="true">{i.kind === 'focus' ? <Target size={16} /> : i.kind === 'win' ? <Trophy size={16} /> : <Lightbulb size={16} />}</span>
            <div className="stack gap-4">
              <strong style={{ fontWeight: 600 }}>{i.title}</strong>
              <span className="muted small">{i.body}</span>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}

function Compare({ list }: { list: Scored[] }) {
  const comp = list.find((x) => x.r.options.analysis.competitor);
  const own = [...list].filter((x) => !x.r.options.analysis.competitor).sort((a, b) => b.r.createdAt - a.r.createdAt);
  const [a, setA] = useState(own[0]?.r.id ?? list[0]?.r.id ?? '');
  const [b, setB] = useState(comp?.r.id ?? list.find((x) => x.r.id !== a)?.r.id ?? '');
  if (list.length < 2)
    return (
      <div className="card">
        <EmptyState icon={<BarChart3 size={24} />} title="Analyze at least two Reels to compare" body="Tip: mark a Reel as a competitor’s in Advanced options to benchmark against it." />
      </div>
    );
  const A = list.find((x) => x.r.id === a) ?? list[0];
  const B = list.find((x) => x.r.id === b) ?? list[1];
  const opts = list.map((x) => ({ value: x.r.id, label: `${x.r.title}${x.r.options.analysis.competitor ? ' (competitor)' : ''}` }));
  const keys = SECTION_ORDER.filter((k) => A.res.sections[k].score != null || B.res.sections[k].score != null);
  const ahead = keys.filter((k) => (B.res.sections[k].score ?? 0) - (A.res.sections[k].score ?? 0) >= 5);

  const metric = (x: Scored) => {
    const s = x.r.signals!;
    return {
      Length: fmtTime(s.duration),
      Shots: String(x.res.shots.length),
      'Avg shot': `${(s.duration / x.res.shots.length).toFixed(1)}s`,
      'First sound': x.res.speech[0] ? `${x.res.speech[0].start.toFixed(1)}s` : '—',
      'Speaking pace': x.res.wpm ? `${x.res.wpm} wpm` : '—',
      'Predicted avg watch': `${x.res.predicted.avgView.toFixed(0)}%`,
    } as Record<string, string>;
  };
  const mA = metric(A);
  const mB = metric(B);

  return (
    <div className="stack gap-16">
      <div className="card card-pad grid-2">
        <SelectField label="Reel A" value={A.r.id} onChange={setA} options={opts} />
        <SelectField label="Reel B" value={B.r.id} onChange={setB} options={opts} />
      </div>
      <div className="dash-grid">
        <section className="card card-pad" aria-labelledby="cmp-h">
          <div className="card-head" style={{ flexWrap: 'wrap' }}>
            <h2 id="cmp-h">Scores</h2>
            <div className="legend">
              <span><i style={{ background: 'var(--series-1)' }} />A · {A.res.overall}</span>
              <span><i style={{ background: 'var(--series-2)' }} />B · {B.res.overall}</span>
            </div>
          </div>
          {keys.map((k: SectionKey) => (
            <div className="cmp-row" key={k}>
              <span className="small muted">{SECTION_META[k].title}</span>
              <div className="cmp-bars">
                {[A, B].map((x, i) => {
                  const v = x.res.sections[k].score;
                  return (
                    <div className="cmp-bar" key={i}>
                      <span className="b" style={{ width: `${v ?? 0}%`, background: i ? 'var(--series-2)' : 'var(--series-1)', minWidth: v ? 4 : 0 }} aria-hidden="true" />
                      <span className="sr-only">{i ? 'B' : 'A'}</span>
                      <span style={{ textAlign: 'right' }}>{v ?? '—'}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
        <div className="stack gap-16" style={{ minWidth: 0 }}>
          <section className="card card-pad" aria-labelledby="cmpm-h">
            <h2 id="cmpm-h" style={{ marginBottom: 8 }}>Side by side</h2>
            {Object.keys(mA).map((k) => (
              <div className="cmp-row" key={k} style={{ gridTemplateColumns: '1fr auto auto', gap: 16 }}>
                <span className="small muted">{k}</span>
                <span className="small tnum" style={{ fontWeight: 600 }}><span className="sr-only">A: </span>{mA[k]}</span>
                <span className="small tnum" style={{ fontWeight: 600, color: 'var(--text-2)' }}><span className="sr-only">B: </span>{mB[k]}</span>
              </div>
            ))}
          </section>
          <section className="card card-pad" aria-labelledby="ahead-h">
            <h2 id="ahead-h" style={{ marginBottom: 8 }}>Where B is ahead</h2>
            {ahead.length ? (
              ahead.map((k) => {
                const win = B.res.sections[k].checks.filter((c) => c.status === 'pass').slice(0, 2);
                return (
                  <div className="insight" key={k}>
                    <span className="ico" aria-hidden="true"><Lightbulb size={16} /></span>
                    <div className="stack gap-4">
                      <strong style={{ fontWeight: 600 }}>{SECTION_META[k].title}: +{(B.res.sections[k].score ?? 0) - (A.res.sections[k].score ?? 0)}</strong>
                      <span className="muted small">{win.length ? win.map((c) => c.label).join(' · ') : 'Stronger overall in this area.'}</span>
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="muted small">Reel A matches or beats B in every area.</p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
