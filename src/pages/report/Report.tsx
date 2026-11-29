import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Check, Download, Loader2, MoreHorizontal, RefreshCw, SlidersHorizontal, Trash2 } from 'lucide-react';
import { store, useReport } from '../../lib/store';
import { useResult } from '../../lib/hooks';
import { deleteReport, retry, STEPS } from '../../lib/jobs';
import { fmtDate, fmtTime, scoreTone } from '../../lib/format';
import { SECTION_META, SECTION_ORDER, langLabel } from '../../lib/options';
import type { AnalysisOptions, AnalysisResult, Report, SectionKey } from '../../lib/types';
import { Menu, Meter, ScoreRing, Sheet, Tabs, TabPanel, useToast } from '../../components/ui';
import { OptionsForm } from '../../components/OptionsForm';
import { buildCues, download, reportMarkdown, slug, toSrt, toVtt } from '../../lib/subtitles';
import NotFound from '../NotFound';
import { MiniPlayer, PlayerProvider, VideoPanel } from './player';
import { Overview } from './Overview';
import { AnalysisTab } from './AnalysisTab';
import { TranscriptTab } from './TranscriptTab';
import { sourceLabel, Thumb } from '../../components/ReelRow';

type TabKey = 'overview' | 'analysis' | 'transcript';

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
    <Link to="/library" className="btn btn-ghost btn-sm" style={{ marginLeft: -12, marginBottom: 8 }}>
      <ArrowLeft size={16} aria-hidden="true" />
      Library
    </Link>
  );
}

