import transcripts from '../data/sample-transcripts.json';
import precomputed from '../data/sample-signals.json';
import type { AnalysisOptions, Report, Signals, Transcript } from './types';
import { defaultOptions } from './options';

interface SampleManifest {
  id: string;
  title: string;
  video: string;
  poster: string;
  duration: number;
  width: number;
  height: number;
  spokenLanguages: string[];
  translationLanguages: string[];
  segments: { start: number; end: number; text: string; lang: string; translations: Record<string, string> }[];
}

export const SAMPLES = transcripts as SampleManifest[];

export const SAMPLE_META: Record<string, { topic: string; benefit: string; options?: (o: AnalysisOptions) => AnalysisOptions; ageHours: number }> = {
  'sample-morning-habits': {
    topic: 'morning routine',
    benefit: 'sharper focus',
    ageHours: 30,
    options: (o) => ({ ...o, output: { ...o.output, objective: 'education', tone: 'energetic', audience: 'Young professionals' } }),
  },
  'sample-street-food': {
    topic: 'street food',
    benefit: 'a full food tour on a budget',
    ageHours: 76,
    options: (o) => ({ ...o, output: { ...o.output, objective: 'reach', tone: 'casual', audience: 'General audience' }, language: { ...o.language, translation: 'en' } }),
  },
  'sample-pasta': {
    topic: '10-minute dinner',
    benefit: 'dinner in 10 minutes',
    ageHours: 150,
    options: (o) => ({ ...o, output: { ...o.output, objective: 'followers', tone: 'calm', audience: 'Students' }, language: { ...o.language, translation: 'en', transcriptView: 'both' } }),
  },
};

export function sampleTranscript(id: string): Transcript | null {
  const m = SAMPLES.find((x) => x.id === id);
  if (!m) return null;
  return {
    source: 'sample',
    spokenLanguages: m.spokenLanguages,
    translationLanguages: m.translationLanguages,
    segments: m.segments,
  };
}

export function sampleVideoUrl(id: string): string {
  const m = SAMPLES.find((x) => x.id === id);
  return m ? `${import.meta.env.BASE_URL}${m.video}` : '';
}

const PRE = precomputed as { id: string; signals: Signals; thumb: string }[];

/** Build the seeded sample reports. Returns ids that still need processing. */
export function buildSampleReports(defaults: AnalysisOptions = defaultOptions()): { reports: Report[]; pending: string[] } {
  const pending: string[] = [];
  const reports = SAMPLES.map((m): Report => {
    const meta = SAMPLE_META[m.id];
    const pre = PRE.find((p) => p.id === m.id);
    const id = `r-${m.id}`;
    if (!pre) pending.push(id);
    return {
      id,
      title: m.title,
      createdAt: Date.now() - (meta?.ageHours ?? 24) * 3600_000,
      source: { kind: 'sample', sampleId: m.id },
      status: pre ? 'done' : 'processing',
      options: meta?.options ? meta.options(defaults) : defaults,
      videoUrl: sampleVideoUrl(m.id),
      thumb: `${import.meta.env.BASE_URL}${m.poster}`,
      signals: pre?.signals,
      transcript: sampleTranscript(m.id),
    };
  });
  return { reports, pending };
}
