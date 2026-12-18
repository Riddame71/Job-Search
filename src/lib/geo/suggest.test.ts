import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPostalQuery, photonToSelection, suggestLocalFull, suggestLocations } from './suggest';
import { suggestLocal } from './suggest-client';

const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe('suggestLocal (client: countries + regions, offline)', () => {
  it('prefix, alias and code matches', () => {
    expect(suggestLocal('ger')[0].id).toBe('country:DE');
    expect(suggestLocal('uk')[0].id).toBe('country:GB');
    expect(suggestLocal('usa')[0].id).toBe('country:US');
    expect(suggestLocal('uae')[0].id).toBe('country:AE');
    expect(suggestLocal('Deutschland')[0].id).toBe('country:DE');
    expect(suggestLocal('emea')[0].id).toBe('region:emea');
    expect(suggestLocal('latam')[0].id).toBe('region:latam');
    expect(suggestLocal('gcc')[0].id).toBe('region:gcc');
  });
  it('word-prefix and accent-insensitive', () => {
    expect(ids(suggestLocal('zealand'))).toContain('country:NZ');
    expect(suggestLocal('cote d')[0].id).toBe('country:CI');
    expect(suggestLocal('türk')[0].id).toBe('country:TR');
  });
  it('region selections carry member countries', () => {
    const eu = suggestLocal('european union')[0];
    expect(eu).toMatchObject({ kind: 'region', regionId: 'eu', label: 'European Union' });
    expect(eu.countryCodes).toContain('DE');
    expect(eu.countryCodes).not.toContain('GB');
  });
  it('limit and empty input', () => {
    expect(suggestLocal('a', 3)).toHaveLength(3);
    expect(suggestLocal('   ')).toEqual([]);
  });
});

describe('suggestLocalFull (server: + states/provinces + cities)', () => {
  it('cities ranked by population with clear labels', () => {
    const r = suggestLocalFull('toronto', 5);
    expect(r[0]).toMatchObject({ id: 'city:6167865', kind: 'city', label: 'Toronto, Ontario, Canada', stateCode: 'ON', countryCodes: ['CA'] });
    expect(r[0].lat).not.toBeNull();
  });
  it('states and provinces with subtype', () => {
    const bav = suggestLocalFull('bavaria', 3)[0];
    expect(bav).toMatchObject({ id: 'state:DE-BY', kind: 'state', label: 'Bavaria, Germany', subtype: 'State', stateCode: 'BY' });
    expect(suggestLocalFull('ontario', 3)[0]).toMatchObject({ id: 'state:CA-ON', subtype: 'Province' });
    expect(suggestLocalFull('dubai', 5).map((s) => s.subtype)).toContain('Emirate');
    expect(suggestLocalFull('california', 3)[0]).toMatchObject({ id: 'state:US-CA', label: 'California, United States' });
  });
  it('native names and accents', () => {
    expect(suggestLocalFull('münchen', 3)[0].id).toBe('city:2867714');
    expect(suggestLocalFull('munc', 3)[0].id).toBe('city:2867714');
    expect(suggestLocalFull('zur', 3)[0].name).toBe('Zürich');
    expect(suggestLocalFull('bangalore', 3)[0].name).toBe('Bengaluru');
    expect(suggestLocalFull('bayern', 3)[0].id).toBe('state:DE-BY');
  });
  it('countries rank above smaller cities; city-states rank the city first', () => {
    expect(suggestLocalFull('ger', 5)[0].id).toBe('country:DE');
    const ber = suggestLocalFull('berlin', 5);
    expect(ber[0].id).toBe('city:2950159');
    expect(ids(ber)).toContain('state:DE-BE');
  });
  it('word-prefix: "york" finds York and New York City', () => {
    const r = ids(suggestLocalFull('york', 10));
    expect(r).toContain('city:5128581');
    expect(suggestLocalFull('york', 10)[0].name).toBe('York');
  });
  it('comma context narrows to a state or country', () => {
    const r = suggestLocalFull('london, ontario', 5);
    expect(r[0]).toMatchObject({ name: 'London', stateCode: 'ON', countryCode: 'CA' });
    expect(suggestLocalFull('paris, tx', 3)[0]).toMatchObject({ name: 'Paris', stateCode: 'TX' });
    expect(suggestLocalFull('springfield, il', 3)[0]).toMatchObject({ stateCode: 'IL' });
  });
  it('regions are included', () => {
    expect(suggestLocalFull('apac', 3)[0].id).toBe('region:apac');
  });
  it('counties from the local dataset (all US/GB/IE counties)', () => {
    expect(suggestLocalFull('westchester county', 3)[0]).toMatchObject({
      id: 'county:US-ny-westchester-county', kind: 'county', subtype: 'County', county: 'Westchester County',
      stateCode: 'NY', label: 'Westchester County, New York, United States', countryCodes: ['US'],
    });
    expect(suggestLocalFull('orange county, ca', 3)[0].id).toBe('county:US-ca-orange-county');
    expect(ids(suggestLocalFull('cook county', 5))).toContain('county:US-il-cook-county');
    expect(ids(suggestLocalFull('kent', 6))).toContain('county:GB-eng-kent');
    expect(suggestLocalFull('hauts-de-seine', 3)[0]).toMatchObject({ kind: 'county', subtype: 'Department', stateName: 'Île-de-France' });
  });
  it('counties never outrank cities for a plain name; short queries favour big cities', () => {
    expect(suggestLocalFull('westchester', 5)[0].kind).toBe('city');
    expect(suggestLocalFull('york', 5)[0].id).not.toMatch(/^county:/);
    expect(suggestLocalFull('par', 3).map((s) => s.name)).toContain('Paris');
    expect(suggestLocalFull('mun', 3)[0].name).toBe('Munich');
    expect(suggestLocalFull('san', 6).every((s) => s.kind === 'city')).toBe(true);
    expect(suggestLocalFull('ontario', 3)[0].id).toBe('state:CA-ON');
    expect(suggestLocalFull('nyc', 3)[0].id).toBe('city:5128581');
    expect(suggestLocalFull('sf', 3)[0].id).toBe('city:5391959');
  });
});

