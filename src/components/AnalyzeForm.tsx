import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, Film, Info, SlidersHorizontal, Upload, X } from 'lucide-react';
import { store, usePrefs } from '../lib/store';
import { analyzeDiscovered, analyzeFile, analyzeUrl, classifyUrl, publicStats } from '../lib/jobs';
import { captionTitle, connectInstagram, lookupReel, parseInstagramLink, useInstagram, type IgLookup } from '../lib/instagram';
import { NoVideoPanel } from './NoVideoPanel';
import { optionsSummary } from '../lib/options';
import { fmtBytes, fmtTime } from '../lib/format';
import type { AnalysisOptions } from '../lib/types';
import { OptionsForm } from './OptionsForm';
import { Sheet, useToast } from './ui';

const MAX_BYTES = 500 * 1024 * 1024;

export function AnalyzeForm() {
  const prefs = usePrefs();
  const ig = useInstagram();
  const nav = useNavigate();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dur, setDur] = useState<number | null>(null);
  const [url, setUrl] = useState('');
  const [igUser, setIgUser] = useState('');
  const [noVideo, setNoVideo] = useState<IgLookup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [options, setOptions] = useState<AnalysisOptions>(prefs.defaults);
  const [optsOpen, setOptsOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const urlId = useId();
  const userId = useId();
  const errId = useId();

  useEffect(() => {
    if (!file) return setPreview(null);
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const pick = (f: File | undefined | null) => {
    setError(null);
    if (!f) return;
    if (!f.type.startsWith('video/') && !/\.(mp4|mov|m4v|webm)$/i.test(f.name)) return setError('That file isn’t a video. Choose an MP4, MOV or WebM.');
    if (f.size > MAX_BYTES) return setError(`That file is ${fmtBytes(f.size)}. The limit is 500 MB.`);
    setDur(null);
    setUrl('');
    setFile(f);
  };

  const urlInfo = url.trim() ? classifyUrl(url) : null;
  const platformLink = urlInfo?.ok && !urlInfo.direct ? urlInfo.platform : null;
  const igLink = platformLink === 'Instagram' ? parseInstagramLink(url) : null;
  const needsUser = !!igLink && !igLink.username && ig.status === 'connected';

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setError(null);
    if (file) {
      setBusy(true);
      // A Reel whose video Instagram withholds: keep its public stats on the uploaded file's report.
      const extra = noVideo ? { title: captionTitle(noVideo.reel.caption) || undefined, actual: publicStats(noVideo), competitor: !noVideo.own } : undefined;
      const id = await analyzeFile(file, options, extra);
      setBusy(false);
      nav(`/report/${id}`);
      return;
    }
    if (!url.trim()) {
      setError('Upload a video or paste a link first.');
      return;
    }
    if (platformLink === 'Instagram' && ig.status === 'connected') {
      if (!igLink) return setError('That Instagram link doesn’t point to a Reel.');
      const username = (igLink.username ?? igUser).trim().replace(/^@/, '');
      if (!username) return setError('Add the account that posted this Reel, e.g. @natgeo.');
      setBusy(true);
      try {
        const found = await lookupReel(username, igLink.shortcode);
        if (!found.reel.hasVideo) {
          setNoVideo(found);
          return;
        }
        nav(`/report/${analyzeDiscovered(found, options)}`);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
      return;
    }
    setBusy(true);
    const res = await analyzeUrl(url, options);
    setBusy(false);
    if (res.error) {
      setError(res.error);
      urlRef.current?.focus();
      return;
    }
    urlRef.current?.blur();
    nav(`/report/${res.id}`);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    pick(e.dataTransfer.files?.[0]);
  };

  return (
    <form
      className={`card analyze-card${drag ? ' drag' : ''}`}
      onSubmit={submit}
      noValidate
      aria-label="Analyze a Reel"
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false);
      }}
      onDrop={onDrop}
    >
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
          </div>
          <button type="button" className="icon-btn" aria-label="Remove video" onClick={() => setFile(null)}>
            <X size={18} />
          </button>
        </div>
      ) : null}
      {file && noVideo && (
        <p className="xsmall subtle" style={{ marginTop: 8 }}>
          Public stats from @{noVideo.account.username}’s Reel will be added to this report.
        </p>
      )}
      {!file && (
        <button type="button" className="upload-zone" onClick={() => inputRef.current?.click()}>
          <span className="dz-icon" aria-hidden="true">
            <Upload size={22} />
          </span>
          <strong>Upload a Reel</strong>
          <span className="subtle small">Drop a video here or tap to choose · MP4 or MOV</span>
        </button>
      )}

      {!file && ig.status !== 'unavailable' && (
        <button type="button" className="btn btn-secondary btn-block ig-button" onClick={() => nav('/instagram')}>
          <Film size={18} aria-hidden="true" />
          {ig.status === 'connected' ? `Pick from @${ig.username}` : 'Pick from your Instagram'}
        </button>
      )}

      {!file && (
        <>
          <div className="or-divider" aria-hidden="true">
            <span>or paste a link</span>
          </div>
          <label htmlFor={urlId} className="sr-only">
            Reel link
          </label>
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
              setNoVideo(null);
            }}
            onFocus={(e) => setTimeout(() => e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300)}
            aria-invalid={!!error}
            aria-describedby={error ? errId : platformLink ? `${urlId}-note` : undefined}
          />
          {needsUser && (
            <div className="field" style={{ marginTop: 10 }}>
              <label htmlFor={userId}>Whose Reel is this?</label>
              <div className="at-input">
                <span aria-hidden="true">@</span>
                <input
                  id={userId}
                  className="input"
                  value={igUser}
                  onChange={(e) => {
                    setIgUser(e.target.value.replace(/^@/, ''));
                    setError(null);
                  }}
                  placeholder="username"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="go"
                />
              </div>
              <span className="hint">Share links don’t include the account, so Instagram needs it to find the Reel.</span>
            </div>
          )}
          {noVideo && !error && <NoVideoPanel found={noVideo} onUpload={() => inputRef.current?.click()} />}
          {platformLink && !error && !noVideo && (
            <div className="callout" id={`${urlId}-note`} style={{ marginTop: 10 }}>
              <Info size={16} aria-hidden="true" />
              {platformLink === 'Instagram' && ig.status === 'connected' ? (
                <span>
                  {igLink?.username && igLink.username.toLowerCase() === ig.username.toLowerCase()
                    ? <>Your Reel: we’ll pull its full insights from <strong>@{ig.username}</strong>.</>
                    : <>Works for Reels from Business and Creator accounts. You’ll get the video analysis plus public views, likes and comments.</>}
                </span>
              ) : platformLink === 'Instagram' && ig.status === 'disconnected' ? (
                <span className="stack gap-8">
                  <span>Connect Instagram once to analyze any Business or Creator account’s Reel from its link. Or save the Reel and upload it.</span>
                  <button type="button" className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start' }} onClick={connectInstagram}>
                    Connect Instagram
                  </button>
                </span>
              ) : (
                <span>
                  {platformLink} doesn’t let other websites download videos from a link. Save the Reel first (in the app: <strong>⋯ → Download</strong>), then upload it above.
                </span>
              )}
            </div>
          )}
        </>
      )}

      {error && (
        <p className="error-text" id={errId} role="alert" style={{ marginTop: 10 }}>
          <AlertCircle size={16} aria-hidden="true" style={{ flex: 'none', marginTop: 2 }} />
          {error}
        </p>
      )}

      <button type="submit" className="btn btn-primary btn-lg btn-block" style={{ marginTop: 14 }} disabled={busy} aria-busy={busy}>
        {busy ? (igLink && ig.status === 'connected' && !file ? 'Finding the Reel…' : 'Starting…') : 'Analyze'}
        {!busy && <ArrowRight size={18} aria-hidden="true" />}
      </button>

      <button type="button" className="options-link" onClick={() => setOptsOpen(true)}>
        <SlidersHorizontal size={15} aria-hidden="true" />
        <span>Options</span>
        <span className="subtle truncate">· {optionsSummary(options)}</span>
      </button>

      <Sheet
        open={optsOpen}
        onClose={() => setOptsOpen(false)}
        title="Options"
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                store.setPrefs({ defaults: options });
                toast('Saved as your defaults');
              }}
            >
              Save as default
            </button>
            <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={() => setOptsOpen(false)}>
              Done
            </button>
          </>
        }
      >
        <p className="muted small" style={{ marginBottom: 12 }}>
          The defaults work for most Reels.
        </p>
        <OptionsForm value={options} onChange={setOptions} idBase="analyze-opts" />
      </Sheet>
    </form>
  );
}
