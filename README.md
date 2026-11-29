# ReelScope

Upload a Reel and get a score, the three fixes that matter most, what's already working, and stronger hook lines. Everything runs in your browser.

**Live:** https://whereiskrishnanow.github.io/reelscope/

```bash
npm install
npm run dev        # http://localhost:5179
npm run build      # type-check + production build into dist/
npm run deploy     # build and publish dist/ to the gh-pages branch
```

## What it analyzes

All of this is measured from the actual video in the browser:

- **Frames** (canvas, every 0.25s): brightness, contrast, colour, detail, and scene cuts from frame-to-frame change.
- **Audio** (Web Audio): voice level, clipping, consistency, background noise, speech and dead air.
- **Speech** (Whisper via transformers.js, in a Web Worker): transcript with timestamps, language detection, per-line language tags for mixed-language Reels, and an English translation. The first run downloads the ~75 MB model, which the browser then caches.
- **Scoring** (`src/lib/engine/insights.ts`): rule-based checks with evidence and timestamps, prioritised fixes, key moments, a predicted retention curve and hook rewrites.

### Instagram

Connect once with Facebook Login (official Instagram API). Then:

- **Any Business or Creator account's Reel, by link:** video analysis, plus public views, likes and comments compared with that account's usual Reel.
- **Your own Reels:** pick from a grid or paste a link, and get private insights too (reach, saves, shares, watch time, skip rate).
- **What Instagram withholds:** personal accounts, and the video file for Reels with licensed music or downloads turned off. ReelScope shows what it can and asks for an upload; the stats carry over to the report.

Setup: [docs/instagram-setup.md](docs/instagram-setup.md).

## Cloud sync (Supabase)

Reports sync to Supabase when `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set at build time (see `.env.example`). Without them the app runs local-only.

- Each browser signs in **anonymously**, so there's no login screen. Enable *Anonymous sign-ins* under Authentication → Sign In / Providers.
- Run `supabase/migrations/20261130000000_reports.sql` in the SQL editor, or `supabase db push`. It creates `public.reports` with row-level security so users only see their own rows.
- Report data syncs. Video files stay on the device (IndexedDB).

## Project layout

```
src/
  lib/engine/      signals.ts (frames + audio), stt.ts + stt.worker.ts (Whisper),
                   insights.ts (scoring), text.ts, hooks.ts
  lib/jobs.ts      analysis pipeline and progress
  lib/store.ts     local state (localStorage) + cloud merge
  lib/cloud.ts     Supabase auth + sync
  lib/instagram.ts Instagram connect, Reel list, stats, video download (via Edge Function)
  pages/           Home, History, Insights (trends/compare), Settings, report/*
supabase/migrations/   database schema + RLS
supabase/functions/instagram/  Edge Function (+ Deno unit tests)
scripts/mock-supabase.mjs      local mock of Supabase + the Instagram function
scripts/make_samples.py  regenerates the bundled sample Reels
```

## Accessibility and responsiveness

Tested at 360, 375, 390, 414, 768, 1024 and 1440px with no horizontal overflow. Includes semantic landmarks, a skip link, labelled controls, keyboard-operable tabs, switches and accordions, visible focus, reduced-motion support, and screen-reader tables behind each chart. Light theme by default, with dark and system options.

## Next steps

- Store videos in Supabase Storage for playback across devices, and add email sign-in to link devices.
