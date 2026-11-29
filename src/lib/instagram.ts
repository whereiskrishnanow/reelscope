import { useSyncExternalStore } from 'react';
import { accessToken, anonKey, functionsUrl, supabase } from './cloud';
import type { ActualMetrics } from './types';

/**
 * Instagram API with Facebook Login, via the `instagram` Supabase Edge Function.
 * - Your own Reels: video + full insights.
 * - Any Business/Creator account's Reel by link: video (when Instagram shares it) + public counts.
 * The app secret and access tokens never reach the browser.
 */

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
}

export interface IgAccount {
  username: string;
  name: string | null;
  followers: number | null;
  mediaCount: number | null;
}

export interface IgBenchmarks {
  sample: number;
  medianViews: number | null;
  medianLikes: number | null;
  medianComments: number | null;
}

export interface IgLookup {
  own: boolean;
  account: IgAccount;
  benchmarks: IgBenchmarks | null;
  reel: IgReel & { hasVideo: boolean; mediaUrl?: string | null };
}

export type IgState =
  | { status: 'unavailable' } // Supabase not configured in this build
  | { status: 'checking' }
  | { status: 'not-configured'; message: string } // function missing or app id/secret not set
  | { status: 'disconnected'; appId: string; configId: string | null; scopes: string[] }
  | { status: 'connecting' }
  | { status: 'connected'; username: string; appId: string }
  | { status: 'error'; message: string };

let state: IgState = supabase ? { status: 'checking' } : { status: 'unavailable' };
const listeners = new Set<() => void>();
const set = (s: IgState) => {
  state = s;
  listeners.forEach((l) => l());
};
export const useInstagram = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  );
export const igState = () => state;

export class IgClientError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call(action: string, body: Record<string, unknown> = {}, signal?: AbortSignal): Promise<Response> {
  if (!functionsUrl) throw new IgClientError(0, 'Cloud features aren’t configured in this build.');
  const token = action === 'config' ? null : await accessToken();
  let res: Response;
  try {
    res = await fetch(`${functionsUrl}/instagram`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(anonKey ? { apikey: anonKey } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ action, ...body }),
      signal,
    });
  } catch {
    throw new IgClientError(0, 'Couldn’t reach the Instagram service. Check your connection.');
  }
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    if (j.reconnect) void refreshInstagram(true);
    throw new IgClientError(res.status, j.error ?? `Instagram service error (${res.status}).`);
  }
  return res;
}
const callJson = async <T,>(action: string, body?: Record<string, unknown>) => (await (await call(action, body)).json()) as T;

const REDIRECT_URI = () => `${location.origin}${location.pathname}`;

let checked: Promise<void> | null = null;
export function refreshInstagram(force = false): Promise<void> {
  if (!supabase) return Promise.resolve();
  if (checked && !force) return checked;
  checked = (async () => {
    if (state.status !== 'connected') set({ status: 'checking' });
    try {
      const cfg = await callJson<{ appId: string | null; configId: string | null; scopes: string[]; redirectUris: string[] }>('config');
      if (!cfg.appId) return set({ status: 'not-configured', message: 'The Instagram app ID isn’t set on the server yet.' });
      if (!cfg.redirectUris.includes(REDIRECT_URI())) return set({ status: 'not-configured', message: `This address (${REDIRECT_URI()}) isn’t an allowed Instagram redirect.` });
      const st = await callJson<{ connected: boolean; username?: string }>('status');
      set(st.connected ? { status: 'connected', username: st.username!, appId: cfg.appId } : { status: 'disconnected', appId: cfg.appId, configId: cfg.configId, scopes: cfg.scopes });
    } catch (e) {
      const err = e as IgClientError;
      if (err.status === 404) set({ status: 'not-configured', message: 'The Instagram service isn’t deployed yet.' });
      else if (err.status === 503) set({ status: 'not-configured', message: err.message });
      else set({ status: 'error', message: err.message });
    }
  })();
  return checked;
}

/** Send the user to Facebook Login to approve access to their Instagram professional account. */
export function connectInstagram() {
  if (state.status !== 'disconnected') return void refreshInstagram(true);
  const nonce = crypto.getRandomValues(new Uint32Array(4)).join('-');
  sessionStorage.setItem('ig_oauth_state', nonce);
  const u = new URL('https://www.facebook.com/v27.0/dialog/oauth');
  u.searchParams.set('client_id', state.appId);
  u.searchParams.set('redirect_uri', REDIRECT_URI());
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('state', nonce);
  // Facebook Login for Business apps use a configuration id; classic apps use scopes.
  if (state.configId) u.searchParams.set('config_id', state.configId);
  else u.searchParams.set('scope', state.scopes.join(','));
  location.assign(u.toString());
}

