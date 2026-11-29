/// <reference lib="webworker" />
// Speech-to-text in a Web Worker using Whisper (transformers.js).
// The model downloads once from the Hugging Face CDN and is cached by the browser.
import type { AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

// Loaded from the CDN at runtime (pinned version) instead of being bundled:
// keeps the deploy small and the speech engine out of the app bundle.
const TRANSFORMERS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/+esm';
type TF = typeof import('@huggingface/transformers');
let tf: Promise<TF> | null = null;
const lib = () => (tf ??= import(/* @vite-ignore */ TRANSFORMERS).then((m: TF) => ((m.env.allowLocalModels = false), m)));

const MODEL = 'onnx-community/whisper-base';

let asr: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

function load(onProgress: (pct: number) => void) {
  if (!asr) {
    const files: Record<string, { loaded: number; total: number }> = {};
    asr = lib().then(({ pipeline }) => pipeline('automatic-speech-recognition', MODEL, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
        if (p.status === 'progress' && p.file && p.total) {
          files[p.file] = { loaded: p.loaded ?? 0, total: p.total };
          const all = Object.values(files);
          onProgress(all.reduce((a, f) => a + f.loaded, 0) / Math.max(1, all.reduce((a, f) => a + f.total, 0)));
        }
      },
    })) as Promise<AutomaticSpeechRecognitionPipeline>;
    asr.catch(() => (asr = null));
  }
  return asr;
}

export interface SttRequest {
  id: number;
  audio: Float32Array; // mono, 16 kHz
  translate: boolean;
  language: string | null; // force a language, or null to detect
}

export interface SttChunk {
  start: number;
  end: number;
  text: string;
}

self.onmessage = async (e: MessageEvent<SttRequest>) => {
  const { id, audio, translate, language: forced } = e.data;
  const post = (m: object) => (self as unknown as Worker).postMessage({ id, ...m });
  try {
    const t = await load((pct) => post({ type: 'download', pct }));
    post({ type: 'status', phase: 'transcribe' });
    const language = forced ?? (await detectLanguage(t, audio));
    const opts = { return_timestamps: true, chunk_length_s: 30, stride_length_s: 5, ...(language ? { language } : {}) } as const;
    const out = (await t(audio, { ...opts, task: 'transcribe' })) as { text: string; chunks?: { timestamp: [number, number | null]; text: string }[] };
    const chunks: SttChunk[] = toChunks(out, audio.length / 16000);
    let translated: SttChunk[] | null = null;
    if (translate && chunks.length && language !== 'en') {
      post({ type: 'status', phase: 'translate' });
      const tr = (await t(audio, { ...opts, task: 'translate' })) as typeof out;
      translated = toChunks(tr, audio.length / 16000);
    }
    post({ type: 'done', chunks, translated, language });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};

function toChunks(out: { text: string; chunks?: { timestamp: [number, number | null]; text: string }[] }, duration: number): SttChunk[] {
  const list = out.chunks?.length ? out.chunks : [{ timestamp: [0, duration] as [number, number | null], text: out.text }];
  return list
    .map((c) => ({ start: c.timestamp[0] ?? 0, end: c.timestamp[1] ?? duration, text: c.text.trim() }))
    .filter((c) => c.text && !/^\[.*\]$|^\(.*\)$/.test(c.text));
}

/** Whisper language ID: one decoder step, highest-scoring language token. */
async function detectLanguage(t: AutomaticSpeechRecognitionPipeline, audio: Float32Array): Promise<string | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = t as any;
    const { input_features } = await p.processor(audio.subarray(0, 16000 * 30));
    const gc = p.model.generation_config;
    const { Tensor } = await lib();
    const ids = new Tensor('int64', BigInt64Array.from([BigInt(gc.decoder_start_token_id)]), [1, 1]);
    const out = await p.model({ input_features, decoder_input_ids: ids });
    const logits = out.logits.data as Float32Array;
    const vocab = out.logits.dims.at(-1) as number;
    const base = logits.length - vocab;
    let best: string | null = null;
    let bestV = -Infinity;
    for (const [tok, id] of Object.entries(gc.lang_to_id as Record<string, number>)) {
      const v = logits[base + id];
      if (v > bestV) (bestV = v), (best = tok);
    }
    return best ? best.replace(/[<|>]/g, '') : null;
  } catch (err) {
    console.warn('Language detection failed', err);
    return null;
  }
}
