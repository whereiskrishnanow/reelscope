// Supabase Edge Function: Instagram via the official Instagram API with Facebook Login.
//
// POST JSON { action, ... } with Authorization: Bearer <Supabase user JWT>
//   config      → { appId, configId, scopes, redirectUris }      public OAuth settings
//   exchange    { code, redirectUri } → { username }             stores a long-lived token server-side
//   status      → { connected, username? }
//   media       { after? } → { items, after }                    the connected account's Reels
//   insights    { mediaId } → { metrics }                        lifetime insights (own Reels only)
//   lookup      { username, shortcode } → { account, reel, benchmarks, own }   any Business/Creator Reel
//   video       { mediaId } | { mediaUrl } → video bytes         proxied so the browser can analyse frames
//   disconnect  → { ok }
//
// Secrets: META_APP_ID, META_APP_SECRET, optional META_LOGIN_CONFIG_ID (Facebook Login for Business config),
//          IG_REDIRECT_URIS, ALLOWED_ORIGINS (comma-separated; sensible defaults below)
// Deploy:  supabase functions deploy instagram --no-verify-jwt   (the user JWT is verified below)
import { createClient } from 'npm:@supabase/supabase-js@2';
import { discoverReel, exchangeCode, IgError, isInstagramCdn, linkedInstagram, listOwnReels, ownMediaUrl, reelInsights, SCOPES, USERNAME } from './ig.ts';

const env = (k: string, d = '') => Deno.env.get(k) ?? d;
const APP_ID = env('META_APP_ID');
const APP_SECRET = env('META_APP_SECRET');
const CONFIG_ID = env('META_LOGIN_CONFIG_ID') || null;
const REDIRECTS = env('IG_REDIRECT_URIS', 'https://whereiskrishnanow.github.io/reelscope/,http://localhost:5179/').split(',').map((s) => s.trim()).filter(Boolean);
const ORIGINS = env('ALLOWED_ORIGINS', 'https://whereiskrishnanow.github.io,http://localhost:5179').split(',').map((s) => s.trim()).filter(Boolean);

const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });

function corsHeaders(origin: string | null): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin && ORIGINS.includes(origin) ? origin : ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Expose-Headers': 'content-length',
    Vary: 'Origin',
  };
}

const json = (body: unknown, status: number, h: Record<string, string>) => new Response(JSON.stringify(body), { status, headers: { ...h, 'content-type': 'application/json' } });

interface Connection {
  user_id: string;
  ig_user_id: string;
  username: string;
  access_token: string;
  token_expires_at: string;
}

async function connectionFor(userId: string): Promise<Connection> {
  const { data, error } = await admin.from('instagram_connections').select('*').eq('user_id', userId).maybeSingle();
  if (error) throw new IgError(500, 'Could not read your Instagram connection.');
  if (!data) throw new IgError(404, 'Instagram is not connected.');
  const c = data as Connection;
  if (new Date(c.token_expires_at).getTime() <= Date.now()) {
    await admin.from('instagram_connections').delete().eq('user_id', userId);
    throw new IgError(401, 'Your Instagram connection expired. Connect again.', 190);
  }
  return c;
}

async function streamVideo(src: string, h: Record<string, string>): Promise<Response> {
  const up = await fetch(src);
  if (!up.ok || !up.body) return json({ error: `Instagram’s video server returned ${up.status}.` }, 502, h);
  const headers: Record<string, string> = { ...h, 'content-type': up.headers.get('content-type') ?? 'video/mp4', 'cache-control': 'no-store' };
  const len = up.headers.get('content-length');
  if (len) headers['content-length'] = len;
  return new Response(up.body, { status: 200, headers });
}

const MEDIA_ID = /^\d{5,30}$/;
const SHORTCODE = /^[\w-]{5,40}$/;
const NO_VIDEO = 'Instagram doesn’t share the video file for this Reel. That happens when it uses licensed music (including Instagram’s audio library) or the creator turned off downloads.';

