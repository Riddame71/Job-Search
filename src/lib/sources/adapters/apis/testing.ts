/**
 * Test helpers for the API adapters: a fake AdapterContext that answers requests
 * from fixtures and records every call (URL, method, headers, body).
 * Imported only by *.test.ts files.
 */
import type { AdapterContext } from '@/lib/sources/types';
import type { FetchOptions } from '@/lib/server/http';
import type { LocationSelection, SourceSearchParams } from '@/lib/types';

export interface RecordedCall {
  url: string;
  opts: FetchOptions | undefined;
}

/** Return a fixture (object → JSON, string → raw text) or an Error to simulate a failure. */
export type Responder = (url: string, opts?: FetchOptions) => unknown;

export function fakeContext(responder: Responder, env: Record<string, string | undefined> = {}, now = new Date('2026-12-18T12:00:00Z')) {
  const calls: RecordedCall[] = [];
  const warnings: string[] = [];
  const answer = async (url: string, opts?: FetchOptions) => {
    calls.push({ url, opts });
    const r = await responder(url, opts);
    if (r instanceof Error) throw r;
    return r;
  };
  const ctx: AdapterContext = {
    signal: new AbortController().signal,
    async fetchJson<T>(url: string, opts?: FetchOptions): Promise<T> {
      const r = await answer(url, opts);
      return (typeof r === 'string' ? JSON.parse(r) : r) as T;
    },
    async fetchText(url: string, opts?: FetchOptions): Promise<string> {
      const r = await answer(url, opts);
      return typeof r === 'string' ? r : JSON.stringify(r);
    },
    limit: (fn) => fn(),
    warn: (m) => {
      warnings.push(m);
    },
    env,
    now,
  };
  return { ctx, calls, warnings };
}

export function params(over: Partial<SourceSearchParams> = {}): SourceSearchParams {
  return {
    titles: ['product manager'],
    relatedTitles: false,
    exactTitle: false,
    keywords: [],
    locations: [],
    workplace: [],
    maxAgeDays: 7,
    page: 1,
    limit: 300,
    customBoards: [],
    ...over,
  };
}

const EMPTY: Omit<LocationSelection, 'id' | 'kind' | 'label' | 'name'> = {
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
};

export function country(cc: string, name = cc): LocationSelection {
  return { ...EMPTY, id: `country:${cc}`, kind: 'country', label: name, name, countryCode: cc, countryName: name, countryCodes: [cc] };
}

export function region(id: string, members: string[]): LocationSelection {
  return { ...EMPTY, id: `region:${id}`, kind: 'region', label: id, name: id, regionId: id, countryCodes: members };
}

export function city(name: string, cc: string, countryName: string, stateCode: string | null = null, stateName: string | null = null): LocationSelection {
  return {
    ...EMPTY,
    id: `city:${name}-${cc}`,
    kind: 'city',
    label: `${name}, ${countryName}`,
    name,
    city: name,
    countryCode: cc,
    countryName,
    stateCode,
    stateName,
    countryCodes: [cc],
  };
}

export function state(name: string, cc: string, countryName: string, stateCode: string | null): LocationSelection {
  return { ...EMPTY, id: `state:${cc}-${stateCode ?? name}`, kind: 'state', label: `${name}, ${countryName}`, name, stateName: name, stateCode, countryCode: cc, countryName, countryCodes: [cc] };
}

export function postal(code: string, cc: string, countryName: string, cityName: string | null = null): LocationSelection {
  return { ...EMPTY, id: `postal:${cc}-${code}`, kind: 'postal', label: `${code}, ${countryName}`, name: code, postalCode: code, city: cityName, countryCode: cc, countryName, countryCodes: [cc] };
}