/** Handle the OAuth redirect (…/?code=XYZ&state=…#_=_). */
export async function handleInstagramCallback(): Promise<void> {
  const q = new URLSearchParams(location.search);
  const code = q.get('code');
  const err = q.get('error');
  if (!code && !err) return;
  const expected = sessionStorage.getItem('ig_oauth_state');
  sessionStorage.removeItem('ig_oauth_state');
  // Drop ?code=… from the address bar; main.tsx already routed to #/instagram.
  history.replaceState(null, '', `${location.pathname}#/instagram`);
  if (err) {
    set({ status: 'error', message: q.get('error_reason') === 'user_denied' ? 'You cancelled the Instagram connection.' : `Facebook said: ${q.get('error_description') ?? err}` });
    return;
  }
  if (!expected || q.get('state') !== expected) {
    set({ status: 'error', message: 'The Instagram sign-in couldn’t be verified. Please try connecting again.' });
    return;
  }
  set({ status: 'connecting' });
  try {
    const r = await callJson<{ username: string }>('exchange', { code: code!.replace(/#_=?_?$/, ''), redirectUri: REDIRECT_URI() });
    const cfg = await callJson<{ appId: string }>('config');
    set({ status: 'connected', username: r.username, appId: cfg.appId });
    checked = Promise.resolve();
  } catch (e) {
    set({ status: 'error', message: (e as Error).message });
  }
}

export async function disconnectInstagram() {
  await call('disconnect');
  await refreshInstagram(true);
}

export const listReels = (after?: string | null) => callJson<{ items: IgReel[]; after: string | null }>('media', after ? { after } : {});

/** Look up any Reel by account + shortcode (own Reels resolve to the richer own-media path). */
export const lookupReel = (username: string, shortcode: string) => callJson<IgLookup>('lookup', { username, shortcode });

/** Reads `instagram.com/{user}/reel/{code}` and `instagram.com/reel/{code}` style links. */
export function parseInstagramLink(raw: string): { username: string | null; shortcode: string } | null {
  const m = raw.match(/instagram\.com\/(?:([\w.]+)\/)?(?:reel|reels|p|tv)\/([\w-]+)/i);
  if (!m) return null;
  const user = m[1] && !['reel', 'reels', 'p', 'tv', 'stories', 'explore'].includes(m[1].toLowerCase()) ? m[1] : null;
  return { username: user, shortcode: m[2] };
}

export async function reelStats(mediaId: string, durationSec?: number): Promise<ActualMetrics> {
  const { metrics: m } = await callJson<{ metrics: Record<string, number> }>('insights', { mediaId });
  // Watch-time metrics come back in milliseconds; guard in case a value is already in seconds.
  const secs = (v: number | undefined) => (v == null ? undefined : v > 600 || (durationSec != null && v > durationSec * 3) ? v / 1000 : v);
  return {
    source: 'instagram',
    fetchedAt: Date.now(),
    views: m.views,
    reach: m.reach,
    likes: m.likes,
    comments: m.comments,
    shares: m.shares,
    saves: m.saved,
    avgWatchSec: secs(m.ig_reels_avg_watch_time),
    skipRate: m.reels_skip_rate,
  };
}

/** Download a Reel's video through the Edge Function (own: by id; discovered: by CDN url), reporting progress 0–1. */
export async function downloadReel(src: { mediaId: string } | { mediaUrl: string }, onProgress: (pct: number) => void): Promise<Blob> {
  const res = await call('video', src);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body) return res.blob();
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    if (total) onProgress(Math.min(1, got / total));
  }
  return new Blob(parts as BlobPart[], { type: res.headers.get('content-type') ?? 'video/mp4' });
}

export function captionTitle(caption: string): string {
  const first = caption.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  const clean = first.replace(/#[\p{L}\p{N}_]+/gu, '').replace(/\s+/g, ' ').trim();
  return clean.length > 60 ? `${clean.slice(0, 57).trimEnd()}…` : clean;
}
