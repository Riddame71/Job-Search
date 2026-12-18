/**
 * IndexedDB persistence for the tracker and first-seen ("seen") stamps.
 * OWNER: search-engine agent (L2).  Client-only at runtime; safe to import on the server.
 *
 * Database `gjs` v1:
 *   tracker  keyPath 'id'  → TrackerRecord
 *   seen     out-of-line key jobId → first-seen ISO string (pruned > 120 days, capped)
 *
 * When IndexedDB is unavailable (SSR, private mode, blocked) every call
 * degrades to a no-op/empty result so the app keeps working in memory.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { TrackerRecord } from '@/lib/types';

export const DB_NAME = 'gjs';
export const DB_VERSION = 1;
export const SEEN_RETENTION_DAYS = 120;
export const SEEN_MAX_ENTRIES = 60_000;

interface GjsSchema extends DBSchema {
  tracker: { key: string; value: TrackerRecord };
  seen: { key: string; value: string };
}

/** Storage operations used by the app store (also implemented in memory for tests). */
export interface BrowserDb {
  /** false when data only lives in memory for this session. */
  readonly persistent: boolean;
  loadTracker(): Promise<TrackerRecord[]>;
  putTracker(records: TrackerRecord[]): Promise<void>;
  deleteTracker(ids: string[]): Promise<void>;
  clearTracker(): Promise<void>;
  /** All first-seen stamps, after pruning entries older than SEEN_RETENTION_DAYS. */
  loadSeen(now: Date): Promise<Record<string, string>>;
  putSeen(entries: Record<string, string>): Promise<void>;
}

function warn(op: string, err: unknown) {
  console.warn(`[storage] IndexedDB ${op} failed:`, err);
}

/** Pure pruning rule shared by both implementations: drop expired, keep the newest SEEN_MAX_ENTRIES. */
export function pruneSeen(entries: Record<string, string>, now: Date, retentionDays = SEEN_RETENTION_DAYS, maxEntries = SEEN_MAX_ENTRIES): { kept: Record<string, string>; removed: string[] } {
  const cutoff = now.getTime() - retentionDays * 86_400_000;
  const alive: [string, number, string][] = [];
  const removed: string[] = [];
  for (const [id, iso] of Object.entries(entries)) {
    const t = Date.parse(iso);
    if (Number.isNaN(t) || t < cutoff) removed.push(id);
    else alive.push([id, t, iso]);
  }
  if (alive.length > maxEntries) {
    alive.sort((a, b) => b[1] - a[1]);
    for (const [id] of alive.splice(maxEntries)) removed.push(id);
  }
  const kept: Record<string, string> = {};
  for (const [id, , iso] of alive) kept[id] = iso;
  return { kept, removed };
}

let dbPromise: Promise<IDBPDatabase<GjsSchema> | null> | null = null;

function getDb(): Promise<IDBPDatabase<GjsSchema> | null> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') return (dbPromise = Promise.resolve(null));
  dbPromise = openDB<GjsSchema>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('tracker')) db.createObjectStore('tracker', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('seen')) db.createObjectStore('seen');
    },
    blocking() {
      // A newer version was opened in another tab: release it and reopen lazily.
      void dbPromise?.then((db) => db?.close());
      dbPromise = null;
    },
    terminated() {
      dbPromise = null;
    },
  }).catch((err) => {
    warn('open', err);
    return null;
  });
  return dbPromise;
}

/** IndexedDB-backed implementation (falls back to no-ops when unavailable). */
export function createIndexedDb(): BrowserDb {
  return {
    persistent: typeof indexedDB !== 'undefined',
    async loadTracker() {
      try {
        const db = await getDb();
        return db ? await db.getAll('tracker') : [];
      } catch (err) {
        warn('loadTracker', err);
        return [];
      }
    },
    async putTracker(records) {
      if (!records.length) return;
      try {
        const db = await getDb();
        if (!db) return;
        const tx = db.transaction('tracker', 'readwrite');
        await Promise.all([...records.map((r) => tx.store.put(r)), tx.done]);
      } catch (err) {
        warn('putTracker', err);
      }
    },
    async deleteTracker(ids) {
      if (!ids.length) return;
      try {
        const db = await getDb();
        if (!db) return;
        const tx = db.transaction('tracker', 'readwrite');
        await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
      } catch (err) {
        warn('deleteTracker', err);
      }
    },
    async clearTracker() {
      try {
        const db = await getDb();
        if (db) await db.clear('tracker');
      } catch (err) {
        warn('clearTracker', err);
      }
    },
    async loadSeen(now) {
      try {
        const db = await getDb();
        if (!db) return {};
        const tx = db.transaction('seen', 'readonly');
        const [keys, values] = await Promise.all([tx.store.getAllKeys(), tx.store.getAll(), tx.done]);
        const all: Record<string, string> = {};
        keys.forEach((k, i) => {
          if (typeof values[i] === 'string') all[k] = values[i];
        });
        const { kept, removed } = pruneSeen(all, now);
        if (removed.length) {
          const wtx = db.transaction('seen', 'readwrite');
          await Promise.all([...removed.map((k) => wtx.store.delete(k)), wtx.done]);
        }
        return kept;
      } catch (err) {
        warn('loadSeen', err);
        return {};
      }
    },
    async putSeen(entries) {
      const list = Object.entries(entries);
      if (!list.length) return;
      try {
        const db = await getDb();
        if (!db) return;
        const tx = db.transaction('seen', 'readwrite');
        await Promise.all([...list.map(([k, v]) => tx.store.put(v, k)), tx.done]);
      } catch (err) {
        warn('putSeen', err);
      }
    },
  };
}

/** In-memory implementation (tests; or explicit non-persistent mode). */
export function createMemoryDb(initial: { tracker?: TrackerRecord[]; seen?: Record<string, string> } = {}): BrowserDb & {
  tracker: Map<string, TrackerRecord>;
  seen: Map<string, string>;
} {
  const tracker = new Map((initial.tracker ?? []).map((r) => [r.id, structuredClone(r)]));
  const seen = new Map(Object.entries(initial.seen ?? {}));
  return {
    persistent: false,
    tracker,
    seen,
    async loadTracker() {
      return [...tracker.values()].map((r) => structuredClone(r));
    },
    async putTracker(records) {
      for (const r of records) tracker.set(r.id, structuredClone(r));
    },
    async deleteTracker(ids) {
      for (const id of ids) tracker.delete(id);
    },
    async clearTracker() {
      tracker.clear();
    },
    async loadSeen(now) {
      const { kept, removed } = pruneSeen(Object.fromEntries(seen), now);
      for (const k of removed) seen.delete(k);
      return kept;
    },
    async putSeen(entries) {
      for (const [k, v] of Object.entries(entries)) seen.set(k, v);
    },
  };
}
