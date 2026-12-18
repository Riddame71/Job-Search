import { describe, expect, it } from 'vitest';
import { applyStatus } from '@/lib/storage/tracker';
import { enrichJob, needsDetails, pickDetailsSource, resolveJobById } from './details';
import { makeJob, makeSource } from './test-fixtures';

const withDetails = makeSource({ id: 'gh', capabilities: { keywordSearch: true, locationSearch: false, pagination: false, details: true, salary: false, postedDate: true } });
const noDetails = makeSource({ id: 'agg' });

describe('needsDetails / pickDetailsSource', () => {
  it('only for missing or truncated descriptions', () => {
    expect(needsDetails(makeJob({ descriptionText: '' }))).toBe(true);
    expect(needsDetails(makeJob({ descriptionText: 'Snippet', descriptionTruncated: true }))).toBe(true);
    expect(needsDetails(makeJob({ descriptionText: 'Full text' }))).toBe(false);
  });

  it('picks a source copy whose adapter implements details()', () => {
    const merged = makeJob({
      id: 'agg:1',
      sourceId: 'agg',
      externalId: '1',
      sources: [
        { sourceId: 'agg', sourceName: 'Agg', jobId: 'agg:1', externalId: '1', url: 'https://agg.example/1', applyUrl: null, postedAt: null },
        { sourceId: 'gh', sourceName: 'Greenhouse', jobId: 'gh:77', externalId: '77', url: 'https://gh.example/77', applyUrl: null, postedAt: null },
      ],
    });
    expect(pickDetailsSource(merged, [withDetails, noDetails])).toEqual({ sourceId: 'gh', externalId: '77' });
    expect(pickDetailsSource(makeJob({ sourceId: 'agg' }), [withDetails, noDetails])).toBeNull();
  });
});

describe('enrichJob', () => {
  it('keeps identity, replaces snippets and fills gaps without overwriting known facts', () => {
    const base = makeJob({ id: 'agg:1', allIds: ['agg:1', 'gh:77'], descriptionText: 'Snippet…', descriptionTruncated: true, salary: null, companyIndustry: 'Fintech' });
    const detailed = makeJob({
      id: 'gh:77',
      descriptionText: 'The complete description.',
      descriptionHtml: '<p>The complete description.</p>',
      salary: { min: 1, max: 2, currency: 'USD', period: 'hour', raw: '$1–2/h', origin: 'structured' },
      companyIndustry: 'Banking',
    });
    const e = enrichJob(base, detailed);
    expect(e.id).toBe('agg:1');
    expect(e.allIds).toEqual(['agg:1', 'gh:77']);
    expect(e.url).toBe(base.url);
    expect(e.descriptionText).toBe('The complete description.');
    expect(e.descriptionTruncated).toBe(false);
    expect(e.salary?.max).toBe(2);
    expect(e.companyIndustry).toBe('Fintech');
  });
});

describe('resolveJobById', () => {
  it('prefers details, then listed jobs (incl. merged ids), then tracker, then the snapshot', () => {
    const listed = makeJob({ id: 'a:1', allIds: ['a:1', 'b:2'] });
    const enriched = { ...listed, descriptionText: 'Full' };
    const trackedJob = makeJob({ id: 't:1', title: 'Tracked' });
    const tracker = { 't:1': applyStatus(undefined, trackedJob, 'saved', new Date('2026-12-01T00:00:00Z')) };
    expect(resolveJobById('a:1', [listed], { 'a:1': { status: 'loaded', job: enriched, error: null } }, {}, null)).toBe(enriched);
    expect(resolveJobById('b:2', [listed], {}, {}, null)).toBe(listed);
    expect(resolveJobById('t:1', [], {}, tracker, null)?.title).toBe('Tracked');
    const snap = makeJob({ id: 'gone:1' });
    expect(resolveJobById('gone:1', [], {}, {}, snap)).toBe(snap);
    expect(resolveJobById(null, [listed], {}, {}, null)).toBeNull();
    expect(resolveJobById('unknown', [listed], {}, {}, null)).toBeNull();
  });
});
