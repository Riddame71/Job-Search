/**
 * Server-side location autocomplete.  OWNER: geo agent (L1a).
 * SERVER-ONLY (uses the GeoNames-derived dataset).
 *
 * Merges:
 *   - local GeoNames data: countries, regions, admin1 states/provinces (with
 *     country), cities ranked by population — prefix + word-prefix matching,
 *     accent-insensitive ("munc" → Munich via München, "zur" → Zürich);
 *   - Photon (https://photon.komoot.io, OpenStreetMap data) for postal codes,
 *     counties, districts and small places. Postal-code-like queries go to
 *     Photon first. Photon failures/timeouts (~2.5 s) fall back to local results.
 * Results carry stable ids (country:XX, state:XX-CODE, city:<geonameid>,
 * county:XX-<slug>, postal:XX-<code>, region:<id>, place:<osm_type><osm_id>).
 */
import { fetchJson } from '@/lib/server/http';
import type { LocationSelection, LocationSuggestResponse } from '@/lib/types';
import { countryName, getCountry, matchCountry } from './countries';
import { admin1IdCode, cityAdmin1, cityCounty, geo, type Admin1, type City } from './data';
import { baseSelection, countrySelection, joinLabel } from './selection';
import { bestQuality, scoreCountriesAndRegions } from './suggest-client';
import { fold, slugify } from './text';

const PHOTON_URL = 'https://photon.komoot.io/api/';
const PHOTON_TIMEOUT_MS = 2500;
const PHOTON_LAYERS = ['city', 'district', 'locality', 'county', 'state', 'country', 'other'];

/** Digits (≥3), UK/Canadian/Dutch postcode shapes. */
const POSTAL_QUERY_RE =
  /^(?:(?:\d{3,}|\d[\d\s-]{2,}\d)(?:\s?[A-Za-z]{2})?|[A-Za-z]{1,2}\d[A-Za-z\d]?(?:\s*\d[A-Za-z]{0,2})?|[A-Za-z]\d[A-Za-z](?:\s?\d(?:[A-Za-z]\d?)?)?)$/;
const COUNTY_QUERY_RE = /\b(?:county|counties|kreis|landkreis|comt[eé]|contea|condado|district|shire|parish|borough|province of)\b/i;

export function isPostalQuery(q: string): boolean {
  return POSTAL_QUERY_RE.test(q.trim());
}

/* ------------------------------------------------------------------ */
/* Selection builders (dataset-backed)                                 */
/* ------------------------------------------------------------------ */

export function stateSelection(a: Admin1): LocationSelection {
  const cname = countryName(a.cc);
  return {
    ...baseSelection(`state:${a.cc}-${admin1IdCode(a)}`, 'state', a.name, joinLabel([a.name, cname])),
    subtype: a.subtype,
    countryCode: a.cc,
    countryName: cname,
    stateCode: a.iso,
    stateName: a.name,
    countryCodes: [a.cc],
  };
}

export function citySelection(c: City): LocationSelection {
  const a = cityAdmin1(c);
  const cname = countryName(c.cc);
  return {
    ...baseSelection(`city:${c.id}`, 'city', c.name, joinLabel([c.name, a?.name, cname])),
    subtype: 'City',
    countryCode: c.cc,
    countryName: cname,
    stateCode: a?.iso ?? null,
    stateName: a?.name ?? null,
    county: cityCounty(c),
    city: c.name,
    countryCodes: [c.cc],
    lat: c.lat,
    lon: c.lon,
  };
}

/** Subtype label for admin2 (county-level) entries. */
const ADMIN2_SUBTYPE: Record<string, string> = {
  US: 'County', GB: 'County', IE: 'County', FR: 'Department', IT: 'Province', ES: 'Province', DE: 'Government region',
  AT: 'District', IN: 'District', PL: 'County', NL: 'Municipality', BE: 'Province', CN: 'Prefecture', BR: 'Municipality',
  MX: 'Municipality', PK: 'District', CA: 'Census division', AU: 'Local government area',
};

