import { describe, expect, it } from 'vitest';
import type { RemoteScope, SourceRunStatus } from '@/lib/types';
import { isNewJob, regionName, summarizeSources, workplaceBadge } from './card-utils';

const scope = (s: Partial<RemoteScope>): RemoteScope => ({ type: 'unknown', countries: [], regions: [], raw: null, ...s });

const status = (sourceId: string, s: Partial<SourceRunStatus>): SourceRunStatus => ({
  sourceId,
  state: 'ok',
  count: 0,
  total: null,
  error: null,
  warnings: [],
  durationMs: null,
  cached: false,
  fetchedAt: null,
  hasMore: false,
  nextPage: null,
  ...s,
});

describe('workplaceBadge', () => {
  it('labels remote scope without overstating eligibility', () => {
    expect(workplaceBadge({ remoteType: 'remote', remoteScope: scope({ type: 'worldwide' }) })?.label).toBe('Remote · Worldwide');
    expect(workplaceBadge({ remoteType: 'remote', remoteScope: scope({ type: 'countries', countries: ['us'] }) })?.label).toBe('Remote · US only');
    expect(workplaceBadge({ remoteType: 'remote', remoteScope: scope({ type: 'countries', countries: ['US', 'CA'] }) })?.label).toBe('Remote · US, CA');
    expect(
      workplaceBadge({ remoteType: 'remote', remoteScope: scope({ type: 'countries', countries: ['US', 'CA', 'MX', 'BR'] }) })?.label,
    ).toBe('Remote · 4 countries');
    expect(workplaceBadge({ remoteType: 'remote', remoteScope: scope({ type: 'regions', regions: ['emea'] }) })?.label).toBe(`Remote · ${regionName('emea')}`);
    expect(workplaceBadge({ remoteType: 'remote', remoteScope: scope({}) })?.label).toBe('Remote');
  });
  it('handles hybrid, on-site and unknown', () => {
    expect(workplaceBadge({ remoteType: 'hybrid', remoteScope: scope({}) })?.label).toBe('Hybrid');
    expect(workplaceBadge({ remoteType: 'onsite', remoteScope: scope({}) })?.label).toBe('On-site');
    expect(workplaceBadge({ remoteType: 'unknown', remoteScope: scope({}) })).toBeNull();
  });
  it('formats region ids without a dataset entry', () => {
    expect(regionName('zz_test_zone')).toBe('Zz Test Zone');
    expect(regionName('zzq')).toBe('ZZQ');
  });
});

describe('isNewJob', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  it('is new within 24 hours of first sight', () => {
    expect(isNewJob('2026-12-18T01:00:00Z', now)).toBe(true);
    expect(isNewJob('2026-12-17T11:00:00Z', now)).toBe(false);
    expect(isNewJob(null, now)).toBe(false);
    expect(isNewJob('not a date', now)).toBe(false);
  });
});

describe('summarizeSources', () => {
  it('counts only queried sources and detects total failure', () => {
    const p = summarizeSources({
      a: status('a', { state: 'ok', hasMore: true }),
      b: status('b', { state: 'loading' }),
      c: status('c', { state: 'error', error: 'HTTP 503' }),
      d: status('d', { state: 'unsupported' }),
      e: status('e', { state: 'unconfigured' }),
    });
    expect(p).toMatchObject({ total: 3, done: 2, ok: 1, failed: 1, skipped: 2, anyHasMore: true, allFailed: false, errors: ['HTTP 503'] });
    expect(summarizeSources({ a: status('a', { state: 'error' }), b: status('b', { state: 'error' }) }).allFailed).toBe(true);
    expect(summarizeSources({}).allFailed).toBe(false);
  });
});
