import type { AnalysisOptions, HookSuggestion, Transcript } from '../types';


/**
 * Hook rewrites. Built from the Reel's topic, the creator's objective, tone
 * and audience. Deterministic, so the same inputs give the same suggestions.
 */

interface HookInput {
  title: string;
  topic: string;
  benefit?: string;
  transcript: Transcript | null | undefined;
  options: AnalysisOptions;
  duration: number;
}

const STOP = new Set(['the', 'a', 'an', 'my', 'that', 'this', 'with', 'for', 'and', 'of', 'in', 'on', 'to', 'en', 'de', 'la', 'el', 'un', 'una', 'under']);

export function topicFrom(title: string): string {
  const cleaned = title
    .replace(/[₹$€£]\s?\d+/g, '')
    .replace(/^\d+\s+/, '')
    .replace(/\b(that|which)\b.*$/i, '')
    .trim();
  const w = cleaned.split(/\s+/).filter((x) => !STOP.has(x.toLowerCase()));
  const phrase = w.slice(0, 4).join(' ').toLowerCase();
  return phrase || 'this';
}

export function generateHooks(input: HookInput): HookSuggestion[] {
  const { options, duration } = input;
  const topic = (options.output.topic || input.topic || topicFrom(input.title)).trim();
  const benefit = input.benefit || `better ${topic}`;
  const audience = options.output.audience && options.output.audience !== 'General audience' ? options.output.audience.toLowerCase() : 'most people';
  const n = guessCount(input.transcript) ?? 3;
  const secs = Math.max(10, Math.round(duration / 5) * 5);

  const pool: Record<string, HookSuggestion> = {
    number: {
      text: `${cap(numberWord(n))} ${topic} mistakes ${audience} make.`,
      angle: 'Specific number',
      why: 'A number promises a short, finite list, so viewers know the payoff is coming.',
    },
    result: {
      text: `I tried ${topic} for 7 days. Here’s what actually changed.`,
      angle: 'Result first',
      why: 'Leading with an outcome creates a curiosity gap that only the rest of the Reel closes.',
    },
    question: {
      text: `Want ${benefit}? Start with this.`,
      angle: 'Direct question',
      why: 'Speaks to the viewer’s goal in the first second and asks for a yes.',
    },
    interrupt: {
      text: `Stop scrolling if you want ${benefit}.`,
      angle: 'Pattern interrupt',
      why: 'An imperative breaks autopilot scrolling; it works best said fast, with a cut on “stop”.',
    },
    secret: {
      text: `The ${topic} trick nobody told me about.`,
      angle: 'Curiosity gap',
      why: 'Implies insider knowledge without giving it away.',
    },
    explain: {
      text: `${cap(topic)}, explained in ${secs} seconds.`,
      angle: 'Clear promise',
      why: 'Sets an exact time cost, which lowers the bar to keep watching.',
    },
    sales: {
      text: `Before you spend money on ${topic}, watch this.`,
      angle: 'Risk reversal',
      why: 'Frames the Reel as protection from a bad purchase, which earns attention from buyers.',
    },
    funny: {
      text: `I was today years old when I learned this ${topic} trick.`,
      angle: 'Playful',
      why: 'Self-deprecating and relatable; pairs well with a reaction shot.',
    },
    calm: {
      text: `A small ${topic} change that made my days easier.`,
      angle: 'Soft promise',
      why: 'Low-pressure framing suits a calm voice and slower edit.',
    },
    pro: {
      text: `${cap(numberWord(n))} ${topic} principles I use every week.`,
      angle: 'Authority',
      why: 'Signals expertise and a practical list without hype.',
    },
  };

  const byTone: Record<string, string[]> = {
    energetic: ['interrupt', 'number', 'result', 'question'],
    calm: ['calm', 'question', 'explain', 'result'],
    professional: ['pro', 'explain', 'number', 'question'],
    funny: ['funny', 'result', 'interrupt', 'secret'],
    inspiring: ['result', 'calm', 'question', 'number'],
    casual: ['result', 'secret', 'question', 'number'],
  };
  const order = [...byTone[options.output.tone]];
  if (options.output.objective === 'sales') order.unshift('sales');
  if (options.output.objective === 'education') order.unshift('explain');
  if (options.output.objective === 'reach') order.splice(1, 0, 'secret');
  const unique = [...new Set(order)].slice(0, options.output.detail === 'concise' ? 3 : 4);
  return unique.map((k) => pool[k]);
}

function guessCount(t: Transcript | null | undefined): number | null {
  if (!t) return null;
  const first = t.segments[0]?.text ?? '';
  const m = first.match(/\b(\d+|two|three|four|five|seven)\b/i);
  if (!m) return null;
  const map: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, seven: 7 };
  return Number(m[1]) || map[m[1].toLowerCase()] || null;
}

function numberWord(n: number) {
  return ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] ?? String(n);
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

