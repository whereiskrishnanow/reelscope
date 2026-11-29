import type {
  AnalysisResult,
  Check,
  CheckStatus,
  KeyMoment,
  Metric,
  Recommendation,
  Report,
  SectionKey,
  SectionResult,
  Segment,
  Signals,
  Span,
  Transcript,
} from '../types';
import { SECTION_META, SECTION_ORDER, includedSections, langLabel, OBJECTIVES } from '../options';
import { clamp, fmtTime, scoreLabel } from '../format';
import { countFillers, CTA_FOR_OBJECTIVE, detectLanguageMix, findCta, hookFeatures, isStructureMarker, words } from './text';
import { generateHooks, topicFrom } from './hooks';
import { SAMPLE_META } from '../samples';

type RecSpec = Omit<Recommendation, 'id' | 'section' | 't' | 'impact'> & { impact?: Recommendation['impact'] };

class Collector {
  checks: Check[] = [];
  recs: Recommendation[] = [];

  add(
    section: SectionKey,
    id: string,
    max: number,
    got: number,
    label: string,
    detail: string,
    extra: { t?: number; rec?: RecSpec; status?: CheckStatus } = {},
  ) {
    const ratio = max > 0 ? got / max : 1;
    const status: CheckStatus = extra.status ?? (max === 0 ? 'info' : ratio >= 0.8 ? 'pass' : ratio >= 0.45 ? 'warn' : 'fail');
    const c: Check = { id: `${section}.${id}`, section, status, label, detail, t: extra.t, weight: max - got > 0 && status !== 'pass' ? max - got : got };
    (c as Check & { max: number; got: number }).max = max;
    (c as Check & { max: number; got: number }).got = got;
    if (extra.rec && (status === 'warn' || status === 'fail')) {
      const lost = max - got;
      const impact = extra.rec.impact ?? (lost >= 14 ? 'high' : lost >= 7 ? 'medium' : 'low');
      const rec: Recommendation = { ...extra.rec, id: c.id, section, t: extra.t, impact };
      this.recs.push(rec);
      c.recId = rec.id;
    }
    this.checks.push(c);
    return c;
  }

  score(section: SectionKey): number | null {
    const cs = this.checks.filter((c) => c.section === section) as (Check & { max: number; got: number })[];
    const max = cs.reduce((a, c) => a + c.max, 0);
    if (!max) return null;
    return Math.round((100 * cs.reduce((a, c) => a + c.got, 0)) / max);
  }
}

// ---------- signal helpers ----------

const SPEECH_DB = -40;

function audioSpans(audio: NonNullable<Signals['audio']>, duration: number): Span[] {
  const { db, hop } = audio;
  const max = Math.max(...db);
  const thr = max < SPEECH_DB + 6 ? max - 18 : SPEECH_DB;
  const spans: Span[] = [];
  let cur: Span | null = null;
  db.forEach((v, i) => {
    const t = i * hop;
    if (v > thr) {
      if (cur && t - cur.end <= 0.4) cur.end = t + hop;
      else {
        if (cur) spans.push(cur);
        cur = { start: t, end: t + hop };
      }
    }
  });
  if (cur) spans.push(cur);
  return spans.filter((s) => s.end - s.start >= 0.2).map((s) => ({ start: +s.start.toFixed(2), end: +Math.min(duration, s.end).toFixed(2) }));
}

function gapsBetween(spans: Span[], duration: number, minGap = 0.8): Span[] {
  const gaps: Span[] = [];
  for (let i = 1; i < spans.length; i++) {
    const g = { start: spans[i - 1].end, end: spans[i].start };
    if (g.end - g.start >= minGap) gaps.push(g);
  }
  // Trailing silence only counts if it is long (an outro beat is normal).
  const last = spans[spans.length - 1];
  if (last && duration - last.end > 2) gaps.push({ start: last.end, end: duration });
  return gaps.map((g) => ({ start: +g.start.toFixed(2), end: +g.end.toFixed(2) }));
}

function shotsFrom(cuts: number[], duration: number): Span[] {
  const b = [0, ...cuts, duration];
  const shots: Span[] = [];
  for (let i = 1; i < b.length; i++) shots.push({ start: b[i - 1], end: b[i] });
  return shots;
}

function powerMeanDb(values: number[]): number {
  if (!values.length) return -90;
  const p = values.reduce((a, v) => a + Math.pow(10, v / 10), 0) / values.length;
  return 10 * Math.log10(p);
}

function std(values: number[]): number {
  if (values.length < 2) return 0;
  const m = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((a, v) => a + (v - m) ** 2, 0) / values.length);
}

const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
const quote = (s: string, n = 48) => `“${s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s}”`;

// ---------- main ----------

