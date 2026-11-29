import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Check, Download, Loader2, MoreHorizontal, RefreshCw, SlidersHorizontal, Trash2 } from 'lucide-react';
import { store, useReport } from '../../lib/store';
import { useResult } from '../../lib/hooks';
import { deleteReport, retry, STEPS } from '../../lib/jobs';
import { fmtDate, fmtNum, fmtTime } from '../../lib/format';
import { langLabel } from '../../lib/options';
import type { AnalysisOptions, AnalysisResult, Report } from '../../lib/types';
import { Menu, ScoreRing, Sheet, useToast } from '../../components/ui';
import { OptionsForm } from '../../components/OptionsForm';
import { buildCues, download, reportMarkdown, slug, toSrt, toVtt } from '../../lib/subtitles';
import NotFound from '../NotFound';
import { MiniPlayer, PlayerProvider, VideoPanel } from './player';
import { Fixes, Hooks, Strengths } from './Overview';
import { AnalysisTab } from './AnalysisTab';
import { sourceLabel, Thumb } from '../../components/ReelRow';
import { vsMedian } from '../../components/NoVideoPanel';

export default function ReportPage() {
  const { id } = useParams();
  const report = useReport(id);
  if (!report) return <NotFound title="Report not found" body="It may have been deleted, or it was created on another device." />;
  if (report.status === 'processing') return <Processing r={report} />;
  if (report.status === 'error') return <Failed r={report} />;
  return <ReportView key={report.id} r={report} />;
}

function BackLink() {
  return (
    <Link to="/history" className="btn btn-ghost btn-sm" style={{ marginLeft: -12, marginBottom: 8 }}>
      <ArrowLeft size={16} aria-hidden="true" />
      History
    </Link>
  );
}

function Processing({ r }: { r: Report }) {
  const step = r.progress?.step ?? 0;
  const pct = ((step + (r.progress?.pct ?? 0)) / STEPS.length) * 100;
  return (
    <div style={{ maxWidth: 560, margin: '0 auto' }}>
      <div className="card card-pad">
        <div className="row gap-12" style={{ alignItems: 'flex-start' }}>
          <Thumb r={r} lg />
          <div className="stack gap-4" style={{ minWidth: 0, flex: 1 }}>
            <span className="subtle small">Analyzing</span>
            <h1 style={{ fontSize: '1.25rem' }} className="clamp-2">{r.title}</h1>
          </div>
        </div>
        <div className="progress" style={{ margin: '20px 0' }} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Analysis progress">
          <span style={{ width: `${pct}%` }} />
        </div>
        <ol className="steps" aria-live="polite">
          {STEPS.map((s, i) => (
            <li key={s} className={i < step ? 'done' : i === step ? 'active' : 'pending'}>
              <span className="s-ico" aria-hidden="true">
                {i < step ? <Check size={14} strokeWidth={3} /> : i === step ? <Loader2 size={14} className="spin" /> : null}
              </span>
              <span className="stack">
                <span>{s}</span>
                {i === step && r.progress?.note && <span className="xsmall subtle" style={{ fontWeight: 400 }}>{r.progress.note}</span>}
              </span>
              <span className="sr-only">{i < step ? 'done' : i === step ? 'in progress' : 'pending'}</span>
            </li>
          ))}
        </ol>
        <p className="subtle small" style={{ marginTop: 20 }}>
          {r.source.kind === 'instagram' ? 'The video is fetched from Instagram, then analyzed on your device.' : 'Everything runs on your device.'} You can leave this page; it keeps going while ReelScope is open.
        </p>
      </div>
    </div>
  );
}

