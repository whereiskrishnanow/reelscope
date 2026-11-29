import { useId, useState } from 'react';
import type { AnalysisOptions, SectionKey } from '../lib/types';
import { AUDIENCES, FOCUS_PRESETS, LANGUAGES, OBJECTIVES, SECTION_META, SECTION_ORDER, TONES } from '../lib/options';
import { Segmented, SelectField, Switch, Tabs, TabPanel } from './ui';
import { Info } from 'lucide-react';

type Group = 'analysis' | 'language' | 'output';

export function OptionsForm({ value, onChange, idBase = 'opts' }: { value: AnalysisOptions; onChange: (o: AnalysisOptions) => void; idBase?: string }) {
  const [tab, setTab] = useState<Group>('analysis');
  const lang = value.language;
  const an = value.analysis;
  const out = value.output;
  const setLang = (p: Partial<AnalysisOptions['language']>) => onChange({ ...value, language: { ...lang, ...p } });
  const setAn = (p: Partial<AnalysisOptions['analysis']>) => onChange({ ...value, analysis: { ...an, ...p } });
  const setOut = (p: Partial<AnalysisOptions['output']>) => onChange({ ...value, output: { ...out, ...p } });
  const audienceId = useId();
  const topicId = useId();
  const langOptions = LANGUAGES.map((l) => ({ value: l.code, label: `${l.label}${l.native !== l.label ? ` · ${l.native}` : ''}` }));

  const toggleModule = (k: SectionKey) => {
    const has = an.modules.includes(k);
    const next = has ? an.modules.filter((m) => m !== k) : [...an.modules, k];
    if (next.length) setAn({ modules: next });
  };
  const activePreset = an.mode === 'custom' ? FOCUS_PRESETS.find((p) => p.modules.length === an.modules.length && p.modules.every((m) => an.modules.includes(m)))?.id : undefined;

  return (
    <div>
      <Tabs
        idBase={idBase}
        label="Option groups"
        fill
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'analysis', label: 'Analysis' },
          { value: 'language', label: 'Language' },
          { value: 'output', label: 'Output' },
        ]}
      />
      <div style={{ paddingTop: 16 }}>
        {tab === 'analysis' && (
          <TabPanel idBase={idBase} value="analysis">
            <div className="opt-group">
              <h3>Depth</h3>
              <Segmented
                block
                label="Analysis depth"
                value={an.mode}
                onChange={(mode) => setAn({ mode, modules: mode === 'custom' ? (an.modules.length === SECTION_ORDER.length ? ['hook', 'pacing'] : an.modules) : [...SECTION_ORDER] })}
                options={[
                  { value: 'full', label: 'Full' },
                  { value: 'quick', label: 'Quick' },
                  { value: 'custom', label: 'Custom' },
                ]}
              />
              <p className="hint subtle xsmall" style={{ marginTop: 8 }}>
                {an.mode === 'full' && 'Every section, frame-by-frame scan every 0.25s. Recommended.'}
                {an.mode === 'quick' && 'Every section with a lighter scan (every 0.5s). About twice as fast.'}
                {an.mode === 'custom' && 'Only the areas you pick below.'}
              </p>
            </div>
            <div className="opt-group">
              <h3>Focus</h3>
              <div className="row-wrap" role="group" aria-label="Focus presets">
                {FOCUS_PRESETS.map((p) => (
                  <button key={p.id} type="button" className="chip" aria-pressed={activePreset === p.id} onClick={() => setAn({ mode: 'custom', modules: [...p.modules] })}>
                    {p.label}
                  </button>
                ))}
              </div>
              {an.mode === 'custom' && (
                <fieldset style={{ border: 0, padding: 0, margin: '12px 0 0' }}>
                  <legend className="field-label" style={{ marginBottom: 8 }}>Areas to analyze</legend>
                  <div className="check-grid">
                    {SECTION_ORDER.map((k) => (
                      <label key={k} className="check-tile">
                        <input type="checkbox" checked={an.modules.includes(k)} onChange={() => toggleModule(k)} />
                        <span>{SECTION_META[k].title}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
            </div>
            <div className="opt-group">
              <h3>About this Reel</h3>
              <div className="stack gap-12">
                <div className="field">
                  <label htmlFor={topicId}>Topic <span className="subtle">(optional)</span></label>
                  <input id={topicId} className="input" value={out.topic} onChange={(e) => setOut({ topic: e.target.value })} placeholder="e.g. Morning routine for focus" enterKeyHint="done" />
                  <span className="hint">Used for the report title and hook rewrites.</span>
                </div>
                <Switch checked={an.competitor} onChange={(competitor) => setAn({ competitor })} label="This is a competitor’s Reel" hint="Kept separate from your averages; available in Compare." />
              </div>
            </div>
          </TabPanel>
        )}

        {tab === 'language' && (
          <TabPanel idBase={idBase} value="language">
            <div className="opt-group">
              <h3>Spoken language</h3>
              <Switch checked={lang.autoDetect} onChange={(autoDetect) => setLang({ autoDetect })} label="Auto-detect spoken language" hint="Recommended. Works for most Reels." />
              {!lang.autoDetect && (
                <div style={{ marginTop: 8 }}>
                  <SelectField label="Primary language" value={lang.primary} onChange={(primary) => setLang({ primary })} options={langOptions} />
                </div>
              )}
              <Switch checked={lang.codeSwitching} onChange={(codeSwitching) => setLang({ codeSwitching })} label="Detect mixed languages" hint="Tags each line when speakers switch, e.g. Hinglish." />
              <Switch checked={an.transcribe} onChange={(transcribe) => setAn({ transcribe })} label="Transcribe speech" hint="Runs on your device. The first time downloads a ~75 MB speech model." />
            </div>
            <div className="opt-group">
              <h3>Transcript & translation</h3>
              <div className="field" style={{ marginBottom: 12 }}>
                <span className="field-label" id={`${idBase}-tv`}>Transcript shows</span>
                <Segmented
                  block
                  label="Transcript shows"
                  value={lang.transcriptView}
                  onChange={(transcriptView) => setLang({ transcriptView })}
                  options={[
                    { value: 'original', label: 'Original' },
                    { value: 'translation', label: 'Translation' },
                    { value: 'both', label: 'Both' },
                  ]}
                />
              </div>
              <div className="grid-2">
                <SelectField label="Translate to" value={lang.translation} onChange={(translation) => setLang({ translation })} options={[{ value: 'none', label: 'No translation' }, ...langOptions]} />
                <SelectField
                  label="Report language"
                  value={lang.report}
                  onChange={(report) => setLang({ report })}
                  options={langOptions}
                  hint={lang.report !== 'en' ? 'This build writes reports in English; transcripts and subtitles follow your language choices.' : undefined}
                />
              </div>
            </div>
          </TabPanel>
        )}

        {tab === 'output' && (
          <TabPanel idBase={idBase} value="output">
            <div className="opt-group">
              <h3>Report</h3>
              <div className="grid-2">
                <div className="field">
                  <span className="field-label">Detail</span>
                  <Segmented block label="Report detail" value={out.detail} onChange={(detail) => setOut({ detail })} options={[{ value: 'detailed', label: 'Detailed' }, { value: 'concise', label: 'Concise' }]} />
                </div>
                <div className="field">
                  <span className="field-label">Recommendations</span>
                  <Segmented block label="Recommendation style" value={out.recStyle} onChange={(recStyle) => setOut({ recStyle })} options={[{ value: 'steps', label: 'Step-by-step' }, { value: 'brief', label: 'Brief' }]} />
                </div>
              </div>
            </div>
            <div className="opt-group">
              <h3>Goals</h3>
              <div className="grid-2">
                <SelectField label="Content objective" value={out.objective} onChange={(v) => setOut({ objective: v as AnalysisOptions['output']['objective'] })} options={OBJECTIVES} />
                <SelectField label="Preferred tone" value={out.tone} onChange={(v) => setOut({ tone: v as AnalysisOptions['output']['tone'] })} options={TONES} />
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label htmlFor={audienceId}>Target audience</label>
                  <input id={audienceId} className="input" list={`${audienceId}-list`} value={out.audience} onChange={(e) => setOut({ audience: e.target.value })} enterKeyHint="done" autoComplete="off" />
                  <datalist id={`${audienceId}-list`}>
                    {AUDIENCES.map((a) => (
                      <option key={a} value={a} />
                    ))}
                  </datalist>
                </div>
              </div>
            </div>
            <div className="opt-group">
              <h3>Transcript display</h3>
              <Switch checked={out.transcript.timestamps} onChange={(timestamps) => setOut({ transcript: { ...out.transcript, timestamps } })} label="Show timestamps" />
              <Switch checked={out.transcript.highlightFillers} onChange={(highlightFillers) => setOut({ transcript: { ...out.transcript, highlightFillers } })} label="Highlight filler words" />
              <Switch checked={out.transcript.languageTags} onChange={(languageTags) => setOut({ transcript: { ...out.transcript, languageTags } })} label="Show language per line" />
            </div>
            <div className="opt-group">
              <h3>Subtitles</h3>
              <div className="grid-2">
                <div className="field">
                  <span className="field-label">Format</span>
                  <Segmented block label="Subtitle format" value={out.subtitles.format} onChange={(format) => setOut({ subtitles: { ...out.subtitles, format } })} options={[{ value: 'srt', label: 'SRT' }, { value: 'vtt', label: 'VTT' }]} />
                </div>
                <div className="field">
                  <span className="field-label">Lines per caption</span>
                  <Segmented block label="Lines per caption" value={String(out.subtitles.maxLines) as '1' | '2'} onChange={(v) => setOut({ subtitles: { ...out.subtitles, maxLines: Number(v) as 1 | 2 } })} options={[{ value: '1', label: '1 line' }, { value: '2', label: '2 lines' }]} />
                </div>
                <SelectField label="Characters per line" value={String(out.subtitles.maxChars)} onChange={(v) => setOut({ subtitles: { ...out.subtitles, maxChars: Number(v) } })} options={[{ value: '24', label: '24 · big, punchy' }, { value: '32', label: '32 · recommended' }, { value: '42', label: '42 · broadcast' }]} />
                <SelectField label="Caption style" value={out.subtitles.style} onChange={(v) => setOut({ subtitles: { ...out.subtitles, style: v as 'bold' } })} options={[{ value: 'bold', label: 'Bold, centred' }, { value: 'boxed', label: 'Boxed' }, { value: 'minimal', label: 'Minimal' }]} />
              </div>
            </div>
          </TabPanel>
        )}
      </div>
    </div>
  );
}

export function DemoNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="callout">
      <Info size={16} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}