export function analyse(report: Report): AnalysisResult | null {
  const s = report.signals;
  if (!s) return null;
  const o = report.options;
  const D = s.duration;
  const tr: Transcript | null = report.transcript ?? null;
  const segs: Segment[] = tr?.segments ?? [];
  const has = new Set(includedSections(o));
  const col = new Collector();

  const shots = shotsFrom(s.cuts, D);
  // Audio-detected speech is the ground truth for timing; transcript timing is the fallback.
  const speech: Span[] = s.audio ? audioSpans(s.audio, D) : segs.map((g) => ({ start: g.start, end: g.end }));
  const silences = gapsBetween(speech, D);
  const firstSound = speech[0]?.start ?? null;
  const allWords = segs.flatMap((g) => words(g.text));
  const speechTime = segs.reduce((a, g) => a + (g.end - g.start), 0);
  const wpm = segs.length && speechTime > 0 ? Math.round((allWords.length / speechTime) * 60) : null;
  const cta = segs.length ? findCta(segs, D) : null;
  const objective = o.output.objective;

  // ---------------- HOOK ----------------
  if (has.has('hook')) {
    if (firstSound == null) {
      col.add('hook', 'first-sound', 25, 5, 'No sound in the opening', 'The first seconds are silent, so the Reel relies on visuals alone to stop the scroll.', {
        t: 0,
        rec: {
          title: 'Open with sound in the first half-second',
          why: 'Most viewers decide within a second. Silence reads as a slow start, even with sound off by default on some feeds.',
          steps: ['Add a voice line or a sharp sound effect on the first frame.', 'If the Reel is music-only, start the track on a beat, not a fade-in.'],
        },
      });
    } else {
      const got = firstSound <= 0.5 ? 25 : firstSound <= 1 ? 15 : 5;
      col.add(
        'hook',
        'first-sound',
        25,
        got,
        got === 25 ? 'Talking from the first frame' : `First word at ${firstSound.toFixed(1)}s`,
        got === 25
          ? `Speech starts at ${firstSound.toFixed(1)}s, so there is no dead lead-in.`
          : `There are ${firstSound.toFixed(1)}s of silence before anything is said. That is long enough to lose a scroller.`,
        {
          t: 0,
          rec: {
            title: 'Start talking within half a second',
            why: `Viewers decide in about a second. The ${firstSound.toFixed(1)}s silent lead-in spends that second on nothing.`,
            steps: [`Trim the first ${Math.max(0.1, firstSound - 0.1).toFixed(1)}s so the first word lands on frame one.`, 'If you need a lead-in, put the hook as on-screen text from the first frame.'],
          },
        },
      );
    }

    const early = s.frames.filter((f) => f.t < 3 && f.t > 0.1);
    const cutsIn3 = s.cuts.filter((c) => c < 3);
    const motion3 = mean(early.filter((f) => f.diff < 14).map((f) => f.diff));
    const gotV = cutsIn3.length ? 20 : motion3 >= 2.5 ? 14 : 6;
    col.add(
      'hook',
      'visual-change',
      20,
      gotV,
      cutsIn3.length ? `Visual change at ${fmtTime(cutsIn3[0])}` : motion3 >= 2.5 ? 'Some movement in the opening' : 'Static opening shot',
      cutsIn3.length
        ? `A cut at ${cutsIn3[0].toFixed(1)}s resets attention inside the first 3 seconds.`
        : motion3 >= 2.5
          ? 'The frame moves, but there is no cut in the first 3 seconds. A punch-in would add energy.'
          : 'Nothing changes on screen for the first 3 seconds, which looks like a still image in the feed.',
      {
        t: 0,
        rec: {
          title: 'Add a visual change in the first 2 seconds',
          why: 'A cut or punch-in early on signals “this moves”, which keeps thumbs still.',
          steps: ['Cut to a close-up or B-roll at about 1.5s.', 'Add a 110–120% punch-in on the key word of your hook.', 'Or show the end result first, then rewind to the start.'],
        },
      },
    );

    if (segs.length) {
      const hookText = segs[0].text;
      const f = hookFeatures(hookText);
      let got = 5 + (f.hasNumber ? 7 : 0) + (f.directAddress ? 5 : 0) + (f.question || f.claim ? 8 : 0);
      if (f.words > 16) got -= 5;
      got = clamp(got, 0, 25);
      const traits = [f.hasNumber && 'a specific number', f.directAddress && 'speaks to “you”', f.question && 'a question', f.claim && 'a bold claim'].filter(Boolean) as string[];
      col.add(
        'hook',
        'hook-line',
        25,
        got,
        traits.length >= 2 ? 'Specific, curiosity-driven hook line' : traits.length ? 'Hook line could be sharper' : 'Hook line is generic',
        `${quote(hookText)} ${traits.length ? `uses ${traits.join(', ')}.` : 'has no number, question or promise to pull viewers in.'}`,
        {
          t: segs[0].start,
          rec: {
            title: 'Rewrite the first line as a promise',
            why: 'The first sentence should say what the viewer gets. Numbers, “you” and a clear outcome all lift 3-second hold.',
            steps: ['Pick one of the improved hooks in this report.', 'Keep it under 12 words and say it in one breath.', 'Put the same line on screen as text for sound-off viewers.'],
          },
        },
      );
      col.add(
        'hook',
        'hook-filler',
        15,
        f.filler ? 0 : 15,
        f.filler ? 'Opens with a greeting' : 'No greeting or filler intro',
        f.filler ? `${quote(hookText)} uses the most valuable second on a greeting instead of the payoff.` : 'The Reel gets straight to the point.',
        {
          t: 0,
          rec: {
            title: 'Cut the greeting and lead with the payoff',
            why: `“${f.filler}” tells viewers nothing new. Returning viewers already know you; new ones scroll past.`,
            steps: [
              segs[1] ? `Delete the intro and start at ${quote(segs[1].text, 40)}.` : 'Delete the intro line.',
              'Move any channel intro to the caption.',
              'Open with the most surprising fact or the end result.',
            ],
            impact: 'high',
          },
        },
      );
    } else {
      col.add('hook', 'hook-line', 0, 0, 'Spoken hook not scored', 'Add a transcript (or captions file) to score the opening line.', { status: 'info' });
    }

    const f0 = s.frames[0];
    if (f0) {
      const okL = f0.luma >= 55 && f0.luma <= 210;
      const okC = f0.contrast >= 28;
      const got = okL && okC ? 15 : okL || okC ? 8 : 3;
      col.add('hook', 'first-frame', 15, got, got === 15 ? 'Clear, readable first frame' : 'First frame is hard to read', got === 15 ? 'Good exposure and contrast on the thumbnail frame.' : `The first frame is ${!okL ? (f0.luma < 55 ? 'dark' : 'blown out') : 'flat'}, so it reads poorly as a thumbnail.`, {
        t: 0,
        rec: { title: 'Make the first frame thumbnail-ready', why: 'The first frame doubles as the cover in many feeds.', steps: ['Start on your brightest, highest-contrast shot.', 'Add large on-screen text in the top-middle area.'] },
      });
    }
  }

  // ---------------- PACING ----------------
  const shotLens = shots.map((x) => x.end - x.start);
  const avgShot = mean(shotLens);
  const longest = shots.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a), shots[0]);
  const longestLen = longest.end - longest.start;
  if (has.has('pacing')) {
    const gotA = avgShot < 1.2 ? 18 : avgShot <= 4.5 ? 30 : avgShot <= 6.5 ? 20 : 8;
    col.add('pacing', 'avg-shot', 30, gotA, avgShot <= 4.5 && avgShot >= 1.2 ? `Steady edit rhythm (${avgShot.toFixed(1)}s per shot)` : avgShot < 1.2 ? 'Very fast cutting' : `Slow edit (${avgShot.toFixed(1)}s per shot)`,
      `${shots.length} shots in ${D.toFixed(0)}s. Short-form content holds best at roughly 2–4s per shot.`, {
        rec: avgShot < 1.2
          ? { title: 'Let key shots breathe', why: 'Cuts under a second make it hard to read text or faces.', steps: ['Hold shots with on-screen text for at least 1.5s.', 'Group rapid cuts into a single montage beat.'] }
          : { title: 'Tighten the edit to a new shot every 2–4 seconds', why: `At ${avgShot.toFixed(1)}s per shot the Reel feels slower than the feed around it.`, steps: ['Cut between sentences, not mid-word.', 'Add B-roll for every concrete noun you mention.', 'Use punch-ins (110–120%) instead of new footage when you have none.'] },
      });

    const gotL = longestLen <= 6 ? 25 : longestLen <= 9 ? 12 : 4;
    col.add('pacing', 'long-shot', 25, gotL, gotL === 25 ? 'No overly long shots' : `${longestLen.toFixed(1)}s static stretch at ${fmtTime(longest.start)}`,
      gotL === 25 ? `Longest shot is ${longestLen.toFixed(1)}s.` : `The shot from ${fmtTime(longest.start)} to ${fmtTime(longest.end)} runs ${longestLen.toFixed(1)}s without a cut. This is where viewers are most likely to swipe.`, {
        t: longest.start,
        rec: { title: `Break up the ${longestLen.toFixed(0)}-second shot at ${fmtTime(longest.start)}`, why: 'Long unchanged shots are the most common drop-off point in short-form video.', steps: [`Insert B-roll or a cutaway around ${fmtTime((longest.start + longest.end) / 2)}.`, 'Punch in on the strongest line.', 'Add an on-screen text beat to reset attention.'] },
      });

    const deadTotal = silences.reduce((a, g) => a + (g.end - g.start), 0);
    const gotS = clamp(20 - silences.length * 7, 0, 20);
    col.add('pacing', 'dead-air', 20, gotS, silences.length ? `${silences.length} pause${silences.length > 1 ? 's' : ''} with dead air` : 'No dead air',
      silences.length ? `${deadTotal.toFixed(1)}s of silence across ${silences.map((g) => fmtTime(g.start)).join(', ')}.` : speech.length ? 'Gaps between lines stay under 0.8s.' : 'No speech detected to measure gaps.', {
        t: silences[0]?.start,
        rec: { title: `Remove ${deadTotal.toFixed(1)}s of dead air`, why: 'Pauses longer than about 0.8s feel slow on mobile and invite a swipe.', steps: [`Jump-cut the pauses at ${silences.map((g) => fmtTime(g.start)).join(', ')}.`, 'Keep gaps between sentences under 0.4s.', 'Use J-cuts so the next line starts before the next shot.'] },
      });

    const gotD = D >= 7 && D <= 35 ? 10 : D <= 60 ? 7 : D <= 90 ? 5 : 3;
    col.add('pacing', 'duration', 10, gotD, D <= 35 ? `Tight length (${D.toFixed(0)}s)` : `Long for a Reel (${D.toFixed(0)}s)`,
      D <= 35 ? 'Short enough to earn rewatches.' : 'Reels over 35s need strong pacing to keep completion rates up.', {
        rec: { title: 'Cut to under 35 seconds', why: 'Shorter Reels complete more often, and completion feeds distribution.', steps: ['Remove any point that repeats an earlier one.', 'Merge setup lines into the hook.'] },
      });

    if (wpm != null) {
      const gotW = wpm >= 140 && wpm <= 200 ? 15 : (wpm >= 120 && wpm < 140) || (wpm > 200 && wpm <= 225) ? 10 : 5;
      col.add('pacing', 'wpm', 15, gotW, gotW === 15 ? `Good speaking pace (${wpm} wpm)` : wpm < 140 ? `Slow speaking pace (${wpm} wpm)` : `Very fast delivery (${wpm} wpm)`,
        'Short-form narration lands best around 150–190 words per minute.', {
          rec: wpm < 140
            ? { title: 'Speed up delivery slightly', why: `At ${wpm} wpm the narration trails the visuals.`, steps: ['Re-record with more energy, or speed the clip up 1.1x.', 'Cut words like “so”, “and then”, “basically”.'] }
            : { title: 'Slow down key lines', why: `At ${wpm} wpm viewers may miss the main point.`, steps: ['Pause briefly before the main point.', 'Put the key phrase on screen as text.'] },
        });
    }
  }

  // ---------------- VISUAL ----------------
  if (has.has('visual')) {
    const minSide = Math.min(s.width, s.height);
    const gotR = minSide >= 1080 ? 15 : minSide >= 720 ? 12 : 4;
    col.add('visual', 'resolution', 15, gotR, `${s.width}×${s.height}`, minSide >= 1080 ? 'Full HD vertical; holds up after platform compression.' : minSide >= 720 ? '720p is acceptable, though 1080×1920 stays crisper after compression.' : 'Low resolution; text and faces will look soft.', {
      rec: { title: 'Export at 1080×1920', why: 'Platforms recompress uploads; starting at 1080p keeps text sharp.', steps: ['Set your export to 1080×1920, 30fps, high bitrate (≈ 10–15 Mbps).'], impact: minSide >= 720 ? 'low' : 'medium' },
    });

    const ratio = s.height / s.width;
    const gotAR = ratio >= 1.7 ? 15 : ratio >= 1.2 ? 10 : 3;
    col.add('visual', 'aspect', 15, gotAR, ratio >= 1.7 ? 'Native 9:16 framing' : ratio >= 1.2 ? '4:5 framing' : 'Horizontal video', ratio >= 1.7 ? 'Fills the full screen in Reels, Shorts and TikTok.' : 'Will show with bars or be cropped in the Reels player.', {
      rec: { title: 'Reframe to vertical 9:16', why: 'Horizontal video uses about a third of the screen in Reels.', steps: ['Reframe in your editor with the subject centred.', 'Use the empty space for captions and text.'], impact: 'high' },
    });

    const lumas = s.frames.map((f) => f.luma);
    const avgL = mean(lumas);
    const gotE = avgL >= 70 && avgL <= 185 ? 25 : (avgL >= 50 && avgL < 70) || (avgL > 185 && avgL <= 210) ? 12 : 5;
    col.add('visual', 'exposure', 25, gotE, gotE === 25 ? 'Well exposed' : avgL < 70 ? 'Underexposed footage' : 'Overexposed footage', `Average brightness ${Math.round((avgL / 255) * 100)}%.`, {
      rec: avgL < 70
        ? { title: 'Brighten the footage', why: 'Dark footage looks muddy on phone screens, especially at low brightness.', steps: ['Raise exposure or lift shadows by +0.5–1 stop.', 'Film facing a window or add a key light.'] }
        : { title: 'Pull down highlights', why: 'Blown-out areas lose detail and look cheap.', steps: ['Lower highlights / whites in your editor.', 'Lock exposure on your face when filming.'] },
    });

    const avgC = mean(s.frames.map((f) => f.contrast));
    const gotC = avgC >= 40 ? 20 : avgC >= 28 ? 12 : 4;
    col.add('visual', 'contrast', 20, gotC, gotC === 20 ? 'Good contrast' : 'Flat, low-contrast image', `Contrast measured at ${avgC.toFixed(0)} (aim for 40+).`, {
      rec: { title: 'Add contrast so the subject pops', why: 'Low contrast makes the frame look washed out next to other Reels.', steps: ['Add an S-curve or +15 contrast.', 'Separate subject from background with lighting or a brighter backdrop.'] },
    });

    const avgSharp = mean(s.frames.map((f) => f.sharp));
    const gotSh = avgSharp >= 4 ? 15 : avgSharp >= 2.5 ? 9 : 4;
    col.add('visual', 'sharpness', 15, gotSh, gotSh === 15 ? 'Crisp detail' : 'Soft or blurry image', `Detail score ${avgSharp.toFixed(1)}.`, {
      rec: { title: 'Sharpen focus and detail', why: 'Soft footage reads as low effort on high-density phone screens.', steps: ['Tap to lock focus on your face before recording.', 'Wipe the lens; shoot in good light to avoid noise.'] },
    });

    const avgSat = mean(s.frames.map((f) => f.sat));
    const gotSat = avgSat >= 0.12 && avgSat <= 0.78 ? 5 : 2;
    col.add('visual', 'color', 5, gotSat, gotSat === 5 ? 'Balanced colour' : avgSat < 0.12 ? 'Washed-out colour' : 'Oversaturated colour', `Average saturation ${(avgSat * 100).toFixed(0)}%.`, {
      rec: { title: avgSat < 0.12 ? 'Add a little colour' : 'Tone down saturation', why: 'Balanced colour looks natural and professional.', steps: [avgSat < 0.12 ? 'Raise vibrance by +10–20.' : 'Lower saturation by 10–15 and check skin tones.'] },
    });

    const lumaStd = std(lumas);
    col.add('visual', 'consistency', 5, lumaStd < 35 ? 5 : 2, lumaStd < 35 ? 'Consistent look across shots' : 'Exposure jumps between shots', lumaStd < 35 ? 'Brightness stays consistent from shot to shot.' : 'Brightness changes a lot between shots; colour-match your clips.', {
      rec: { title: 'Colour-match your shots', why: 'Big brightness jumps between cuts feel jarring.', steps: ['Apply one LUT or preset to every clip.', 'Match exposure on the brightest and darkest shots first.'] },
    });
  }

  // ---------------- AUDIO ----------------
  let speechDb: number | null = null;
  if (has.has('audio')) {
    if (!s.audio) {
      col.add('audio', 'track', 20, 3, 'No audio track found', 'The file has no audio. Reels with sound get more distribution.', {
        rec: { title: 'Add sound', why: 'Audio is part of how Reels are recommended, and most viewers watch with sound on.', steps: ['Add voice-over or a trending track.', 'Keep music 15–20 dB below any voice.'], impact: 'high' },
      });
    } else {
      const a = s.audio;
      const inSpeech = (i: number) => speech.some((sp) => i * a.hop >= sp.start && i * a.hop < sp.end);
      const speechVals = a.db.filter((_, i) => inSpeech(i) && a.db[i] > -60);
      const restVals = a.db.filter((_, i) => !inSpeech(i)).sort((x, y) => x - y);
      speechDb = powerMeanDb(speechVals);
      const sdb = speechDb;
      const gotLd = sdb >= -24 && sdb <= -10 ? 40 : sdb >= -30 && sdb < -24 ? 12 : sdb > -10 ? 22 : 5;
      const target = -16;
      col.add('audio', 'loudness', 40, gotLd, gotLd === 40 ? 'Voice level is right' : sdb < -24 ? 'Voice is too quiet' : 'Audio is very hot', `Speech averages ${sdb.toFixed(1)} dBFS RMS (aim for about −20 to −12).`, {
        t: speech[0]?.start,
        rec: sdb < -24
          ? { title: `Raise the voice level by about ${Math.round(target - sdb)} dB`, why: 'Quiet audio makes people turn the volume up or, more often, swipe away.', steps: ['Normalize dialogue to about −14 LUFS integrated.', 'Add a compressor so quiet words stay audible.', 'Keep music 15–20 dB below the voice.'] }
          : { title: 'Lower overall level slightly', why: 'Very loud audio distorts on phone speakers.', steps: ['Normalize to −14 LUFS and add a limiter at −1 dBTP.'] },
      });

      const gotClip = a.clipRatio < 0.0005 ? 15 : a.clipRatio < 0.003 ? 8 : 3;
      col.add('audio', 'clipping', 15, gotClip, gotClip === 15 ? 'No clipping' : 'Audio clipping detected', gotClip === 15 ? 'Peaks stay below full scale.' : `${(a.clipRatio * 100).toFixed(2)}% of samples hit full scale, which sounds distorted.`, {
        rec: { title: 'Fix clipped audio', why: 'Distortion is the fastest way to sound amateur.', steps: ['Record with input gain lower (peaks around −6 dB).', 'Use a limiter at −1 dBTP on export.'] },
      });

      const perSpan = speech.map((sp) => powerMeanDb(a.db.slice(Math.floor(sp.start / a.hop), Math.ceil(sp.end / a.hop)).filter((v) => v > -60))).filter((v) => v > -80);
      const spread = std(perSpan);
      const gotCo = spread <= 3 ? 15 : spread <= 6 ? 9 : 4;
      col.add('audio', 'consistency', 15, gotCo, gotCo === 15 ? 'Even level line to line' : 'Volume jumps between lines', `Line-to-line level varies by ±${spread.toFixed(1)} dB.`, {
        rec: { title: 'Even out levels between lines', why: 'Volume jumps make viewers reach for the volume button.', steps: ['Apply light compression (3:1) to dialogue.', 'Clip-gain quiet lines up before compressing.'] },
      });

      const covered = speech.reduce((acc, sp) => acc + (sp.end - sp.start), 0) / D;
      const gotCv = covered >= 0.6 ? 20 : covered >= 0.4 ? 12 : 6;
      col.add('audio', 'coverage', 20, gotCv, gotCv === 20 ? 'Sound throughout' : 'Long stretches without sound', `${Math.round(covered * 100)}% of the Reel has voice or sound.`, {
        rec: { title: 'Fill quiet stretches', why: 'Silent sections feel like the video stalled.', steps: ['Add a subtle music bed under the whole Reel.', 'Cover pauses with sound effects or B-roll audio.'] },
      });

      const floor = restVals.length ? restVals[Math.floor(restVals.length * 0.5)] : -90;
      const gotN = floor <= -60 ? 15 : floor <= -45 ? 10 : 4;
      col.add('audio', 'noise', 15, gotN, gotN >= 10 ? 'Clean background' : 'Noticeable background noise', floor <= -89 ? 'Silence between lines is clean.' : `Background level ${floor.toFixed(0)} dBFS between lines.`, {
        rec: { title: 'Reduce background noise', why: 'Hiss and room noise make speech harder to follow.', steps: ['Apply noise reduction (e.g. 6–12 dB).', 'Record closer to the mic, away from fans and traffic.'] },
      });
    }
  }

  // ---------------- SCRIPT ----------------
  const needsTranscript = 'Needs a transcript. Import an .srt or .vtt file in the Transcript tab to score this section.';
  if (has.has('script') && segs.length) {
    const markers = segs.slice(1).filter((g) => isStructureMarker(g.text));
    const gotSt = markers.length >= 2 ? 25 : markers.length === 1 ? 14 : 6;
    col.add('script', 'structure', 25, gotSt, gotSt === 25 ? `Clear structure (${markers.length} signposted points)` : 'Structure is hard to follow', gotSt === 25 ? `Signposts like ${quote(markers[0].text, 30)} make the list easy to follow.` : 'Few signposts (“first”, “next”, “step 2”), so viewers may not know how much is left.', {
      rec: { title: 'Signpost each point', why: 'Viewers stay when they know where they are in the list.', steps: ['Number your points out loud (“Tip one…”).', 'Show the number on screen as each point starts.'] },
    });

    const firstValue = (markers[0] ?? segs[1] ?? segs[0]).start;
    const gotV = firstValue <= 4 ? 20 : firstValue <= 8 ? 12 : 5;
    col.add('script', 'time-to-value', 20, gotV, gotV === 20 ? `First point at ${fmtTime(firstValue)}` : `First point arrives late (${fmtTime(firstValue)})`, gotV === 20 ? 'Gets to substance quickly.' : `It takes ${firstValue.toFixed(1)}s to reach the first piece of value.`, {
      t: firstValue,
      rec: { title: 'Get to the first point within 4 seconds', why: 'Setup lines before the first point are where most viewers leave.', steps: ['Cut or compress the setup lines.', 'Merge the context into the hook sentence.'] },
    });

    const fill = countFillers(segs);
    const rate = fill.total ? fill.count / fill.total : 0;
    const gotF = rate < 0.015 ? 15 : rate < 0.04 ? 9 : 3;
    col.add('script', 'fillers', 15, gotF, gotF === 15 ? 'Tight wording' : 'Filler words', fill.count ? `${fill.count} filler word${fill.count > 1 ? 's' : ''} (${fill.found.join(', ')}) in ${fill.total} words.` : `No filler words in ${fill.total} words.`, {
      rec: { title: 'Cut filler words', why: 'Fillers stretch runtime without adding meaning.', steps: [`Remove ${fill.found.map((x) => `“${x}”`).join(', ')}.`, 'Script the first two lines word for word.'] },
    });

    const avgLen = mean(segs.map((g) => words(g.text).length));
    const gotL = avgLen <= 12 ? 15 : avgLen <= 18 ? 10 : 5;
    col.add('script', 'sentence-length', 15, gotL, gotL === 15 ? 'Short, punchy sentences' : 'Long sentences', `Average ${avgLen.toFixed(1)} words per line.`, {
      rec: { title: 'Shorten your sentences', why: 'Short lines are easier to follow and to caption.', steps: ['Split any line over 15 words.', 'Lead each line with its key word.'] },
    });

    const specific = segs.filter((g) => /\d|\b(one|two|three|seven|ten|twenty|hundred|diez|veinte|बीस|सौ)\b/i.test(g.text));
    const gotSp = specific.length >= 2 ? 15 : specific.length === 1 ? 9 : 4;
    col.add('script', 'specificity', 15, gotSp, gotSp === 15 ? 'Concrete and specific' : 'Could be more specific', `${specific.length} line${specific.length === 1 ? '' : 's'} with concrete numbers or details.`, {
      rec: { title: 'Add specifics', why: 'Numbers, names and results make advice believable and memorable.', steps: ['Replace “a lot” with the actual number.', 'Show the result on screen.'] },
    });

    const tail = segs.slice(-2).map((g) => g.text.toLowerCase()).join(' ');
    const payoff = !!cta || /(changed|result|total|done|listo|that's it|बस|कुल)/i.test(tail);
    col.add('script', 'payoff', 10, payoff ? 10 : 4, payoff ? 'Ends with a payoff' : 'Ending fizzles out', payoff ? 'The last lines wrap up the promise of the hook.' : 'The Reel stops rather than ends.', {
      t: segs[segs.length - 1].start,
      rec: { title: 'End on the payoff', why: 'A clear ending boosts completion and rewatches.', steps: ['Close by restating the result from your hook.', 'End on a line that loops back to the first frame.'] },
    });
  }

  // ---------------- CAPTIONS ----------------
  const subs = o.output.subtitles;
  if (has.has('captions') && segs.length) {
    col.add('captions', 'available', 25, 25, 'Subtitles ready to export', `Generated from the transcript as ${subs.format.toUpperCase()}, ${subs.maxLines} line${subs.maxLines > 1 ? 's' : ''} × ${subs.maxChars} characters.`);
    const cps = segs.map((g) => ({ g, cps: g.text.length / Math.max(0.3, g.end - g.start) }));
    const fastest = cps.reduce((a, b) => (b.cps > a.cps ? b : a));
    const gotR = fastest.cps <= 17 ? 30 : fastest.cps <= 21 ? 18 : 8;
    col.add('captions', 'reading-speed', 30, gotR, gotR === 30 ? 'Comfortable reading speed' : 'Some captions are too fast to read', `Fastest line: ${fastest.cps.toFixed(0)} characters/second at ${fmtTime(fastest.g.start)} (comfortable is ≤ 17).`, {
      t: fastest.g.start,
      rec: { title: `Split the fast caption at ${fmtTime(fastest.g.start)}`, why: 'Viewers watching without sound cannot keep up above about 17 characters per second.', steps: ['Break the line into two caption cards.', 'Shorten wording on screen even if the voice says more.'] },
    });
    const cap = subs.maxChars * subs.maxLines;
    const fit = segs.filter((g) => g.text.length <= cap).length / segs.length;
    const gotFit = fit >= 0.8 ? 20 : fit >= 0.5 ? 12 : 6;
    col.add('captions', 'line-fit', 20, gotFit, gotFit === 20 ? 'Lines fit your caption layout' : 'Lines overflow your caption layout', `${Math.round(fit * 100)}% of lines fit in ${subs.maxLines} × ${subs.maxChars} characters; longer ones split across cards.`, {
      rec: { title: 'Shorten lines to fit the caption box', why: 'Overflowing captions split mid-thought and cover the subject.', steps: [`Keep on-screen lines under ${cap} characters.`, 'Or switch to 2-line captions in Output settings.'] },
    });
    const langs = tr?.translationLanguages.filter((l) => !tr.spokenLanguages.includes(l) || tr.spokenLanguages.length > 1) ?? [];
    col.add('captions', 'translations', 15, langs.length ? 15 : 7, langs.length ? `Translated subtitles: ${langs.map(langLabel).join(', ')}` : 'No translated subtitles', langs.length ? 'Reach non-native viewers with a subtitle track per language.' : 'Adding a translated track can widen reach.', {
      rec: { title: 'Add a translated subtitle track', why: 'Many Reels viewers watch in a second language.', steps: ['Export a translated SRT from the Transcript tab.'], impact: 'low' },
    });
    col.add('captions', 'safe-zone', 0, 0, 'Keep captions in the safe zone', 'Platform UI covers roughly the top 14% and bottom 20% of the frame; keep burned-in text between them.', { status: 'info' });
  }

  // ---------------- CTA ----------------
  if (has.has('cta') && segs.length) {
    const ideal = CTA_FOR_OBJECTIVE[objective];
    const objLabel = OBJECTIVES.find((x) => x.value === objective)?.label.toLowerCase() ?? objective;
    if (!cta) {
      col.add('cta', 'presence', 40, 8, 'No clear call to action', `The Reel ends without asking viewers to do anything. For “${objLabel}”, a ${ideal.type} prompt fits best.`, {
        t: Math.max(0, D - 2),
        rec: { title: 'End with one clear ask', why: 'Viewers rarely act unless asked. A single CTA in the last 3 seconds lifts the action you care about.', steps: [`Add: “${ideal.line}”`, 'Show the same ask as on-screen text.', 'Keep it to one action.'], impact: 'high' },
      });
    } else {
      const atT = cta.segment.start;
      col.add('cta', 'presence', 40, 40, `Clear CTA: ${cta.types.join(' + ')}`, `${quote(cta.segment.text)} at ${fmtTime(atT)}.`, { t: atT });
      const late = atT >= D * 0.75;
      col.add('cta', 'placement', 20, late ? 20 : 10, late ? 'Placed at the end' : 'CTA comes early', late ? 'Asks after delivering value.' : 'Asking before the payoff can feel pushy.', {
        t: atT,
        rec: { title: 'Move the CTA after the payoff', why: 'People act once they have received value.', steps: ['Place the ask in the final 3 seconds.'] },
      });
      col.add('cta', 'single', 15, cta.types.length === 1 ? 15 : 8, cta.types.length === 1 ? 'One focused ask' : 'Several asks at once', cta.types.length === 1 ? 'A single action is easier to follow.' : 'Multiple asks split attention.', {
        rec: { title: 'Ask for one thing', why: 'Every extra ask lowers the response to each.', steps: [`Keep only the ${ideal.type} ask.`] },
      });
      const aligned = cta.types.includes(ideal.type);
      col.add('cta', 'aligned', 15, aligned ? 15 : 7, aligned ? 'Matches your objective' : 'CTA doesn’t match your objective', aligned ? `A ${ideal.type} ask fits “${objLabel}”.` : `Your objective is “${objLabel}”; a ${ideal.type} ask moves that metric more directly.`, {
        t: atT,
        rec: { title: `Switch to a ${ideal.type} CTA`, why: `For “${objLabel}”, ${ideal.type}s are the action that matters.`, steps: [`Try: “${ideal.line}”`] },
      });
      col.add('cta', 'reason', 10, cta.reason ? 10 : 5, cta.reason ? 'Gives a reason to act' : 'No reason given', cta.reason ? 'Explains why the viewer should act.' : 'Adding “so that…” makes the ask more persuasive.', {
        rec: { title: 'Give the ask a reason', why: 'A reason (“so you have it tomorrow”) increases compliance.', steps: ['Add a short “so…” clause to your CTA.'] },
      });
    }
  }

  // ---------------- RETENTION MODEL ----------------
  const hookScore = col.score('hook') ?? 65;
  const pacingScore = col.score('pacing') ?? 65;
  const scriptScore = col.score('script') ?? 65;
  const audioScore = col.score('audio') ?? 70;
  const visualScore = col.score('visual') ?? 70;
  const retention: { t: number; v: number }[] = [];
  const hold3Target = clamp(48 + hookScore * 0.45, 45, 94);
  let v = 100;
  const dt = 0.25;
  const longShots = shots.filter((x) => x.end - x.start > 5);
  for (let t = 0; t <= D + 1e-6; t += dt) {
    if (t <= 3) v = 100 - (100 - hold3Target) * Math.pow(t / 3, 0.7);
    else {
      let k = 0.01 + (100 - pacingScore) * 0.00035 + (100 - scriptScore) * 0.00012 + (100 - audioScore) * 0.00022 + (100 - visualScore) * 0.00015;
      if (longShots.some((x) => t > x.start + 4 && t < x.end)) k += 0.02;
      if (silences.some((g) => t >= g.start && t < g.end)) k += 0.05;
      if (cta && t > cta.segment.end) k += 0.01;
      v *= 1 - k * dt;
    }
    retention.push({ t: +t.toFixed(2), v: +v.toFixed(2) });
  }
  const hold3 = retention.find((p) => p.t >= 3)?.v ?? v;
  const avgView = mean(retention.map((p) => p.v));
  const completion = retention[retention.length - 1]?.v ?? v;

  if (has.has('performance')) {
    col.add('performance', 'hold3', 30, clamp(Math.round(((hold3 - 55) / 35) * 30), 0, 30), `Predicted 3-second hold: ${hold3.toFixed(0)}%`, 'Share of viewers still watching after the hook. Strong Reels hold 75%+.', {
      t: 3,
      rec: { title: 'Lift your 3-second hold', why: 'The hook decides how many people see the rest.', steps: ['Apply the top hook recommendation first.'] },
    });
    col.add('performance', 'avg-view', 40, clamp(Math.round(((avgView - 35) / 50) * 40), 0, 40), `Predicted average watch: ${avgView.toFixed(0)}%`, `About ${((avgView / 100) * D).toFixed(1)}s of ${D.toFixed(1)}s on average.`, {
      rec: { title: 'Raise average watch time', why: 'Watch time is one of the strongest distribution signals.', steps: ['Fix the predicted drop-off points on the retention chart.'] },
    });
    col.add('performance', 'completion', 30, clamp(Math.round(((completion - 20) / 55) * 30), 0, 30), `Predicted completion: ${completion.toFixed(0)}%`, 'Share of viewers who reach the final frame.', {
      t: D,
      rec: { title: 'Improve completion', why: 'Completed views and rewatches push Reels to new audiences.', steps: ['Trim the ending; cut anything after the CTA.', 'End on a frame that loops into the opening.'] },
    });
  }

  // ---------------- SECTIONS ----------------
  const sections = {} as Record<SectionKey, SectionResult>;
  for (const key of SECTION_ORDER) {
    const meta = SECTION_META[key];
    const included = has.has(key);
    const checks = col.checks.filter((c) => c.section === key);
    const score = included ? col.score(key) : null;
    const transcriptDependent = key === 'script' || key === 'captions' || key === 'cta';
    const unavailable = !included ? 'Not included in this analysis.' : transcriptDependent && !segs.length ? needsTranscript : undefined;
    sections[key] = {
      key,
      title: meta.title,
      included,
      score,
      verdict: score == null ? (unavailable ?? '') : verdictFor(key, score, checks),
      unavailable,
      metrics: metricsFor(key, { s, shots, avgShot, longestLen, silences, speechDb, wpm, hold3, avgView, completion, segs, cta: !!cta, actual: report.actual }),
      checks,
    };
  }

  // ---------------- OVERALL ----------------
  const weights: Record<SectionKey, number> = { hook: 0.22, pacing: 0.18, visual: 0.14, audio: 0.14, script: 0.12, captions: 0.03, cta: 0.1, performance: 0.07 };
  if (objective === 'sales') weights.cta = 0.14;
  if (objective === 'education') weights.script = 0.18;
  let wsum = 0;
  let acc = 0;
  for (const k of SECTION_ORDER) {
    const sc = sections[k].score;
    if (sc != null) {
      acc += sc * weights[k];
      wsum += weights[k];
    }
  }
  const overall = Math.round(wsum ? acc / wsum : 0);

  const scored = SECTION_ORDER.filter((k) => sections[k].score != null && k !== 'performance');
  const best = [...scored].sort((a, b) => sections[b].score! - sections[a].score!)[0];
  const worst = [...scored].sort((a, b) => sections[a].score! - sections[b].score!)[0];
  const who = o.analysis.competitor ? 'This competitor Reel' : 'Your Reel';
  const summary = best && worst && best !== worst
    ? `${who} is strongest on ${SECTION_META[best].title.toLowerCase()} (${sections[best].score}). ${SECTION_META[worst].title} (${sections[worst].score}) is where ${o.analysis.competitor ? 'they leave the most room' : 'you’ll gain the most'}.`
    : `${who} scores ${overall} overall.`;

  // ---------------- STRENGTHS / WEAKNESSES / RECS ----------------
  type C = Check & { max: number; got: number };
  const all = col.checks as C[];
  const pickDistinct = (list: C[], n: number) => {
    const out: C[] = [];
    const seen = new Set<string>();
    for (const c of list) if (!seen.has(c.section) && out.length < n) (out.push(c), seen.add(c.section));
    for (const c of list) if (out.length < n && !out.includes(c)) out.push(c);
    return out;
  };
  const actionable = all.filter((c) => c.section !== 'performance');
  const strengths = pickDistinct(actionable.filter((c) => c.status === 'pass' && c.got >= 10).sort((a, b) => b.got * weights[b.section] - a.got * weights[a.section]), 3);
  const weaknesses = pickDistinct(
    actionable
      .filter((c) => c.status === 'fail' || c.status === 'warn')
      .sort((a, b) => (b.max - b.got) * weights[b.section] - (a.max - a.got) * weights[a.section] || (a.status === 'fail' ? -1 : 1)),
    3,
  );
  const impactRank = { high: 0, medium: 1, low: 2 } as const;
  const lostOf = (r: Recommendation) => {
    const c = all.find((x) => x.recId === r.id);
    return c ? (c.max - c.got) * weights[c.section] : 0;
  };
  const recommendations = [...col.recs].sort((a, b) => impactRank[a.impact] - impactRank[b.impact] || lostOf(b) - lostOf(a));

  // ---------------- KEY MOMENTS ----------------
  const moments: KeyMoment[] = [];
  const hookRec = recommendations.find((r) => r.section === 'hook');
  if (has.has('hook')) moments.push({ t: 0, label: 'Hook', kind: hookScore >= 75 ? 'good' : 'warn', detail: hookScore >= 75 ? 'Strong opening: sound and visuals start fast.' : 'The opening is where you lose the most viewers.', recId: hookScore >= 75 ? undefined : hookRec?.id });
  const firstCut = s.cuts[0];
  if (firstCut != null && firstCut < 3) moments.push({ t: firstCut, label: 'First cut', kind: 'good', detail: 'Early visual change keeps attention.' });
  const marker = segs.slice(1).find((g) => isStructureMarker(g.text));
  if (marker) moments.push({ t: marker.start, label: 'First point', kind: marker.start <= 4 ? 'good' : 'info', detail: quote(marker.text, 56) });
  if (longestLen > 5) moments.push({ t: longest.start, label: `${longestLen.toFixed(0)}s static shot`, kind: 'warn', detail: 'Long stretch without a cut.', recId: 'pacing.long-shot' });
  silences.slice(0, 3).forEach((g) => moments.push({ t: g.start, label: `${(g.end - g.start).toFixed(1)}s pause`, kind: 'warn', detail: 'Dead air between lines.', recId: 'pacing.dead-air' }));
  // steepest predicted drop after the hook
  let drop = { t: -1, d: 0 };
  for (let i = 4; i < retention.length; i++) {
    const a = retention[i - 4];
    const b = retention[i];
    if (a.t < 3) continue;
    if (a.v - b.v > drop.d) drop = { t: a.t, d: a.v - b.v };
  }
  if (drop.t > 0 && drop.d > 2.2 && !moments.some((m) => Math.abs(m.t - drop.t) < 1.5)) moments.push({ t: drop.t, label: 'Predicted drop-off', kind: 'warn', detail: `About ${drop.d.toFixed(0)}% of viewers leave in this second.` });
  if (has.has('cta') && segs.length) {
    if (cta) moments.push({ t: cta.segment.start, label: 'Call to action', kind: 'good', detail: quote(cta.segment.text, 56) });
    else moments.push({ t: Math.max(0, D - 2), label: 'No CTA', kind: 'warn', detail: 'The Reel ends without an ask.', recId: 'cta.presence' });
  }
  moments.sort((a, b) => a.t - b.t);
  const dedup = moments.filter((m, i) => i === 0 || Math.abs(m.t - moments[i - 1].t) > 0.3 || m.label !== moments[i - 1].label);

  // ---------------- HOOKS / LANGUAGE ----------------
  const sample = report.source.kind === 'sample' ? SAMPLE_META[report.source.sampleId] : report.source.kind === 'url' && report.source.demoClip ? SAMPLE_META[report.source.demoClip] : undefined;
  const hooks = has.has('hook') || has.has('script')
    ? generateHooks({ title: report.title, topic: sample?.topic ?? topicFrom(report.title), benefit: sample?.benefit, transcript: tr, options: o, duration: D })
    : [];

  let language: AnalysisResult['language'] = null;
  if (tr) {
    const mix = detectLanguageMix(segs);
    language = o.language.autoDetect
      ? { detected: Object.keys(mix).sort((a, b) => mix[b] - mix[a]), mix: o.language.codeSwitching ? mix : { [Object.keys(mix).sort((a, b) => mix[b] - mix[a])[0]]: 1 } }
      : { detected: [o.language.primary], mix: { [o.language.primary]: 1 } };
  }

  return {
    overall,
    grade: scoreLabel(overall),
    summary,
    sections,
    strengths,
    weaknesses,
    recommendations,
    moments: dedup.slice(0, 8),
    hooks,
    retention,
    predicted: { hold3, avgView, completion },
    shots,
    speech,
    silences,
    wpm,
    language,
  };
}

