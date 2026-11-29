import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { store } from './store';
import type { Report } from './types';

/**
 * Cloud sync with Supabase. Each browser signs in anonymously (no login screen),
 * and reports sync to the `reports` table, protected by row-level security.
 * Without VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY the app runs local-only.
 */

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase: SupabaseClient | null = URL_ && KEY ? createClient(URL_, KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } }) : null;

export type CloudState =
  | { status: 'off' }
  | { status: 'connecting' }
  | { status: 'synced'; userId: string; at: number }
  | { status: 'error'; message: string };

let cloudState: CloudState = { status: supabase ? 'connecting' : 'off' };
const listeners = new Set<() => void>();
const setCloud = (s: CloudState) => {
  cloudState = s;
  listeners.forEach((l) => l());
};
export const useCloud = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => cloudState,
  );

const syncable = (r: Report) => r.source.kind !== 'sample' && r.status !== 'processing';

function toRow(userId: string, r: Report) {
  return {
    user_id: userId,
    id: r.id,
    title: r.title,
    created_at: new Date(r.createdAt).toISOString(),
    updated_at: new Date(r.updatedAt ?? r.createdAt).toISOString(),
    data: r,
  };
}

let started: Promise<void> | null = null;

/** Resolves once the anonymous session exists (or immediately when Supabase isn't configured). */
export function initCloud(): Promise<void> {
  if (!supabase) return Promise.resolve();
  started ??= connect();
  return started;
}

/** A valid user JWT for calling Edge Functions. */
export async function accessToken(): Promise<string | null> {
  if (!supabase) return null;
  await initCloud();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export const functionsUrl = URL_ ? `${URL_.replace(/\/$/, '')}/functions/v1` : null;
export const anonKey = KEY ?? null;

async function connect() {
  if (!supabase) return;
  setCloud({ status: 'connecting' });
  try {
    let { data: sess } = await supabase.auth.getSession();
    if (!sess.session) {
      const { data, error } = await supabase.auth.signInAnonymously();
      if (error) throw new Error(error.message.includes('Anonymous') ? 'Anonymous sign-ins are turned off in this Supabase project (Authentication → Sign In / Providers).' : error.message);
      sess = { session: data.session };
    }
    const userId = sess.session!.user.id;

    // Pull
    const { data: rows, error } = await supabase.from('reports').select('data').order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    store.mergeRemote((rows ?? []).map((x) => x.data as Report));

    // Push anything local that the cloud hasn't seen, then keep in sync.
    const pushed = new Map<string, Report>();
    const remoteIds = new Set((rows ?? []).map((x) => (x.data as Report).id));
    for (const r of store.get().reports) if (remoteIds.has(r.id)) pushed.set(r.id, r);

    let timer: number | undefined;
    const flush = async () => {
      const reports = store.get().reports.filter(syncable);
      const changed = reports.filter((r) => pushed.get(r.id) !== r);
      const current = new Set(reports.map((r) => r.id));
      const removed = [...pushed.keys()].filter((id) => !current.has(id) && !store.get().reports.some((r) => r.id === id));
      try {
        if (changed.length) {
          const { error: e } = await supabase.from('reports').upsert(changed.map((r) => toRow(userId, r)), { onConflict: 'user_id,id' });
          if (e) throw e;
          changed.forEach((r) => pushed.set(r.id, r));
        }
        if (removed.length) {
          const { error: e } = await supabase.from('reports').delete().in('id', removed);
          if (e) throw e;
          removed.forEach((id) => pushed.delete(id));
        }
        setCloud({ status: 'synced', userId, at: Date.now() });
      } catch (e) {
        setCloud({ status: 'error', message: e instanceof Error ? e.message : 'Sync failed' });
      }
    };
    store.subscribe(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(flush, 800);
    });
    await flush();
  } catch (e) {
    started = null;
    setCloud({ status: 'error', message: e instanceof Error ? e.message : 'Could not reach Supabase' });
  }
}
