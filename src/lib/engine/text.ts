import type { Objective, Segment } from '../types';

/** Lightweight, rule-based transcript analysis (multilingual keyword sets). */

export const FILLERS = [
  'um', 'uh', 'like', 'basically', 'actually', 'literally', 'you know', 'i mean', 'kind of', 'sort of', 'so yeah',
  'este', 'o sea', 'pues', 'bueno',
  'मतलब', 'वो', 'अच्छा', 'यार',
];

export const FILLER_OPENINGS = [
  'hi guys', 'hey guys', 'hello guys', 'welcome back', 'hey everyone', 'hi everyone', 'what is up', "what's up", 'so today',
  'hola a todos', 'bienvenidos', 'नमस्ते दोस्तों', 'हाय दोस्तों',
];

const CTA_TERMS: Record<string, string[]> = {
  save: ['save', 'bookmark', 'guarda', 'सेव'],
  follow: ['follow', 'subscribe', 'sígueme', 'suscríbete', 'फ़ॉलो', 'फॉलो', 'सब्सक्राइब'],
  comment: ['comment', 'tell me', 'let me know', 'comenta', 'cuéntame', 'dime', 'कमेंट', 'बताएँ', 'बताओ'],
  share: ['share', 'send this', 'tag a', 'comparte', 'etiqueta', 'शेयर'],
  link: ['link in bio', 'link in my bio', 'dm me', 'shop', 'buy', 'order', 'enlace', 'compra', 'लिंक'],
  try: ['try it', 'try this', 'pruébalo', 'prueba', 'आज़माएँ'],
};

const STRUCTURE_MARKERS = [
  /\b(one|two|three|four|five|first|second|third|next|finally|step|habit|tip|#\d)\b/i,
  /\b(uno|dos|tres|primero|segundo|paso|luego|después|mientras tanto|termina)\b/i,
  /(पहला|दूसरा|तीसरा|इसके बाद|अगला)/,
];

const DIRECT_ADDRESS = /\b(you|your|you're|tú|tu|tienes|usted|आप|तुम)\b/i;
const NUMBER = /(\d+|\bone\b|\btwo\b|\bthree\b|\bfive\b|\bseven\b|\bten\b|\bdiez\b|\bdos\b|\btres\b|दो|तीन|सौ|बीस)/i;

export function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s'#]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

export function countFillers(segments: Segment[]): { count: number; total: number; found: string[] } {
  let count = 0;
  let total = 0;
  const found = new Set<string>();
  for (const s of segments) {
    const lower = ` ${s.text.toLowerCase()} `;
    total += words(s.text).length;
    for (const f of FILLERS) {
      const re = new RegExp(`[\\s,.¿¡](${escapeRe(f)})[\\s,.?!]`, 'gu');
      const m = lower.match(re);
      if (m) {
        count += m.length;
        found.add(f);
      }
    }
  }
  return { count, total, found: [...found] };
}

export function fillerOpening(text: string): string | null {
  const lower = text.toLowerCase();
  return FILLER_OPENINGS.find((f) => lower.includes(f)) ?? null;
}

export function hookFeatures(text: string) {
  const w = words(text);
  return {
    words: w.length,
    hasNumber: NUMBER.test(text),
    directAddress: DIRECT_ADDRESS.test(text),
    question: /[?¿]/.test(text),
    filler: fillerOpening(text),
    claim: /\b(doubled|tripled|changed|secret|mistake|never|stop|nobody|best|worst|only|duplicaste|cambió|nunca)\b/i.test(text),
  };
}

export function isStructureMarker(text: string): boolean {
  return STRUCTURE_MARKERS.some((re) => re.test(text));
}

export interface CtaHit {
  segment: Segment;
  types: string[];
  reason: boolean;
}

export function findCta(segments: Segment[], duration: number): CtaHit | null {
  // Search from the end; CTAs normally live in the last third.
  for (let i = segments.length - 1; i >= 0; i--) {
    const s = segments[i];
    if (s.start < duration * 0.5) break;
    const lower = s.text.toLowerCase();
    const types = Object.entries(CTA_TERMS)
      .filter(([, terms]) => terms.some((t) => lower.includes(t)))
      .map(([k]) => k);
    if (types.length) {
      return { segment: s, types, reason: /\b(so|so that|because|para|porque|ताकि)\b/i.test(lower) };
    }
  }
  return null;
}

export const CTA_FOR_OBJECTIVE: Record<Objective, { type: string; line: string }> = {
  reach: { type: 'share', line: 'Send this to someone who needs it.' },
  engagement: { type: 'comment', line: 'Which one are you trying first? Tell me in the comments.' },
  followers: { type: 'follow', line: 'Follow for part two tomorrow.' },
  sales: { type: 'link', line: 'The full guide is at the link in my bio.' },
  education: { type: 'save', line: 'Save this so you have it when you need it.' },
};

export function detectLanguageMix(segments: Segment[]): Record<string, number> {
  const totals: Record<string, number> = {};
  let all = 0;
  for (const s of segments) {
    const d = s.end - s.start;
    totals[s.lang] = (totals[s.lang] ?? 0) + d;
    all += d;
  }
  for (const k of Object.keys(totals)) totals[k] = totals[k] / (all || 1);
  return totals;
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
