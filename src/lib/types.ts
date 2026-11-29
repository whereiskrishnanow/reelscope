export type LangCode = string;

export type SectionKey =
  | 'hook'
  | 'pacing'
  | 'visual'
  | 'audio'
  | 'script'
  | 'captions'
  | 'cta'
  | 'performance';

export type AnalysisMode = 'full' | 'quick' | 'custom';
export type Objective = 'reach' | 'engagement' | 'followers' | 'sales' | 'education';
export type Tone = 'energetic' | 'calm' | 'professional' | 'funny' | 'inspiring' | 'casual';

export interface AnalysisOptions {
  language: {
    autoDetect: boolean;
    primary: LangCode;
    codeSwitching: boolean;
    transcriptView: 'original' | 'translation' | 'both';
    translation: LangCode | 'none';
    report: LangCode;
  };
  analysis: {
    mode: AnalysisMode;
    modules: SectionKey[];
    competitor: boolean;
    transcribe: boolean;
  };
  output: {
    detail: 'detailed' | 'concise';
    transcript: { timestamps: boolean; highlightFillers: boolean; languageTags: boolean };
    subtitles: { format: 'srt' | 'vtt'; maxChars: number; maxLines: 1 | 2; style: 'bold' | 'minimal' | 'boxed' };
    recStyle: 'steps' | 'brief';
    audience: string;
    objective: Objective;
    tone: Tone;
    topic: string;
  };
}

export interface FrameSample {
  t: number;
  luma: number; // 0-255 mean
  contrast: number; // luma std dev
  sat: number; // 0-1 mean saturation
  diff: number; // mean abs RGB diff vs previous sample (0-255)
  sharp: number; // mean abs luma gradient
}

export interface Signals {
  version: 1;
  duration: number;
  width: number;
  height: number;
  step: number;
  frames: FrameSample[];
  cuts: number[];
  audio: { hop: number; db: number[]; clipRatio: number } | null;
}

export interface Segment {
  start: number;
  end: number;
  text: string;
  lang: LangCode;
  translations: Record<LangCode, string>;
}

export interface Transcript {
  source: 'sample' | 'import' | 'stt';
  spokenLanguages: LangCode[];
  translationLanguages: LangCode[];
  segments: Segment[];
}

export interface ActualMetrics {
  source?: 'manual' | 'instagram' | 'instagram-public';
  followers?: number;
  benchmark?: { sample: number; medianViews: number | null; medianLikes: number | null; medianComments: number | null };
  fetchedAt?: number;
  reach?: number;
  skipRate?: number;
  views?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  saves?: number;
  follows?: number;
  avgWatchSec?: number;
}

export type ReportSource =
  | { kind: 'upload'; fileName: string; size: number }
  | { kind: 'url'; url: string; platform: string }
  | { kind: 'instagram'; mediaId: string; permalink: string; username: string; postedAt: string; owned?: boolean; shortcode?: string | null }
  | { kind: 'sample'; sampleId: string };

export interface Report {
  id: string;
  title: string;
  createdAt: number;
  updatedAt?: number;
  source: ReportSource;
  status: 'processing' | 'done' | 'error';
  error?: string;
  progress?: { step: number; pct: number; note?: string };
  options: AnalysisOptions;
  thumb?: string;
  videoUrl?: string; // for bundled sample clips
  hasBlob?: boolean; // video stored in IndexedDB
  signals?: Signals;
  transcript?: Transcript | null;
  actual?: ActualMetrics;
}

// ---------- Derived analysis ----------

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'info';

export interface Check {
  id: string;
  section: SectionKey;
  status: CheckStatus;
  label: string;
  detail: string;
  t?: number;
  weight: number; // points this check moved the section score
  recId?: string;
}

export interface Metric {
  label: string;
  value: string;
  hint?: string;
  tone?: 'good' | 'ok' | 'bad';
}

export interface SectionResult {
  key: SectionKey;
  title: string;
  included: boolean;
  score: number | null;
  verdict: string;
  unavailable?: string;
  metrics: Metric[];
  checks: Check[];
}

export interface Recommendation {
  id: string;
  section: SectionKey;
  title: string;
  why: string;
  steps: string[];
  impact: 'high' | 'medium' | 'low';
  t?: number;
}

export interface KeyMoment {
  t: number;
  label: string;
  detail: string;
  kind: 'good' | 'warn' | 'info';
  recId?: string;
}

export interface HookSuggestion {
  text: string;
  angle: string;
  why: string;
}

export interface Span {
  start: number;
  end: number;
}

export interface AnalysisResult {
  overall: number;
  grade: string;
  summary: string;
  sections: Record<SectionKey, SectionResult>;
  strengths: Check[];
  weaknesses: Check[];
  recommendations: Recommendation[];
  moments: KeyMoment[];
  hooks: HookSuggestion[];
  retention: { t: number; v: number }[];
  predicted: { hold3: number; avgView: number; completion: number };
  shots: Span[];
  speech: Span[];
  silences: Span[];
  wpm: number | null;
  language: { detected: LangCode[]; mix: Record<LangCode, number> } | null;
}
