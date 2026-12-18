import { describe, expect, it } from 'vitest';
import { DEFAULT_ADVANCED, DEFAULT_FILTERS, DEFAULT_QUERY, DEFAULT_SETTINGS } from '@/lib/defaults';
import type { SearchFilters, SearchQuery } from '@/lib/types';
import { buildSearchParams, hasSearchInput, isSourceEnabledIn, maxAgeDaysFor, minAgeDaysFor, planSources, SEARCH_LIMIT, searchParamsKey } from './params';
import { makeSelection, makeSource } from './test-fixtures';

const query = (p: Partial<SearchQuery> = {}, adv: Partial<SearchQuery['advanced']> = {}): SearchQuery => ({
  ...DEFAULT_QUERY,
  ...p,
  advanced: { ...DEFAULT_ADVANCED, ...adv },
});
const filters = (p: Partial<SearchFilters> = {}): SearchFilters => ({ ...DEFAULT_FILTERS, ...p });

describe('date window mapping', () => {
  it('numbers → N days; any / older_than_14 → no upper window', () => {
    expect(maxAgeDaysFor(1)).toBe(1);
    expect(maxAgeDaysFor(14)).toBe(14);
    expect(maxAgeDaysFor('any')).toBeNull();
    expect(maxAgeDaysFor('older_than_14')).toBeNull();
    expect(minAgeDaysFor('older_than_14')).toBe(14);
    expect(minAgeDaysFor(7)).toBeNull();
  });
});

describe('buildSearchParams', () => {
  const de = makeSelection({ id: 'country:DE', kind: 'country', countryCode: 'DE' });

  it('maps query + fetch-affecting filters + custom boards', () => {
    const boards = [{ ats: 'greenhouse' as const, slug: 'acme', name: 'Acme' }];
    const p = buildSearchParams(
      query({ titles: [' Product  Manager ', 'product manager', 'Data Scientist'], locations: [de] }, { includeKeywords: ['fintech'], relatedTitles: false, exactTitle: true }),
      filters({ datePosted: 3, workplace: ['remote', 'remote', 'hybrid'] }),
      { customBoards: boards },
    );
    expect(p).toEqual({
      titles: ['Product Manager', 'Data Scientist'],
      relatedTitles: false,
      exactTitle: true,
      keywords: ['fintech'],
      locations: [de],
      workplace: ['remote', 'hybrid'],
      maxAgeDays: 3,
      page: 1,
      limit: SEARCH_LIMIT,
      customBoards: boards,
    });
    expect(SEARCH_LIMIT).toBe(300);
  });

  it('"any" sends no window; "older than 14 days" adds minAgeDays', () => {
    expect(buildSearchParams(query(), filters({ datePosted: 'any' }), DEFAULT_SETTINGS).maxAgeDays).toBeNull();
    const older = buildSearchParams(query(), filters({ datePosted: 'older_than_14' }), DEFAULT_SETTINGS);
    expect(older.maxAgeDays).toBeNull();
    expect(older.minAgeDays).toBe(14);
    expect('minAgeDays' in buildSearchParams(query(), filters({ datePosted: 7 }), DEFAULT_SETTINGS)).toBe(false);
  });

  it('page parameter and stable key (page-independent, order-stable)', () => {
    const a = buildSearchParams(query({ titles: ['A'] }), filters(), DEFAULT_SETTINGS, 1);
    const b = buildSearchParams(query({ titles: ['A'] }), filters(), DEFAULT_SETTINGS, 3);
    expect(b.page).toBe(3);
    expect(searchParamsKey(a)).toBe(searchParamsKey(b));
    const c = buildSearchParams(query({ titles: ['A'] }), filters({ datePosted: 1 }), DEFAULT_SETTINGS);
    expect(searchParamsKey(c)).not.toBe(searchParamsKey(a));
  });
});

describe('source planning', () => {
  const on = makeSource({ id: 'on' });
  const offByDefault = makeSource({ id: 'opt-in', enabledByDefault: false });
  const needsKey = makeSource({ id: 'keyed', configured: false, requiresConfig: { env: ['API_KEY'], signupUrl: 'https://x.example' } });

  it('isSourceEnabledIn honours disabledSources, enabledByDefault and enabledSources', () => {
    const s = { disabledSources: [] as string[], enabledSources: [] as string[] };
    expect(isSourceEnabledIn(s, on)).toBe(true);
    expect(isSourceEnabledIn(s, offByDefault)).toBe(false);
    expect(isSourceEnabledIn({ ...s, enabledSources: ['opt-in'] }, offByDefault)).toBe(true);
    expect(isSourceEnabledIn({ ...s, disabledSources: ['on'] }, on)).toBe(false);
    expect(isSourceEnabledIn({ ...s, disabledSources: ['x'] }, undefined, 'x')).toBe(false);
  });

  it('planSources splits run / unconfigured / disabled', () => {
    const plan = planSources([on, offByDefault, needsKey], { disabledSources: [], enabledSources: [] });
    expect(plan.run.map((s) => s.id)).toEqual(['on']);
    expect(plan.unconfigured.map((s) => s.id)).toEqual(['keyed']);
    expect(plan.disabled.map((s) => s.id)).toEqual(['opt-in']);
  });

  it('hasSearchInput: titles or include keywords', () => {
    expect(hasSearchInput(query())).toBe(false);
    expect(hasSearchInput(query({ titles: ['  '] }))).toBe(false);
    expect(hasSearchInput(query({ titles: ['PM'] }))).toBe(true);
    expect(hasSearchInput(query({}, { includeKeywords: ['rust'] }))).toBe(true);
  });
});
