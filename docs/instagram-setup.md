# Connecting Instagram

ReelScope uses Meta's official **Instagram API with Instagram Login**. Once it's set up, people can connect a **Business or Creator** account, pick a Reel, and get the full analysis plus real stats (views, reach, likes, comments, shares, saves, average watch time, skip rate).

How it fits together:

```
Browser ──(Supabase user JWT)──▶ Edge Function `instagram` ──(token, server-only)──▶ graph.instagram.com
   ▲                                     │
   └──────── video bytes, stats ─────────┘   tokens live in public.instagram_connections (RLS: no client access)
```

The app secret and access tokens never reach the browser. The video is streamed through the function so the browser can analyze its frames.

Limits from Instagram, not from ReelScope:
- Only Reels from the **connected** account. Other people's Reels aren't available through the API.
- Personal accounts can't connect. Switching to Creator is free: in the Instagram app, *Settings → Account type and tools → Switch to professional account*.
- Insights can lag up to 48 hours.
- Some Reels with licensed music come back without a video file. ReelScope then asks for an upload.

---

## 1. Supabase (about 5 minutes)

1. Create a project at [supabase.com](https://supabase.com).
2. **Authentication → Sign In / Providers →** turn on **Anonymous sign-ins**.
3. **SQL Editor →** run both files in `supabase/migrations/`, in order:
   - `20261130000000_reports.sql`: report sync
   - `20261130010000_instagram.sql`: server-only token table
4. Note the **Project URL** and **anon / publishable key** (*Project Settings → API*). Both are safe to put in the browser build.

## 2. Meta app (about 10 minutes)

1. Go to [developers.facebook.com/apps](https://developers.facebook.com/apps), then **Create app**. Choose the use case **Manage messaging & content on Instagram**.
2. In the app, open **Instagram → API setup with Instagram login**.
   - Copy the **Instagram app ID** and **Instagram app secret**. These are *not* the Facebook App ID/secret shown under App settings.
   - Under **Set up Instagram business login → Business login settings**, add these **OAuth redirect URIs** exactly, trailing slash included:
     - `https://whereiskrishnanow.github.io/reelscope/`
     - `http://localhost:5179/` (for local development)
   - Make sure the permissions include `instagram_business_basic` and `instagram_business_manage_insights`.
3. While the app is in **Development mode**, only listed testers can connect. Go to **App roles → Roles → Add people → Instagram Tester** and enter your Instagram username. Then accept the invite in Instagram: *Settings → Website permissions → Apps and websites → Tester invites*.
4. To let anyone connect later, submit the two permissions for **App Review** (Advanced Access). That needs business verification and a privacy policy URL.

## 3. Deploy the Edge Function

With the [Supabase CLI](https://supabase.com/docs/guides/cli):

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase functions deploy instagram --no-verify-jwt
```

`--no-verify-jwt` is intentional: the function verifies the user's JWT itself, which works with both legacy and new signing keys, and lets the CORS preflight through.

Then add the secrets. Do this yourself in **Edge Functions → Secrets** or with the CLI. Don't paste the app secret into chats or commit it.

```bash
supabase secrets set IG_APP_ID=... IG_APP_SECRET=... \
  IG_REDIRECT_URIS=https://whereiskrishnanow.github.io/reelscope/,http://localhost:5179/ \
  ALLOWED_ORIGINS=https://whereiskrishnanow.github.io,http://localhost:5179
```

## 4. Build the site with your project

```bash
cp .env.example .env.local   # fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run deploy
```

After that, **Pick from your Instagram** appears on the home screen, and Settings shows the connection.

## Testing without real accounts

```bash
npm run mock:supabase   # fake Supabase + Instagram function on :54329
npm run dev:mock        # app on :5181 pointed at the mock
```

The mock accepts the OAuth code `GOODCODE`. Unit tests for the Instagram helpers:

```bash
npx deno test supabase/functions/instagram/ig_test.ts
```
