import { useState, type PointerEvent } from 'react';
import { useElementWidth } from '../lib/hooks';
import { fmtTime } from '../lib/format';
import type { KeyMoment, Span } from '../lib/types';

const M = { l: 40, r: 10, t: 12, b: 26 };

function timeTicks(duration: number, width: number): number[] {
  const target = Math.max(3, Math.floor(width / 70));
  const steps = [1, 2, 5, 10, 15, 30, 60];
  const step = steps.find((s) => duration / s <= target) ?? 60;
  const out: number[] = [];
  for (let t = 0; t <= duration + 1e-6; t += step) out.push(t);
  return out;
}

interface Tip {
  x: number;
  y: number;
  text: string;
}

export function RetentionChart({ data, duration, moments, current, onSeek, height = 180 }: { data: { t: number; v: number }[]; duration: number; moments: KeyMoment[]; current?: number; onSeek?: (t: number) => void; height?: number }) {
  const [ref, w] = useElementWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const iw = Math.max(10, w - M.l - M.r);
  const ih = height - M.t - M.b;
  const x = (t: number) => M.l + (t / duration) * iw;
  const y = (v: number) => M.t + (1 - v / 100) * ih;
  const line = data.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const area = `${line}L${x(data[data.length - 1]?.t ?? 0)},${y(0)}L${x(0)},${y(0)}Z`;
  const at = (t: number) => data.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a), data[0]);
  const move = (e: PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = Math.max(0, Math.min(duration, ((e.clientX - r.left) / r.width) * duration));
    const p = at(t);
    setTip({ x: x(p.t), y: y(p.v), text: `${fmtTime(p.t)} · ${p.v.toFixed(0)}% still watching` });
  };
  return (
    <div className="chart" ref={ref}>
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={`Predicted audience retention over ${Math.round(duration)} seconds, ending at ${data[data.length - 1]?.v.toFixed(0)}%`}>
          <g className="axis">
            {[0, 50, 100].map((v) => (
              <g key={v}>
                <line className={v === 0 ? 'baseline' : 'gridline'} x1={M.l} x2={M.l + iw} y1={y(v)} y2={y(v)} />
                <text x={M.l - 8} y={y(v) + 4} textAnchor="end">{v}%</text>
              </g>
            ))}
            {timeTicks(duration, iw).map((t) => (
              <text key={t} x={x(t)} y={height - 6} textAnchor={t === 0 ? 'start' : 'middle'}>{fmtTime(t)}</text>
            ))}
          </g>
          <path d={area} fill="var(--series-1)" opacity={0.1} />
          <path d={line} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" />
          {moments.filter((m) => m.kind === 'warn').map((m, i) => {
            const p = at(m.t);
            return <circle key={i} cx={x(p.t)} cy={y(p.v)} r={4.5} fill="var(--warn)" stroke="var(--surface)" strokeWidth={2} />;
          })}
          {current != null && current > 0 && <line x1={x(current)} x2={x(current)} y1={M.t} y2={M.t + ih} stroke="var(--text-2)" strokeWidth={1} strokeDasharray="3 3" />}
          {tip && (
            <>
              <line x1={tip.x} x2={tip.x} y1={M.t} y2={M.t + ih} stroke="var(--text-3)" strokeWidth={1} />
              <circle cx={tip.x} cy={tip.y} r={5} fill="var(--series-1)" stroke="var(--surface)" strokeWidth={2} />
            </>
          )}
          <rect
            x={M.l}
            y={M.t}
            width={iw}
            height={ih}
            fill="transparent"
            style={{ cursor: onSeek ? 'pointer' : 'default', touchAction: 'pan-y' }}
            onPointerMove={move}
            onPointerDown={move}
            onPointerLeave={() => setTip(null)}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              onSeek?.(((e.clientX - r.left) / r.width) * duration);
            }}
          />
        </svg>
      )}
      {tip && <div className="chart-tip" style={{ left: Math.min(Math.max(tip.x, 90), w - 90), top: tip.y }}>{tip.text}</div>}
      <table className="sr-only">
        <caption>Predicted retention by second</caption>
        <tbody>
          {data.filter((_, i) => i % 4 === 0).map((p) => (
            <tr key={p.t}><td>{fmtTime(p.t)}</td><td>{p.v.toFixed(0)}%</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LoudnessChart({ db, hop, duration, speech, height = 140, onSeek }: { db: number[]; hop: number; duration: number; speech: Span[]; height?: number; onSeek?: (t: number) => void }) {
  const [ref, w] = useElementWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const iw = Math.max(10, w - M.l - M.r);
  const ih = height - M.t - M.b;
  const lo = -60;
  const y = (v: number) => M.t + (1 - (Math.max(lo, Math.min(0, v)) - lo) / -lo) * ih;
  const bars = Math.max(10, Math.floor(iw / 4));
  const per = Math.max(1, Math.ceil(db.length / bars));
  const pts: { t: number; v: number }[] = [];
  for (let i = 0; i < db.length; i += per) {
    const chunk = db.slice(i, i + per);
    const p = chunk.reduce((a, v) => a + Math.pow(10, v / 10), 0) / chunk.length;
    pts.push({ t: i * hop, v: 10 * Math.log10(p) });
  }
  const bw = Math.max(1, iw / pts.length - 1.5);
  return (
    <div className="chart" ref={ref}>
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label="Audio loudness over time in dBFS">
          <g className="axis">
            {[0, -20, -40, -60].map((v) => (
              <g key={v}>
                <line className={v === -60 ? 'baseline' : 'gridline'} x1={M.l} x2={M.l + iw} y1={y(v)} y2={y(v)} />
                <text x={M.l - 8} y={y(v) + 4} textAnchor="end">{v}</text>
              </g>
            ))}
            {timeTicks(duration, iw).map((t) => (
              <text key={t} x={M.l + (t / duration) * iw} y={height - 6} textAnchor={t === 0 ? 'start' : 'middle'}>{fmtTime(t)}</text>
            ))}
          </g>
          <rect x={M.l} width={iw} y={y(-12)} height={y(-24) - y(-12)} fill="var(--good)" opacity={0.08} />
          {pts.map((p, i) => {
            const bx = M.l + (p.t / duration) * iw;
            const top = y(p.v);
            const h = Math.max(0, y(lo) - top);
            const inSpeech = speech.some((s) => p.t >= s.start && p.t < s.end);
            return <rect key={i} x={bx} y={top} width={bw} height={h} rx={Math.min(2, bw / 2)} fill="var(--series-1)" opacity={inSpeech ? 1 : 0.35} />;
          })}
          <rect
            x={M.l}
            y={M.t}
            width={iw}
            height={ih}
            fill="transparent"
            style={{ cursor: onSeek ? 'pointer' : 'default', touchAction: 'pan-y' }}
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const t = ((e.clientX - r.left) / r.width) * duration;
              const p = pts.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a), pts[0]);
              setTip({ x: M.l + (p.t / duration) * iw, y: y(p.v), text: `${fmtTime(p.t)} · ${p.v.toFixed(0)} dBFS` });
            }}
            onPointerLeave={() => setTip(null)}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              onSeek?.(((e.clientX - r.left) / r.width) * duration);
            }}
          />
        </svg>
      )}
      {tip && <div className="chart-tip" style={{ left: Math.min(Math.max(tip.x, 70), w - 70), top: tip.y }}>{tip.text}</div>}
      <div className="legend" style={{ marginTop: 6 }}>
        <span><i style={{ background: 'var(--series-1)' }} />Speech</span>
        <span><i style={{ background: 'var(--series-1)', opacity: 0.35 }} />Between lines</span>
        <span><i style={{ background: 'var(--good)', opacity: 0.25 }} />Target voice range (−24 to −12)</span>
      </div>
    </div>
  );
}