Deno.serve(async (req) => {
  const h = corsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405, h);

  let userId: string | null = null;
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, string>;
    if (body.action === 'config') return json({ appId: APP_ID || null, configId: CONFIG_ID, scopes: SCOPES, redirectUris: REDIRECTS }, 200, h);

    const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: auth } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } };
    if (!auth.user) return json({ error: 'Not signed in.' }, 401, h);
    userId = auth.user.id;
    if (!APP_ID || !APP_SECRET) return json({ error: 'The Meta app isn’t configured on the server (META_APP_ID / META_APP_SECRET).' }, 503, h);

    switch (body.action) {
      case 'exchange': {
        if (!body.code || !REDIRECTS.includes(body.redirectUri)) return json({ error: 'Invalid sign-in response.' }, 400, h);
        const t = await exchangeCode(fetch, { appId: APP_ID, appSecret: APP_SECRET, redirectUri: body.redirectUri, code: body.code });
        const ig = await linkedInstagram(fetch, t.accessToken);
        const now = new Date();
        const { error } = await admin.from('instagram_connections').upsert({
          user_id: userId,
          ig_user_id: ig.id,
          username: ig.username,
          account_type: 'professional',
          access_token: t.accessToken,
          token_expires_at: new Date(now.getTime() + t.expiresIn * 1000).toISOString(),
          token_issued_at: now.toISOString(),
          updated_at: now.toISOString(),
        });
        if (error) throw new IgError(500, 'Could not save your Instagram connection.');
        return json({ username: ig.username }, 200, h);
      }
      case 'status': {
        const { data } = await admin.from('instagram_connections').select('username, token_expires_at').eq('user_id', userId).maybeSingle();
        const ok = !!data && new Date(data.token_expires_at).getTime() > Date.now();
        return json(ok ? { connected: true, username: data!.username } : { connected: false }, 200, h);
      }
      case 'media': {
        const c = await connectionFor(userId);
        return json(await listOwnReels(fetch, c.access_token, c.ig_user_id, body.after || undefined), 200, h);
      }
      case 'insights': {
        if (!MEDIA_ID.test(body.mediaId ?? '')) return json({ error: 'Bad media id.' }, 400, h);
        const c = await connectionFor(userId);
        return json({ metrics: await reelInsights(fetch, c.access_token, body.mediaId) }, 200, h);
      }
      case 'lookup': {
        const username = (body.username ?? '').replace(/^@/, '').toLowerCase();
        if (!USERNAME.test(username) || !SHORTCODE.test(body.shortcode ?? '')) return json({ error: 'Need an Instagram username and a Reel link.' }, 400, h);
        const c = await connectionFor(userId);
        const own = username === c.username.toLowerCase();
        if (own) {
          // Our own Reel: find it in our media list so we get full insights.
          let after: string | undefined;
          for (let i = 0; i < 8; i++) {
            const page = await listOwnReels(fetch, c.access_token, c.ig_user_id, after, 50);
            const hit = page.items.find((r) => r.shortcode === body.shortcode);
            if (hit) return json({ own: true, account: { username: c.username, name: null, followers: null, mediaCount: null }, reel: { ...hit, hasVideo: true }, benchmarks: null }, 200, h);
            if (!page.after) break;
            after = page.after;
          }
          return json({ error: `We couldn’t find that Reel on @${c.username}.` }, 404, h);
        }
        const r = await discoverReel(fetch, c.access_token, c.ig_user_id, username, body.shortcode);
        if (!r.reel) return json({ error: `We looked through @${r.account.username}’s ${r.scanned} most recent posts and didn’t find that Reel. Check the username, or upload the video.`, account: r.account }, 404, h);
        const { mediaUrl, ...reel } = r.reel;
        return json({ own: false, account: r.account, benchmarks: r.benchmarks, reel: { ...reel, hasVideo: !!mediaUrl, mediaUrl: mediaUrl ?? null } }, 200, h);
      }
      case 'video': {
        await connectionFor(userId); // only connected users may use the proxy
        if (body.mediaUrl) {
          if (!isInstagramCdn(body.mediaUrl)) return json({ error: 'That isn’t an Instagram video address.' }, 400, h);
          return streamVideo(body.mediaUrl, h);
        }
        if (!MEDIA_ID.test(body.mediaId ?? '')) return json({ error: 'Bad media id.' }, 400, h);
        const c = await connectionFor(userId);
        const src = await ownMediaUrl(fetch, c.access_token, body.mediaId);
        if (!src) return json({ error: NO_VIDEO, noVideo: true }, 409, h);
        return streamVideo(src, h);
      }
      case 'disconnect': {
        await admin.from('instagram_connections').delete().eq('user_id', userId);
        return json({ ok: true }, 200, h);
      }
      default:
        return json({ error: 'Unknown action.' }, 400, h);
    }
  } catch (e) {
    if (e instanceof IgError) {
      if (e.status === 401 || e.code === 190) {
        if (userId) await admin.from('instagram_connections').delete().eq('user_id', userId);
        return json({ error: 'Your Instagram connection expired. Connect again.', reconnect: true }, 401, h);
      }
      if (e.status === 429) return json({ error: 'Instagram is rate-limiting requests right now. Try again in a few minutes.' }, 429, h);
      return json({ error: e.message }, e.status >= 400 && e.status < 600 ? e.status : 502, h);
    }
    console.error('instagram function error', e instanceof Error ? e.message : e);
    return json({ error: 'Something went wrong talking to Instagram.' }, 500, h);
  }
});
