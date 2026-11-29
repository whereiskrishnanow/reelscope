import { useState } from 'react';
import { ArrowRight, Copy, ChevronDown } from 'lucide-react';
import type { AnalysisResult, Check, Recommendation, Report } from '../../lib/types';
import { SECTION_META } from '../../lib/options';
import { StatusIcon, TimeChip, useToast } from '../../components/ui';
import { usePlayer } from './player';

export function RecItem({ rec, n, style, flash, defaultOpen }: { rec: Recommendation; n?: number; style: 'steps' | 'brief'; flash?: boolean; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen);
  const p = usePlayer();
  const impactCls = rec.impact === 'high' ? 'chip-bad' : rec.impact === 'medium' ? 'chip-warn' : 'chip-info';
  return (
    <div className={`rec${flash ? ' flash' : ''}`} id={`rec-${rec.id}`}>
      <button type="button" className="rec-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="rec-num" aria-hidden="true">{n ?? '•'}</span>
        <span className="stack gap-4" style={{ flex: 1, minWidth: 0 }}>
          <strong style={{ fontWeight: 600, lineHeight: 1.35 }}>{rec.title}</strong>
          <span className="row-wrap" style={{ gap: 6 }}>
            <span className={`chip ${impactCls}`} style={{ height: 24 }}>{rec.impact[0].toUpperCase() + rec.impact.slice(1)} impact</span>
            <span className="xsmall subtle">{SECTION_META[rec.section].title}</span>
          </span>
        </span>
        <ChevronDown size={18} aria-hidden="true" className="subtle" style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform 160ms', flex: 'none', marginTop: 4 }} />
      </button>
      {open && (
        <div className="rec-body">
          <p className="muted small">{rec.why}</p>
          {style === 'steps' ? (
            <ol className="small">
              {rec.steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          ) : (
            <p className="small" style={{ marginTop: 6 }}>
              <strong>Try:</strong> {rec.steps[0]}
            </p>
          )}
          {rec.t != null && (
            <div style={{ marginTop: 10 }}>
              <button type="button" className="time-chip" onClick={() => p.seek(rec.t!)}>
                ▶ Play at {Math.floor(rec.t / 60)}:{String(Math.floor(rec.t % 60)).padStart(2, '0')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PointList({ items, kind }: { items: Check[]; kind: 'good' | 'bad' }) {
  const p = usePlayer();
  if (!items.length) return <p className="muted small">{kind === 'good' ? 'No standout strengths yet.' : 'Nothing major to fix.'}</p>;
  return (
    <div>
      {items.map((c) => (
        <div className="point" key={c.id}>
          <StatusIcon status={kind === 'good' ? 'pass' : c.status} />
          <div className="stack gap-4" style={{ minWidth: 0, flex: 1 }}>
            <strong style={{ fontWeight: 600, fontSize: '0.9375rem' }}>{c.label}</strong>
            <span className="muted small">{c.detail}</span>
          </div>
          {c.t != null && <TimeChip t={c.t} onSeek={p.seek} label={c.label} />}
        </div>
      ))}
    </div>
  );
}

export function Overview({ r, res, onOpenRec, onAllRecs }: { r: Report; res: AnalysisResult; onOpenRec: (id: string) => void; onAllRecs: () => void }) {
  const p = usePlayer();
  const toast = useToast();
  const concise = r.options.output.detail === 'concise';
  const top = res.recommendations.slice(0, concise ? 3 : 5);
  return (
    <div className="stack gap-16">
      <div className="sw-grid">
        <section className="card card-pad" aria-labelledby="str-h">
          <h2 id="str-h" style={{ marginBottom: 4 }}>Strengths</h2>
          <PointList items={res.strengths} kind="good" />
        </section>
        <section className="card card-pad" aria-labelledby="weak-h">
          <h2 id="weak-h" style={{ marginBottom: 4 }}>Weaknesses</h2>
          <PointList items={res.weaknesses} kind="bad" />
        </section>
      </div>

      <section className="card card-pad" aria-labelledby="recs-h">
        <div className="card-head">
          <h2 id="recs-h">Top {top.length} recommendations</h2>
        </div>
        {top.length ? top.map((rec, i) => <RecItem key={rec.id} rec={rec} n={i + 1} style={r.options.output.recStyle} defaultOpen={i === 0 && !concise} />) : <p className="muted small">No changes needed. This Reel is in great shape.</p>}
        {res.recommendations.length > top.length && (
          <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} onClick={onAllRecs}>
            All {res.recommendations.length} recommendations
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        )}
      </section>

      <section className="card card-pad" aria-labelledby="mom-h">
        <h2 id="mom-h" style={{ marginBottom: 4 }}>Key timestamps</h2>
        {res.moments.map((m, i) => (
          <div className="moment-row" key={i}>
            <TimeChip t={m.t} onSeek={p.seek} label={m.label} />
            <div className="stack gap-4" style={{ flex: 1, minWidth: 0 }}>
              <span className="row" style={{ gap: 6 }}>
                <span className={`dot ${m.kind === 'good' ? 'good' : m.kind === 'warn' ? 'ok' : ''}`} aria-hidden="true" />
                <strong style={{ fontWeight: 600, fontSize: '0.9375rem' }}>{m.label}</strong>
                <span className="sr-only">{m.kind === 'good' ? '(working well)' : m.kind === 'warn' ? '(needs attention)' : ''}</span>
              </span>
              <span className="muted small">{m.detail}</span>
            </div>
            {m.recId && res.recommendations.some((x) => x.id === m.recId) && (
              <button type="button" className="link-btn small" onClick={() => onOpenRec(m.recId!)}>
                Fix
              </button>
            )}
          </div>
        ))}
      </section>

      {res.hooks.length > 0 && (
        <section className="card card-pad" aria-labelledby="hooks-h">
          <div className="card-head">
            <h2 id="hooks-h">Improved hooks</h2>
          </div>
          {r.transcript?.segments[0] && (
            <p className="small muted" style={{ marginBottom: 12 }}>
              Current: <q>{r.transcript.segments[0].text}</q>
            </p>
          )}
          <div className="hook-grid">
            {res.hooks.map((h) => (
              <div className="hook-card" key={h.text}>
                <span className="chip" style={{ alignSelf: 'flex-start', height: 24 }}>{h.angle}</span>
                <q>{h.text}</q>
                {!concise && <span className="small muted">{h.why}</span>}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ alignSelf: 'flex-start', marginLeft: -8 }}
                  onClick={() => {
                    navigator.clipboard?.writeText(h.text).then(() => toast('Hook copied'), () => toast('Copy not available'));
                  }}
                >
                  <Copy size={14} aria-hidden="true" /> Copy
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