/** County-level selection (id format shared with Photon results so both dedupe). */
export function countySelection(cc: string, name: string, a1: Admin1 | null, lat: number | null = null, lon: number | null = null): LocationSelection {
  const cname = countryName(cc);
  const stateSlug = a1?.iso ?? (a1 ? slugify(a1.name) : null);
  return {
    ...baseSelection(`county:${cc}-${stateSlug ? `${stateSlug.toLowerCase()}-` : ''}${slugify(name)}`, 'county', name, joinLabel([name, a1?.name, cname])),
    subtype: ADMIN2_SUBTYPE[cc] ?? 'County',
    countryCode: cc,
    countryName: cname,
    stateCode: a1?.iso ?? null,
    stateName: a1?.name ?? null,
    county: name,
    countryCodes: [cc],
    lat,
    lon,
  };
}

/* ------------------------------------------------------------------ */
/* Local search                                                        */
/* ------------------------------------------------------------------ */

interface Scored {
  sel: LocationSelection;
  score: number;
}

let CITY_KEYS: string[][] | null = null;
let ADMIN1_KEYS: string[][] | null = null;
let ADMIN2_KEYS: string[] | null = null;
let CITY_STATES: Set<string> | null = null;

function localKeys() {
  const g = geo();
  if (!CITY_KEYS) CITY_KEYS = g.cities.map((c) => [fold(c.name), ...c.aliases.map(fold)]);
  if (!ADMIN1_KEYS) ADMIN1_KEYS = g.admin1.map((a) => [fold(a.name), ...a.aliases.map(fold)]);
  if (!ADMIN2_KEYS) ADMIN2_KEYS = g.admin2.map((a) => fold(a.name));
  if (!CITY_STATES) {
    // Admin1 entries that share their name with their main city (Berlin, Hamburg, Tokyo, Dubai…).
    CITY_STATES = new Set();
    for (const a of g.admin1) {
      const k = fold(a.name);
      const ids = g.cityPrimary.get(k) ?? [];
      if (ids.some((i) => g.cities[i].cc === a.cc && g.cities[i].a1 === a.code)) CITY_STATES.add(a.key);
    }
  }
  return { cityKeys: CITY_KEYS, admin1Keys: ADMIN1_KEYS, admin2Keys: ADMIN2_KEYS, cityStates: CITY_STATES };
}

interface QueryContext {
  main: string;
  cc: string | null;
  admin1: Admin1[];
}

/**
 * Optional ", <state or country>" context in the query: "springfield, il", "london, canada",
 * "paris, tx". Returns the possible readings (by name first, then state code, then country
 * code — "IL" is Illinois or Israel); the caller uses the first one that yields results.
 */
function queryContexts(q: string): QueryContext[] {
  const idx = q.indexOf(',');
  if (idx < 0) return [{ main: q, cc: null, admin1: [] }];
  const main = q.slice(0, idx).trim();
  const parts = q.slice(idx + 1).split(/\s*,\s*/).map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return [{ main, cc: null, admin1: [] }];
  const g = geo();
  // Last part may be a country ("london, ontario, canada").
  let cc: string | null = null;
  const last = parts[parts.length - 1];
  const lastCountry = matchCountry(last);
  if (parts.length > 1 && lastCountry) {
    cc = lastCountry.country.code;
    parts.pop();
  }
  const p = parts[parts.length - 1];
  const options: QueryContext[] = [];
  const byName = (g.admin1ByName.get(fold(p)) ?? []).filter((a) => !cc || a.cc === cc);
  if (byName.length) options.push({ main, cc, admin1: byName });
  const code = p.replace(/\./g, '').toUpperCase();
  if (/^[A-Z]{2,3}$/.test(code)) {
    const byCode = cc ? [g.admin1ByCode.get(`${cc}:${code}`)].filter((a): a is Admin1 => !!a) : g.usCaAuCodes.get(code) ?? [];
    if (byCode.length) options.push({ main, cc, admin1: byCode });
  }
  const m = matchCountry(p);
  if (m && !cc) options.push({ main, cc: m.country.code, admin1: [] });
  if (cc && !options.length) options.push({ main, cc, admin1: [] });
  return options.length ? options : [{ main, cc: null, admin1: [] }];
}

/** Local suggestions (countries, regions, states, cities), best first. */
export function suggestLocalFull(q: string, limit: number): LocationSelection[] {
  for (const ctx of queryContexts(q)) {
    const scored = scoreLocal(ctx);
    if (scored.length) {
      return scored
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map((s) => s.sel);
    }
  }
  return [];
}