/** Proportional strip of shots. Long shots are labelled, not just coloured. */
export function ShotStrip({ shots, duration, onSeek }: { shots: Span[]; duration: number; onSeek?: (t: number) => void }) {
  const [ref, w] = useElementWidth<HTMLDivElement>();
  const h = 40;
  return (
    <div className="chart" ref={ref}>
      {w > 0 && (
        <svg width={w} height={h + 22} role="img" aria-label={`${shots.length} shots. Longest ${Math.max(...shots.map((s) => s.end - s.start)).toFixed(1)} seconds.`}>
          <defs>
            <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="var(--warn)" opacity="0.25" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="var(--warn)" strokeWidth="2" />
            </pattern>
          </defs>
          {shots.map((s, i) => {
            const x = (s.start / duration) * w;
            const sw = Math.max(2, ((s.end - s.start) / duration) * w - 2);
            const long = s.end - s.start > 5;
            return (
              <g key={i} style={{ cursor: onSeek ? 'pointer' : undefined }} onClick={() => onSeek?.(s.start)}>
                <title>{`Shot ${i + 1}: ${fmtTime(s.start)}–${fmtTime(s.end)} (${(s.end - s.start).toFixed(1)}s)`}</title>
                <rect x={x} y={0} width={sw} height={h} rx={4} fill={long ? 'url(#hatch)' : 'var(--series-1)'} opacity={long ? 1 : 0.85} />
                {sw > 34 && (
                  <text x={x + sw / 2} y={h / 2 + 4} textAnchor="middle" fontSize="12" fontWeight="600" fill={long ? 'var(--text)' : '#fff'}>
                    {(s.end - s.start).toFixed(1)}s
                  </text>
                )}
              </g>
            );
          })}
          <g className="axis">
            {timeTicks(duration, w).map((t) => (
              <text key={t} x={Math.min(w - 14, (t / duration) * w)} y={h + 18} textAnchor={t === 0 ? 'start' : 'middle'}>{fmtTime(t)}</text>
            ))}
          </g>
        </svg>
      )}
    </div>
  );
}

