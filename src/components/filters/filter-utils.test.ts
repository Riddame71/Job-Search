import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTERS } from '@/lib/defaults';
import type { SearchFilters } from '@/lib/types';
import { clearPatch, facetEntries, groupCounts, parseAmount, toggleValue, type FilterGroup } from './filter-utils';

describe('groupCounts', () => {
  it('is all zero for the defaults', () => {
    expect(Object.values(groupCounts(DEFAULT_FILTERS, 7)).every((n) => n === 0)).toBe(true);
  });

  it('counts selections per pill', () => {
    const f: SearchFilters = {
      ...DEFAULT_FILTERS,
      datePosted: 3,
      workplace: ['remote', 'hybrid'],
      remoteScope: 'worldwide',
      visa: ['offered'],
      salaryMin: 100000,
      salaryDisclosure: 'disclosed',
      companies: ['Acme'],
      postedBy: ['employer'],
      languages: ['German'],
      hideApplied: true,
    };
    const c = groupCounts(f, 7);
    expect(c).toMatchObject({ date: 1, workplace: 3, visa: 1, salary: 2, company: 2, more: 2, experience: 0, jobType: 0 });
  });

  it('clearPatch resets each group to zero', () => {
    const busy: SearchFilters = {
      ...DEFAULT_FILTERS,
      datePosted: 1,
      includeUnknownDates: true,
      workplace: ['onsite'],
      remoteScope: 'restricted',
      visa: ['unknown'],
      experienceLevels: ['senior'],
      noExperienceRequired: true,
      maxYearsExperience: 3,
      employmentTypes: ['contract'],
      salaryMin: 1,
      salaryMax: 2,
      salaryDisclosure: 'undisclosed',
      companies: ['A'],
      excludedCompanies: ['B'],
      industries: ['Software'],
      companySizes: ['51-200'],
      excludeAgencies: true,
      postedBy: ['employer'],
      education: ['bachelor'],
      englishSpeaking: true,
      languages: ['French'],
      securityClearance: 'required',
      equity: true,
      relocation: true,
      hasDeadline: true,
      newlyDiscovered: true,
      easyApply: true,
      sources: ['remotive'],
      hideApplied: true,
    };
    const groups: FilterGroup[] = ['date', 'workplace', 'visa', 'experience', 'jobType', 'salary', 'company', 'more'];
    for (const g of groups) {
      expect(groupCounts({ ...busy, ...clearPatch(g, 7) }, 7)[g]).toBe(0);
    }
  });
});

describe('parseAmount', () => {
  it.each([
    ['120000', 120000],
    ['120,000', 120000],
    ['85 000', 85000],
    ['85k', 85000],
    ['1.5m', 1500000],
    ['', null],
  ])('%s → %s', (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });
  it('rejects garbage and negatives', () => {
    expect(parseAmount('abc')).toBe('invalid');
    expect(parseAmount('-5')).toBe('invalid');
    expect(parseAmount('12kk')).toBe('invalid');
  });
});

describe('toggleValue / facetEntries', () => {
  it('toggles without duplicates', () => {
    expect(toggleValue(['a'], 'a', true)).toEqual(['a']);
    expect(toggleValue(['a'], 'b', true)).toEqual(['a', 'b']);
    expect(toggleValue(['a', 'b'], 'a', false)).toEqual(['b']);
  });
  it('sorts by count, drops zero counts but keeps selected names', () => {
    expect(facetEntries({ German: 2, French: 5, Dutch: 0 }, ['Dutch', 'Polish'])).toEqual([
      ['French', 5],
      ['German', 2],
      ['Dutch', 0],
      ['Polish', 0],
    ]);
  });
});
