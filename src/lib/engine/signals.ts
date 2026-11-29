import type { FrameSample, Signals } from '../types';

/**
 * In-browser signal extraction. Everything here is measured from the actual
 * file: frames are sampled with canvas, audio is decoded with Web Audio.
 */

export interface ExtractProgress {
  phase: 'meta' | 'frames' | 'audio';
  pct: number; // 0-1 within phase
}

function waitFor(el: HTMLMediaElement, ev: string, ms = 8000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      ev === 'seeked' ? resolve() : reject(new Error(`Timed out waiting for ${ev}`));
    }, ms);
    const ok = () => {
      cleanup();
      resolve();
    };
    const fail = () => {
      cleanup();
      reject(new Error('This file could not be decoded. Try an MP4 (H.264) or MOV export.'));
    };
    function cleanup() {
      window.clearTimeout(timer);
      el.removeEventListener(ev, ok);
      el.removeEventListener('error', fail);
    }
    el.addEventListener(ev, ok, { once: true });
    el.addEventListener('error', fail, { once: true });
  });
}

export interface ExtractResult {
  signals: Signals;
  thumb: string;
}

export async function extractSignals(
  src: Blob | string,
  opts: { quick: boolean },
  onProgress: (p: ExtractProgress) => void,
): Promise<ExtractResult> {
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;
  onProgress({ phase: 'meta', pct: 0 });
  try {
    await waitFor(video, 'loadeddata', 15000);
    const duration = video.duration;
    if (!isFinite(duration) || duration <= 0) throw new Error('Could not read the video duration.');
    if (duration > 600) throw new Error('This video is longer than 10 minutes. Reels analysis supports up to 10 minutes.');
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) throw new Error('No video track found in this file.');
    onProgress({ phase: 'meta', pct: 1 });

    // --- Frames ---
    const step = opts.quick ? 0.5 : duration > 90 ? 0.5 : 0.25;
    const cw = 72;
    const ch = Math.max(32, Math.round((cw * height) / width));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const frames: FrameSample[] = [];
    let prev: Uint8ClampedArray | null = null;
    const times: number[] = [];
    for (let t = 0.05; t < duration - 0.02; t += step) times.push(+t.toFixed(3));
    let thumb = '';
    const thumbAt = Math.min(1, duration / 3);

    for (let i = 0; i < times.length; i++) {
      const t = times[i];
      video.currentTime = t;
      await waitFor(video, 'seeked', 3000);
      ctx.drawImage(video, 0, 0, cw, ch);
      const data = ctx.getImageData(0, 0, cw, ch).data;
      frames.push(measureFrame(t, data, prev, cw, ch));
      prev = new Uint8ClampedArray(data);
      if (!thumb && t >= thumbAt) thumb = makeThumb(video, width, height);
      if (i % 4 === 0) onProgress({ phase: 'frames', pct: i / times.length });
    }
    if (!thumb) thumb = makeThumb(video, width, height);
    onProgress({ phase: 'frames', pct: 1 });

    const cuts = detectCuts(frames);

    // --- Audio ---
    onProgress({ phase: 'audio', pct: 0 });
    const audio = await analyseAudio(src).catch(() => null);
    onProgress({ phase: 'audio', pct: 1 });

    const signals: Signals = {
      version: 1,
      duration: +duration.toFixed(3),
      width,
      height,
      step,
      frames,
      cuts,
      audio,
    };
    return { signals, thumb };
  } finally {
    video.removeAttribute('src');
    video.load();
    if (typeof src !== 'string') URL.revokeObjectURL(url);
  }
}

function measureFrame(t: number, d: Uint8ClampedArray, prev: Uint8ClampedArray | null, w: number, h: number): FrameSample {
  const n = w * h;
  const lum = new Float32Array(n);
  let sum = 0;
  let satSum = 0;
  let diff = 0;
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    lum[p] = y;
    sum += y;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    satSum += mx === 0 ? 0 : (mx - mn) / mx;
    if (prev) diff += (Math.abs(r - prev[i]) + Math.abs(g - prev[i + 1]) + Math.abs(b - prev[i + 2])) / 3;
  }
  const mean = sum / n;
  let v = 0;
  for (let p = 0; p < n; p++) v += (lum[p] - mean) ** 2;
  // Mean absolute gradient as a sharpness/detail proxy.
  let grad = 0;
  let gc = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      grad += Math.abs(lum[p + 1] - lum[p - 1]) + Math.abs(lum[p + w] - lum[p - w]);
      gc++;
    }
  }
  return {
    t,
    luma: +mean.toFixed(1),
    contrast: +Math.sqrt(v / n).toFixed(1),
    sat: +(satSum / n).toFixed(3),
    diff: prev ? +(diff / n).toFixed(2) : 0,
    sharp: +(grad / Math.max(1, gc)).toFixed(2),
  };
}

export function detectCuts(frames: FrameSample[]): number[] {
  if (frames.length < 3) return [];
  const diffs = frames.map((f) => f.diff).slice(1);
  const sorted = [...diffs].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] || 0;
  const threshold = Math.max(8, median * 6);
  const cuts: number[] = [];
  for (let i = 1; i < frames.length; i++) {
    const d = frames[i].diff;
    const before = frames[i - 1]?.diff ?? 0;
    const after = frames[i + 1]?.diff ?? 0;
    if (d > threshold && d >= before && d >= after) {
      const t = (frames[i - 1].t + frames[i].t) / 2;
      if (!cuts.length || t - cuts[cuts.length - 1] > 0.3) cuts.push(+t.toFixed(2));
    }
  }
  return cuts;
}

function makeThumb(video: HTMLVideoElement, w: number, h: number): string {
  const tw = 180;
  const th = 320;
  const c = document.createElement('canvas');
  c.width = tw;
  c.height = th;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, tw, th);
  // cover-fit
  const scale = Math.max(tw / w, th / h);
  const dw = w * scale, dh = h * scale;
  ctx.drawImage(video, (tw - dw) / 2, (th - dh) / 2, dw, dh);
  try {
    return c.toDataURL('image/jpeg', 0.72);
  } catch {
    return '';
  }
}

async function analyseAudio(src: Blob | string): Promise<Signals['audio']> {
  const buf = typeof src === 'string' ? await (await fetch(src)).arrayBuffer() : await src.arrayBuffer();
  const AC: typeof AudioContext = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  try {
    const audio = await ctx.decodeAudioData(buf);
    const sr = audio.sampleRate;
    const chs = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
    const len = audio.length;
    const hop = 0.05;
    const win = Math.round(sr * hop);
    const db: number[] = [];
    let clipped = 0;
    for (let start = 0; start < len; start += win) {
      const end = Math.min(len, start + win);
      let acc = 0;
      for (let i = start; i < end; i++) {
        let s = 0;
        for (const c of chs) s += c[i];
        s /= chs.length;
        acc += s * s;
        if (Math.abs(s) >= 0.995) clipped++;
      }
      const rms = Math.sqrt(acc / Math.max(1, end - start));
      db.push(+Math.max(-90, 20 * Math.log10(rms + 1e-9)).toFixed(1));
    }
    return { hop, db, clipRatio: +(clipped / len).toFixed(6) };
  } finally {
    ctx.close().catch(() => undefined);
  }
}
