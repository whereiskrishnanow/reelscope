import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { Copy, Download, FileUp, Mic } from 'lucide-react';
import type { AnalysisResult, Report } from '../../lib/types';
import { LANGUAGES, langLabel } from '../../lib/options';
import { store } from '../../lib/store';
import { fmtTime } from '../../lib/format';
import { FILLERS } from '../../lib/engine/text';
import { buildCues, download, parseCaptions, slug, toSrt, toVtt } from '../../lib/subtitles';
import { EmptyState, Segmented, SelectField, Switch, TimeChip, useToast } from '../../components/ui';
import { usePlayer } from './player';

const fillerRe = new RegExp(`(^|[\\s,.¿¡])(${FILLERS.map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?=[\\s,.?!]|$)`, 'giu');

function Highlighted({ text, on }: { text: string; on: boolean }) {
  if (!on) return <>{text}</>;
  const parts: (string | JSX.Element)[] = [];
  let last = 0;
  text.replace(fillerRe, (m, pre: string, word: string, offset: number) => {
    const start = offset + pre.length;
    parts.push(text.slice(last, start));
    parts.push(<mark key={start} title="Filler word">{word}</mark>);
    last = start + word.length;
    return m;
  });
  parts.push(text.slice(last));
  return <>{parts.map((x, i) => <Fragment key={i}>{x}</Fragment>)}</>;
}

