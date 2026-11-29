import { Link } from 'react-router-dom';
import { Loader2, AlertCircle } from 'lucide-react';
import type { Report } from '../lib/types';
import { fmtDate, fmtTime } from '../lib/format';
import { analyseCached } from '../lib/hooks';
import { ScorePill } from './ui';
import { STEPS } from '../lib/jobs';

export function sourceLabel(r: Report): string {
  if (r.source.kind === 'upload') return 'Upload';
  if (r.source.kind === 'url') return r.source.platform;
  if (r.source.kind === 'instagram') return `Instagram · @${r.source.username}`;
  return 'Sample';
}

export function Thumb({ r, lg }: { r: Report; lg?: boolean }) {
  return r.thumb ? <img className={`thumb${lg ? ' lg' : ''}`} src={r.thumb} alt="" loading="lazy" /> : <span className={`thumb${lg ? ' lg' : ''}`} aria-hidden="true" />;
}

export function ReelRow({ r }: { r: Report }) {
  const res = analyseCached(r);
  return (
    <Link to={`/report/${r.id}`} className="reel-item">
      <Thumb r={r} />
      <span className="meta">
        <strong className="clamp-2" style={{ lineHeight: 1.3 }}>{r.title}</strong>
        <span className="subtle small truncate">
          {r.status === 'processing' && r.progress ? `${STEPS[r.progress.step]}…` : r.status === 'error' ? 'Analysis failed' : `${fmtDate(r.createdAt)} · ${fmtTime(r.signals?.duration ?? 0)} · ${sourceLabel(r)}`}
          {r.options.analysis.competitor && ' · Competitor'}
        </span>
      </span>
      {r.status === 'done' && <ScorePill score={res?.overall ?? null} label={r.title} />}
      {r.status === 'processing' && <Loader2 size={18} className="spin subtle" aria-label="Analyzing" />}
      {r.status === 'error' && <AlertCircle size={18} style={{ color: 'var(--bad-text)' }} aria-label="Failed" />}
    </Link>
  );
}
