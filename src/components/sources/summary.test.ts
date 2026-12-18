import { describe, expect, it } from 'vitest';
import type { SourceRunStatus } from '@/lib/types';
import { durationLabel, lastSuccessfulSync, summarizeRun, ttlLabel } from './summary';

const st = (sourceId: string, state: SourceRunStatus['state']): SourceRunStatus => ({
  sourceId,
  state,
  count: 0,
  total: null,
  error: null,
  warnings: [],
  durationMs: null,
  cached: false,
  fetchedAt: null,
  hasMore: false,
  nextPage: null,
});

describe('summarizeRun', () => {
  it('is "none" before any search', () => {
    expect(summarizeRun({}).health).toBe('none');
  });
  it('is ok when every attempted source succeeded (unsupported/unconfigured do not count as failures)', () => {
    const r = summarizeRun({ a: st('a', 'ok'), b: st('b', 'unsupported'), c: st('c', 'unconfigured'), d: st('d', 'disabled') });
    expect(r).toMatchObject({ health: 'ok', attempted: 1, ok: 1, failed: 0, unsupported: 1, unconfigured: 1 });
  });
  it('is partial when some failed and failed when all attempted failed', () => {
    expect(summarizeRun({ a: st('a', 'ok'), b: st('b', 'error') }).health).toBe('partial');
    expect(summarizeRun({ a: st('a', 'error'), b: st('b', 'error') }).health).toBe('failed');
  });
  it('is running while sources are loading without failures', () => {
    expect(summarizeRun({ a: st('a', 'ok'), b: st('b', 'loading') }).health).toBe('running');
    expect(summarizeRun({ a: st('a', 'error'), b: st('b', 'loading') }).health).toBe('partial');
  });
});

describe('lastSuccessfulSync', () => {
  it('returns the most recent success', () => {
    expect(
      lastSuccessfulSync({
        a: { lastSuccessAt: '2026-12-17T10:00:00Z', lastErrorAt: null, lastError: null, lastCount: 1 },
        b: { lastSuccessAt: '2026-12-18T09:00:00Z', lastErrorAt: null, lastError: null, lastCount: 2 },
        c: { lastSuccessAt: null, lastErrorAt: '2026-12-18T10:00:00Z', lastError: 'x', lastCount: null },
      }),
    ).toBe('2026-12-18T09:00:00Z');
    expect(lastSuccessfulSync({})).toBeNull();
  });
});

describe('labels', () => {
  it('formats cache TTLs and durations', () => {
    expect(ttlLabel(0)).toBe('Not cached');
    expect(ttlLabel(30)).toBe('30 s');
    expect(ttlLabel(900)).toBe('15 min');
    expect(ttlLabel(3600)).toBe('1 h');
    expect(ttlLabel(5400)).toBe('1.5 h');
    expect(ttlLabel(86400)).toBe('1 day');
    expect(durationLabel(350)).toBe('350 ms');
    expect(durationLabel(1234)).toBe('1.2 s');
    expect(durationLabel(null)).toBeNull();
  });
});