function verdictFor(key: SectionKey, score: number, checks: Check[]): string {
  const worst = checks.filter((c) => c.status === 'fail' || c.status === 'warn').sort((a, b) => b.weight - a.weight)[0];
  const bestC = checks.filter((c) => c.status === 'pass').sort((a, b) => b.weight - a.weight)[0];
  if (score >= 80) return bestC ? `${bestC.label}.` : 'Strong.';
  if (worst) return `${worst.label}.`;
  return key === 'performance' ? 'Prediction based on hook and pacing.' : 'Solid, with room to improve.';
}

interface MetricCtx {
  s: Signals;
  shots: Span[];
  avgShot: number;
  longestLen: number;
  silences: Span[];
  speechDb: number | null;
  wpm: number | null;
  hold3: number;
  avgView: number;
  completion: number;
  segs: Segment[];
  cta: boolean;
  actual?: Report['actual'];
}

function metricsFor(key: SectionKey, m: MetricCtx): Metric[] {
  const { s } = m;
  switch (key) {
    case 'hook':
      return [
        { label: 'First sound', value: m.segs[0] ? `${m.segs[0].start.toFixed(1)}s` : '—' },
        { label: 'Cuts in first 3s', value: String(s.cuts.filter((c) => c < 3).length) },
        { label: 'Predicted 3s hold', value: `${m.hold3.toFixed(0)}%` },
      ];
    case 'pacing':
      return [
        { label: 'Shots', value: String(m.shots.length) },
        { label: 'Avg shot', value: `${m.avgShot.toFixed(1)}s` },
        { label: 'Longest shot', value: `${m.longestLen.toFixed(1)}s` },
        { label: 'Dead air', value: `${m.silences.reduce((a, g) => a + g.end - g.start, 0).toFixed(1)}s` },
        ...(m.wpm != null ? [{ label: 'Speaking pace', value: `${m.wpm} wpm` }] : []),
      ];
    case 'visual':
      return [
        { label: 'Resolution', value: `${s.width}×${s.height}` },
        { label: 'Aspect', value: s.height / s.width >= 1.7 ? '9:16' : s.height / s.width >= 1.2 ? '4:5' : '16:9' },
        { label: 'Brightness', value: `${Math.round((mean(s.frames.map((f) => f.luma)) / 255) * 100)}%` },
        { label: 'Contrast', value: mean(s.frames.map((f) => f.contrast)).toFixed(0) },
      ];
    case 'audio':
      return s.audio
        ? [
            { label: 'Voice level', value: m.speechDb != null ? `${m.speechDb.toFixed(1)} dBFS` : '—' },
            { label: 'Peak', value: `${Math.max(...s.audio.db).toFixed(1)} dBFS` },
            { label: 'Clipping', value: `${(s.audio.clipRatio * 100).toFixed(2)}%` },
          ]
        : [{ label: 'Audio track', value: 'None' }];
    case 'script': {
      const w = m.segs.flatMap((g) => words(g.text)).length;
      return m.segs.length ? [{ label: 'Words', value: String(w) }, { label: 'Lines', value: String(m.segs.length) }, { label: 'Pace', value: m.wpm ? `${m.wpm} wpm` : '—' }] : [];
    }
    case 'captions':
      return m.segs.length ? [{ label: 'Caption lines', value: String(m.segs.length) }, { label: 'Max speed', value: `${Math.max(...m.segs.map((g) => g.text.length / Math.max(0.3, g.end - g.start))).toFixed(0)} cps` }] : [];
    case 'cta':
      return m.segs.length ? [{ label: 'CTA present', value: m.cta ? 'Yes' : 'No', tone: m.cta ? 'good' : 'bad' }] : [];
    case 'performance':
      return [
        { label: '3s hold', value: `${m.hold3.toFixed(0)}%`, hint: 'Predicted' },
        { label: 'Avg watch', value: `${m.avgView.toFixed(0)}%`, hint: 'Predicted' },
        { label: 'Completion', value: `${m.completion.toFixed(0)}%`, hint: 'Predicted' },
      ];
  }
}
