import { Upload, Info } from 'lucide-react';
import type { IgLookup } from '../lib/instagram';
import { fmtNum } from '../lib/format';

export function vsMedian(value: number | null | undefined, median: number | null | undefined): string | null {
  if (value == null || !median) return null;
  const r = value / median;
  if (r >= 1.15) return `${r >= 10 ? Math.round(r) : r.toFixed(1)}× their usual`;
  if (r <= 0.87) return `${Math.round((1 - r) * 100)}% below their usual`;
  return 'about their usual';
}

/** Shown when Instagram finds the Reel but withholds its video file. */
export function NoVideoPanel({ found, onUpload }: { found: IgLookup; onUpload: () => void }) {
  const { reel, account, benchmarks: b } = found;
  const eng = reel.views ? ((reel.likes ?? 0) + (reel.comments ?? 0)) / reel.views : null;
  return (
    <div className="card" role="status" style={{ marginTop: 10, padding: 14, boxShadow: 'none', background: 'var(--surface-2)' }}>
      <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
        <Info size={18} aria-hidden="true" style={{ flex: 'none', marginTop: 2, color: 'var(--text-2)' }} />
        <div className="stack gap-8" style={{ minWidth: 0 }}>
          <strong style={{ fontWeight: 600 }}>Found @{account.username}’s Reel, but Instagram won’t share its video</strong>
          <span className="small muted">
            This happens when a Reel uses licensed music (including Instagram’s audio library) or the creator turned off downloads. Here’s what Instagram does share:
          </span>
          <div className="metric-grid compact" style={{ margin: '4px 0' }}>
            {reel.views != null && (
              <div className="metric" style={{ background: 'var(--surface)' }}>
                <div className="k">Views</div>
                <div className="v">{fmtNum(reel.views)}</div>
                {vsMedian(reel.views, b?.medianViews) && <div className="xsmall subtle">{vsMedian(reel.views, b?.medianViews)}</div>}
              </div>
            )}
            {reel.likes != null && (
              <div className="metric" style={{ background: 'var(--surface)' }}>
                <div className="k">Likes</div>
                <div className="v">{fmtNum(reel.likes)}</div>
                {vsMedian(reel.likes, b?.medianLikes) && <div className="xsmall subtle">{vsMedian(reel.likes, b?.medianLikes)}</div>}
              </div>
            )}
            {reel.comments != null && (
              <div className="metric" style={{ background: 'var(--surface)' }}>
                <div className="k">Comments</div>
                <div className="v">{fmtNum(reel.comments)}</div>
              </div>
            )}
            {eng != null && (
              <div className="metric" style={{ background: 'var(--surface)' }}>
                <div className="k">Engagement</div>
                <div className="v">{(eng * 100).toFixed(1)}%</div>
              </div>
            )}
          </div>
          <span className="small muted">Save the Reel from Instagram and upload it to get the full analysis. These numbers will be added to the report.</span>
          <button type="button" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }} onClick={onUpload}>
            <Upload size={16} aria-hidden="true" /> Upload the video
          </button>
        </div>
      </div>
    </div>
  );
}
