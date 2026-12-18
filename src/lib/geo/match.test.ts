import { describe, expect, it } from 'vitest';
import type { Job, LocationSelection, RemoteType } from '@/lib/types';
import { getCountry } from './countries';
import { geo } from './data';
import { matchLocation } from './match';
import { parseLocations } from './parse';
import { getRegion } from './regions';
import { classifyRemote } from './remote';
import { baseSelection, countrySelection, regionSelection } from './selection';
import { citySelection, stateSelection } from './suggest';

type MatchJob = Pick<Job, 'locations' | 'locationText' | 'remoteType' | 'remoteScope'>;

function job(locs: string[], opts: { remote?: RemoteType; scopeText?: string; description?: string } = {}): MatchJob {
  const locations = parseLocations(locs);
  const { remoteType, remoteScope } = classifyRemote({
    title: 'Engineer', locations, locationTexts: locs, descriptionText: opts.description ?? '', remote: opts.remote ?? null, remoteScopeText: opts.scopeText ?? null,
  });
  return { locations, locationText: locs.join(' · '), remoteType, remoteScope };
}

const country = (cc: string) => countrySelection(getCountry(cc)!);
const region = (id: string) => regionSelection(getRegion(id)!);
const state = (key: string) => stateSelection(geo().admin1ByKey.get(key)!);
function city(name: string, cc: string): LocationSelection {
  const c = geo().cities.find((x) => x.name === name && x.cc === cc);
  if (!c) throw new Error(`no city ${name}`);
  return citySelection(c);
}
const county = (name: string, cc: string, stateName: string, stateCode: string | null): LocationSelection => ({
  ...baseSelection(`county:${cc}-${name}`, 'county', name, `${name}, ${stateName}`), county: name, countryCode: cc, stateName, stateCode, countryCodes: [cc],
});
const postal = (code: string, cityName: string, cc: string, stateName: string): LocationSelection => ({
  ...baseSelection(`postal:${cc}-${code}`, 'postal', code, `${code} · ${cityName}`), postalCode: code, city: cityName, countryCode: cc, stateName, countryCodes: [cc],
});
const ON = { includeRemote: true };
const OFF = { includeRemote: false };

describe('matchLocation — physical locations', () => {
  it('no selection → everything matches', () => {
    expect(matchLocation(job(['Berlin']), [], [], ON)).toEqual({ match: true, score: 1, reason: null });
  });
  it('city within selected country', () => {
    const m = matchLocation(job(['Munich, Germany']), [country('DE')], [], OFF);
    expect(m).toMatchObject({ match: true, score: 0.7, reason: 'In Germany' });
  });
  it('city within selected state/province', () => {
    expect(matchLocation(job(['San Francisco, CA']), [state('US.CA')], [], OFF)).toMatchObject({ match: true, score: 0.85 });
    expect(matchLocation(job(['München, Bayern']), [state('DE.02')], [], OFF)).toMatchObject({ match: true, reason: 'In Bavaria, Germany' });
    expect(matchLocation(job(['Austin, TX']), [state('US.CA')], [], OFF).match).toBe(false);
  });
  it('exact city (native spellings resolve to the same city)', () => {
    expect(matchLocation(job(['München']), [city('Munich', 'DE')], [], OFF)).toMatchObject({ match: true, score: 1 });
    expect(matchLocation(job(['Toronto, ON']), [city('Toronto', 'CA')], [], OFF).match).toBe(true);
    expect(matchLocation(job(['London, ON']), [city('London', 'GB')], [], OFF).match).toBe(false);
  });
  it('a country-level job does not match a city selection', () => {
    expect(matchLocation(job(['Germany']), [city('Berlin', 'DE')], [], OFF).match).toBe(false);
  });
  it('metro text names the city', () => {
    expect(matchLocation(job(['Bay Area']), [state('US.CA')], [], OFF).match).toBe(true);
    expect(matchLocation(job(['San Francisco Bay Area']), [city('San Francisco', 'US')], [], OFF).match).toBe(true);
  });
  it('county', () => {
    expect(matchLocation(job(['San Jose, CA']), [county('Santa Clara County', 'US', 'California', 'CA')], [], OFF)).toMatchObject({ match: true, score: 0.95 });
    expect(matchLocation(job(['Orange County, CA']), [county('Orange', 'US', 'California', 'CA')], [], OFF).match).toBe(true);
    expect(matchLocation(job(['Orlando, FL']), [county('Orange County', 'US', 'California', 'CA')], [], OFF).match).toBe(false);
  });
  it('postal code: exact code, or the code’s city', () => {
    expect(matchLocation(job(['San Francisco, CA 94103']), [postal('94103', 'San Francisco', 'US', 'California')], [], OFF)).toMatchObject({ match: true, score: 1 });
    expect(matchLocation(job(['San Francisco, CA']), [postal('94103', 'San Francisco', 'US', 'California')], [], OFF)).toMatchObject({ match: true, score: 0.9 });
    expect(matchLocation(job(['Oakland, CA']), [postal('94103', 'San Francisco', 'US', 'California')], [], OFF).match).toBe(false);
  });
  it('region → member countries', () => {
    expect(matchLocation(job(['Dubai']), [region('gcc')], [], OFF)).toMatchObject({ match: true, score: 0.6 });
    expect(matchLocation(job(['Berlin']), [region('dach')], [], OFF).match).toBe(true);
    expect(matchLocation(job(['Paris']), [region('dach')], [], OFF).match).toBe(false);
  });
  it('multiple stacked locations (US + UK + DE + NL + UAE)', () => {
    const sel = ['US', 'GB', 'DE', 'NL', 'AE'].map(country);
    expect(matchLocation(job(['Amsterdam']), sel, [], OFF).match).toBe(true);
    expect(matchLocation(job(['Madrid']), sel, [], OFF).match).toBe(false);
  });
});

