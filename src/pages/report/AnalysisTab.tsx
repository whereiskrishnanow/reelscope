import { useId, useState, type Dispatch, type SetStateAction } from 'react';
import { FileText, Plus } from 'lucide-react';
import type { ActualMetrics, AnalysisResult, Report, SectionKey } from '../../lib/types';
import { SECTION_META, SECTION_ORDER, langLabel } from '../../lib/options';
import { store } from '../../lib/store';
import { fmtDate, fmtNum } from '../../lib/format';
import { refreshInstagramStats } from '../../lib/jobs';
import { RefreshCw } from 'lucide-react';
import { vsMedian } from '../../components/NoVideoPanel';
import { Accordion, ScorePill, StatusIcon, TimeChip } from '../../components/ui';
import { LoudnessChart, RetentionChart, ShotStrip } from '../../components/charts';
import { usePlayer } from './player';
import { RecItem } from './Overview';
import { TranscriptTab } from './TranscriptTab';

export function AnalysisTab({ r, res, open, setOpen, onOpenSection }: { r: Report; res: AnalysisResult; open: Set<string>; setOpen: Dispatch<SetStateAction<Set<string>>>; onOpenSection: (k: string) => void }) {
  const toggle = (k: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  return (
    <div>
      {SECTION_ORDER.filter((k) => res.sections[k].included || k !== 'performance').map((k) => (
        <Section key={k} k={k} r={r} res={res} open={open.has(k)} onToggle={() => toggle(k)} onTranscript={() => onOpenSection('transcript')} />
      ))}
      <Accordion
        id="sec-transcript"
        title="Transcript"
        subtitle={r.transcript ? `${r.transcript.segments.length} lines · ${r.transcript.spokenLanguages.map(langLabel).join(' + ')}` : 'No speech found yet'}
        open={open.has('transcript')}
        onToggle={() => toggle('transcript')}
      >
        <div style={{ marginTop: 12 }}>
          <TranscriptTab r={r} res={res} />
        </div>
      </Accordion>
    </div>
  );
}

function Section({ k, r, res, open, onToggle, onTranscript }: { k: SectionKey; r: Report; res: AnalysisResult; open: boolean; onToggle: () => void; onTranscript: () => void }) {
  const sec = res.sections[k];
  const p = usePlayer();
  const concise = r.options.output.detail === 'concise';
  const [showPassing, setShowPassing] = useState(!concise);
  const recs = res.recommendations.filter((x) => x.section === k);
  const sig = r.signals!;
  const visibleChecks = sec.checks.filter((c) => showPassing || c.status !== 'pass');

  const addToAnalysis = () => {
    const modules = Array.from(new Set([...r.options.analysis.modules, k]));
    store.updateReport(r.id, { options: { ...r.options, analysis: { ...r.options.analysis, mode: 'custom', modules } } });
  };

  return (
    <Accordion
      id={`sec-${k}`}
      title={sec.title}
      subtitle={sec.included ? (sec.score == null ? 'Needs a transcript' : sec.verdict) : 'Not included in this analysis'}
      right={sec.included && sec.score != null ? <ScorePill score={sec.score} label={sec.title} /> : null}
      open={open}
      onToggle={onToggle}
    >
      <p className="small subtle" style={{ marginTop: 8 }}>{SECTION_META[k].blurb}</p>

      {!sec.included ? (
        <div style={{ marginTop: 12 }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={addToAnalysis}>
            <Plus size={16} aria-hidden="true" /> Add {sec.title.toLowerCase()} to this report
          </button>
        </div>
      ) : sec.score == null ? (
        <div className="callout" style={{ marginTop: 12 }}>
          <FileText size={16} aria-hidden="true" />
          <div className="stack gap-8">
            <span>{sec.unavailable}</span>
            <button type="button" className="link-btn small" style={{ alignSelf: 'flex-start' }} onClick={onTranscript}>
              Open transcript
            </button>
          </div>
        </div>
      ) : (
        <>
          {sec.metrics.length > 0 && (
            <div className="metric-grid">
              {sec.metrics.map((m) => (
                <div className="metric" key={m.label}>
                  <div className="k">{m.label}{m.hint ? <span className="sr-only"> ({m.hint})</span> : null}</div>
                  <div className="v">{m.value}</div>
                </div>
              ))}
            </div>
          )}

          {k === 'pacing' && (
            <div className="stack gap-16" style={{ marginBottom: 16 }}>
              <div>
                <h4 className="small" style={{ fontWeight: 600, marginBottom: 8 }}>Shot lengths</h4>
                <ShotStrip shots={res.shots} duration={sig.duration} onSeek={(t) => p.seek(t)} />
                <p className="xsmall subtle" style={{ marginTop: 4 }}>Hatched blocks are shots longer than 5 seconds. Tap a shot to play it.</p>
              </div>
              <div>
                <h4 className="small" style={{ fontWeight: 600, marginBottom: 8 }}>Predicted retention</h4>
                <RetentionChart data={res.retention} duration={sig.duration} moments={res.moments} current={p.time} onSeek={(t) => p.seek(t)} />
              </div>
            </div>
          )}
          {k === 'audio' && sig.audio && (
            <div style={{ marginBottom: 16 }}>
              <h4 className="small" style={{ fontWeight: 600, marginBottom: 8 }}>Loudness (dBFS)</h4>
              <LoudnessChart db={sig.audio.db} hop={sig.audio.hop} duration={sig.duration} speech={res.speech} onSeek={(t) => p.seek(t)} />
            </div>
          )}
          {k === 'performance' && (
            <>
              <div style={{ marginBottom: 12 }}>
                <h4 className="small" style={{ fontWeight: 600, marginBottom: 8 }}>Predicted retention</h4>
                <RetentionChart data={res.retention} duration={sig.duration} moments={res.moments} current={p.time} onSeek={(t) => p.seek(t)} />
                <p className="xsmall subtle" style={{ marginTop: 6 }}>Modelled from the hook, pacing, dead air and script scores. Add your real numbers below to compare.</p>
              </div>
              <ActualMetricsForm r={r} res={res} />
            </>
          )}

          <h4 className="small" style={{ fontWeight: 600, margin: '4px 0 2px' }}>What we checked</h4>
          {visibleChecks.map((c) => (
            <div className="check-row" key={c.id}>
              <span className="point" style={{ padding: 0 }}>
                <StatusIcon status={c.status} />
              </span>
              <div className="stack gap-4" style={{ flex: 1, minWidth: 0 }}>
                <strong style={{ fontWeight: 580, fontSize: '0.9375rem' }}>{c.label}</strong>
                {!concise || c.status !== 'pass' ? <span className="muted small">{c.detail}</span> : null}
              </div>
              {c.t != null && <TimeChip t={c.t} onSeek={p.seek} label={c.label} />}
            </div>
          ))}
          {sec.checks.some((c) => c.status === 'pass') && (
            <button type="button" className="link-btn small" onClick={() => setShowPassing((s) => !s)}>
              {showPassing ? 'Hide passing checks' : `Show ${sec.checks.filter((c) => c.status === 'pass').length} passing checks`}
            </button>
          )}

          {recs.length > 0 && (
            <>
              <h4 className="small" style={{ fontWeight: 600, margin: '16px 0 8px' }}>How to improve</h4>
              {recs.map((rec) => (
                <RecItem key={rec.id} rec={rec} style={r.options.output.recStyle} />
              ))}
            </>
          )}
        </>
      )}
    </Accordion>
  );
}

type NumKey = 'views' | 'likes' | 'comments' | 'shares' | 'saves' | 'follows' | 'avgWatchSec';
const FIELDS: { key: NumKey; label: string }[] = [
  { key: 'views', label: 'Views' },
  { key: 'likes', label: 'Likes' },
  { key: 'comments', label: 'Comments' },
  { key: 'shares', label: 'Shares' },
  { key: 'saves', label: 'Saves' },
  { key: 'follows', label: 'Follows' },
  { key: 'avgWatchSec', label: 'Avg. watch time (s)' },
];

function ActualMetricsForm({ r, res }: { r: Report; res: AnalysisResult }) {
  const a = r.actual ?? {};
  const fromIg = a.source === 'instagram' || a.source === 'instagram-public';
  const isPublic = a.source === 'instagram-public';
  const bm = a.benchmark;
  const [editing, setEditing] = useState(!r.actual && r.source.kind !== 'instagram');
  const [refreshing, setRefreshing] = useState(false);
  const [igError, setIgError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(FIELDS.map((f) => [f.key, a[f.key] != null ? String(a[f.key]) : ''])));
  const base = useId();
  const views = a.views ?? 0;
  const eng = views ? ((a.likes ?? 0) + (a.comments ?? 0) + (a.shares ?? 0) + (a.saves ?? 0)) / views : null;
  const D = r.signals!.duration;
  const actualView = a.avgWatchSec != null ? Math.min(100, (a.avgWatchSec / D) * 100) : null;

  const save = () => {
    const next: ActualMetrics = { source: 'manual' };
    for (const f of FIELDS) {
      const v = parseFloat(draft[f.key].replace(/,/g, ''));
      if (!isNaN(v) && v >= 0) next[f.key] = v;
    }
    store.updateReport(r.id, { actual: Object.keys(next).length > 1 ? next : undefined });
    setEditing(false);
  };

  return (
    <div className="card" style={{ padding: 14, marginBottom: 12, boxShadow: 'none', background: 'var(--surface-2)' }}>
      <div className="row" style={{ marginBottom: 8 }}>
        <h4 style={{ flex: 1, fontWeight: 600, fontSize: '0.9375rem' }}>
          {isPublic ? `Public stats for @${r.source.kind === 'instagram' ? r.source.username : ''}` : fromIg ? 'Real stats from Instagram' : 'Actual performance'}
          {fromIg && a.fetchedAt && <span className="xsmall subtle" style={{ display: 'block', fontWeight: 400 }}>Updated {fmtDate(a.fetchedAt)} · Instagram can lag up to 48h</span>}
        </h4>
        {r.source.kind === 'instagram' ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={refreshing}
            onClick={async () => {
              setRefreshing(true);
              setIgError(null);
              try {
                await refreshInstagramStats(r.id);
              } catch (e) {
                setIgError((e as Error).message);
              } finally {
                setRefreshing(false);
              }
            }}
          >
            <RefreshCw size={14} aria-hidden="true" className={refreshing ? 'spin' : undefined} /> {fromIg ? 'Refresh' : 'Get stats'}
          </button>
        ) : (
          !editing && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>
              Edit
            </button>
          )
        )}
      </div>
      {igError && <p className="error-text" role="alert" style={{ marginBottom: 8 }}>{igError}</p>}
      {isPublic && bm && bm.sample > 0 && (
        <p className="xsmall subtle" style={{ marginBottom: 8 }}>“Their usual” = median of the account’s {bm.sample} most recent other Reels. Saves, shares and watch time are private to the account owner.</p>
      )}
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <p className="xsmall subtle" style={{ marginBottom: 10 }}>From your platform insights. All fields optional.</p>
          <div className="metric-grid" style={{ margin: '0 0 12px' }}>
            {FIELDS.map((f) => (
              <div className="field" key={f.key}>
                <label htmlFor={`${base}-${f.key}`} className="xsmall" style={{ fontWeight: 600 }}>{f.label}</label>
                <input id={`${base}-${f.key}`} className="input" inputMode="decimal" enterKeyHint="next" value={draft[f.key]} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} autoComplete="off" />
              </div>
            ))}
          </div>
          <div className="row">
            <button type="submit" className="btn btn-primary btn-sm">Save numbers</button>
            {r.actual && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
                Cancel
              </button>
            )}
          </div>
        </form>
      ) : (
        <div className="metric-grid" style={{ margin: 0 }}>
          {a.views != null && <div className="metric" style={{ background: 'var(--surface)' }}><div className="k">Views</div><div className="v">{fmtNum(a.views)}</div>{isPublic && vsMedian(a.views, bm?.medianViews) && <div className="xsmall subtle">{vsMedian(a.views, bm?.medianViews)}</div>}</div>}
          {a.reach != null && <div className="metric" style={{ background: 'var(--surface)' }}><div className="k">Accounts reached</div><div className="v">{fmtNum(a.reach)}</div></div>}
          {isPublic && a.likes != null && <div className="metric" style={{ background: 'var(--surface)' }}><div className="k">Likes</div><div className="v">{fmtNum(a.likes)}</div>{vsMedian(a.likes, bm?.medianLikes) && <div className="xsmall subtle">{vsMedian(a.likes, bm?.medianLikes)}</div>}</div>}
          {isPublic && a.comments != null && <div className="metric" style={{ background: 'var(--surface)' }}><div className="k">Comments</div><div className="v">{fmtNum(a.comments)}</div>{vsMedian(a.comments, bm?.medianComments) && <div className="xsmall subtle">{vsMedian(a.comments, bm?.medianComments)}</div>}</div>}
          {isPublic && a.followers != null && <div className="metric" style={{ background: 'var(--surface)' }}><div className="k">Followers</div><div className="v">{fmtNum(a.followers)}</div></div>}
          {isPublic && a.views != null && a.followers ? <div className="metric" style={{ background: 'var(--surface)' }}><div className="k">Views per follower</div><div className="v">{(a.views / a.followers).toFixed(2)}</div></div> : null}
          {a.skipRate != null && <div className="metric" style={{ background: 'var(--surface)' }}><div className="k">Skip rate</div><div className="v">{a.skipRate.toFixed(0)}%</div></div>}
          {eng != null && <div className="metric" style={{ background: 'var(--surface)' }}><div className="k">Engagement rate</div><div className="v">{(eng * 100).toFixed(1)}%</div></div>}
          {views > 0 && a.saves != null && <div className="metric" style={{ background: 'var(--surface)' }}><div className="k">Save rate</div><div className="v">{((a.saves / views) * 100).toFixed(2)}%</div></div>}
          {views > 0 && a.shares != null && <div className="metric" style={{ background: 'var(--surface)' }}><div className="k">Share rate</div><div className="v">{((a.shares / views) * 100).toFixed(2)}%</div></div>}
          {actualView != null && (
            <div className="metric" style={{ background: 'var(--surface)' }}>
              <div className="k">Avg watch (actual vs. predicted)</div>
              <div className="v">{actualView.toFixed(0)}% <span className="subtle small">vs {res.predicted.avgView.toFixed(0)}%</span></div>
            </div>
          )}
          {views > 0 && a.follows != null && <div className="metric" style={{ background: 'var(--surface)' }}><div className="k">Follows per 1K views</div><div className="v">{((a.follows / views) * 1000).toFixed(1)}</div></div>}
        </div>
      )}
    </div>
  );
}