export function TranscriptTab({ r, res }: { r: Report; res: AnalysisResult }) {
  const tr = r.transcript;
  const p = usePlayer();
  const toast = useToast();
  const o = r.options;
  const translations = tr ? tr.translationLanguages.filter((l) => !(tr.spokenLanguages.length === 1 && tr.spokenLanguages[0] === l)) : [];
  const initialLang = o.language.translation !== 'none' && translations.includes(o.language.translation) ? o.language.translation : translations[0] ?? 'none';
  const [lang, setLang] = useState<string>(initialLang);
  const [view, setView] = useState(translations.length ? o.language.transcriptView : 'original');
  const [follow, setFollow] = useState(true);
  const listRef = useRef<HTMLDivElement>(null);
  const activeIdx = tr ? tr.segments.findIndex((s) => p.time >= s.start && p.time < s.end + 0.25) : -1;

  useEffect(() => {
    if (!follow || !p.playing || activeIdx < 0) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-i="${activeIdx}"]`);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.top < 120 || rect.bottom > window.innerHeight - 160) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeIdx, follow, p.playing]);

  if (!tr) return <NoTranscript r={r} res={res} />;

  const ts = o.output.transcript;
  const showTags = ts.languageTags && (o.language.codeSwitching ? tr.spokenLanguages.length > 1 : false);
  const textFor = (i: number) => {
    const s = tr.segments[i];
    return lang !== 'none' ? s.translations[lang] ?? s.text : s.text;
  };
  const asText = tr.segments.map((s, i) => `${ts.timestamps ? `[${fmtTime(s.start)}] ` : ''}${view === 'translation' ? textFor(i) : s.text}${view === 'both' && lang !== 'none' ? `\n    ${textFor(i)}` : ''}`).join('\n');
  const subsLang = view === 'translation' && lang !== 'none' ? lang : 'original';

  return (
    <div>
      <div className="tr-toolbar">
        {translations.length > 0 && (
          <>
            <div style={{ minWidth: 150, flex: '1 1 150px' }}>
              <SelectField
                label="Translation"
                value={lang}
                onChange={setLang}
                options={translations.map((l) => ({ value: l, label: langLabel(l) }))}
              />
            </div>
            <div className="field" style={{ flex: '2 1 220px' }}>
              <span className="field-label">Show</span>
              <Segmented
                block
                label="Transcript view"
                value={view}
                onChange={setView}
                options={[
                  { value: 'original', label: 'Original' },
                  { value: 'translation', label: langLabel(lang) },
                  { value: 'both', label: 'Both' },
                ]}
              />
            </div>
          </>
        )}
      </div>

      {res.language && Object.keys(res.language.mix).length > 1 && (
        <div style={{ marginBottom: 12 }}>
          <div className="row xsmall subtle" style={{ marginBottom: 6, justifyContent: 'space-between' }}>
            <span>Languages detected (code-switching)</span>
          </div>
          <div style={{ display: 'flex', height: 8, borderRadius: 99, overflow: 'hidden', gap: 2 }} aria-hidden="true">
            {Object.entries(res.language.mix).map(([l, v], i) => (
              <span key={l} style={{ width: `${v * 100}%`, background: i === 0 ? 'var(--series-1)' : 'var(--series-2)' }} />
            ))}
          </div>
          <div className="legend" style={{ marginTop: 6 }}>
            {Object.entries(res.language.mix).map(([l, v], i) => (
              <span key={l}><i style={{ background: i === 0 ? 'var(--series-1)' : 'var(--series-2)' }} />{langLabel(l)} {Math.round(v * 100)}%</span>
            ))}
          </div>
        </div>
      )}

      <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
        <div style={{ minWidth: 200 }}>
          <Switch checked={follow} onChange={setFollow} label="Follow along" hint="Scroll with the video" />
        </div>
        <div className="row" style={{ gap: 4 }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigator.clipboard?.writeText(asText).then(() => toast('Transcript copied'))}>
            <Copy size={16} aria-hidden="true" /> Copy
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              const cues = buildCues(tr.segments, subsLang, o.output.subtitles);
              const f = o.output.subtitles.format;
              download(`${slug(r.title)}${subsLang !== 'original' ? `.${subsLang}` : ''}.${f}`, f === 'srt' ? toSrt(cues) : toVtt(cues));
            }}
          >
            <Download size={16} aria-hidden="true" /> {o.output.subtitles.format.toUpperCase()}
          </button>
        </div>
      </div>

      <div className="tr-list" ref={listRef}>
        {tr.segments.map((s, i) => {
          const showOrig = view !== 'translation' || lang === 'none';
          const tText = lang !== 'none' ? s.translations[lang] : undefined;
          const same = !!tText && tText.trim().toLowerCase().replace(/[.,!?]/g, '') === s.text.trim().toLowerCase().replace(/[.,!?]/g, '');
          const showTrans = (view === 'translation' || view === 'both') && lang !== 'none' && !(view === 'both' && same);
          return (
            <div key={i} data-i={i} className={`tr-seg${i === activeIdx ? ' active' : ''}${ts.timestamps ? '' : ' no-ts'}`} aria-current={i === activeIdx ? 'true' : undefined}>
              {ts.timestamps && <TimeChip t={s.start} onSeek={p.seek} />}
              <div className="tr-text">
                {showOrig && (
                  <span className="tr-orig" lang={s.lang}>
                    {showTags && <span className="lang-tag">{s.lang}</span>}
                    <Highlighted text={s.text} on={ts.highlightFillers} />
                  </span>
                )}
                {showTrans && (
                  <span className={showOrig ? 'tr-trans' : 'tr-orig'} lang={lang}>
                    {!showOrig && showTags && <span className="lang-tag">{lang}</span>}
                    {s.translations[lang] ?? s.text}
                  </span>
                )}
                {!ts.timestamps && (
                  <button type="button" className="link-btn xsmall" style={{ alignSelf: 'flex-start', minHeight: 24 }} onClick={() => p.seek(s.start)}>
                    Play line
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {r.transcript?.source === 'stt' && (
        <p className="xsmall subtle" style={{ marginTop: 12 }}>
          Transcribed on your device with Whisper. Names and slang may need a quick check.
        </p>
      )}
    </div>
  );
}

function NoTranscript({ r, res }: { r: Report; res: AnalysisResult }) {
  const p = usePlayer();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [lang, setLang] = useState(r.options.language.autoDetect ? 'en' : r.options.language.primary);
  const [err, setErr] = useState<string | null>(null);
  const id = useId();
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const parsed = parseCaptions(await f.text(), lang);
    if (!parsed) return setErr('No captions found in that file. Use an .srt or .vtt export.');
    setErr(null);
    store.updateReport(r.id, { transcript: parsed });
    toast(`Imported ${parsed.segments.length} lines`);
  };
  return (
    <div>
      <EmptyState
        icon={<Mic size={24} />}
        title="No speech found"
        body={r.options.analysis.transcribe ? 'We didn’t hear any speech in this video. If it has voice-over, you can import a captions file instead.' : 'Speech-to-text was turned off for this analysis. Re-analyze with it on, or import a captions file.'}
      />
      <div className="stack gap-12" style={{ maxWidth: 420, margin: '0 auto' }}>
        <SelectField id={id} label="Caption language" value={lang} onChange={setLang} options={LANGUAGES.map((l) => ({ value: l.code, label: l.label }))} />
        <input ref={inputRef} type="file" accept=".srt,.vtt,text/vtt" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => onFile(e.target.files?.[0])} />
        <button type="button" className="btn btn-primary" onClick={() => inputRef.current?.click()}>
          <FileUp size={16} aria-hidden="true" /> Import .srt or .vtt
        </button>
        {err && <p className="error-text" role="alert">{err}</p>}
      </div>
      {res.speech.length > 0 && (
        <div style={{ marginTop: 24 }}>
          <h3 className="small" style={{ fontWeight: 600, marginBottom: 8 }}>Speech detected from audio</h3>
          <div className="row-wrap">
            {res.speech.slice(0, 24).map((s, i) => (
              <TimeChip key={i} t={s.start} onSeek={p.seek} label={`speech until ${fmtTime(s.end)}`} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
