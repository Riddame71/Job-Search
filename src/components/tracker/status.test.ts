import { describe, expect, it } from 'vitest';
import type { ApplicationStatus, TrackerRecord } from '@/lib/types';
import { countByTab, isAppliedRecord, recordInTab } from './status';

const rec = (status: ApplicationStatus, appliedAt: string | null = null) => ({ status, appliedAt }) as TrackerRecord;

describe('isAppliedRecord (same rule as the applied-jobs CSV export)', () => {
  it('counts applied stages and anything carrying an applied date', () => {
    expect(isAppliedRecord(rec('applied'))).toBe(true);
    expect(isAppliedRecord(rec('interviewing'))).toBe(true);
    expect(isAppliedRecord(rec('offer', '2026-12-01T00:00:00Z'))).toBe(true);
    expect(isAppliedRecord(rec('rejected', '2026-12-01T00:00:00Z'))).toBe(true);
    expect(isAppliedRecord(rec('not_interested', '2026-12-01T00:00:00Z'))).toBe(true);
  });
  it('does not count jobs that were never applied to', () => {
    expect(isAppliedRecord(rec('saved'))).toBe(false);
    expect(isAppliedRecord(rec('interested'))).toBe(false);
    expect(isAppliedRecord(rec('not_interested'))).toBe(false);
  });
});

describe('tabs', () => {
  it('filters and counts by tab', () => {
    const records = [rec('applied'), rec('interviewing', '2026-12-01T00:00:00Z'), rec('saved'), rec('not_interested')];
    expect(recordInTab(records[1], 'applied')).toBe(true);
    expect(recordInTab(records[3], 'applied')).toBe(false);
    expect(recordInTab(records[1], 'interviewing')).toBe(true);
    expect(recordInTab(records[2], 'applied')).toBe(false);
    const c = countByTab(records);
    expect(c).toMatchObject({ applied: 2, all: 4, interviewing: 1, saved: 1, not_interested: 1, interested: 0, offer: 0, rejected: 0 });
  });
});
