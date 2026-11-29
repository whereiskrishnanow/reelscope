// Instagram API with Facebook Login (graph.facebook.com, v27.0).
// - Own account: media list, Reel insights, video file.
// - Any Business/Creator account: Business Discovery (public media + counts).
// Docs: developers.facebook.com/docs/instagram-platform

export const VERSION = 'v27.0';
export const GRAPH = `https://graph.facebook.com/${VERSION}`;
export const DIALOG = `https://www.facebook.com/${VERSION}/dialog/oauth`;
export const SCOPES = ['instagram_basic', 'instagram_manage_insights', 'pages_show_list', 'pages_read_engagement'];

type Fetch = typeof fetch;

export class IgError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: number,
    public subcode?: number,
  ) {
    super(message);
  }
}

const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80002]);

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { error: { message: text.slice(0, 200) } };
  }
  if (!res.ok || body.error) {
    const err = (body.error ?? {}) as { message?: string; code?: number; error_subcode?: number; error_user_msg?: string };
    const code = err.code;
    const status = code === 190 ? 401 : code != null && RATE_LIMIT_CODES.has(code) ? 429 : res.status >= 400 ? res.status : 502;
    throw new IgError(status, err.error_user_msg ?? err.message ?? `Instagram returned ${res.status}`, code, err.error_subcode);
  }
  return body;
}

export function url(base: string, params: Record<string, string | number | undefined>): string {
  const u = new URL(base);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, String(v));
  return u.toString();
}

