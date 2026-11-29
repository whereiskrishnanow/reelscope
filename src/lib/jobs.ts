import { store, uid } from './store';
import { videoStore } from './idb';
import { extractSignals } from './engine/signals';
import { buildSampleReports, sampleTranscript, sampleVideoUrl } from './samples';
import type { ActualMetrics, AnalysisOptions, Report } from './types';
import { cleanTitle } from './format';
import { decodeTo16k, toTranscript, transcribe } from './engine/stt';
import { captionTitle, downloadReel, lookupReel, reelStats, type IgLookup, type IgReel } from './instagram';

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

export async function analyzeFile(file: File, options: AnalysisOptions, extra?: { title?: string; actual?: ActualMetrics; competitor?: boolean }): Promise<string> {
  const id = uid();
  const report: Report = {
    id,
    title: options.output.topic.trim() || extra?.title || cleanTitle(file.name),
    createdAt: Date.now(),
    source: { kind: 'upload', fileName: file.name, size: file.size },
    status: 'processing',
    progress: { step: 0, pct: 0 },
    options: extra?.competitor ? { ...options, analysis: { ...options.analysis, competitor: true } } : options,
    hasBlob: true,
    transcript: null,
    ...(extra?.actual ? { actual: extra.actual } : {}),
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

/** Analyze one of the connected account's own Reels: video + full insights. */
export function analyzeInstagram(reel: IgReel, username: string, options: AnalysisOptions): string {
  const existing = findExisting(reel.id);
  if (existing) return existing;
  const id = uid();
  store.addReport({
    id,
    title: titleFor(reel, username, options),
    createdAt: Date.now(),
    source: { kind: 'instagram', mediaId: reel.id, permalink: reel.permalink, username, postedAt: reel.timestamp, owned: true, shortcode: reel.shortcode },
    status: 'processing',
    progress: { step: 0, pct: 0, note: 'Downloading from Instagram' },
    options,
    thumb: reel.thumbnail ?? undefined,
    hasBlob: true,
    transcript: null,
  });
  void fetchAndProcess(id, { mediaId: reel.id }, () => reelStats(reel.id));
  return id;
}

/** Analyze any Business/Creator account's Reel found by link (Business Discovery). */
export function analyzeDiscovered(found: IgLookup, options: AnalysisOptions): string {
  const { reel, account } = found;
  if (found.own) return analyzeInstagram(reel, account.username, options);
  const existing = findExisting(reel.id);
  if (existing) return existing;
  const id = uid();
  store.addReport({
    id,
    title: titleFor(reel, account.username, options),
    createdAt: Date.now(),
    source: { kind: 'instagram', mediaId: reel.id, permalink: reel.permalink, username: account.username, postedAt: reel.timestamp, owned: false, shortcode: reel.shortcode },
    status: 'processing',
    progress: { step: 0, pct: 0, note: 'Downloading from Instagram' },
    options: { ...options, analysis: { ...options.analysis, competitor: true } },
    thumb: reel.thumbnail ?? undefined,
    hasBlob: true,
    transcript: null,
    actual: publicStats(found),
  });
  void fetchAndProcess(id, { mediaUrl: reel.mediaUrl! }, null);
  return id;
}

export function publicStats(found: IgLookup): ActualMetrics {
  return {
    source: 'instagram-public',
    fetchedAt: Date.now(),
    views: found.reel.views ?? undefined,
    likes: found.reel.likes ?? undefined,
    comments: found.reel.comments ?? undefined,
    followers: found.account.followers ?? undefined,
    benchmark: found.benchmarks ?? undefined,
  };
}

function findExisting(mediaId: string) {
  return store.get().reports.find((r) => r.source.kind === 'instagram' && r.source.mediaId === mediaId && r.status !== 'error')?.id;
}

function titleFor(reel: IgReel, username: string, options: AnalysisOptions) {
  const date = reel.timestamp ? new Date(reel.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '';
  return options.output.topic.trim() || captionTitle(reel.caption) || `@${username} · ${date}`;
}

async function fetchAndProcess(id: string, src: { mediaId: string } | { mediaUrl: string }, getStats: (() => Promise<ActualMetrics>) | null) {
  try {
    const stats = getStats ? getStats().catch(() => null) : Promise.resolve(null);
    const blob = await downloadReel(src, (pct) => setProgress(id, 0, pct * 0.9, `Downloading from Instagram · ${Math.round(pct * 100)}%`));
    await videoStore.put(id, blob).catch(() => store.updateReport(id, { hasBlob: false }));
    await process(id, blob);
    const actual = await stats;
    if (actual) store.updateReport(id, { actual });
  } catch (e) {
    store.updateReport(id, { status: 'error', error: e instanceof Error ? e.message : 'Couldn’t get this Reel from Instagram.' });
  }
}

/** Re-fetch stats: own Reels → insights; other accounts → public counts + benchmarks. */
export async function refreshInstagramStats(id: string) {
  const r = store.get().reports.find((x) => x.id === id);
  if (!r || r.source.kind !== 'instagram') return;
  if (r.source.owned !== false) {
    store.updateReport(id, { actual: await reelStats(r.source.mediaId, r.signals?.duration) });
    return;
  }
  if (!r.source.shortcode) return;
  const found = await lookupReel(r.source.username, r.source.shortcode);
  store.updateReport(id, { actual: publicStats(found) });
}

export async function retry(id: string) {
  const r = store.get().reports.find((x) => x.id === id);
  if (!r) return;
  store.updateReport(id, { status: 'processing', error: undefined, progress: { step: 0, pct: 0 } });
  if (r.source.kind === 'sample') return process(id, sampleVideoUrl(r.source.sampleId), r.source.sampleId);
  if (r.source.kind === 'instagram') {
    const blob = await videoStore.get(id).catch(() => undefined);
    if (blob) return process(id, blob);
    const ig = r.source;
    if (ig.owned !== false) return fetchAndProcess(id, { mediaId: ig.mediaId }, () => reelStats(ig.mediaId));
    try {
      const found = await lookupReel(ig.username, ig.shortcode ?? '');
      if (!found.reel.mediaUrl) throw new Error('Instagram no longer shares the video for this Reel. Upload the file to re-analyze it.');
      store.updateReport(id, { actual: publicStats(found) });
      return fetchAndProcess(id, { mediaUrl: found.reel.mediaUrl }, null);
    } catch (e) {
      store.updateReport(id, { status: 'error', error: e instanceof Error ? e.message : 'Couldn’t get this Reel from Instagram.' });
      return;
    }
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
