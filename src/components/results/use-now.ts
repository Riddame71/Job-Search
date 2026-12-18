'use client';
/**
 * A shared, minute-resolution clock for relative dates ("3h ago") and "New"
 * badges. Keeps render pure (no Date.now() in components) and gives every
 * card the same `now`.
 */
import { useSyncExternalStore } from 'react';

const TICK_MS = 60_000;
let current = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function emit() {
  current = Date.now();
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!timer) {
    current = Date.now();
    timer = setInterval(emit, TICK_MS);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

const getSnapshot = () => current;

/** Current time (ms), refreshed every minute while mounted. */
export function useNow(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