/** Facebook Login: code → short-lived user token → long-lived (~60 day) user token. */
export async function exchangeCode(
  f: Fetch,
  o: { appId: string; appSecret: string; redirectUri: string; code: string },
): Promise<{ accessToken: string; expiresIn: number }> {
  const short = await readJson(await f(url(`${GRAPH}/oauth/access_token`, { client_id: o.appId, client_secret: o.appSecret, redirect_uri: o.redirectUri, code: o.code.replace(/#_=_$/, '') })));
  if (!short.access_token) throw new IgError(502, 'Facebook did not return an access token.');
  const long = await readJson(await f(url(`${GRAPH}/oauth/access_token`, { grant_type: 'fb_exchange_token', client_id: o.appId, client_secret: o.appSecret, fb_exchange_token: String(short.access_token) })));
  return { accessToken: String(long.access_token), expiresIn: Number(long.expires_in ?? 5184000) };
}

/** The Instagram professional account linked to one of the user's Facebook Pages. */
export async function linkedInstagram(f: Fetch, token: string): Promise<{ id: string; username: string }> {
  const j = await readJson(await f(url(`${GRAPH}/me/accounts`, { fields: 'name,instagram_business_account{id,username}', limit: 50, access_token: token })));
  const pages = (j.data ?? []) as { name: string; instagram_business_account?: { id: string; username: string } }[];
  const hit = pages.find((p) => p.instagram_business_account?.id);
  if (!hit) {
    throw new IgError(
      409,
      pages.length
        ? 'None of your Facebook Pages has an Instagram professional account linked. Link one in Instagram (Settings → Accounts Center) or in your Page settings, then connect again.'
        : 'No Facebook Pages were shared. Reconnect and select the Page linked to your Instagram account.',
    );
  }
  return { id: hit.instagram_business_account!.id, username: hit.instagram_business_account!.username };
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
  views?: number | null;
  mediaUrl?: string | null;
}

export function shortcodeOf(permalink: string | undefined | null): string | null {
  const m = permalink?.match(/instagram\.com\/(?:[\w.]+\/)?(?:reel|reels|p|tv)\/([\w-]+)/i);
  return m ? m[1] : null;
}

const isVideo = (m: Record<string, unknown>) => m.media_type === 'VIDEO' || m.media_product_type === 'REELS';

function toReel(m: Record<string, unknown>, withUrl: boolean): IgReel {
  return {
    id: String(m.id),
    caption: String(m.caption ?? ''),
    permalink: String(m.permalink ?? ''),
    shortcode: (m.shortcode as string) ?? shortcodeOf(m.permalink as string),
    thumbnail: (m.thumbnail_url as string) ?? null,
    timestamp: String(m.timestamp ?? ''),
    likes: typeof m.like_count === 'number' ? m.like_count : null,
    comments: typeof m.comments_count === 'number' ? m.comments_count : null,
    views: typeof m.view_count === 'number' ? m.view_count : null,
    ...(withUrl ? { mediaUrl: (m.media_url as string) ?? null } : {}),
  };
}

const OWN_FIELDS = 'id,caption,media_type,media_product_type,thumbnail_url,permalink,shortcode,timestamp,like_count,comments_count';

export async function listOwnReels(f: Fetch, token: string, igUserId: string, after?: string, limit = 24): Promise<{ items: IgReel[]; after: string | null }> {
  const j = await readJson(await f(url(`${GRAPH}/${igUserId}/media`, { fields: OWN_FIELDS, limit, after, access_token: token })));
  const items = ((j.data ?? []) as Record<string, unknown>[]).filter(isVideo).map((m) => toReel(m, false));
  const paging = j.paging as { next?: string; cursors?: { after?: string } } | undefined;
  return { items, after: paging?.next && paging.cursors?.after ? paging.cursors.after : null };
}

export async function ownMediaUrl(f: Fetch, token: string, mediaId: string): Promise<string | null> {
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

/** Lifetime insights for one of the user's own Reels; falls back to one metric at a time. */
export async function reelInsights(f: Fetch, token: string, mediaId: string): Promise<Record<string, number>> {
  const ask = (metrics: string[]) => f(url(`${GRAPH}/${mediaId}/insights`, { metric: metrics.join(','), period: 'lifetime', access_token: token })).then(readJson).then(parseInsights);
  try {
    return await ask(REEL_METRICS);
  } catch (e) {
    if (e instanceof IgError && (e.status === 401 || e.status === 429)) throw e;
    const parts = await Promise.allSettled(REEL_METRICS.map((m) => ask([m])));
    return Object.assign({}, ...parts.map((p) => (p.status === 'fulfilled' ? p.value : {})));
  }
}

// ---------------- Business Discovery (any Business/Creator account) ----------------

export interface Account {
  username: string;
  name: string | null;
  followers: number | null;
  mediaCount: number | null;
}

export interface Benchmarks {
  sample: number;
  medianViews: number | null;
  medianLikes: number | null;
  medianComments: number | null;
}

const BD_MEDIA_FIELDS = 'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,shortcode,timestamp,like_count,comments_count,view_count';
export const USERNAME = /^[a-z0-9._]{1,30}$/i;

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/**
 * Find a Reel on any Business/Creator account by its shortcode, paging through the
 * account's media. Also returns the account's recent Reels as a benchmark.
 */
export async function discoverReel(
  f: Fetch,
  token: string,
  igUserId: string,
  username: string,
  shortcode: string,
  maxPages = 6,
): Promise<{ account: Account; reel: IgReel | null; benchmarks: Benchmarks; scanned: number }> {
  if (!USERNAME.test(username)) throw new IgError(400, 'That doesn’t look like an Instagram username.');
  let after: string | null = null;
  let account: Account | null = null;
  const recent: IgReel[] = [];
  let reel: IgReel | null = null;
  let scanned = 0;
  for (let page = 0; page < maxPages; page++) {
    const media = `media${after ? `.after(${after})` : ''}.limit(50){${BD_MEDIA_FIELDS}}`;
    const fields = `business_discovery.username(${username}){username,name,followers_count,media_count,${media}}`;
    let j: Record<string, unknown>;
    try {
      j = await readJson(await f(url(`${GRAPH}/${igUserId}`, { fields, access_token: token })));
    } catch (e) {
      // 110 / 100 with subcode 2207013: the username isn't a Business/Creator account (or doesn't exist).
      if (e instanceof IgError && (e.code === 110 || e.subcode === 2207013 || (e.code === 100 && /business|cannot be found|not exist/i.test(e.message)))) {
        throw new IgError(404, `@${username} isn’t a Business or Creator account (or doesn’t exist). Instagram only shares Reels from professional accounts.`, e.code, e.subcode);
      }
      throw e;
    }
    const bd = j.business_discovery as Record<string, unknown> | undefined;
    if (!bd) throw new IgError(404, `Instagram returned no data for @${username}.`);
    account ??= {
      username: String(bd.username ?? username),
      name: (bd.name as string) ?? null,
      followers: typeof bd.followers_count === 'number' ? bd.followers_count : null,
      mediaCount: typeof bd.media_count === 'number' ? bd.media_count : null,
    };
    const m = bd.media as { data?: Record<string, unknown>[]; paging?: { cursors?: { after?: string } } } | undefined;
    const data = m?.data ?? [];
    scanned += data.length;
    for (const item of data) {
      if (!isVideo(item)) continue;
      const r = toReel(item, true);
      if (recent.length < 30) recent.push(r);
      if (!reel && r.shortcode === shortcode) reel = r;
    }
    if (reel && recent.length >= 12) break;
    after = m?.paging?.cursors?.after ?? null;
    if (!after || data.length === 0) break;
  }
  const found = reel as IgReel | null;
  const peers = recent.filter((r) => r.id !== found?.id);
  const pick = (k: 'views' | 'likes' | 'comments') => median(peers.map((r) => r[k]).filter((v): v is number => typeof v === 'number'));
  return {
    account: account!,
    reel: found,
    benchmarks: { sample: peers.length, medianViews: pick('views'), medianLikes: pick('likes'), medianComments: pick('comments') },
    scanned,
  };
}

/** Only Instagram/Facebook CDN hosts may be proxied (prevents an open proxy / SSRF). */
export function isInstagramCdn(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && (/\.cdninstagram\.com$/i.test(u.hostname) || /\.fbcdn\.net$/i.test(u.hostname));
  } catch {
    return false;
  }
}
