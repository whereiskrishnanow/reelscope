import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { analyse } from './engine/insights';
import type { AnalysisResult, Report } from './types';

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
  );
}

export const useIsDesktop = () => useMedia('(min-width: 1024px)');
export const useIsWide = () => useMedia('(min-width: 1200px)');
export const useIsMobile = () => useMedia('(max-width: 767px)');

const cache = new WeakMap<Report, AnalysisResult | null>();
export function analyseCached(r: Report): AnalysisResult | null {
  if (r.status !== 'done') return null;
  if (!cache.has(r)) cache.set(r, analyse(r));
  return cache.get(r)!;
}

export function useResult(r: Report | undefined): AnalysisResult | null {
  return useMemo(() => (r ? analyseCached(r) : null), [r]);
}

/** Detects an open on-screen keyboard so fixed bottom UI can get out of the way. */
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const on = () => setOpen(window.innerHeight - vv.height > 150);
    vv.addEventListener('resize', on);
    return () => vv.removeEventListener('resize', on);
  }, []);
  return open;
}

export function useElementWidth<T extends HTMLElement>(): [React.RefCallback<T>, number] {
  const [el, setEl] = useState<T | null>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, w];
}
