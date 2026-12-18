import { describe, expect, it } from 'vitest';
import type { Job, SourceSearchParams } from '@/lib/types';
import { prefilterJobs, type PrefilterParams } from './prefilter';
import { makeJob } from '@/lib/engine/test-fixtures';

const NOW = new Date('2026-12-18T12:00:00Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

const base: SourceSearchParams = {
  titles: [],
  relatedTitles: false,
  exactTitle: false,
  keywords: [],
  locations: [],
  workplace: [],
  maxAgeDays: null,
  page: 1,
  limit: 300,
  customBoards: [],
};

const ids = (jobs: Job[]) => jobs.map((j) => j.externalId);

describe('prefilterJobs', () => {
  const jobs = [
    makeJob({ externalId: 'pm', title: 'Senior Product Manager', postedAt: daysAgo(1) }),
    makeJob({ externalId: 'po', title: 'Product Owner', postedAt: daysAgo(2) }),
    makeJob({ externalId: 'prod', title: 'Production Manager', postedAt: daysAgo(1) }),
    makeJob({ externalId: 'old', title: 'Product Manager', postedAt: daysAgo(30) }),
    makeJob({ externalId: 'unknown', title: 'Product Manager', postedAt: null }),
    makeJob({ externalId: 'ds', title: 'Data Scientist', postedAt: daysAgo(1), descriptionText: 'We love SaaS and AI.' }),
  ];

  it('keeps everything without titles/keywords/date window', () => {
    expect(prefilterJobs(jobs, base, { now: NOW })).toHaveLength(jobs.length);
  });

  it('filters by title (OR), leniently ignoring exactTitle', () => {
    const out = prefilterJobs(jobs, { ...base, titles: ['Product Manager'], exactTitle: true }, { now: NOW });
    expect(ids(out)).toEqual(['pm', 'old', 'unknown']);
  });

  it('includes related titles when requested', () => {
    const out = prefilterJobs(jobs, { ...base, titles: ['Product Manager'], relatedTitles: true }, { now: NOW });
    expect(ids(out)).toEqual(['pm', 'po', 'old', 'unknown']);
  });

  it('drops known-old jobs but keeps unknown dates', () => {
    const out = prefilterJobs(jobs, { ...base, titles: ['Product Manager'], maxAgeDays: 7 }, { now: NOW });
    expect(ids(out)).toEqual(['pm', 'unknown']);
  });

  it('applies a small grace at the window edge', () => {
    const edge = [makeJob({ externalId: 'edge', title: 'Product Manager', postedAt: new Date(NOW.getTime() - 7 * 86_400_000 - 3_600_000).toISOString() })];
    expect(prefilterJobs(edge, { ...base, maxAgeDays: 7 }, { now: NOW })).toHaveLength(1);
  });

  it('uses keywords over title/description when no titles are given', () => {
    const out = prefilterJobs(jobs, { ...base, keywords: ['saas'] }, { now: NOW });
    expect(ids(out)).toEqual(['ds']);
    const none = prefilterJobs(jobs, { ...base, titles: ['Data Scientist'], keywords: ['nothing-matches'] }, { now: NOW });
    expect(ids(none)).toEqual(['ds']);
  });

  it('honours the optional minAgeDays extension (older than 14 days)', () => {
    const params: PrefilterParams = { ...base, titles: ['Product Manager'], minAgeDays: 14 };
    expect(ids(prefilterJobs(jobs, params, { now: NOW }))).toEqual(['old', 'unknown']);
  });
});
