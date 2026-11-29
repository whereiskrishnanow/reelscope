# Connecting Instagram

ReelScope uses Meta's official **Instagram API with Facebook Login**. After one sign-in you can:

- **Analyze any Reel from a Business or Creator account by its link.** ReelScope analyzes the video, attaches public views, likes and comments, and compares them with that account's usual Reel (median of its recent Reels). This uses Meta's *Business Discovery* API.
- **Analyze your own Reels** with private insights too: reach, saves, shares, average watch time and skip rate.

How it fits together:

```
Browser ──(Supabase user JWT)──▶ Edge Function `instagram` ──(token, server-only)──▶ graph.facebook.com
   ▲                                     │
   └──── video bytes, stats, lookups ────┘   tokens live in public.instagram_connections (RLS: no client access)
```

### What Instagram won't share (no app can get these officially)

| Case | What ReelScope does |
|---|---|
| Reel from a **personal** (non-professional) or age-restricted account | Explains it and asks for an upload |
| Reel using **licensed music** (including Instagram's audio library) or with **downloads turned off** | Shows public views, likes, comments and benchmarks, and asks you to upload the saved video. Those stats stay on the report |
| Saves, shares and watch time for **other people's** Reels | Private to the owner. Shown only for your own Reels |
| Share links without a username (`instagram.com/reel/CODE`) | Asks "Whose Reel is this?" once |

Business Discovery scans the account's recent posts to find the Reel. Very old Reels from accounts that post a lot may not be found.

---

## 1. Supabase (about 5 minutes)

1. Create a project at [supabase.com](https://supabase.com).
2. **Authentication → Sign In / Providers →** turn on **Anonymous sign-ins**.
3. **SQL Editor →** run both files in `supabase/migrations/`, in order:
   - `20261130000000_reports.sql`
   - `20261130010000_instagram.sql`
4. Note the **Project URL** and **anon / publishable key** (*Project Settings → API*).

## 2. Instagram account

- Your account must be **Business or Creator**. Switching is free: in the Instagram app, *Settings → Account type and tools → Switch to professional account*.
- Link it to a **Facebook Page**: in the Instagram app, *Accounts Center*, or from the Page's settings. Create a Page if you don't have one.

## 3. Meta app (about 10 minutes)

1. Go to [developers.facebook.com/apps](https://developers.facebook.com/apps), then **Create app**. Choose the **Business** type, or the Instagram use case **"API setup with Facebook login"**.
2. Add **Facebook Login for Business**. Under its **Settings → Valid OAuth Redirect URIs** add, exactly:
   - `https://whereiskrishnanow.github.io/reelscope/`
   - `http://localhost:5179/` (local development)
3. Permissions the app requests: `instagram_basic`, `instagram_manage_insights`, `pages_show_list`, `pages_read_engagement`. If your Page is managed through Business Manager, also add `ads_read`.
   - If Facebook Login for Business asks you to create a **Configuration**, include those permissions and copy its **Configuration ID**. It goes in `META_LOGIN_CONFIG_ID` below.
4. **App settings → Basic:** copy the **App ID** and **App Secret**.
5. In **Development mode**, everything works for people with a role on the app (you, as admin). To let other people connect *their* accounts, request **Advanced Access** for those permissions through **App Review**, which needs business verification and a privacy policy URL.

## 4. Deploy the Edge Function and secrets

```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase functions deploy instagram --no-verify-jwt
```

`--no-verify-jwt` is intentional. The function verifies the user's JWT itself, which works with both legacy and new signing keys and lets the CORS preflight through.

Set the secrets yourself in **Edge Functions → Secrets** or with the CLI. Never paste the App Secret into chats or commit it.

```bash
npx supabase secrets set META_APP_ID=... META_APP_SECRET=...
# optional: META_LOGIN_CONFIG_ID=...  IG_REDIRECT_URIS=...  ALLOWED_ORIGINS=...
```

The redirect and origin defaults already cover `https://whereiskrishnanow.github.io/reelscope/` and `http://localhost:5179/`.

## 5. Build the site with your project

```bash
cp .env.example .env.local   # fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run deploy
```

## Testing without real accounts

```bash
npm run mock:supabase   # fake Supabase + Instagram function on :54329
npm run dev:mock        # app on :5181 pointed at the mock
```

In the mock:
- The OAuth code `GOODCODE` connects as `@demo_creator`.
- `@foodie_hyd` is a creator account. Reel `DgOTHER001` has video; `DgOTHER002` uses licensed music.
- Any other username behaves like a personal account.

Unit tests:

```bash
npx deno test --no-lock supabase/functions/instagram/ig_test.ts
```