function Failed({ r }: { r: Report }) {
  const nav = useNavigate();
  return (
    <div style={{ maxWidth: 560, margin: '0 auto' }}>
      <BackLink />
      <div className="card card-pad stack gap-12">
        <div className="row" style={{ color: 'var(--bad-text)' }}>
          <AlertCircle size={20} aria-hidden="true" />
          <h1 style={{ fontSize: '1.25rem' }}>We couldn’t analyze this Reel</h1>
        </div>
        <p className="muted">{r.error}</p>
        <div className="row-wrap">
          <button className="btn btn-primary" onClick={() => retry(r.id)}>
            <RefreshCw size={16} aria-hidden="true" /> Try again
          </button>
          <button
            className="btn btn-ghost btn-danger"
            onClick={async () => {
              await deleteReport(r.id);
              nav('/history');
            }}
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

function ReportView({ r }: { r: Report }) {
  const res = useResult(r);
  const nav = useNavigate();
  const toast = useToast();
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [optsOpen, setOptsOpen] = useState(false);
  const [draft, setDraft] = useState<AnalysisOptions>(r.options);
  const [flashRec, setFlashRec] = useState<string | null>(null);

  const openSection = useCallback((key: string) => {
    setOpen((s) => new Set(s).add(key));
    setTimeout(() => document.getElementById(`sec-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }, []);
  const openRec = useCallback((recId: string) => {
    setFlashRec(recId);
    setTimeout(() => document.getElementById(`rec-${recId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
    setTimeout(() => setFlashRec(null), 1800);
  }, []);

  useEffect(() => setDraft(r.options), [r.options]);

  if (!res || !r.signals) return null;
  const D = r.signals.duration;

  const applyOptions = () => {
    const needsRescan = (draft.analysis.mode === 'quick') !== (r.options.analysis.mode === 'quick');
    store.updateReport(r.id, { options: draft });
    setOptsOpen(false);
    if (needsRescan) {
      void retry(r.id);
      toast('Re-scanning video');
    } else toast('Report updated');
  };

  const exportSubs = (format: 'srt' | 'vtt') => {
    if (!r.transcript) return;
    const cues = buildCues(r.transcript.segments, 'original', r.options.output.subtitles);
    download(`${slug(r.title)}.${format}`, format === 'srt' ? toSrt(cues) : toVtt(cues));
  };

  return (
    <PlayerProvider duration={D}>
      <BackLink />
      <div className="page-head" style={{ marginBottom: 16, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <div className="titles">
          <h1 style={{ fontSize: 'clamp(1.25rem, 4vw, 1.75rem)' }}>{r.title}</h1>
          <div className="row-wrap subtle small" style={{ gap: 6 }}>
            <span>{fmtDate(r.createdAt)}</span>·<span>{fmtTime(D)}</span>·<span>{sourceLabel(r)}</span>
            {res.language && <>·<span>{res.language.detected.map(langLabel).join(' + ')}</span></>}
            {r.options.analysis.competitor && <span className="chip chip-info" style={{ height: 24 }}>Competitor</span>}
          </div>
        </div>
        <Menu
          label="Report actions"
          trigger={(p) => (
            <button className="icon-btn" aria-label="More actions" {...p}>
              <MoreHorizontal size={20} />
            </button>
          )}
        >
          {(close) => (
            <>
              <button role="menuitem" onClick={() => (setOptsOpen(true), close())}>
                <SlidersHorizontal size={16} aria-hidden="true" /> Adjust analysis
              </button>
              <button role="menuitem" onClick={() => (download(`${slug(r.title)}-report.md`, reportMarkdown(r, res), 'text/markdown'), close())}>
                <Download size={16} aria-hidden="true" /> Download report
              </button>
              {r.transcript && (
                <>
                  <button role="menuitem" onClick={() => (exportSubs('srt'), close())}>
                    <Download size={16} aria-hidden="true" /> Subtitles (.srt)
                  </button>
                  <button role="menuitem" onClick={() => (exportSubs('vtt'), close())}>
                    <Download size={16} aria-hidden="true" /> Subtitles (.vtt)
                  </button>
                </>
              )}
              <button role="menuitem" onClick={() => (void retry(r.id), close())}>
                <RefreshCw size={16} aria-hidden="true" /> Re-analyze
              </button>
              <hr />
              <button
                role="menuitem"
                style={{ color: 'var(--bad-text)' }}
                onClick={async () => {
                  close();
                  if (!confirm(`Delete “${r.title}”? This can’t be undone.`)) return;
                  await deleteReport(r.id);
                  toast('Report deleted');
                  nav('/history');
                }}
              >
                <Trash2 size={16} aria-hidden="true" /> Delete
              </button>
            </>
          )}
        </Menu>
      </div>

      <div className="report-layout">
        <aside className="report-aside" aria-label="Video">
          <VideoPanel report={r} result={res} onOpenRec={openRec} />
        </aside>

        <div className="stack gap-16" style={{ minWidth: 0 }}>
          <ScoreCard r={r} res={res} />
          <Fixes r={r} res={res} flashRec={flashRec} />
          <Strengths items={res.strengths} />
          <Hooks r={r} res={res} />
          <section aria-labelledby="full-h">
            <h2 id="full-h" style={{ margin: '8px 0 10px' }}>Full breakdown</h2>
            <AnalysisTab r={r} res={res} open={open} setOpen={setOpen} onOpenSection={openSection} />
          </section>
        </div>
      </div>

      <MiniPlayer report={r} />

      <Sheet
        open={optsOpen}
        onClose={() => setOptsOpen(false)}
        title="Adjust analysis"
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => (setDraft(r.options), setOptsOpen(false))}>
              Cancel
            </button>
            <button className="btn btn-primary" style={{ flex: 1 }} onClick={applyOptions}>
              Update report
            </button>
          </>
        }
      >
        <p className="muted small" style={{ marginBottom: 12 }}>
          Changes re-score this Reel instantly using the measurements already taken.
        </p>
        <OptionsForm value={draft} onChange={setDraft} idBase="adjust-opts" />
      </Sheet>
    </PlayerProvider>
  );
}

function ScoreCard({ r, res }: { r: Report; res: AnalysisResult }) {
  const a = r.actual?.source === 'instagram' || r.actual?.source === 'instagram-public' ? r.actual : null;
  const who = r.source.kind === 'instagram' ? `@${r.source.username}` : 'the creator';
  const viewsVs = a?.source === 'instagram-public' ? vsMedian(a.views, a.benchmark?.medianViews) : null;
  const partial = Object.values(res.sections).some((s) => !s.included);
  const label = partial ? 'Score for selected areas' : 'Reel score';
  return (
    <section className="card card-pad" aria-labelledby="score-h">
      <div className="score-card">
        <ScoreRing score={res.overall} size={88} label={label} />
        <div className="stack gap-4" style={{ minWidth: 0 }}>
          <span className="subtle small" id="score-h">{label}</span>
          <strong style={{ fontSize: '1.25rem', letterSpacing: '-0.01em' }}>{res.grade}</strong>
          <p className="muted small">{res.summary}</p>
        </div>
      </div>
      {a && (a.views != null || a.saves != null) && (
        <div className="stat-strip" aria-label="Real stats from Instagram">
          {a.views != null && <span><b>{fmtNum(a.views)}</b> views{viewsVs ? ` (${viewsVs.replace('their', `${who}’s`)})` : ''}</span>}
          {a.avgWatchSec != null && <span><b>{a.avgWatchSec.toFixed(1)}s</b> avg watch</span>}
          {a.saves != null && <span><b>{fmtNum(a.saves)}</b> saves</span>}
          {a.shares != null && <span><b>{fmtNum(a.shares)}</b> shares</span>}
          {a.source === 'instagram-public' && a.likes != null && <span><b>{fmtNum(a.likes)}</b> likes</span>}
          {a.source === 'instagram-public' && a.comments != null && <span><b>{fmtNum(a.comments)}</b> comments</span>}
          <span className="subtle">{a.source === 'instagram-public' ? 'public stats from Instagram' : 'from Instagram'}</span>
        </div>
      )}
    </section>
  );
}
