import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, Film, Link2, SlidersHorizontal, Upload, X, ChevronDown } from 'lucide-react';
import { store, usePrefs } from '../lib/store';
import { analyzeFile, analyzeUrl, classifyUrl } from '../lib/jobs';
import { optionsSummary } from '../lib/options';
import { fmtBytes, fmtTime } from '../lib/format';
import type { AnalysisOptions } from '../lib/types';
import { useIsMobile } from '../lib/hooks';
import { OptionsForm } from './OptionsForm';
import { Sheet, Tabs, TabPanel, useToast } from './ui';

const MAX_BYTES = 500 * 1024 * 1024;

export function AnalyzeForm({ autoFocus, compactTitle }: { autoFocus?: boolean; compactTitle?: boolean }) {
  const prefs = usePrefs();
  const nav = useNavigate();
  const toast = useToast();
  const mobile = useIsMobile();
  const [source, setSource] = useState<'upload' | 'url'>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dur, setDur] = useState<number | null>(null);
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [options, setOptions] = useState<AnalysisOptions>(prefs.defaults);
  const [optsOpen, setOptsOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const urlId = useId();
  const errId = useId();
  const titleId = useId();

  useEffect(() => {
    if (!file) return setPreview(null);
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  useEffect(() => {
    if (autoFocus && source === 'url') urlRef.current?.focus();
  }, [source, autoFocus]);

  const pick = (f: File | undefined | null) => {
    setError(null);
    if (!f) return;
    if (!f.type.startsWith('video/') && !/\.(mp4|mov|m4v|webm)$/i.test(f.name)) return setError('That file isn’t a video. Choose an MP4, MOV or WebM.');
    if (f.size > MAX_BYTES) return setError(`That file is ${fmtBytes(f.size)}. The limit is 500 MB.`);
    setDur(null);
    setFile(f);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    pick(e.dataTransfer.files?.[0]);
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setError(null);
    if (source === 'upload') {
      if (!file) {
        setError('Choose a video to analyze.');
        inputRef.current?.click();
        return;
      }
      setBusy(true);
      const id = await analyzeFile(file, options);
      setBusy(false);
      nav(`/report/${id}`);
    } else {
      const c = classifyUrl(url);
      if (!c.ok) {
        setError(c.message);
        urlRef.current?.focus();
        return;
      }
      setBusy(true);
      const res = await analyzeUrl(url, options, prefs.demoMode);
      setBusy(false);
      if (res.error) {
        setError(res.error);
        return;
      }
      urlRef.current?.blur();
      nav(`/report/${res.id}`);
    }
  };

  const urlInfo = url.trim() ? classifyUrl(url) : null;
  const saveDefaults = () => {
    store.setPrefs({ defaults: options });
    toast('Saved as your default preferences');
  };

  const optionsPanel = <OptionsForm value={options} onChange={setOptions} idBase="analyze-opts" />;

  return (
    <form className="card analyze-card" onSubmit={submit} aria-labelledby={titleId} noValidate>
      <div className="card-head" style={{ marginBottom: 14 }}>
        <h2 id={titleId} style={compactTitle ? undefined : { fontSize: '1.25rem' }}>
          Analyze a Reel
        </h2>
      </div>

      <Tabs
        idBase="src"
        label="Video source"
        value={source}
        onChange={(v) => {
          setSource(v);
          setError(null);
        }}
        tabs={[
          { value: 'upload', label: <span className="row"><Upload size={16} aria-hidden="true" />Upload</span> },
          { value: 'url', label: <span className="row"><Link2 size={16} aria-hidden="true" />Paste link</span> },
        ]}
      />

      <div style={{ paddingTop: 14 }}>
        {source === 'upload' ? (
          <TabPanel idBase="src" value="upload">
            <input ref={inputRef} type="file" accept="video/*,.mp4,.mov,.m4v,.webm" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => pick(e.target.files?.[0])} />
            {file ? (
              <div className="file-pill">
                {preview && <video src={preview} muted playsInline preload="metadata" onLoadedMetadata={(e) => setDur(e.currentTarget.duration)} aria-hidden="true" />}
                <div className="stack gap-4" style={{ flex: 1, minWidth: 0 }}>
                  <strong className="truncate">{file.name}</strong>
                  <span className="subtle small">
                    {fmtBytes(file.size)}
                    {dur ? ` · ${fmtTime(dur)}` : ''}
                  </span>
                  <button type="button" className="link-btn small" style={{ alignSelf: 'flex-start' }} onClick={() => inputRef.current?.click()}>
                    Replace
                  </button>
                </div>
                <button type="button" className="icon-btn" aria-label="Remove video" onClick={() => setFile(null)}>
                  <X size={18} />
                </button>
              </div>
            ) : (
              <div
                className={`dropzone${drag ? ' drag' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={onDrop}
              >
                <div className="dz-icon" aria-hidden="true">
                  <Film size={22} />
                </div>
                <div className="stack gap-4">
                  <strong>{mobile ? 'Choose a Reel from your phone' : 'Drop a video here'}</strong>
                  <span className="subtle small">MP4, MOV or WebM · up to 500 MB · stays on this device</span>
                </div>
                <button type="button" className="btn btn-secondary" onClick={() => inputRef.current?.click()}>
                  <Upload size={16} aria-hidden="true" />
                  Choose video
                </button>
              </div>
            )}
          </TabPanel>
        ) : (
          <TabPanel idBase="src" value="url">
            <div className="field">
              <label htmlFor={urlId}>Reel link</label>
              <input
                ref={urlRef}
                id={urlId}
                className="input"
                type="url"
                inputMode="url"
                enterKeyHint="go"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="url"
                placeholder="https://www.instagram.com/reel/…"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  setError(null);
                }}
                onFocus={(e) => setTimeout(() => e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300)}
                aria-invalid={!!error}
                aria-describedby={error ? errId : `${urlId}-hint`}
              />
              <span className="hint" id={`${urlId}-hint`} hidden={!!error}>
                {urlInfo?.ok ? (
                  <>
                    Detected: <strong>{urlInfo.platform}</strong>
                    {!urlInfo.direct && prefs.demoMode && ' · Demo mode analyzes a sample clip for platform links.'}
                  </>
                ) : (
                  'Instagram Reels, TikTok, YouTube Shorts, Facebook Reels, or a direct .mp4 link.'
                )}
              </span>
            </div>
          </TabPanel>
        )}
      </div>

      {error && (
        <p className="error-text" id={errId} role="alert" style={{ marginTop: 10 }}>
          <AlertCircle size={16} aria-hidden="true" style={{ flex: 'none', marginTop: 2 }} />
          {error}
        </p>
      )}

      <button type="button" className="options-row" aria-expanded={optsOpen} aria-controls={mobile ? undefined : 'analyze-options-inline'} onClick={() => setOptsOpen((o) => !o)}>
        <SlidersHorizontal size={18} aria-hidden="true" className="subtle" />
        <span className="txt">
          <strong>Advanced options</strong>
          <span className="truncate">{optionsSummary(options)}</span>
        </span>
        <ChevronDown size={18} aria-hidden="true" className="subtle" style={{ transform: optsOpen && !mobile ? 'rotate(180deg)' : undefined, transition: 'transform 160ms' }} />
      </button>

      {!mobile && optsOpen && (
        <div className="options-inline" id="analyze-options-inline">
          {optionsPanel}
          <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOptions(prefs.defaults)}>
              Reset
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={saveDefaults}>
              Save as default
            </button>
          </div>
        </div>
      )}

      {mobile && (
        <Sheet
          open={optsOpen}
          onClose={() => setOptsOpen(false)}
          title="Advanced options"
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={saveDefaults}>
                Save as default
              </button>
              <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={() => setOptsOpen(false)}>
                Done
              </button>
            </>
          }
        >
          {optionsPanel}
        </Sheet>
      )}

      <button type="submit" className="btn btn-primary btn-lg btn-block" style={{ marginTop: 14 }} disabled={busy} aria-busy={busy}>
        {busy ? 'Starting…' : 'Analyze'}
        {!busy && <ArrowRight size={18} aria-hidden="true" />}
      </button>
    </form>
  );
}