function Processing({ r }: { r: Report }) {
  const step = r.progress?.step ?? 0;
  const pct = ((step + (r.progress?.pct ?? 0)) / STEPS.length) * 100;
  return (
    <div style={{ maxWidth: 560, margin: '0 auto' }}>
      <BackLink />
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
              <span>
                {s}
                {i === 3 && !r.transcript && r.source.kind === 'upload' ? ' (skipped: no speech-to-text in this build)' : ''}
              </span>
              <span className="sr-only">{i < step ? 'done' : i === step ? 'in progress' : 'pending'}</span>
            </li>
          ))}
        </ol>
        <p className="subtle small" style={{ marginTop: 20 }}>
          You can leave this page; the analysis keeps running while ReelScope is open.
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
              nav('/library');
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
  const [tab, setTab] = useState<TabKey>('overview');
  const [openSections, setOpenSections] = useState<Set<string>>(new Set());
  const [optsOpen, setOptsOpen] = useState(false);
  const [draft, setDraft] = useState<AnalysisOptions>(r.options);
  const [flashRec, setFlashRec] = useState<string | null>(null);

  const openSection = useCallback((key: SectionKey | 'recs', scroll = true) => {
    setTab('analysis');
    setOpenSections((s) => new Set(s).add(key));
    if (scroll) setTimeout(() => document.getElementById(`sec-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }, []);
  const openRec = useCallback(
    (recId: string) => {
      const rec = res?.recommendations.find((x) => x.id === recId);
      if (!rec) return;
      setTab('analysis');
      setOpenSections((s) => new Set(s).add(rec.section));
      setFlashRec(recId);
      setTimeout(() => document.getElementById(`rec-${recId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
      setTimeout(() => setFlashRec(null), 1600);
    },
    [res],
  );

  useEffect(() => setDraft(r.options), [r.options]);

  if (!res || !r.signals) return null;
  const D = r.signals.duration;
  const demo = r.source.kind === 'url' && r.source.demoClip;

  const applyOptions = () => {
    const needsRescan = (draft.analysis.mode === 'quick') !== (r.options.analysis.mode === 'quick');
    store.updateReport(r.id, { options: draft });
    setOptsOpen(false);
    if (needsRescan) {
      void retry(r.id);
      toast('Re-scanning video with new depth');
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
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div className="titles">
          <h1 style={{ fontSize: 'clamp(1.25rem, 4vw, 1.75rem)' }}>{r.title}</h1>
          <div className="row-wrap subtle small" style={{ gap: 6 }}>
            <span>{fmtDate(r.createdAt)}</span>·<span>{fmtTime(D)}</span>·<span>{sourceLabel(r)}</span>
            {res.language && <>·<span>{res.language.detected.map(langLabel).join(' + ')}</span></>}
            {r.options.analysis.competitor && <span className="chip chip-info" style={{ height: 24 }}>Competitor</span>}
            {demo && <span className="badge-demo" title="Platform downloads need the server connector; a sample clip was analyzed instead.">Demo clip</span>}
            {r.options.analysis.mode !== 'full' && <span className="chip" style={{ height: 24 }}>{r.options.analysis.mode === 'quick' ? 'Quick' : 'Custom'}</span>}
          </div>
        </div>
        <div className="actions">
          <button className="btn btn-secondary btn-sm" onClick={() => setOptsOpen(true)}>
            <SlidersHorizontal size={16} aria-hidden="true" />
            <span>Adjust</span>
          </button>
          <Menu
            label="Report actions"
            trigger={(p) => (
              <button className="icon-btn sm" aria-label="More actions" {...p}>
                <MoreHorizontal size={20} />
              </button>
            )}
          >
            {(close) => (
              <>
                <button role="menuitem" onClick={() => (download(`${slug(r.title)}-report.md`, reportMarkdown(r, res), 'text/markdown'), close())}>
                  <Download size={16} aria-hidden="true" /> Download report (.md)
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
                  <RefreshCw size={16} aria-hidden="true" /> Re-analyze video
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
                    nav('/library');
                  }}
                >
                  <Trash2 size={16} aria-hidden="true" /> Delete
                </button>
              </>
            )}
          </Menu>
        </div>
      </div>

      <div className="report-layout">
        <aside className="report-aside" aria-label="Video">
          <VideoPanel report={r} result={res} onOpenRec={openRec} />
        </aside>

        <div style={{ minWidth: 0 }}>
          <ScoreSummary res={res} onOpen={(k) => openSection(k)} />

          <div className="report-tabs" style={{ marginTop: 16 }}>
            <Tabs
              idBase="report"
              label="Report sections"
              fill
              value={tab}
              onChange={setTab}
              tabs={[
                { value: 'overview', label: 'Overview' },
                { value: 'analysis', label: 'Analysis' },
                { value: 'transcript', label: 'Transcript' },
              ]}
            />
          </div>
          <div style={{ paddingTop: 16 }}>
            {tab === 'overview' && (
              <TabPanel idBase="report" value="overview">
                <Overview r={r} res={res} onOpenRec={openRec} onAllRecs={() => openSection('recs')} />
              </TabPanel>
            )}
            {tab === 'analysis' && (
              <TabPanel idBase="report" value="analysis">
                <AnalysisTab
                  r={r}
                  res={res}
                  open={openSections}
                  setOpen={setOpenSections}
                  flashRec={flashRec}
                  onTranscript={() => setTab('transcript')}
                />
              </TabPanel>
            )}
            {tab === 'transcript' && (
              <TabPanel idBase="report" value="transcript">
                <TranscriptTab r={r} res={res} />
              </TabPanel>
            )}
          </div>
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

function ScoreSummary({ res, onOpen }: { res: AnalysisResult; onOpen: (k: SectionKey) => void }) {
  const dims = SECTION_ORDER.filter((k) => k !== 'performance' && res.sections[k].included);
  const partial = SECTION_ORDER.some((k) => !res.sections[k].included);
  const label = partial ? `Score for ${dims.length === 1 ? SECTION_META[dims[0]].title.toLowerCase() : 'selected areas'}` : 'Reel quality score';
  return (
    <section className="card card-pad" aria-labelledby="score-h">
      <div className="score-card">
        <ScoreRing score={res.overall} size={92} label={label} />
        <div className="stack gap-4" style={{ minWidth: 0 }}>
          <span className="subtle small" id="score-h">{label}</span>
          <strong style={{ fontSize: '1.25rem', letterSpacing: '-0.01em' }}>{res.grade}</strong>
          <p className="muted small">{res.summary}</p>
        </div>
      </div>
      <div className="dim-list">
        {dims.map((k) => {
          const sc = res.sections[k].score;
          return (
            <div className="dim" key={k}>
              <button type="button" onClick={() => onOpen(k)} aria-label={`${SECTION_META[k].title}: ${sc ?? 'not scored'}. Open details`}>
                {SECTION_META[k].short}
              </button>
              <Meter value={sc} label={SECTION_META[k].title} />
              <b className={sc == null ? 'subtle' : undefined} data-tone={scoreTone(sc)}>{sc ?? '—'}</b>
            </div>
          );
        })}
      </div>
    </section>
  );
}
