import type { Segment, Transcript } from '../types';
import type { SttChunk } from './stt.worker';

/** Decode any audio/video source to mono 16 kHz PCM for Whisper. */
export async function decodeTo16k(src: Blob | string): Promise<Float32Array | null> {
  const buf = typeof src === 'string' ? await (await fetch(src)).arrayBuffer() : await src.arrayBuffer();
  const AC: typeof AudioContext = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  try {
    const decoded = await ctx.decodeAudioData(buf);
    const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000);
    const node = off.createBufferSource();
    node.buffer = decoded;
    node.connect(off.destination);
    node.start();
    const rendered = await off.startRendering();
    return rendered.getChannelData(0);
  } catch {
    return null;
  } finally {
    ctx.close().catch(() => undefined);
  }
}

let worker: Worker | null = null;
let seq = 0;

export interface SttProgress {
  phase: 'download' | 'transcribe' | 'translate';
  pct?: number;
}

export async function transcribe(audio: Float32Array, opts: { translate: boolean; language: string | null }, onProgress: (p: SttProgress) => void): Promise<{ chunks: SttChunk[]; translated: SttChunk[] | null; language: string | null }> {
  worker ??= new Worker(new URL('./stt.worker.ts', import.meta.url), { type: 'module' });
  const id = ++seq;
  const w = worker;
  return new Promise((resolve, reject) => {
    const onMsg = (e: MessageEvent) => {
      const m = e.data;
      if (m.id !== id) return;
      if (m.type === 'download') onProgress({ phase: 'download', pct: m.pct });
      else if (m.type === 'status') onProgress({ phase: m.phase });
      else if (m.type === 'done') {
        w.removeEventListener('message', onMsg);
        resolve({ chunks: m.chunks, translated: m.translated, language: m.language });
      } else if (m.type === 'error') {
        w.removeEventListener('message', onMsg);
        reject(new Error(m.message));
      }
    };
    w.addEventListener('message', onMsg);
    w.postMessage({ id, audio, translate: opts.translate, language: opts.language }, [audio.buffer]);
  });
}

// ---------- language identification for each line ----------

const STOP: Record<string, string[]> = {
  en: ['the', 'and', 'you', 'is', 'to', 'of', 'it', 'this', 'that', 'for', 'with', 'my', 'your', 'in', 'what', 'we', 'i', 'am', 'so', 'today', 'first', 'next', 'welcome', 'back', 'guys', 'are', 'was', 'will', 'just', 'here'],
  es: ['el', 'la', 'de', 'que', 'y', 'en', 'los', 'las', 'un', 'una', 'con', 'para', 'es', 'tu', 'por'],
  pt: ['o', 'a', 'de', 'que', 'e', 'do', 'da', 'em', 'um', 'uma', 'para', 'com', 'não', 'você', 'é'],
  fr: ['le', 'la', 'les', 'de', 'et', 'est', 'un', 'une', 'pour', 'avec', 'vous', 'je', 'que', 'pas', 'des'],
  de: ['der', 'die', 'das', 'und', 'ist', 'nicht', 'ich', 'du', 'mit', 'für', 'ein', 'eine', 'zu', 'auf', 'den'],
  id: ['dan', 'yang', 'ini', 'itu', 'di', 'ke', 'dengan', 'untuk', 'aku', 'kamu', 'tidak', 'ada', 'saya', 'akan', 'juga'],
  hi: ['hai', 'hain', 'aap', 'kya', 'nahi', 'mein', 'ka', 'ki', 'ke', 'yeh', 'woh', 'aur', 'bhi', 'toh', 'kar', 'lekin', 'bahut', 'bhaut', 'thoda', 'hum', 'tum', 'bas', 'accha', 'kitna', 'yahan', 'wahan', 'dekho', 'chalo', 'raha', 'rahi'],
};

const SCRIPTS: [string, RegExp][] = [
  ['hi', /[\u0900-\u097F]/g],
  ['te', /[\u0C00-\u0C7F]/g],
  ['ta', /[\u0B80-\u0BFF]/g],
  ['ar', /[\u0600-\u06FF]/g],
  ['ja', /[\u3040-\u30FF\u4E00-\u9FFF]/g],
];

