import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pause, Play, ChevronUp } from 'lucide-react';
import type { AnalysisResult, KeyMoment, Report } from '../../lib/types';
import { getVideoSrc } from '../../lib/jobs';
import { buildCues, toVtt } from '../../lib/subtitles';
import { fmtTime } from '../../lib/format';
import { langLabel } from '../../lib/options';
import { useMedia } from '../../lib/hooks';

interface PlayerApi {
  videoRef: React.RefObject<HTMLVideoElement>;
  time: number;
  playing: boolean;
  duration: number;
  seek: (t: number, play?: boolean) => void;
  toggle: () => void;
  visible: boolean;
  setVisibleEl: (el: HTMLElement | null) => void;
  scrollToPlayer: () => void;
}

const Ctx = createContext<PlayerApi | null>(null);
export const usePlayer = () => useContext(Ctx)!;

export function PlayerProvider({ duration, children }: { duration: number; children: ReactNode }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [visible, setVisible] = useState(true);
  const [el, setVisibleEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.25 });
    io.observe(el);
    // Scroll fallback for browsers/contexts where IO callbacks are throttled.
    const onScroll = () => {
      const r = el.getBoundingClientRect();
      setVisible(r.bottom > 120 && r.top < window.innerHeight - 80);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      io.disconnect();
      window.removeEventListener('scroll', onScroll);
    };
  }, [el]);

  const seek = useCallback((t: number, play = true) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, Math.min(t, (v.duration || duration) - 0.05));
    setTime(v.currentTime);
    if (play) v.play().catch(() => undefined);
  }, [duration]);
  const toggle = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => undefined);
    else v.pause();
  }, []);
  const scrollToPlayer = useCallback(() => el?.scrollIntoView({ behavior: 'smooth', block: 'start' }), [el]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let raf = 0;
    const tick = () => {
      setTime(v.currentTime);
      if (!v.paused) raf = requestAnimationFrame(tick);
    };
    const onPlay = () => {
      setPlaying(true);
      raf = requestAnimationFrame(tick);
    };
    const onPause = () => {
      setPlaying(false);
      cancelAnimationFrame(raf);
      setTime(v.currentTime);
    };
    const onSeek = () => setTime(v.currentTime);
    v.addEventListener('timeupdate', onSeek);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    v.addEventListener('ended', onPause);
    v.addEventListener('seeked', onSeek);
    return () => {
      cancelAnimationFrame(raf);
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
      v.removeEventListener('ended', onPause);
      v.removeEventListener('seeked', onSeek);
      v.removeEventListener('timeupdate', onSeek);
    };
  });

  const api = useMemo(() => ({ videoRef, time, playing, duration, seek, toggle, visible, setVisibleEl, scrollToPlayer }), [time, playing, duration, seek, toggle, visible, scrollToPlayer]);
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function VideoPanel({ report, result, onOpenRec }: { report: Report; result: AnalysisResult; onOpenRec: (id: string) => void }) {
  const p = usePlayer();
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  const [selected, setSelected] = useState<number | null>(null);
  const tr = report.transcript;
  const subs = report.options.output.subtitles;
  const view = report.options.language.transcriptView;
  const pref = report.options.language.translation;

  useEffect(() => {
    let cancelled = false;
    let blobUrl: string | null = null;
    getVideoSrc(report).then((s) => {
      if (s?.startsWith('blob:')) blobUrl = s;
      if (cancelled) {
        if (blobUrl) URL.revokeObjectURL(blobUrl);
        return;
      }
      setSrc(s);
    });
    return () => {
      cancelled = true;
      // Revoke after the <video> has let go of the URL.
      if (blobUrl) setTimeout(() => URL.revokeObjectURL(blobUrl!), 0);
    };
  }, [report.id, report.videoUrl, report.hasBlob]); // eslint-disable-line react-hooks/exhaustive-deps

  const [tracks, setTracks] = useState<{ lang: string; label: string; url: string }[]>([]);
  useEffect(() => {
    if (!tr) return setTracks([]);
    const langs = ['original', ...tr.translationLanguages.filter((l) => !(tr.spokenLanguages.length === 1 && tr.spokenLanguages[0] === l))];
    const next = langs.map((l) => ({
      lang: l,
      label: l === 'original' ? `Original (${tr.spokenLanguages.map(langLabel).join(' + ')})` : langLabel(l),
      url: URL.createObjectURL(new Blob([toVtt(buildCues(tr.segments, l, subs))], { type: 'text/vtt' })),
    }));
    setTracks(next);
    return () => next.forEach((t) => setTimeout(() => URL.revokeObjectURL(t.url), 0));
  }, [tr, subs]);
  const defaultTrack = view === 'translation' && tracks.some((t) => t.lang === pref) ? pref : 'original';

  const D = p.duration;
  const moment: KeyMoment | null = selected != null ? result.moments[selected] : null;
  // Spread markers that would overlap so each stays tappable (min ~5% apart).
  const markPos = result.moments.reduce<number[]>((acc, m) => {
    const raw = Math.min(97, Math.max(3, (m.t / D) * 100));
    acc.push(acc.length && raw - acc[acc.length - 1] < 5 ? Math.min(97, acc[acc.length - 1] + 5) : raw);
    return acc;
  }, []);

  const onTrack = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('.timeline-mark')) return;
    const r = e.currentTarget.getBoundingClientRect();
    p.seek(((e.clientX - r.left) / r.width) * D, false);
  };

  return (
    <div ref={p.setVisibleEl}>
      <div className="player">
        {src === undefined ? (
          <div className="player-poster" aria-busy="true">Loading video…</div>
        ) : src === null ? (
          <div className="player-poster">
            <div className="stack gap-8" style={{ alignItems: 'center' }}>
              {report.thumb && <img src={report.thumb} alt="" style={{ width: 90, borderRadius: 8, opacity: 0.6 }} />}
              <span>The original video isn’t stored on this device, so playback is unavailable. The analysis is still complete.</span>
            </div>
          </div>
        ) : (
          <video ref={p.videoRef} src={src} poster={report.thumb} controls playsInline preload="metadata" crossOrigin="anonymous" aria-label={`Video: ${report.title}`}>
            {tracks.map((t) => (
              <track key={t.lang} kind="subtitles" src={t.url} srcLang={t.lang === 'original' ? tr?.spokenLanguages[0] : t.lang} label={t.label} default={t.lang === defaultTrack} />
            ))}
          </video>
        )}
      </div>

      <div className="timeline">
        <div className="row xsmall subtle" style={{ justifyContent: 'space-between', marginBottom: 2 }}>
          <span>Key moments</span>
          <span className="mono">
            {fmtTime(p.time)} / {fmtTime(D)}
          </span>
        </div>
        <div className="timeline-track" onPointerDown={onTrack} role="group" aria-label="Timeline with key moments">
          <div className="timeline-bar" aria-hidden="true">
            <span className="played" style={{ width: `${(p.time / D) * 100}%` }} />
            {result.shots.slice(1).map((s, i) => (
              <span key={i} className="cut" style={{ left: `${(s.start / D) * 100}%` }} />
            ))}
          </div>
          {result.moments.map((m, i) => (
            <button
              key={i}
              type="button"
              className={`timeline-mark ${m.kind}`}
              style={{ left: `${markPos[i]}%` }}
              aria-pressed={selected === i}
              aria-label={`${fmtTime(m.t)} ${m.label}`}
              onClick={() => {
                setSelected(selected === i ? null : i);
                p.seek(m.t, false);
              }}
            >
              <i />
            </button>
          ))}
        </div>
        {moment && (
          <div className="moment-pop" role="status">
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <span className={`dot ${moment.kind === 'good' ? 'good' : moment.kind === 'warn' ? 'ok' : ''}`} style={{ marginTop: 7 }} aria-hidden="true" />
              <div className="stack gap-4" style={{ flex: 1, minWidth: 0 }}>
                <strong className="small">
                  <span className="mono">{fmtTime(moment.t)}</span> · {moment.label}
                </strong>
                <span className="small muted">{moment.detail}</span>
              </div>
            </div>
            <div className="row" style={{ marginTop: 8, gap: 6 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => p.seek(moment.t)}>
                <Play size={14} aria-hidden="true" /> Play from here
              </button>
              {moment.recId && result.recommendations.some((r) => r.id === moment.recId) && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenRec(moment.recId!)}>
                  See the fix
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function MiniPlayer({ report }: { report: Report }) {
  const p = usePlayer();
  const wide = useMedia('(min-width: 768px)');
  if (wide || p.visible || (!p.playing && p.time === 0)) return null;
  const seg = report.transcript?.segments.find((s) => p.time >= s.start && p.time < s.end + 0.3);
  return (
    <div className="mini-player" role="region" aria-label="Mini player">
      <button type="button" className="icon-btn" onClick={p.toggle} aria-label={p.playing ? 'Pause' : 'Play'}>
        {p.playing ? <Pause size={20} /> : <Play size={20} />}
      </button>
      <div className="mp-text">
        <span className="small truncate" style={{ fontWeight: 560 }}>{seg ? seg.text : report.title}</span>
        <span className="xsmall subtle mono">
          {fmtTime(p.time)} / {fmtTime(p.duration)}
        </span>
      </div>
      <button type="button" className="btn btn-ghost btn-sm" onClick={p.scrollToPlayer}>
        <ChevronUp size={16} aria-hidden="true" />
        Video
      </button>
      <div className="mp-progress" aria-hidden="true">
        <span style={{ width: `${(p.time / p.duration) * 100}%` }} />
      </div>
    </div>
  );
}