function scoreLocal({ main, cc, admin1: ctxAdmin1 }: QueryContext): Scored[] {
  const fq = fold(main);
  if (!fq) return [];
  const g = geo();
  const { cityKeys, admin1Keys, admin2Keys, cityStates } = localKeys();
  const out: Scored[] = [];
  const hasCtx = !!cc || ctxAdmin1.length > 0;

  // Counties / districts (all US/GB/IE counties + every district that contains a dataset city).
  const countyQuery = COUNTY_QUERY_RE.test(main);
  if (fq.length >= 3) {
    const ctxA1 = new Set(ctxAdmin1.map((a) => `${a.cc}.${a.code}`));
    g.admin2.forEach((a, i) => {
      if (cc && a.cc !== cc) return;
      if (ctxA1.size && !ctxA1.has(`${a.cc}.${a.a1}`)) return;
      const mq = bestQuality(admin2Keys[i], [], fq);
      if (!mq) return;
      const a1 = g.admin1ByKey.get(`${a.cc}.${a.a1}`) ?? null;
      const score = mq + (countyQuery ? 3 : 0.9) + Math.log10((a1?.pop ?? 0) + 10) * 0.1;
      out.push({ sel: countySelection(a.cc, a.name, a1), score });
    });
  }

  if (!hasCtx) out.push(...scoreCountriesAndRegions(main));

  const ctxKeys = new Set(ctxAdmin1.map((a) => a.key));
  g.admin1.forEach((a, i) => {
    if (cc && a.cc !== cc) return;
    if (ctxAdmin1.length) return; // "X, <state>" asks for places inside the state
    const mq = bestQuality(admin1Keys[i][0], admin1Keys[i].slice(1), fq);
    if (!mq) return;
    // a.pop sums the dataset cities of the state, so a lower weight than for cities keeps
    // "par" → Paris above Paraná while exact names ("ontario", "california") still win.
    let score = mq + 0.3 + Math.log10(a.pop + 10) * 0.35;
    if (cityStates.has(a.key)) score -= 0.8; // the city "Berlin" ranks above the state "Berlin"
    out.push({ sel: stateSelection(a), score });
  });

  const first = fq[0];
  for (let i = 0; i < g.cities.length; i++) {
    const c = g.cities[i];
    if (cc && c.cc !== cc) continue;
    if (ctxKeys.size && !ctxKeys.has(`${c.cc}.${c.a1}`)) continue;
    const keys = cityKeys[i];
    // Cheap pre-filter: the query must start the name or one of its words.
    let possible = false;
    for (const k of keys) if (k[0] === first || k.includes(` ${first}`)) possible = true;
    if (!possible) continue;
    let mq = bestQuality(keys[0], keys.slice(1), fq);
    if (!mq) continue;
    // A 1–3 letter query is usually still being typed: "san" should offer San Francisco
    // and San Diego before the small town named exactly "San".
    if (mq === 4 && fq.length <= 3) mq = 2.8;
    out.push({ sel: citySelection(c), score: mq + Math.log10(c.pop + 10) * 0.45 });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Photon                                                              */
/* ------------------------------------------------------------------ */

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_type?: string;
    osm_id?: number;
    osm_key?: string;
    osm_value?: string;
    type?: string;
    name?: string;
    city?: string;
    county?: string;
    district?: string;
    state?: string;
    country?: string;
    countrycode?: string;
    postcode?: string;
  };
}

const PLACE_VALUES_SKIP = new Set(['plot', 'farm', 'isolated_dwelling', 'square', 'islet', 'allotments', 'house', 'houses', 'city_block']);

