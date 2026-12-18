import { describe, expect, it } from 'vitest';
import { createIndexedDb, createMemoryDb, pruneSeen } from './idb';

const NOW = new Date('2026-12-18T12:00:00.000Z');

describe('pruneSeen', () => {
  it('drops entries older than the retention window and invalid dates', () => {
    const { kept, removed } = pruneSeen({ fresh: '2026-12-17T00:00:00.000Z', old: '2026-01-01T00:00:00.000Z', bad: 'nope' }, NOW, 120);
    expect(kept).toEqual({ fresh: '2026-12-17T00:00:00.000Z' });
    expect(removed.sort()).toEqual(['bad', 'old']);
  });

  it('keeps only the newest entries above the cap', () => {
    const entries = { a: '2026-12-01T00:00:00.000Z', b: '2026-12-10T00:00:00.000Z', c: '2026-12-15T00:00:00.000Z' };
    const { kept, removed } = pruneSeen(entries, NOW, 120, 2);
    expect(Object.keys(kept).sort()).toEqual(['b', 'c']);
    expect(removed).toEqual(['a']);
  });
});

describe('BrowserDb implementations', () => {
  it('the IndexedDB implementation degrades to no-ops where IndexedDB is unavailable (SSR/node)', async () => {
    const db = createIndexedDb();
    expect(db.persistent).toBe(false);
    await expect(db.loadTracker()).resolves.toEqual([]);
    await expect(db.loadSeen(NOW)).resolves.toEqual({});
    await expect(db.putSeen({ a: NOW.toISOString() })).resolves.toBeUndefined();
  });

  it('the memory implementation stores detached copies', async () => {
    const db = createMemoryDb();
    await db.putSeen({ x: NOW.toISOString() });
    expect(await db.loadSeen(NOW)).toEqual({ x: NOW.toISOString() });
    await db.clearTracker();
    expect(await db.loadTracker()).toEqual([]);
  });
});
