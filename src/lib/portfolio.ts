import type { AnalysisResult, Report, SectionKey } from './types';
import { analyseCached } from './hooks';
import { SECTION_META } from './options';

export interface Scored {
  r: Report;
  res: AnalysisResult;
}

export function scoredReports(reports: Report[], opts: { includeCompetitors?: boolean } = {}): Scored[] {
  return reports
    .filter((r) => r.status === 'done' && (opts.includeCompetitors || !r.options.analysis.competitor))
    .map((r) => ({ r, res: analyseCached(r)! }))
    .filter((x) => x.res);
}

export function sectionAverages(list: Scored[]): { key: SectionKey; avg: number; n: number }[] {
  const keys: SectionKey[] = ['hook', 'pacing', 'visual', 'audio', 'script', 'captions', 'cta'];
  return keys
    .map((key) => {
      const vals = list.map((x) => x.res.sections[key].score).filter((v): v is number => v != null);
      return { key, avg: vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : -1, n: vals.length };
    })
    .filter((x) => x.n > 0);
}

export interface PortfolioInsight {
  id: string;
  title: string;
  body: string;
  kind: 'focus' | 'pattern' | 'win';
}

export function portfolioInsights(list: Scored[]): PortfolioInsight[] {
  const out: PortfolioInsight[] = [];
  if (!list.length) return out;
  const avgs = sectionAverages(list).sort((a, b) => a.avg - b.avg);
  const weakest = avgs[0];
  const strongest = avgs[avgs.length - 1];
  if (weakest) {
    const top = list
      .flatMap((x) => x.res.recommendations.filter((r) => r.section === weakest.key))
      .reduce<Record<string, number>>((acc, r) => ((acc[r.title] = (acc[r.title] ?? 0) + 1), acc), {});
    const common = Object.entries(top).sort((a, b) => b[1] - a[1])[0];
    out.push({
      id: 'weakest',
      kind: 'focus',
      title: `${SECTION_META[weakest.key].title} is your biggest opportunity`,
      body: `It averages ${weakest.avg} across ${weakest.n} Reel${weakest.n > 1 ? 's' : ''}.${common ? ` Most common fix: ${common[0].toLowerCase()}.` : ''}`,
    });
  }
  const noCta = list.filter((x) => x.res.sections.cta.score != null && x.res.sections.cta.checks.some((c) => c.id === 'cta.presence' && c.status === 'fail'));
  if (noCta.length) {
    out.push({ id: 'cta', kind: 'pattern', title: `${noCta.length} of ${list.length} Reels end without a clear ask`, body: 'Adding one call to action in the last 3 seconds is the quickest win available.' });
  }
  const greeting = list.filter((x) => x.res.sections.hook.checks.some((c) => c.id === 'hook.hook-filler' && c.status === 'fail'));
  if (greeting.length) {
    const hookAvgG = Math.round(greeting.reduce((a, x) => a + (x.res.sections.hook.score ?? 0), 0) / greeting.length);
    const rest = list.filter((x) => !greeting.includes(x));
    const hookAvgR = rest.length ? Math.round(rest.reduce((a, x) => a + (x.res.sections.hook.score ?? 0), 0) / rest.length) : null;
    out.push({
      id: 'greeting',
      kind: 'pattern',
      title: 'Greetings are costing you the hook',
      body: hookAvgR != null ? `Reels that open with “hi guys” score ${hookAvgG} on hooks, versus ${hookAvgR} for those that start on the point.` : 'Opening with a greeting spends your first second on nothing new.',
    });
  }
  const short = list.filter((x) => (x.r.signals?.duration ?? 0) <= 30);
  const long = list.filter((x) => (x.r.signals?.duration ?? 0) > 30);
  if (short.length && long.length) {
    const a = Math.round(short.reduce((s, x) => s + x.res.overall, 0) / short.length);
    const b = Math.round(long.reduce((s, x) => s + x.res.overall, 0) / long.length);
    if (Math.abs(a - b) >= 4) out.push({ id: 'length', kind: 'pattern', title: a > b ? 'Shorter Reels score higher' : 'Longer Reels are working for you', body: `Reels up to 30s average ${a}; longer ones average ${b}.` });
  }
  if (strongest && strongest.avg >= 75) out.push({ id: 'strong', kind: 'win', title: `${SECTION_META[strongest.key].title} is a consistent strength`, body: `Averaging ${strongest.avg}. Keep doing what you’re doing here.` });
  return out;
}