export function TrendChart({ points, height = 180 }: { points: { label: string; v: number; date: string }[]; height?: number }) {
  const [ref, w] = useElementWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const iw = Math.max(10, w - M.l - M.r - 8);
  const ih = height - M.t - M.b;
  const n = points.length;
  const x = (i: number) => M.l + 8 + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => M.t + (1 - v / 100) * ih;
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.v)}`).join('');
  return (
    <div className="chart" ref={ref}>
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={`Overall score across ${n} Reels`}>
          <g className="axis">
            {[0, 50, 100].map((v) => (
              <g key={v}>
                <line className={v === 0 ? 'baseline' : 'gridline'} x1={M.l} x2={w - M.r} y1={y(v)} y2={y(v)} />
                <text x={M.l - 8} y={y(v) + 4} textAnchor="end">{v}</text>
              </g>
            ))}
            {points.map((p, i) => (n <= 6 || i % Math.ceil(n / 6) === 0 ? <text key={i} x={x(i)} y={height - 6} textAnchor="middle">{p.date}</text> : null))}
          </g>
          <path d={d} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" />
          {points.map((p, i) => (
            <g key={i}>
              <circle cx={x(i)} cy={y(p.v)} r={hover === i ? 6 : 4.5} fill="var(--series-1)" stroke="var(--surface)" strokeWidth={2} />
              <rect x={x(i) - 16} y={M.t} width={32} height={ih} fill="transparent" onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} onPointerLeave={() => setHover(null)} />
            </g>
          ))}
        </svg>
      )}
      {hover != null && points[hover] && (
        <div className="chart-tip" style={{ left: Math.min(Math.max(x(hover), 100), w - 100), top: y(points[hover].v) }}>
          {points[hover].label}: <strong>{points[hover].v}</strong>
        </div>
      )}
      <table className="sr-only">
        <caption>Overall score by Reel</caption>
        <tbody>{points.map((p, i) => <tr key={i}><td>{p.label}</td><td>{p.date}</td><td>{p.v}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
