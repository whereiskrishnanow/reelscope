// Instagram API with Instagram Login: thin, testable helpers.
// Docs: developers.facebook.com/docs/instagram-platform (API v27.0)

export const GRAPH = 'https://graph.instagram.com/v27.0';
export const AUTH_TOKEN_URL = 'https://api.instagram.com/oauth/access_token';
export const SCOPES = ['instagram_business_basic', 'instagram_business_manage_insights'];

type Fetch = typeof fetch;

export class IgError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: number,
  ) {
    super(message);
  }
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { error: { message: text.slice(0, 200) } };
  }
  if (!res.ok || body.error) {
    const err = (body.error ?? {}) as { message?: string; code?: number; error_message?: string };
    const message = err.message ?? (body.error_message as string) ?? `Instagram returned ${res.status}`;
    // 190 = invalid/expired token
    throw new IgError(err.code === 190 ? 401 : res.status >= 400 ? res.status : 502, message, err.code);
  }
  return body;
}

export function url(base: string, params: Record<string, string | number | undefined>): string {
  const u = new URL(base);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, String(v));
  return u.toString();
}

/** Authorization code → short-lived token → long-lived (60-day) token. */
export async function exchangeCode(
  f: Fetch,
  o: { appId: string; appSecret: string; redirectUri: string; code: string },
): Promise<{ accessToken: string; expiresIn: number; userId: string | null }> {
  const form = new FormData();
  form.set('client_id', o.appId);
  form.set('client_secret', o.appSecret);
  form.set('grant_type', 'authorization_code');
  form.set('redirect_uri', o.redirectUri);
  form.set('code', o.code.replace(/#_$/, ''));
  const short = await readJson(await f(AUTH_TOKEN_URL, { method: 'POST', body: form }));
  // Current docs wrap the result in `data: [...]`; older responses were flat.
  const s = (Array.isArray(short.data) ? short.data[0] : short) as { access_token?: string; user_id?: string | number };
  if (!s?.access_token) throw new IgError(502, 'Instagram did not return an access token.');
  const long = await readJson(await f(url('https://graph.instagram.com/access_token', { grant_type: 'ig_exchange_token', client_secret: o.appSecret, access_token: s.access_token })));
  return { accessToken: String(long.access_token), expiresIn: Number(long.expires_in ?? 5184000), userId: s.user_id != null ? String(s.user_id) : null };
}

/** Long-lived tokens can be refreshed once they're 24h old; refresh when within 10 days of expiry. */
export function shouldRefresh(issuedAt: Date, expiresAt: Date, now = new Date()): boolean {
  const age = now.getTime() - issuedAt.getTime();
  const left = expiresAt.getTime() - now.getTime();
  return left > 0 && age > 24 * 3600_000 && left < 10 * 24 * 3600_000;
}

export async function refreshToken(f: Fetch, token: string): Promise<{ accessToken: string; expiresIn: number }> {
  const j = await readJson(await f(url('https://graph.instagram.com/refresh_access_token', { grant_type: 'ig_refresh_token', access_token: token })));
  return { accessToken: String(j.access_token), expiresIn: Number(j.expires_in ?? 5184000) };
}

export async function getProfile(f: Fetch, token: string): Promise<{ id: string; username: string; accountType: string | null }> {
  const j = await readJson(await f(url(`${GRAPH}/me`, { fields: 'user_id,username,account_type', access_token: token })));
  return { id: String(j.user_id ?? j.id), username: String(j.username), accountType: (j.account_type as string) ?? null };
}

export interface IgReel {
  id: string;
  caption: string;
  permalink: string;
  shortcode: string | null;
  thumbnail: string | null;
  timestamp: string;
  likes: number | null;
  comments: number | null;
}

export function shortcodeOf(permalink: string | undefined | null): string | null {
  const m = permalink?.match(/instagram\.com\/(?:[\w.]+\/)?(?:reel|reels|p|tv)\/([\w-]+)/i);
  return m ? m[1] : null;
}

const MEDIA_FIELDS = 'id,caption,media_type,thumbnail_url,permalink,timestamp,like_count,comments_count';

export async function listReels(f: Fetch, token: string, after?: string, limit = 24): Promise<{ items: IgReel[]; after: string | null }> {
  const j = await readJson(await f(url(`${GRAPH}/me/media`, { fields: MEDIA_FIELDS, limit, after, access_token: token })));
  const data = (j.data ?? []) as Record<string, unknown>[];
  const items = data
    .filter((m) => m.media_type === 'VIDEO')
    .map((m) => ({
      id: String(m.id),
      caption: String(m.caption ?? ''),
      permalink: String(m.permalink ?? ''),
      shortcode: shortcodeOf(m.permalink as string),
      thumbnail: (m.thumbnail_url as string) ?? null,
      timestamp: String(m.timestamp ?? ''),
      likes: typeof m.like_count === 'number' ? m.like_count : null,
      comments: typeof m.comments_count === 'number' ? m.comments_count : null,
    }));
  const paging = j.paging as { next?: string; cursors?: { after?: string } } | undefined;
  return { items, after: paging?.next && paging.cursors?.after ? paging.cursors.after : null };
}

export async function mediaUrl(f: Fetch, token: string, mediaId: string): Promise<string | null> {
  const j = await readJson(await f(url(`${GRAPH}/${mediaId}`, { fields: 'media_type,media_url', access_token: token })));
  return (j.media_url as string) ?? null;
}

export const REEL_METRICS = ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'total_interactions', 'ig_reels_avg_watch_time', 'ig_reels_video_view_total_time', 'reels_skip_rate'];

function parseInsights(j: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of (j.data ?? []) as { name: string; values?: { value: unknown }[]; total_value?: { value: unknown } }[]) {
    const v = row.total_value?.value ?? row.values?.[0]?.value;
    if (typeof v === 'number') out[row.name] = v;
  }
  return out;
}

/** Lifetime insights for a Reel. Some metrics are "in development"; if the batch fails, ask one by one. */
export async function reelInsights(f: Fetch, token: string, mediaId: string): Promise<Record<string, number>> {
  const ask = (metrics: string[]) => f(url(`${GRAPH}/${mediaId}/insights`, { metric: metrics.join(','), period: 'lifetime', access_token: token })).then(readJson).then(parseInsights);
  try {
    return await ask(REEL_METRICS);
  } catch (e) {
    if (e instanceof IgError && e.status === 401) throw e;
    const parts = await Promise.allSettled(REEL_METRICS.map((m) => ask([m])));
    return Object.assign({}, ...parts.map((p) => (p.status === 'fulfilled' ? p.value : {})));
  }
}
