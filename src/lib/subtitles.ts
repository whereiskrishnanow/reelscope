import type { AnalysisOptions, AnalysisResult, Report, Segment, Transcript } from './types';
import { SECTION_META, SECTION_ORDER, langLabel } from './options';
import { fmtTime } from './format';

interface Cue {
  start: number;
  end: number;
  text: string;
}

/** Split segments into caption cards that respect max chars/lines. */
export function buildCues(segments: Segment[], lang: string | 'original', subs: AnalysisOptions['output']['subtitles']): Cue[] {
  const cues: Cue[] = [];
  for (const s of segments) {
    const text = lang === 'original' ? s.text : (s.translations[lang] ?? s.text);
    const lines = wrap(text, subs.maxChars);
    const cards: string[] = [];
    for (let i = 0; i < lines.length; i += subs.maxLines) cards.push(lines.slice(i, i + subs.maxLines).join('\n'));
    const total = cards.reduce((a, c) => a + c.length, 0) || 1;
    let t = s.start;
    for (const c of cards) {
      const d = ((s.end - s.start) * c.length) / total;
      cues.push({ start: t, end: t + d, text: c });
      t += d;
    }
  }
  return cues;
}

function wrap(text: string, max: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= max) cur += ' ' + w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

const ts = (sec: number, sep: ',' | '.') => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.round((sec - Math.floor(sec)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${sep}${String(ms).padStart(3, '0')}`;
};

export function toSrt(cues: Cue[]): string {
  return cues.map((c, i) => `${i + 1}\n${ts(c.start, ',')} --> ${ts(c.end, ',')}\n${c.text}\n`).join('\n');
}

export function toVtt(cues: Cue[]): string {
  return 'WEBVTT\n\n' + cues.map((c) => `${ts(c.start, '.')} --> ${ts(c.end, '.')}\n${c.text}\n`).join('\n');
}

/** Parse an imported .srt or .vtt into transcript segments. */
export function parseCaptions(raw: string, lang: string): Transcript | null {
  const blocks = raw.replace(/\r/g, '').replace(/^WEBVTT[^\n]*\n/, '').split(/\n\s*\n/);
  const re = /(\d{1,2}:)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->\s*(\d{1,2}:)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
  const toSec = (h: string | undefined, m: string, s: string, ms: string) => (h ? parseInt(h) * 3600 : 0) + parseInt(m) * 60 + parseInt(s) + parseInt(ms.padEnd(3, '0')) / 1000;
  const segments: Segment[] = [];
  for (const b of blocks) {
    const lines = b.split('\n').filter(Boolean);
    const i = lines.findIndex((l) => re.test(l));
    if (i < 0) continue;
    const m = lines[i].match(re)!;
    const text = lines.slice(i + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (!text) continue;
    segments.push({
      start: toSec(m[1]?.replace(':', ''), m[2], m[3], m[4]),
      end: toSec(m[5]?.replace(':', ''), m[6], m[7], m[8]),
      text,
      lang,
      translations: {},
    });
  }
  if (!segments.length) return null;
  return { source: 'import', spokenLanguages: [lang], translationLanguages: [], segments };
}

export function download(name: string, content: string, type = 'text/plain') {
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'reel';

export function reportMarkdown(r: Report, res: AnalysisResult): string {
  const out: string[] = [];
  out.push(`# ${r.title}`, '', `Overall score: **${res.overall}/100** (${res.grade})`, '', res.summary, '');
  out.push('## Scores', ...SECTION_ORDER.filter((k) => res.sections[k].score != null).map((k) => `- ${SECTION_META[k].title}: ${res.sections[k].score}`), '');
  out.push('## Strengths', ...res.strengths.map((c) => `- **${c.label}** — ${c.detail}`), '');
  out.push('## Weaknesses', ...res.weaknesses.map((c) => `- **${c.label}** — ${c.detail}`), '');
  out.push('## Recommendations');
  res.recommendations.forEach((rec, i) => {
    out.push(`${i + 1}. **${rec.title}** (${rec.impact} impact${rec.t != null ? `, ${fmtTime(rec.t)}` : ''})`, `   ${rec.why}`);
    rec.steps.forEach((s) => out.push(`   - ${s}`));
  });
  out.push('', '## Key moments', ...res.moments.map((m) => `- ${fmtTime(m.t)} — ${m.label}: ${m.detail}`), '');
  if (res.hooks.length) out.push('## Improved hooks', ...res.hooks.map((h) => `- “${h.text}” (${h.angle})`), '');
  if (r.transcript) {
    out.push(`## Transcript (${r.transcript.spokenLanguages.map(langLabel).join(' + ')})`);
    r.transcript.segments.forEach((s) => out.push(`- [${fmtTime(s.start)}] ${s.text}`));
  }
  return out.join('\n');
}