describe('isPostalQuery', () => {
  it('detects postal-code-like input', () => {
    for (const q of ['94103', '10115', 'SW1A 1AA', 'SW1A', 'EC2A 3AR', 'M5V 3L9', 'M5V', '1012 AB', '560001', '00-950']) expect(isPostalQuery(q)).toBe(true);
    for (const q of ['berlin', 'new york', 'a', 'ca']) expect(isPostalQuery(q)).toBe(false);
  });
});

/* Recorded Photon features (https://photon.komoot.io/api/, 2026-12-18). */
const PHOTON_94103 = { geometry: { coordinates: [-122.41, 37.775] as [number, number] }, properties: { osm_key: 'place', osm_value: 'postcode', type: 'other', name: '94103', city: 'San Francisco', state: 'California', country: 'United States', countrycode: 'US' } };
const PHOTON_10115_DE = { geometry: { coordinates: [13.38, 52.53] as [number, number] }, properties: { osm_type: 'R', osm_id: 1402156, osm_key: 'place', osm_value: 'postcode', type: 'other', name: '10115', city: 'Berlin', countrycode: 'DE' } };
const PHOTON_10115_DZ = { geometry: { coordinates: [3.9, 36.37] as [number, number] }, properties: { osm_key: 'place', osm_value: 'postcode', type: 'other', name: '10115', city: 'Bouira', county: 'Bouïra District', state: 'Bouira', countrycode: 'DZ' } };
const PHOTON_ORANGE = { geometry: { coordinates: [-81.31, 28.49] as [number, number] }, properties: { osm_type: 'R', osm_id: 389011, osm_key: 'place', osm_value: 'county', type: 'county', name: 'Orange County', state: 'Florida', country: 'United States', countrycode: 'US' } };
const PHOTON_SHOREDITCH = { geometry: { coordinates: [-0.0799, 51.5267] as [number, number] }, properties: { osm_type: 'N', osm_id: 27365029, osm_key: 'place', osm_value: 'suburb', type: 'district', name: 'Shoreditch', city: 'London', state: 'England', country: 'United Kingdom', countrycode: 'GB' } };
const PHOTON_MALVERN = { geometry: { coordinates: [-75.51, 40.04] as [number, number] }, properties: { osm_type: 'R', osm_id: 187658, osm_key: 'place', osm_value: 'town', type: 'city', name: 'Malvern', county: 'Chester', state: 'Pennsylvania', country: 'United States', countrycode: 'US' } };
const PHOTON_AIRPORT = { geometry: { coordinates: [-117.86, 33.67] as [number, number] }, properties: { osm_type: 'R', osm_id: 19620500, osm_key: 'aeroway', osm_value: 'aerodrome', type: 'house', name: 'Orange County Airport', countrycode: 'US' } };
const PHOTON_TORONTO = { geometry: { coordinates: [-79.38, 43.65] as [number, number] }, properties: { osm_type: 'R', osm_id: 324211, osm_key: 'place', osm_value: 'city', type: 'city', name: 'Toronto', state: 'Ontario', country: 'Canada', countrycode: 'CA' } };