describe('matchLocation — remote eligibility', () => {
  it('worldwide remote matches any selection when includeRemote', () => {
    expect(matchLocation(job(['Worldwide']), [country('PK')], [], ON)).toMatchObject({ match: true, score: 0.5, reason: 'Remote (worldwide)' });
    expect(matchLocation(job(['Worldwide']), [country('PK')], [], OFF).match).toBe(false);
  });
  it('remote US does not match Germany, but matches a US city', () => {
    expect(matchLocation(job(['Remote - US']), [country('DE')], [], ON).match).toBe(false);
    expect(matchLocation(job(['Remote - US']), [city('San Francisco', 'US')], [], ON)).toMatchObject({ match: true, reason: 'Remote (United States)' });
  });
  it('remote region scope intersects the selection', () => {
    expect(matchLocation(job(['Remote (EMEA)']), [country('DE')], [], ON)).toMatchObject({ match: true, reason: 'Remote (EMEA)' });
    expect(matchLocation(job(['Remote (EMEA)']), [country('US')], [], ON).match).toBe(false);
    expect(matchLocation(job(['Remote - Europe']), [region('europe')], [], ON).match).toBe(true);
  });
  it('remote with unknown eligibility is a weak match', () => {
    expect(matchLocation(job(['Remote']), [country('JP')], [], ON)).toMatchObject({ match: true, score: 0.35 });
  });
  it('a physical match beats the remote match', () => {
    expect(matchLocation(job(['Berlin, Germany'], { remote: 'remote' }), [city('Berlin', 'DE')], [], ON).score).toBe(1);
  });
  it('hybrid jobs need a physical match', () => {
    expect(matchLocation(job(['Hybrid - London']), [country('DE')], [], ON).match).toBe(false);
  });
});

describe('matchLocation — exclusions', () => {
  it('excludes jobs located only in the excluded place', () => {
    expect(matchLocation(job(['Austin, TX']), [], [country('US')], ON)).toMatchObject({ match: false, reason: 'Excluded: United States' });
  });
  it('a job with another non-excluded location survives', () => {
    expect(matchLocation(job(['New York, NY', 'London, UK']), [], [country('US')], ON).match).toBe(true);
  });
  it('excluding a state keeps country-level jobs', () => {
    expect(matchLocation(job(['United States']), [], [state('US.CA')], ON).match).toBe(true);
    expect(matchLocation(job(['Los Angeles, CA']), [], [state('US.CA')], ON).match).toBe(false);
  });
  it('remote US-only job is excluded with the US; worldwide remote is not', () => {
    expect(matchLocation(job(['Remote - US']), [], [country('US')], ON).match).toBe(false);
    expect(matchLocation(job(['Worldwide']), [], [country('US')], ON).match).toBe(true);
  });
  it('include + exclude together', () => {
    const inc = [region('europe')];
    const exc = [country('GB')];
    expect(matchLocation(job(['London']), inc, exc, ON).match).toBe(false);
    expect(matchLocation(job(['Dublin, Ireland']), inc, exc, ON).match).toBe(true);
  });
});