/** Non-Latin script that makes up at least 30% of the letters, if any. */
function scriptLang(text: string): string | null {
  const letters = (text.match(/\p{L}/gu) ?? []).length || 1;
  for (const [lang, re] of SCRIPTS) if ((text.match(re) ?? []).length / letters >= 0.3) return lang;
  return null;
}

function stopScores(text: string): Record<string, number> {
  const words = text.toLowerCase().replace(/[^\p{L}\s']/gu, ' ').split(/\s+/).filter(Boolean);
  const out: Record<string, number> = {};
  for (const [lang, list] of Object.entries(STOP)) out[lang] = words.filter((w) => list.includes(w)).length;
  return out;
}

export function detectLang(text: string): string {
  const script = scriptLang(text);
  if (script) return script;
  const scores = stopScores(text);
  return Object.entries(scores).sort((a, b) => b[1] - a[1])[0][1] > 0 ? Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0] : 'en';
}

/** Script wins (Devanagari etc.); otherwise trust Whisper's detection unless stop-words clearly disagree. */
function lineLang(text: string, detected: string | null): string {
  const script = scriptLang(text);
  if (script) return script;
  const scores = stopScores(text);
  if (!detected) return detectLang(text);
  const latinDetected = !['hi', 'te', 'ta', 'ar', 'ja'].includes(detected);
  if (!latinDetected) {
    // Romanized Hindi vs English: whichever has more of its common words.
    if (detected === 'hi' && scores.hi > scores.en) return 'hi';
    return 'en';
  }
  const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  return best[1] >= 2 && best[0] !== detected && best[1] > (scores[detected] ?? 0) + 1 ? best[0] : detected;
}

/** Turn Whisper chunks (+ optional English translation pass) into our transcript shape. */
export function toTranscript(chunksIn: SttChunk[], translated: SttChunk[] | null, forcedLang: string | null, detected: string | null = null): Transcript | null {
  if (!chunksIn.length) return null;
  const chunks = splitSentences(chunksIn);
  const segments: Segment[] = chunks.map((c) => ({
    start: +c.start.toFixed(2),
    end: +Math.max(c.end, c.start + 0.3).toFixed(2),
    text: c.text,
    lang: forcedLang ?? lineLang(c.text, detected),
    translations: {},
  }));
  // Majority language decides lines that are too short to call on their own.
  const counts: Record<string, number> = {};
  segments.forEach((s) => (counts[s.lang] = (counts[s.lang] ?? 0) + s.text.length));
  const major = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  segments.forEach((s) => {
    if (s.text.split(/\s+/).length < 3 && !/[^\u0000-ɏ]/.test(s.text)) s.lang = forcedLang ?? major;
  });
  const spoken = [...new Set(segments.map((s) => s.lang))];
  const hasEnglishTrack = !!translated?.length && !(spoken.length === 1 && spoken[0] === 'en');
  if (hasEnglishTrack) {
    const assigned: string[][] = segments.map(() => []);
    for (const t of translated!) {
      let best = -1;
      let bestOverlap = 0;
      segments.forEach((s, i) => {
        const o = Math.min(t.end, s.end) - Math.max(t.start, s.start);
        if (o > bestOverlap) (bestOverlap = o), (best = i);
      });
      if (best >= 0) assigned[best].push(t.text);
    }
    segments.forEach((s, i) => {
      const text = assigned[i].join(' ') || (s.lang === 'en' ? s.text : '');
      if (text) s.translations.en = text;
    });
  }
  return {
    source: 'stt',
    spokenLanguages: spoken,
    translationLanguages: hasEnglishTrack ? ['en'] : [],
    segments,
  };
}

/** Whisper chunks can hold several sentences; split them and share the time by length. */
function splitSentences(chunks: SttChunk[]): SttChunk[] {
  const out: SttChunk[] = [];
  for (const c of chunks) {
    const parts = c.text.match(/[^.!?।]+[.!?।]+["”’)]*|[^.!?।]+$/g)?.map((x) => x.trim()).filter(Boolean) ?? [c.text];
    if (parts.length < 2) {
      out.push(c);
      continue;
    }
    const total = parts.reduce((a, x) => a + x.length, 0);
    let t = c.start;
    for (const x of parts) {
      const d = ((c.end - c.start) * x.length) / total;
      out.push({ start: t, end: t + d, text: x });
      t += d;
    }
  }
  return out;
}
