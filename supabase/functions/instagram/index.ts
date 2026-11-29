// Supabase Edge Function: Instagram API with Instagram Login.
//
// Actions (POST JSON { action, ... }, Authorization: Bearer <supabase user JWT>):
//   config      → { appId, scopes, redirectUris }      public app config for the OAuth link
//   exchange    { code, redirectUri } → { username }   stores a long-lived token server-side
//   status      → { connected, username? }
//   media       { after? } → { items, after }          the user's video posts (Reels)
//   insights    { mediaId } → { metrics }              lifetime Reel insights
//   video       { mediaId } → video bytes              proxied so the browser can analyse frames
//   disconnect  → { ok }
//
// Secrets: IG_APP_ID, IG_APP_SECRET, IG_REDIRECT_URIS (comma-separated), ALLOWED_ORIGINS (comma-separated)
// Deploy:  supabase functions deploy instagram --no-verify-jwt   (the JWT is verified below)
import { createClient } from 'npm:@supabase/supabase-js@2';
import { exchangeCode, getProfile, IgError, listReels, mediaUrl, reelInsights, refreshToken, SCOPES, shouldRefresh } from './ig.ts';

const env = (k: string, d = '') => Deno.env.get(k) ?? d;
const APP_ID = env('IG_APP_ID');
const APP_SECRET = env('IG_APP_SECRET');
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
  token_issued_at: string;
}

async function tokenFor(userId: string): Promise<Connection> {
  const { data, error } = await admin.from('instagram_connections').select('*').eq('user_id', userId).maybeSingle();
  if (error) throw new IgError(500, 'Could not read your Instagram connection.');
  if (!data) throw new IgError(404, 'Instagram is not connected.');
  const c = data as Connection;
  const expires = new Date(c.token_expires_at);
  if (expires.getTime() <= Date.now()) {
    await admin.from('instagram_connections').delete().eq('user_id', userId);
    throw new IgError(401, 'Your Instagram connection expired. Connect again.');
  }
  if (shouldRefresh(new Date(c.token_issued_at), expires)) {
    try {
      const r = await refreshToken(fetch, c.access_token);
      const now = new Date();
      c.access_token = r.accessToken;
      c.token_expires_at = new Date(now.getTime() + r.expiresIn * 1000).toISOString();
      c.token_issued_at = now.toISOString();
      await admin.from('instagram_connections').update({ access_token: c.access_token, token_expires_at: c.token_expires_at, token_issued_at: c.token_issued_at, updated_at: now.toISOString() }).eq('user_id', userId);
    } catch {
      /* keep using the current token until it expires */
    }
  }
  return c;
}

const MEDIA_ID = /^\d{5,30}$/;

Deno.serve(async (req) => {
  const h = corsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405, h);

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, string>;
    if (body.action === 'config') return json({ appId: APP_ID || null, scopes: SCOPES, redirectUris: REDIRECTS }, 200, h);

    const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: auth } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } };
    const user = auth.user;
    if (!user) return json({ error: 'Not signed in.' }, 401, h);
    if (!APP_ID || !APP_SECRET) return json({ error: 'Instagram app is not configured on the server (IG_APP_ID / IG_APP_SECRET).' }, 503, h);

    switch (body.action) {
      case 'exchange': {
        if (!body.code || !REDIRECTS.includes(body.redirectUri)) return json({ error: 'Invalid sign-in response.' }, 400, h);
        const t = await exchangeCode(fetch, { appId: APP_ID, appSecret: APP_SECRET, redirectUri: body.redirectUri, code: body.code });
        const me = await getProfile(fetch, t.accessToken);
        const now = new Date();
        const { error } = await admin.from('instagram_connections').upsert({
          user_id: user.id,
          ig_user_id: me.id || t.userId,
          username: me.username,
          account_type: me.accountType,
          access_token: t.accessToken,
          token_expires_at: new Date(now.getTime() + t.expiresIn * 1000).toISOString(),
          token_issued_at: now.toISOString(),
          updated_at: now.toISOString(),
        });
        if (error) throw new IgError(500, 'Could not save your Instagram connection.');
        return json({ username: me.username, accountType: me.accountType }, 200, h);
      }
      case 'status': {
        const { data } = await admin.from('instagram_connections').select('username, token_expires_at').eq('user_id', user.id).maybeSingle();
        const ok = !!data && new Date(data.token_expires_at).getTime() > Date.now();
        return json(ok ? { connected: true, username: data!.username } : { connected: false }, 200, h);
      }
      case 'media': {
        const c = await tokenFor(user.id);
        return json(await listReels(fetch, c.access_token, body.after || undefined), 200, h);
      }
      case 'insights': {
        if (!MEDIA_ID.test(body.mediaId ?? '')) return json({ error: 'Bad media id.' }, 400, h);
        const c = await tokenFor(user.id);
        return json({ metrics: await reelInsights(fetch, c.access_token, body.mediaId) }, 200, h);
      }
      case 'video': {
        if (!MEDIA_ID.test(body.mediaId ?? '')) return json({ error: 'Bad media id.' }, 400, h);
        const c = await tokenFor(user.id);
        const src = await mediaUrl(fetch, c.access_token, body.mediaId);
        if (!src) return json({ error: 'Instagram doesn’t provide the video file for this Reel (this can happen with licensed music). Upload the file instead.' }, 409, h);
        const up = await fetch(src);
        if (!up.ok || !up.body) return json({ error: `Instagram’s video server returned ${up.status}.` }, 502, h);
        const headers: Record<string, string> = { ...h, 'content-type': up.headers.get('content-type') ?? 'video/mp4', 'cache-control': 'no-store' };
        const len = up.headers.get('content-length');
        if (len) headers['content-length'] = len;
        return new Response(up.body, { status: 200, headers });
      }
      case 'disconnect': {
        await admin.from('instagram_connections').delete().eq('user_id', user.id);
        return json({ ok: true }, 200, h);
      }
      default:
        return json({ error: 'Unknown action.' }, 400, h);
    }
  } catch (e) {
    if (e instanceof IgError) {
      if (e.status === 401 || e.code === 190) {
        // Token revoked or expired on Instagram's side.
        const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
        const { data } = await admin.auth.getUser(jwt);
        if (data.user) await admin.from('instagram_connections').delete().eq('user_id', data.user.id);
        return json({ error: 'Your Instagram connection expired. Connect again.', reconnect: true }, 401, h);
      }
      return json({ error: e.message }, e.status >= 400 && e.status < 600 ? e.status : 502, h);
    }
    console.error('instagram function error', e instanceof Error ? e.message : e);
    return json({ error: 'Something went wrong talking to Instagram.' }, 500, h);
  }
});
