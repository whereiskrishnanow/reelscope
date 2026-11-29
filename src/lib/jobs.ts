import { store, uid } from './store';
import { videoStore } from './idb';
import { extractSignals } from './engine/signals';
import { buildSampleReports, sampleTranscript, sampleVideoUrl } from './samples';
import type { AnalysisOptions, Report } from './types';
import { cleanTitle } from './format';
import { decodeTo16k, toTranscript, transcribe } from './engine/stt';
import { captionTitle, downloadReel, reelStats, type IgReel } from './instagram';

export const STEPS = ['Reading video', 'Scanning frames and cuts', 'Measuring audio', 'Transcribing speech', 'Scoring and writing recommendations'];

const running = new Set<string>();

export const SUPPORTED_PLATFORMS: { name: string; re: RegExp }[] = [
  { name: 'Instagram', re: /^https?:\/\/(www\.|m\.)?instagram\.com\/([\w.]+\/)?(reel|reels|p|tv)\/[\w-]+/i },
  { name: 'TikTok', re: /^https?:\/\/(www\.|vm\.|m\.)?tiktok\.com\//i },
  { name: 'YouTube Shorts', re: /^https?:\/\/(www\.|m\.)?(youtube\.com\/shorts\/|youtu\.be\/)[\w-]+/i },
  { name: 'Facebook', re: /^https?:\/\/(www\.|m\.)?facebook\.com\/(reel|watch)/i },
];

export function classifyUrl(raw: string): { ok: true; platform: string; direct: boolean } | { ok: false; message: string } {
  const url = raw.trim();
  if (!url) return { ok: false, message: 'Paste a link to a Reel.' };
  let u: URL;
  try {
    u = new URL(url.startsWith('http') ? url : `https://${url}`);
  } catch {
    return { ok: false, message: 'That doesn’t look like a link.' };
  }
  const href = u.href;
  const p = SUPPORTED_PLATFORMS.find((x) => x.re.test(href));
  if (p) return { ok: true, platform: p.name, direct: false };
  if (/\.(mp4|mov|webm|m4v)(\?|$)/i.test(u.pathname)) return { ok: true, platform: 'Video file', direct: true };
  return { ok: false, message: 'That link isn’t a Reel we can read. Use an Instagram Reel, TikTok, YouTube Shorts or Facebook Reel link, or a direct .mp4/.mov file.' };
}

function setProgress(id: string, step: number, pct: number, note?: string) {
  store.updateReport(id, { progress: { step, pct: Math.round(pct * 100) / 100, note } });
}

async function runStt(id: string, src: Blob | string, o: AnalysisOptions) {
  setProgress(id, 3, 0.05, 'Preparing audio');
  const audio = await decodeTo16k(src);
  if (!audio) return null;
  const translate = o.language.translation === 'en';
  const forced = o.language.autoDetect ? null : o.language.primary;
  const res = await transcribe(audio, { translate, language: forced }, (p) => {
    if (p.phase === 'download') setProgress(id, 3, 0.1 + (p.pct ?? 0) * 0.4, `Downloading speech model (one time) · ${Math.round((p.pct ?? 0) * 100)}%`);
    if (p.phase === 'transcribe') setProgress(id, 3, 0.55, 'Listening to the audio');
    if (p.phase === 'translate') setProgress(id, 3, 0.8, 'Translating to English');
  });
  return toTranscript(res.chunks, res.translated, forced, res.language);
}

async function process(id: string, src: Blob | string, transcriptFrom?: string) {
  if (running.has(id)) return;
  running.add(id);
  try {
    const r = store.get().reports.find((x) => x.id === id);
    if (!r) return;
    setProgress(id, 0, 0);
    const quick = r.options.analysis.mode === 'quick';
    const { signals, thumb } = await extractSignals(src, { quick }, (p) => {
      if (p.phase === 'meta') setProgress(id, 0, p.pct);
      if (p.phase === 'frames') setProgress(id, 1, p.pct);
      if (p.phase === 'audio') setProgress(id, 2, p.pct);
    });
    setProgress(id, 3, 0);
    let transcript = transcriptFrom ? sampleTranscript(transcriptFrom) : (r.transcript ?? null);
    let sttError: string | undefined;
    if (!transcript && r.options.analysis.transcribe && signals.audio) {
      try {
        transcript = await runStt(id, src, r.options);
      } catch (e) {
        sttError = e instanceof Error ? e.message : 'Speech-to-text failed.';
        console.warn('STT failed', e);
      }
    }
    setProgress(id, 4, 0.6);
    await new Promise((res) => setTimeout(res, 250));
    if (sttError) console.info('Continuing without transcript:', sttError);
    store.updateReport(id, (cur) => ({
      status: 'done',
      progress: undefined,
      signals,
      thumb: cur.thumb && cur.source.kind === 'sample' ? cur.thumb : thumb || cur.thumb,
      transcript,
      error: undefined,
    }));
  } catch (e) {
    store.updateReport(id, { status: 'error', error: e instanceof Error ? e.message : 'Analysis failed.' });
  } finally {
    running.delete(id);
  }
}

export async function analyzeFile(file: File, options: AnalysisOptions): Promise<string> {
  const id = uid();
  const report: Report = {
    id,
    title: options.output.topic.trim() || cleanTitle(file.name),
    createdAt: Date.now(),
    source: { kind: 'upload', fileName: file.name, size: file.size },
    status: 'processing',
    progress: { step: 0, pct: 0 },
    options,
    hasBlob: true,
    transcript: null,
  };
  store.addReport(report);
  try {
    await videoStore.put(id, file);
  } catch {
    store.updateReport(id, { hasBlob: false });
  }
  void process(id, file);
  return id;
}

export async function analyzeUrl(url: string, options: AnalysisOptions): Promise<{ id?: string; error?: string }> {
  const c = classifyUrl(url);
  if (!c.ok) return { error: c.message };
  if (!c.direct) {
    return { error: `${c.platform} doesn’t let other websites download videos from a link. Save the Reel in the app (⋯ → Download), then upload the file here.` };
  }
  const href = url.startsWith('http') ? url.trim() : `https://${url.trim()}`;
  const id = uid();
  const short = new URL(href).pathname.split('/').filter(Boolean).slice(-1)[0] ?? '';
  let blob: Blob;
  try {
    const res = await fetch(href);
    if (!res.ok) throw new Error(String(res.status));
    blob = await res.blob();
  } catch {
    return { error: 'That server doesn’t allow the video to be downloaded from the browser. Download it and upload the file instead.' };
  }
  store.addReport({
    id,
    title: options.output.topic.trim() || cleanTitle(short || 'Linked video'),
    createdAt: Date.now(),
    source: { kind: 'url', url: href, platform: c.platform },
    status: 'processing',
    progress: { step: 0, pct: 0 },
    options,
    hasBlob: true,
    transcript: null,
  });
  await videoStore.put(id, blob).catch(() => store.updateReport(id, { hasBlob: false }));
  void process(id, blob);
  return { id };
}

/** Analyze one of the connected account's Reels: download via the Edge Function, pull real stats, then run the engine. */
export function analyzeInstagram(reel: IgReel, username: string, options: AnalysisOptions): string {
  const existing = store.get().reports.find((r) => r.source.kind === 'instagram' && r.source.mediaId === reel.id && r.status !== 'error');
  if (existing) return existing.id;
  const id = uid();
  const date = reel.timestamp ? new Date(reel.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '';
  store.addReport({
    id,
    title: options.output.topic.trim() || captionTitle(reel.caption) || `@${username} · ${date}`,
    createdAt: Date.now(),
    source: { kind: 'instagram', mediaId: reel.id, permalink: reel.permalink, username, postedAt: reel.timestamp },
    status: 'processing',
    progress: { step: 0, pct: 0, note: 'Downloading from Instagram' },
    options,
    thumb: reel.thumbnail ?? undefined,
    hasBlob: true,
    transcript: null,
  });
  void fetchAndProcess(id, reel.id);
  return id;
}

async function fetchAndProcess(id: string, mediaId: string) {
  try {
    const stats = reelStats(mediaId).catch(() => null);
    const blob = await downloadReel(mediaId, (pct) => setProgress(id, 0, pct * 0.9, `Downloading from Instagram · ${Math.round(pct * 100)}%`));
    await videoStore.put(id, blob).catch(() => store.updateReport(id, { hasBlob: false }));
    await process(id, blob);
    const actual = await stats;
    if (actual) store.updateReport(id, { actual });
  } catch (e) {
    store.updateReport(id, { status: 'error', error: e instanceof Error ? e.message : 'Couldn’t get this Reel from Instagram.' });
  }
}

export async function refreshInstagramStats(id: string) {
  const r = store.get().reports.find((x) => x.id === id);
  if (!r || r.source.kind !== 'instagram') return;
  const actual = await reelStats(r.source.mediaId, r.signals?.duration);
  store.updateReport(id, { actual });
}

export async function retry(id: string) {
  const r = store.get().reports.find((x) => x.id === id);
  if (!r) return;
  store.updateReport(id, { status: 'processing', error: undefined, progress: { step: 0, pct: 0 } });
  if (r.source.kind === 'sample') return process(id, sampleVideoUrl(r.source.sampleId), r.source.sampleId);
  if (r.source.kind === 'instagram') {
    const blob = await videoStore.get(id).catch(() => undefined);
    return blob ? process(id, blob) : fetchAndProcess(id, r.source.mediaId);
  }
  const blob = await videoStore.get(id).catch(() => undefined);
  if (!blob) {
    store.updateReport(id, { status: 'error', error: 'The original video is no longer stored on this device. Upload it again to re-analyze.' });
    return;
  }
  return process(id, blob);
}

export function seedIfNeeded() {
  const st = store.get();
  if (st.seeded) return;
  const { reports, pending } = buildSampleReports(st.prefs.defaults);
  store.markSeeded(reports);
  pending.forEach((id) => {
    const r = reports.find((x) => x.id === id)!;
    if (r.source.kind === 'sample') void process(id, sampleVideoUrl(r.source.sampleId), r.source.sampleId);
  });
}

export async function deleteReport(id: string) {
  store.deleteReport(id);
  await videoStore.delete(id).catch(() => undefined);
}

export async function getVideoSrc(r: Report): Promise<string | null> {
  if (r.videoUrl) return r.videoUrl;
  if (r.hasBlob) {
    const blob = await videoStore.get(r.id).catch(() => undefined);
    if (blob) return URL.createObjectURL(blob);
  }
  return null;
}
