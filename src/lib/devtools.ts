// Dev-only: precompute sample signals so first-run reports render instantly.
// Run `await window.__precomputeSamples()` in the dev server's page.
import { extractSignals } from './engine/signals';
import { SAMPLES, sampleVideoUrl } from './samples';

declare global {
  interface Window {
    __precomputeSamples?: () => Promise<unknown>;
  }
}

window.__precomputeSamples = async () => {
  const out = [];
  for (const s of SAMPLES) {
    const { signals, thumb } = await extractSignals(sampleVideoUrl(s.id), { quick: false }, () => undefined);
    out.push({ id: s.id, signals, thumb: thumb ? 'captured' : '' });
  }
  const res = await fetch('/__dev/save-sample-signals', { method: 'POST', body: JSON.stringify(out) });
  return { saved: await res.json(), summary: out.map((o) => ({ id: o.id, frames: o.signals.frames.length, cuts: o.signals.cuts, audio: !!o.signals.audio })) };
};

declare global {
  interface Window {
    __testStt?: (url: string, translate?: boolean) => Promise<unknown>;
  }
}
window.__testStt = async (url: string, translate = false) => {
  const { decodeTo16k, transcribe, toTranscript } = await import('./engine/stt');
  const t0 = performance.now();
  const audio = await decodeTo16k(url);
  if (!audio) return 'no audio';
  const log: string[] = [];
  const res = await transcribe(audio, { translate, language: null }, (p) => log.push(`${p.phase}${p.pct != null ? ' ' + Math.round(p.pct * 100) : ''}`));
  const tr = toTranscript(res.chunks, res.translated, null, res.language);
  return { detected: res.language, secs: ((performance.now() - t0) / 1000).toFixed(1), phases: [...new Set(log.map((l) => l.split(' ')[0]))], langs: tr?.spokenLanguages, segs: tr?.segments.map((s) => `${s.start}-${s.end} [${s.lang}] ${s.text}${s.translations.en ? ' => ' + s.translations.en : ''}`) };
};