describe('photonToSelection', () => {
  it('postal code', () => {
    expect(photonToSelection(PHOTON_94103)).toMatchObject({
      id: 'postal:US-94103', kind: 'postal', subtype: 'Postal code', label: '94103 · San Francisco, California, United States',
      postalCode: '94103', city: 'San Francisco', stateCode: 'CA', stateName: 'California', countryCodes: ['US'], lat: 37.775, lon: -122.41,
    });
  });
  it('county', () => {
    expect(photonToSelection(PHOTON_ORANGE)).toMatchObject({ id: 'county:US-fl-orange-county', kind: 'county', county: 'Orange County', stateCode: 'FL', label: 'Orange County, Florida, United States' });
  });
  it('district maps to its parent city for matching', () => {
    expect(photonToSelection(PHOTON_SHOREDITCH)).toMatchObject({ id: 'place:N27365029', kind: 'city', name: 'Shoreditch', city: 'London', subtype: 'Suburb', label: 'Shoreditch, London, England, United Kingdom' });
  });
  it('small town not in GeoNames 15000 → place id', () => {
    expect(photonToSelection(PHOTON_MALVERN)).toMatchObject({ id: 'place:R187658', kind: 'city', city: 'Malvern', stateCode: 'PA', county: 'Chester', subtype: 'Town' });
  });
  it('known city maps to the stable local id', () => {
    expect(photonToSelection(PHOTON_TORONTO)?.id).toBe('city:6167865');
  });
  it('ignores POIs/streets', () => {
    expect(photonToSelection(PHOTON_AIRPORT)).toBeNull();
  });
});

describe('suggestLocations (merge with Photon, stubbed network)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stub = (features: unknown[] | Error) =>
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (features instanceof Error) throw features;
      return new Response(JSON.stringify({ features }), { status: 200, headers: { 'content-type': 'application/json' } });
    }));

  it('postal queries go to Photon first; larger countries rank first among equal codes', async () => {
    stub([PHOTON_10115_DZ, PHOTON_10115_DE]);
    const r = await suggestLocations('10115', 5);
    expect(ids(r.results)).toEqual(['postal:DE-10115', 'postal:DZ-10115']);
    expect(r.providers).toEqual(['geonames', 'photon']);
  });
  it('local results first, Photon-only places get reserved slots', async () => {
    stub([PHOTON_ORANGE, PHOTON_AIRPORT]);
    const r = await suggestLocations('orange', 6);
    expect(r.results.length).toBeLessThanOrEqual(6);
    expect(ids(r.results)).toContain('county:US-fl-orange-county');
    expect(r.results[0].kind).not.toBe('county');
  });
  it('county-like queries put counties first (local + Photon share county ids)', async () => {
    stub([PHOTON_ORANGE]);
    const r = await suggestLocations('orange county', 6);
    expect(r.results[0].kind).toBe('county');
    expect(ids(r.results)).toContain('county:US-ca-orange-county');
    expect(ids(r.results).filter((x) => x === 'county:US-fl-orange-county')).toHaveLength(1);
  });
  it('Photon failure → local results only', async () => {
    stub(new Error('network down'));
    const r = await suggestLocations('toronto xyz-fail', 5);
    expect(r.providers).toEqual(['geonames']);
    const ok = await suggestLocations('torontofail', 5);
    expect(ok.providers).toEqual(['geonames']);
    stub(new Error('network down'));
    const t = await suggestLocations('Toronto', 5);
    expect(t.results[0].id).toBe('city:6167865');
    expect(t.providers).toEqual(['geonames']);
  });
  it('short queries do not call Photon', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    const r = await suggestLocations('de', 5);
    expect(f).not.toHaveBeenCalled();
    expect(r.results[0].id).toBe('country:DE');
  });
  it('dedupes Photon cities against local ones', async () => {
    stub([PHOTON_TORONTO, PHOTON_TORONTO]);
    const r = await suggestLocations('toronto ', 5);
    expect(ids(r.results).filter((x) => x === 'city:6167865')).toHaveLength(1);
  });
});
