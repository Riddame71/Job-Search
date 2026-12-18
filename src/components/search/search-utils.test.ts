import { describe, expect, it } from 'vitest';
import type { LocationSelection } from '@/lib/types';
import type { TitleSuggestion } from '@/lib/search/titles';
import { appendUnique, buildTitleOptions, locationOptionText, locationTag, mergeLocations, normalizeTitle, sameText } from './search-utils';

function loc(partial: Partial<LocationSelection> & Pick<LocationSelection, 'id' | 'kind' | 'label' | 'name'>): LocationSelection {
  return {
    subtype: null,
    countryCode: null,
    countryName: null,
    stateCode: null,
    stateName: null,
    county: null,
    city: null,
    postalCode: null,
    regionId: null,
    countryCodes: [],
    lat: null,
    lon: null,
    ...partial,
  };
}

const fakeSuggest = (q: string, history: string[]): TitleSuggestion[] => {
  const all: TitleSuggestion[] = [
    ...history.map((t) => ({ title: t, kind: 'history' as const })),
    { title: 'Product Manager', kind: 'dictionary' },
    { title: 'Senior Product Manager', kind: 'dictionary' },
    { title: 'Product Owner', kind: 'related', relatedTo: 'Product Manager' },
  ];
  return all.filter((s) => s.title.toLowerCase().includes(q.toLowerCase()));
};

describe('normalizeTitle / sameText / appendUnique', () => {
  it('collapses whitespace and compares case-insensitively', () => {
    expect(normalizeTitle('  Product   Manager ')).toBe('Product Manager');
    expect(sameText('product manager', ' Product  Manager')).toBe(true);
    expect(sameText('Product Manager', 'Project Manager')).toBe(false);
  });
  it('appends only new, non-empty values', () => {
    expect(appendUnique(['SaaS'], ['saas', ' AI ', '', 'AI'])).toEqual(['SaaS', 'AI']);
  });
});

describe('buildTitleOptions', () => {
  it('shows history (minus selected) for an empty query', () => {
    const opts = buildTitleOptions('', ['Business Analyst', 'Product Manager'], ['product manager'], fakeSuggest);
    expect(opts.map((o) => o.label)).toEqual(['Business Analyst']);
    expect(opts[0].tag).toBe('Recent');
  });
  it('orders suggestions, tags related titles and appends a custom option', () => {
    const opts = buildTitleOptions('product', [], [], fakeSuggest);
    expect(opts.map((o) => o.value)).toEqual(['Product Manager', 'Senior Product Manager', 'Product Owner', 'product']);
    expect(opts[2]).toMatchObject({ tag: 'Related', secondary: 'Related to Product Manager' });
    expect(opts[3]).toMatchObject({ label: 'Add "product"', tag: 'Custom' });
  });
  it('omits the custom option when the exact title is suggested or already selected', () => {
    expect(buildTitleOptions('product manager', [], [], fakeSuggest).some((o) => o.tag === 'Custom')).toBe(false);
    expect(buildTitleOptions('Growth Lead', [], ['growth lead'], fakeSuggest)).toEqual([]);
  });
});

describe('location helpers', () => {
  it('splits a label into name + context', () => {
    const berlin = loc({ id: 'city:2950159', kind: 'city', label: 'Berlin, Germany', name: 'Berlin' });
    expect(locationOptionText(berlin)).toEqual({ label: 'Berlin', secondary: 'Germany' });
    expect(locationTag(berlin)).toBe('City');
    expect(locationTag({ kind: 'state', subtype: 'Emirate' })).toBe('Emirate');
  });
  it('describes regions by member count', () => {
    const gcc = loc({ id: 'region:gcc', kind: 'region', label: 'GCC', name: 'GCC', countryCodes: ['AE', 'SA', 'QA', 'KW', 'BH', 'OM'] });
    expect(locationOptionText(gcc)).toEqual({ label: 'GCC', secondary: '6 countries' });
  });
  it('merges by id, keeps order and skips chosen ids', () => {
    const de = loc({ id: 'country:DE', kind: 'country', label: 'Germany', name: 'Germany' });
    const berlin = loc({ id: 'city:1', kind: 'city', label: 'Berlin, Germany', name: 'Berlin' });
    const eu = loc({ id: 'region:europe', kind: 'region', label: 'Europe', name: 'Europe' });
    const merged = mergeLocations([[de, eu], [de, berlin]], new Set(['region:europe']));
    expect(merged.map((l) => l.id)).toEqual(['country:DE', 'city:1']);
  });
});
