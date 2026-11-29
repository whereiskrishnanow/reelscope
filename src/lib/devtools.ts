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