function titleCase(s: string): string {
  return s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

function localAdmin1(cc: string, stateName: string | undefined): Admin1 | null {
  if (!stateName) return null;
  const k = fold(stateName.replace(/\s+(?:state|province|region|voivodeship|county|prefecture|governorate)$/i, ''));
  const g = geo();
  return (g.admin1ByName.get(k) ?? g.admin1ByName.get(fold(stateName)) ?? []).find((a) => a.cc === cc) ?? null;
}

function localCity(cc: string, name: string, a1: Admin1 | null): City | null {
  const g = geo();
  const k = fold(name);
  for (const ids of [g.cityPrimary.get(k), g.cityAlias.get(k)]) {
    for (const i of ids ?? []) {
      const c = g.cities[i];
      if (c.cc === cc && (!a1 || c.a1 === a1.code)) return c;
    }
  }
  return null;
}

/** Convert one Photon feature to a LocationSelection (null = not a useful place). */
export function photonToSelection(f: PhotonFeature): LocationSelection | null {
  const p = f.properties ?? {};
  const cc = p.countrycode?.toUpperCase();
  const name = p.name?.trim();
  if (!cc || !name || !getCountry(cc)) return null;
  const key = p.osm_key ?? '';
  const value = p.osm_value ?? '';
  if (key !== 'place' && key !== 'boundary') return null;
  if (key === 'boundary' && value !== 'administrative' && value !== 'postal_code') return null;
  if (PLACE_VALUES_SKIP.has(value)) return null;
  const [lon, lat] = f.geometry?.coordinates ?? [null, null];
  const cname = countryName(cc);
  const a1 = localAdmin1(cc, p.state);
  const stateName = a1?.name ?? p.state ?? null;
  const stateCode = a1?.iso ?? null;
  const coords = { lat: typeof lat === 'number' ? lat : null, lon: typeof lon === 'number' ? lon : null };

  if (value === 'postcode' || value === 'postal_code') {
    const code = name.toUpperCase();
    const city = p.city ?? p.district ?? null;
    return {
      ...baseSelection(`postal:${cc}-${code.replace(/\s+/g, '')}`, 'postal', code, `${code} · ${joinLabel([city, stateName, cname])}`),
      subtype: 'Postal code',
      countryCode: cc, countryName: cname, stateCode, stateName, county: p.county ?? null, city, postalCode: code,
      countryCodes: [cc], ...coords,
    };
  }
  const type = p.type ?? '';
  if (type === 'country' || value === 'country') {
    const c = getCountry(cc);
    return c ? countrySelection(c) : null;
  }
  if (type === 'state' || value === 'state' || value === 'province' || value === 'region') {
    if (a1) return stateSelection(a1);
    return {
      ...baseSelection(`state:${cc}-${slugify(name)}`, 'state', name, joinLabel([name, cname])),
      subtype: titleCase(value === 'state' ? 'State' : value),
      countryCode: cc, countryName: cname, stateName: name, countryCodes: [cc], ...coords,
    };
  }
  if (type === 'county' || value === 'county') {
    const stateSlug = stateCode ?? (stateName ? slugify(stateName) : null);
    return {
      ...baseSelection(`county:${cc}-${stateSlug ? `${stateSlug.toLowerCase()}-` : ''}${slugify(name)}`, 'county', name, joinLabel([name, stateName, cname])),
      subtype: 'County',
      countryCode: cc, countryName: cname, stateCode, stateName, county: name, countryCodes: [cc], ...coords,
    };
  }
  if (type === 'city' || type === 'district' || type === 'locality' || ['city', 'town', 'village', 'hamlet', 'municipality', 'suburb', 'neighbourhood', 'quarter', 'borough', 'locality'].includes(value)) {
    // Neighbourhoods/suburbs belong to a parent city ("Shoreditch" → London): match jobs by that city.
    const isDistrict = type === 'district' || type === 'locality' || ['suburb', 'neighbourhood', 'quarter', 'borough'].includes(value);
    const parentCity = isDistrict ? p.city ?? null : null;
    const local = localCity(cc, name, a1);
    if (local && !isDistrict) return citySelection(local);
    const osmId = p.osm_type && p.osm_id ? `${p.osm_type}${p.osm_id}` : `${cc}-${slugify(name)}-${slugify(p.state ?? '')}`;
    return {
      ...baseSelection(`place:${osmId}`, 'city', name, joinLabel([name, parentCity, stateName, cname])),
      subtype: titleCase(value || type || 'Place'),
      countryCode: cc, countryName: cname, stateCode, stateName, county: p.county ?? null, city: parentCity ?? name,
      countryCodes: [cc], ...coords,
    };
  }
  return null;
}

async function photonSearch(q: string, limit: number, signal?: AbortSignal): Promise<LocationSelection[]> {
  const params = new URLSearchParams({ q, limit: String(Math.min(25, Math.max(limit * 2, 10))), lang: 'en' });
  for (const l of PHOTON_LAYERS) params.append('layer', l);
  const data = await fetchJson<{ features?: PhotonFeature[] }>(`${PHOTON_URL}?${params}`, {
    timeoutMs: PHOTON_TIMEOUT_MS,
    retries: 0,
    ttlSeconds: 3600,
    signal,
  });
  const out: LocationSelection[] = [];
  for (const f of data.features ?? []) {
    const sel = photonToSelection(f);
    if (sel && !out.some((o) => o.id === sel.id)) out.push(sel);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Merge                                                               */
/* ------------------------------------------------------------------ */

function dedupe(list: LocationSelection[]): LocationSelection[] {
  const seen = new Set<string>();
  const sig = new Set<string>();
  const out: LocationSelection[] = [];
  for (const s of list) {
    // Same place twice (local city vs Photon town with another id) → keep the first (local).
    const signature = `${s.kind}|${s.countryCode}|${fold(s.stateName ?? '')}|${fold(s.postalCode ?? s.name)}`;
    if (seen.has(s.id) || sig.has(signature)) continue;
    seen.add(s.id);
    sig.add(signature);
    out.push(s);
  }
  return out;
}

function postalRank(results: LocationSelection[], q: string): LocationSelection[] {
  const nq = q.replace(/[\s-]/g, '').toUpperCase();
  const pop = (s: LocationSelection) => getCountry(s.countryCode)?.population ?? 0;
  const exact = (s: LocationSelection) => (s.postalCode ?? '').replace(/[\s-]/g, '').toUpperCase() === nq;
  return results
    .map((s, i) => ({ s, i }))
    .sort((a, b) => {
      const pa = a.s.kind === 'postal' ? 1 : 0;
      const pb = b.s.kind === 'postal' ? 1 : 0;
      if (pa !== pb) return pb - pa;
      const ea = exact(a.s) ? 1 : 0;
      const eb = exact(b.s) ? 1 : 0;
      if (ea !== eb) return eb - ea;
      return pop(b.s) - pop(a.s) || a.i - b.i;
    })
    .map((x) => x.s);
}

function withTimeout(signal: AbortSignal | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(PHOTON_TIMEOUT_MS + 200);
  if (!signal) return timeout;
  const anyFn = (AbortSignal as unknown as { any?: (s: AbortSignal[]) => AbortSignal }).any;
  if (anyFn) return anyFn([signal, timeout]);
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  signal.addEventListener('abort', abort, { once: true });
  timeout.addEventListener('abort', abort, { once: true });
  return ctrl.signal;
}

export async function suggestLocations(q: string, limit: number, signal?: AbortSignal): Promise<LocationSuggestResponse> {
  const query = q.trim().slice(0, 100);
  const max = Math.max(1, Math.min(50, Math.floor(limit) || 10));
  if (!query) return { results: [], providers: [] };
  const providers = ['geonames'];
  const postal = isPostalQuery(query);
  const local = postal ? [] : suggestLocalFull(query, max);
  const usePhoton = postal ? query.replace(/\s/g, '').length >= 3 : fold(query).length >= 3;

  let remote: LocationSelection[] = [];
  if (usePhoton) {
    try {
      remote = await photonSearch(query, max, withTimeout(signal));
      providers.push('photon');
    } catch {
      remote = []; // Photon down/slow → local results only.
    }
  }

  let results: LocationSelection[];
  if (postal) {
    results = dedupe([...postalRank(remote, query), ...suggestLocalFull(query, max)]);
  } else {
    const localIds = new Set(local.map((s) => s.id));
    const extras = dedupe([...local, ...remote]).filter((s) => !localIds.has(s.id));
    const countyFirst = COUNTY_QUERY_RE.test(query);
    if (countyFirst) {
      const counties = extras.filter((s) => s.kind === 'county');
      results = dedupe([...counties, ...local, ...extras]);
    } else {
      // Keep the best local results but reserve a few slots for Photon-only places (counties, towns).
      const reserve = Math.min(extras.length, Math.max(2, Math.floor(max / 3)));
      results = [...local.slice(0, Math.max(0, max - reserve)), ...extras.slice(0, reserve), ...local.slice(max - reserve)];
    }
  }
  return { results: results.slice(0, max), providers };
}
