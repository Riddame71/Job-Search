'use client';
/**
 * Small client hooks shared by the shell and the U2 views.
 *
 * All of them are SSR/prerender safe: they never read the clock, `window` or
 * `document` during the server render (Next 16 + cacheComponents rejects
 * `Date.now()` during prerender), and they hydrate with the server snapshot.
 */
import { useSyncExternalStore } from 'react';

/* ---------------- Current time (ticks every 30 s) ---------------- */

const clockListeners = new Set<() => void>();
let clockNow: number | null = null;
let clockTimer: ReturnType<typeof setInterval> | null = null;

function tickClock() {
  clockNow = Date.now();
  clockListeners.forEach((l) => l());
}

function onVisibility() {
  if (document.visibilityState === 'visible') tickClock();
}

function subscribeClock(listener: () => void) {
  clockListeners.add(listener);
  if (!clockTimer) {
    clockTimer = setInterval(tickClock, 30_000);
    document.addEventListener('visibilitychange', onVisibility);
  }
  return () => {
    clockListeners.delete(listener);
    if (!clockListeners.size && clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
      document.removeEventListener('visibilitychange', onVisibility);
    }
  };
}

function getClock(): number | null {
  if (clockNow === null) clockNow = Date.now();
  return clockNow;
}

const getServerClock = (): number | null => null;

/** Current epoch ms, refreshed every 30 s. `null` during SSR/hydration — render exact dates only then. */
export function useNow(): number | null {
  return useSyncExternalStore(subscribeClock, getClock, getServerClock);
}

/* ---------------- Client detection ---------------- */

const noopSubscribe = () => () => {};

/** false during SSR + hydration, true afterwards. */
export function useIsClient(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

/* ---------------- Applied theme (reflects <html class="dark">) ---------------- */

function subscribeHtmlClass(listener: () => void) {
  const mo = new MutationObserver(listener);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => mo.disconnect();
}

/** Whether dark mode is currently applied to the document (whatever applied it). */
export function useHtmlDark(): boolean {
  return useSyncExternalStore(
    subscribeHtmlClass,
    () => document.documentElement.classList.contains('dark'),
    () => false,
  );
}
