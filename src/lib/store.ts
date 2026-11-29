import { useSyncExternalStore } from 'react';
import type { AnalysisOptions, Report } from './types';
import { defaultOptions, mergeOptions } from './options';

export interface Prefs {
  theme: 'light' | 'dark' | 'system';
  motion: 'system' | 'reduce';
  name: string;
  defaults: AnalysisOptions;
}

interface State {
  reports: Report[];
  prefs: Prefs;
  seeded: boolean;
}

const KEY = 'reelscope:v1';

function defaultPrefs(): Prefs {
  return { theme: 'light', motion: 'system', name: '', defaults: defaultOptions() };
}

function load(): State {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && Array.isArray(raw.reports)) {
      const prefs = { ...defaultPrefs(), ...raw.prefs };
      prefs.defaults = mergeOptions(defaultOptions(), raw.prefs?.defaults);
      const reports: Report[] = raw.reports
        // Older builds analysed a bundled clip for platform links; those reports were never about the user's Reel.
        .filter((r: Report & { source: { demoClip?: string } }) => !(r.source.kind === 'url' && r.source.demoClip))
        .map((r: Report) => ({
        ...r,
        options: mergeOptions(defaultOptions(), r.options),
        // A reload interrupts any in-flight job.
        ...(r.status === 'processing' ? { status: 'error', error: 'Analysis was interrupted. Retry to finish it.' } : {}),
      }));
      return { reports, prefs, seeded: !!raw.seeded };
    }
  } catch {
    /* fall through to defaults */
  }
  return { reports: [], prefs: defaultPrefs(), seeded: false };
}

let state: State = load();
const listeners = new Set<() => void>();
let saveTimer: number | undefined;

function persist() {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      console.warn('Could not save to localStorage', e);
    }
  }, 150);
}

function set(next: State) {
  state = next;
  persist();
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export const store = {
  get: () => state,
  subscribe,
  addReport(r: Report) {
    set({ ...state, reports: [{ ...r, updatedAt: Date.now() }, ...state.reports] });
  },
  updateReport(id: string, patch: Partial<Report> | ((r: Report) => Partial<Report>)) {
    set({
      ...state,
      reports: state.reports.map((r) => (r.id === id ? { ...r, ...(typeof patch === 'function' ? patch(r) : patch), updatedAt: Date.now() } : r)),
    });
  },
  deleteReport(id: string) {
    set({ ...state, reports: state.reports.filter((r) => r.id !== id) });
  },
  setPrefs(patch: Partial<Prefs>) {
    set({ ...state, prefs: { ...state.prefs, ...patch } });
  },
  markSeeded(reports: Report[]) {
    set({ ...state, seeded: true, reports: [...state.reports, ...reports] });
  },
  /** Merge reports pulled from the cloud; the newer copy of each report wins. */
  mergeRemote(remote: Report[]) {
    const byId = new Map(state.reports.map((r) => [r.id, r]));
    let changed = false;
    for (const r of remote) {
      const local = byId.get(r.id);
      if (!local || (r.updatedAt ?? 0) > (local.updatedAt ?? 0)) {
        byId.set(r.id, { ...r, options: mergeOptions(defaultOptions(), r.options) });
        changed = true;
      }
    }
    if (changed) set({ ...state, reports: [...byId.values()].sort((a, b) => b.createdAt - a.createdAt) });
  },
  clearAll() {
    set({ ...state, reports: [], seeded: true });
  },
  resetSeed() {
    set({ ...state, seeded: false, reports: state.reports.filter((r) => r.source.kind !== 'sample') });
  },
};

export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}

export const useReports = () => useStore((s) => s.reports);
export const usePrefs = () => useStore((s) => s.prefs);
export const useReport = (id: string | undefined) => useStore((s) => s.reports.find((r) => r.id === id));

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
