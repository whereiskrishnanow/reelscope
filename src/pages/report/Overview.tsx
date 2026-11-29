import { useState } from 'react';
import { Copy, ChevronDown, Play } from 'lucide-react';
import type { AnalysisResult, Check, Recommendation, Report } from '../../lib/types';
import { SECTION_META } from '../../lib/options';
import { fmtTime } from '../../lib/format';
import { StatusIcon, TimeChip, useToast } from '../../components/ui';
import { usePlayer } from './player';

export function RecItem({ rec, n, style, flash, defaultOpen }: { rec: Recommendation; n?: number; style: 'steps' | 'brief'; flash?: boolean; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen);
  const p = usePlayer();
  const impactCls = rec.impact === 'high' ? 'chip-bad' : rec.impact === 'medium' ? 'chip-warn' : 'chip-info';
  const isOpen = open || !!flash;
  return (
    <div className={`rec${flash ? ' flash' : ''}`} id={`rec-${rec.id}`}>
      <button type="button" className="rec-head" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
        <span className="rec-num" aria-hidden="true">{n ?? '•'}</span>
        <span className="stack gap-4" style={{ flex: 1, minWidth: 0 }}>
          <strong style={{ fontWeight: 600, lineHeight: 1.35 }}>{rec.title}</strong>
          <span className="row-wrap" style={{ gap: 6 }}>
            <span className={`chip ${impactCls}`} style={{ height: 24 }}>{rec.impact[0].toUpperCase() + rec.impact.slice(1)} impact</span>
            <span className="xsmall subtle">{SECTION_META[rec.section].title}</span>
          </span>
        </span>
        <ChevronDown size={18} aria-hidden="true" className="subtle" style={{ transform: isOpen ? 'rotate(180deg)' : undefined, transition: 'transform 160ms', flex: 'none', marginTop: 4 }} />
      </button>
      {isOpen && (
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
            <button type="button" className="time-chip" style={{ marginTop: 10 }} onClick={() => p.seek(rec.t!)}>
              <Play size={12} aria-hidden="true" /> Play at {fmtTime(rec.t)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function Fixes({ r, res, flashRec }: { r: Report; res: AnalysisResult; flashRec: string | null }) {
  const [all, setAll] = useState(false);
  const flashedHidden = flashRec && res.recommendations.findIndex((x) => x.id === flashRec) >= 3;
  const list = all || flashedHidden ? res.recommendations : res.recommendations.slice(0, 3);
  return (
    <section className="card card-pad" aria-labelledby="fix-h">
      <h2 id="fix-h" style={{ marginBottom: 12 }}>Fix these first</h2>
      {list.length ? (
        list.map((rec, i) => <RecItem key={rec.id} rec={rec} n={i + 1} style={r.options.output.recStyle} defaultOpen={i === 0} flash={flashRec === rec.id} />)
      ) : (
        <p className="muted small">Nothing important to fix. This Reel is in great shape.</p>
      )}
      {res.recommendations.length > 3 && !flashedHidden && (
        <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} onClick={() => setAll((a) => !a)} aria-expanded={all}>
          {all ? 'Show top 3' : `Show all ${res.recommendations.length} fixes`}
        </button>
      )}
    </section>
  );
}

export function Strengths({ items }: { items: Check[] }) {
  const p = usePlayer();
  if (!items.length) return null;
  return (
    <section className="card card-pad" aria-labelledby="str-h">
      <h2 id="str-h" style={{ marginBottom: 4 }}>What’s working</h2>
      {items.map((c) => (
        <div className="point" key={c.id}>
          <StatusIcon status="pass" />
          <div className="stack gap-4" style={{ minWidth: 0, flex: 1 }}>
            <strong style={{ fontWeight: 600, fontSize: '0.9375rem' }}>{c.label}</strong>
            <span className="muted small">{c.detail}</span>
          </div>
          {c.t != null && <TimeChip t={c.t} onSeek={p.seek} label={c.label} />}
        </div>
      ))}
    </section>
  );
}

export function Hooks({ r, res }: { r: Report; res: AnalysisResult }) {
  const toast = useToast();
  if (!res.hooks.length) return null;
  return (
    <section className="card card-pad" aria-labelledby="hooks-h">
      <h2 id="hooks-h" style={{ marginBottom: 4 }}>Try a stronger hook</h2>
      {r.transcript?.segments[0] && (
        <p className="small muted" style={{ marginBottom: 12 }}>
          You said: <q>{r.transcript.segments[0].text}</q>
        </p>
      )}
      <div className="hook-grid">
        {res.hooks.slice(0, 3).map((h) => (
          <div className="hook-card" key={h.text}>
            <q>{h.text}</q>
            <span className="small muted">{h.angle} · {h.why}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ alignSelf: 'flex-start', marginLeft: -8 }}
              onClick={() => navigator.clipboard?.writeText(h.text).then(() => toast('Hook copied'), () => toast('Copy not available'))}
            >
              <Copy size={14} aria-hidden="true" /> Copy
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
