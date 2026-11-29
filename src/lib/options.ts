import type { AnalysisOptions, Objective, SectionKey, Tone } from './types';

export const LANGUAGES: { code: string; label: string; native: string }[] = [
  { code: 'en', label: 'English', native: 'English' },
  { code: 'hi', label: 'Hindi', native: 'हिन्दी' },
  { code: 'es', label: 'Spanish', native: 'Español' },
  { code: 'pt', label: 'Portuguese', native: 'Português' },
  { code: 'fr', label: 'French', native: 'Français' },
  { code: 'de', label: 'German', native: 'Deutsch' },
  { code: 'te', label: 'Telugu', native: 'తెలుగు' },
  { code: 'ta', label: 'Tamil', native: 'தமிழ்' },
  { code: 'ar', label: 'Arabic', native: 'العربية' },
  { code: 'id', label: 'Indonesian', native: 'Bahasa Indonesia' },
  { code: 'ja', label: 'Japanese', native: '日本語' },
];

export const langLabel = (code: string) => LANGUAGES.find((l) => l.code === code)?.label ?? code.toUpperCase();

export const SECTION_META: Record<SectionKey, { title: string; short: string; blurb: string }> = {
  hook: { title: 'Hook', short: 'Hook', blurb: 'The first 3 seconds: does it stop the scroll?' },
  pacing: { title: 'Retention & pacing', short: 'Pacing', blurb: 'Shot length, dead air and where viewers are likely to drop.' },
  visual: { title: 'Visual quality', short: 'Visual', blurb: 'Resolution, framing, exposure, contrast and sharpness.' },
  audio: { title: 'Audio', short: 'Audio', blurb: 'Loudness, clarity, clipping and silence.' },
  script: { title: 'Storytelling', short: 'Story', blurb: 'Structure, clarity and payoff of what is said.' },
  captions: { title: 'Captions', short: 'Captions', blurb: 'Subtitle readability and translation readiness.' },
  cta: { title: 'Call to action', short: 'CTA', blurb: 'Does the Reel ask for one clear next step?' },
  performance: { title: 'Performance', short: 'Perf.', blurb: 'Predicted retention, plus your real numbers if you add them.' },
};

export const SECTION_ORDER: SectionKey[] = ['hook', 'pacing', 'visual', 'audio', 'script', 'captions', 'cta', 'performance'];

export const FOCUS_PRESETS: { id: string; label: string; modules: SectionKey[] }[] = [
  { id: 'hook', label: 'Hook-focused', modules: ['hook'] },
  { id: 'retention', label: 'Retention & pacing', modules: ['pacing', 'performance'] },
  { id: 'visual', label: 'Visual & editing', modules: ['visual', 'pacing'] },
  { id: 'audio', label: 'Audio & speech', modules: ['audio', 'captions'] },
  { id: 'script', label: 'Script & storytelling', modules: ['script', 'hook', 'cta'] },
  { id: 'performance', label: 'Performance analytics', modules: ['performance'] },
];

export const OBJECTIVES: { value: Objective; label: string }[] = [
  { value: 'reach', label: 'Reach new viewers' },
  { value: 'engagement', label: 'Engagement' },
  { value: 'followers', label: 'Grow followers' },
  { value: 'sales', label: 'Drive sales or clicks' },
  { value: 'education', label: 'Teach something' },
];

export const TONES: { value: Tone; label: string }[] = [
  { value: 'energetic', label: 'Energetic' },
  { value: 'calm', label: 'Calm' },
  { value: 'professional', label: 'Professional' },
  { value: 'funny', label: 'Funny' },
  { value: 'inspiring', label: 'Inspiring' },
  { value: 'casual', label: 'Casual' },
];

export const AUDIENCES = ['General audience', 'Gen Z', 'Young professionals', 'Creators', 'Students', 'Parents', 'Small business owners'];

export function defaultOptions(): AnalysisOptions {
  return {
    language: {
      autoDetect: true,
      primary: 'en',
      codeSwitching: true,
      transcriptView: 'original',
      translation: 'en',
      report: 'en',
    },
    analysis: { mode: 'full', modules: [...SECTION_ORDER], competitor: false, transcribe: true },
    output: {
      detail: 'detailed',
      transcript: { timestamps: true, highlightFillers: true, languageTags: true },
      subtitles: { format: 'srt', maxChars: 32, maxLines: 2, style: 'bold' },
      recStyle: 'steps',
      audience: 'General audience',
      objective: 'engagement',
      tone: 'energetic',
      topic: '',
    },
  };
}

/** Which sections an option set includes. */
export function includedSections(o: AnalysisOptions): SectionKey[] {
  if (o.analysis.mode === 'custom') return SECTION_ORDER.filter((k) => o.analysis.modules.includes(k));
  return [...SECTION_ORDER];
}

/** Short, human summary of non-default choices, shown on the collapsed options row. */
export function optionsSummary(o: AnalysisOptions): string {
  const parts: string[] = [];
  if (o.analysis.mode === 'quick') parts.push('Quick analysis');
  else if (o.analysis.mode === 'custom') {
    const preset = FOCUS_PRESETS.find(
      (p) => p.modules.length === o.analysis.modules.length && p.modules.every((m) => o.analysis.modules.includes(m)),
    );
    parts.push(preset ? preset.label : `Custom · ${o.analysis.modules.length} areas`);
  } else parts.push('Full analysis');
  parts.push(o.language.autoDetect ? 'Auto-detect language' : langLabel(o.language.primary));
  if (o.analysis.competitor) parts.push('Competitor');
  return parts.join(' · ');
}

export function mergeOptions(base: AnalysisOptions, patch: Partial<AnalysisOptions> | undefined): AnalysisOptions {
  if (!patch) return base;
  return {
    language: { ...base.language, ...patch.language },
    analysis: { ...base.analysis, ...patch.analysis },
    output: {
      ...base.output,
      ...patch.output,
      transcript: { ...base.output.transcript, ...patch.output?.transcript },
      subtitles: { ...base.output.subtitles, ...patch.output?.subtitles },
    },
  };
}
