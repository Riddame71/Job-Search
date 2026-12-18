/**
 * Location matching used by the client filter engine (no large datasets —
 * relies on the structured fields produced server-side by parse.ts/remote.ts).
 * OWNER: geo agent (L1a).
 *
 * Semantics (PRD §5, §5.1):
 *   - no included and no excluded locations → everything matches (score 1);
 *   - country: job located in that country (0.7);  region: in a member country (0.6);
 *   - state: job in that state/province, incl. any city inside it (0.85);
 *   - county: job's county (0.95);  city: same city (1.0; 0.8 when only the raw text names it);
 *   - postal: same postal code (1.0) or the postal code's city (0.9);
 *   - remote roles (when includeRemote): worldwide → match (0.5); restricted scope → match when
 *     its countries/regions intersect the selection (0.5); unknown scope → weak match (0.35);
 *   - exclusions remove a job only when every location it has is excluded ("located only
 *     there"); a job in New York + London survives excluding the US.
 * Less specific job locations never match more specific selections (a job in "Germany"
 * does not match the selection "Berlin").
 */
import type { Job, JobLocation, LocationSelection, RemoteScope } from '@/lib/types';
import { countryName } from './countries';
import { extractMarkers } from './markers';
import { getRegion, regionCountries } from './regions';
import { scanPlaces } from './scan';
import { fold } from './text';

export interface LocationMatchOptions {
  /** Keep remote roles whose eligibility covers a selected location (or worldwide). */
  includeRemote: boolean;
}

export interface LocationMatch {
  match: boolean;
  /** 0..1 strength: exact city/postal 1, state 0.85, country 0.7, region 0.6, remote-eligible 0.5. */
  score: number;
  /** Human-readable reason, e.g. "Remote (worldwide)", "In Bavaria, Germany". */
  reason: string | null;
}

type MatchJob = Pick<Job, 'locations' | 'locationText' | 'remoteType' | 'remoteScope'>;

/* ------------------------------------------------------------------ */
/* Normalised keys                                                     */
/* ------------------------------------------------------------------ */

const COUNTY_SUFFIX_RE = /\s+(?:county|parish|borough|district|municipality|census area|city and borough)$/;
const COUNTY_PREFIX_RE = /^(?:city and county of|county of|district of|landkreis|kreis|comte de|condado de)\s+/;

export function countyKey(s: string | null | undefined): string {
  if (!s) return '';
  return fold(s).replace(COUNTY_PREFIX_RE, '').replace(COUNTY_SUFFIX_RE, '').trim();
}

function postalKey(s: string | null | undefined): string {
  return s ? s.toUpperCase().replace(/[\s-]+/g, '') : '';
}

interface SelKey {
  sel: LocationSelection;
  cc: string | null;
  ccs: Set<string>;
  stateCode: string;
  stateKey: string;
  cityKey: string;
  nameKey: string;
  countyKey: string;
  postalKey: string;
  regionCountries: Set<string>;
}

const SEL_CACHE = new WeakMap<LocationSelection, SelKey>();

function selKey(sel: LocationSelection): SelKey {
  let k = SEL_CACHE.get(sel);
  if (k) return k;
  const regionMembers = sel.kind === 'region' ? (sel.countryCodes.length ? sel.countryCodes : getRegion(sel.regionId ?? '')?.countries ?? []) : [];
  const cc = sel.countryCode ? sel.countryCode.toUpperCase() : null;
  k = {
    sel,
    cc,
    ccs: new Set((sel.countryCodes.length ? sel.countryCodes : cc ? [cc] : []).map((c) => c.toUpperCase())),
    stateCode: (sel.stateCode ?? '').toUpperCase(),
    stateKey: fold(sel.stateName ?? (sel.kind === 'state' ? sel.name : '')),
    cityKey: fold(sel.city ?? (sel.kind === 'city' ? sel.name : '')),
    nameKey: fold(sel.name),
    countyKey: countyKey(sel.county ?? (sel.kind === 'county' ? sel.name : null)),
    postalKey: postalKey(sel.postalCode ?? (sel.kind === 'postal' ? sel.name : null)),
    regionCountries: new Set(regionMembers.map((c) => c.toUpperCase())),
  };
  SEL_CACHE.set(sel, k);
  return k;
}

interface Fact {
  loc: JobLocation;
  cc: string | null;
  stateCode: string;
  stateKey: string;
  cityKey: string;
  countyKey: string;
  postalKey: string;
  /** Folded raw text (for "San Francisco Bay Area"-style fallbacks). */
  rawKey: string;
  /** Regions named by a location without a country ("EMEA", "Europe"). */
  regionIds: string[];
  isRemote: boolean;
  hasGeo: boolean;
}

const FACT_CACHE = new WeakMap<JobLocation[], Fact[]>();

function facts(locations: JobLocation[]): Fact[] {
  let f = FACT_CACHE.get(locations);
  if (f) return f;
  f = locations.map((loc) => {
    const cc = loc.countryCode ? loc.countryCode.toUpperCase() : null;
    const regionIds = cc ? [] : scanPlaces(extractMarkers(loc.raw ?? '').rest).regions;
    return {
      loc,
      cc,
      stateCode: (loc.stateCode ?? '').toUpperCase(),
      stateKey: fold(loc.state ?? ''),
      cityKey: fold(loc.city ?? ''),
      countyKey: countyKey(loc.county),
      postalKey: postalKey(loc.postalCode),
      rawKey: fold(loc.raw ?? ''),
      regionIds,
      isRemote: !!loc.isRemote,
      hasGeo: !!(cc || loc.city || loc.state || loc.postalCode || regionIds.length),
    };
  });
  FACT_CACHE.set(locations, f);
  return f;
}

/* ------------------------------------------------------------------ */
/* Physical matching                                                   */
/* ------------------------------------------------------------------ */

function stateKnown(f: Fact) {
  return !!(f.stateCode || f.stateKey);
}
function selStateKnown(s: SelKey) {
  return !!(s.stateCode || s.stateKey);
}
function stateEq(f: Fact, s: SelKey): boolean {
  if (f.stateCode && s.stateCode) return f.stateCode === s.stateCode;
  return !!f.stateKey && f.stateKey === s.stateKey;
}
function containsWords(hay: string, needle: string): boolean {
  return !!needle && ` ${hay} `.includes(` ${needle} `);
}

function place(...parts: (string | null | undefined)[]) {
  const out: string[] = [];
  for (const p of parts) if (p && !out.some((o) => o.toLowerCase() === p.toLowerCase())) out.push(p);
  return out.join(', ');
}

function cityScore(f: Fact, s: SelKey): number {
  if (s.cc && f.cc && f.cc !== s.cc) return 0;
  if (f.cityKey) {
    if (f.cityKey !== s.cityKey && f.cityKey !== s.nameKey) return 0;
    if (stateKnown(f) && selStateKnown(s) && !stateEq(f, s)) return 0;
    return f.cc || !s.cc ? 1 : 0.8;
  }
  // No structured city: the published text names it ("San Francisco Bay Area").
  if (s.cityKey && containsWords(f.rawKey, s.cityKey) && (!f.cc || f.cc === s.cc)) return 0.8;
  return 0;
}

function physicalMatch(f: Fact, s: SelKey): { score: number; reason: string } | null {
  const sel = s.sel;
  switch (sel.kind) {
    case 'country':
      if (f.cc && s.ccs.has(f.cc)) return { score: 0.7, reason: `In ${countryName(f.cc) ?? sel.name}` };
      return null;
    case 'region': {
      if (f.cc && s.regionCountries.has(f.cc)) return { score: 0.6, reason: `In ${sel.name} (${countryName(f.cc) ?? f.cc})` };
      // A region-level location ("Europe") inside the selected region ("EMEA").
      if (!f.cc && f.regionIds.length) {
        const inside = f.regionIds.every((id) => (getRegion(id)?.countries ?? ['?']).every((c) => s.regionCountries.has(c)));
        if (inside) return { score: 0.55, reason: `In ${sel.name}` };
      }
      return null;
    }
    case 'state':
      if (f.cc && f.cc === s.cc && stateEq(f, s)) return { score: 0.85, reason: `In ${place(sel.stateName ?? sel.name, sel.countryName)}` };
      return null;
    case 'county':
      if (f.cc && f.cc === s.cc && f.countyKey && f.countyKey === s.countyKey && (!stateKnown(f) || !selStateKnown(s) || stateEq(f, s))) {
        return { score: 0.95, reason: `In ${place(sel.county ?? sel.name, sel.stateName)}` };
      }
      return null;
    case 'postal': {
      if (f.postalKey && f.postalKey === s.postalKey && (!f.cc || !s.cc || f.cc === s.cc)) return { score: 1, reason: `In ${sel.postalCode ?? sel.name}` };
      if (s.cityKey) {
        const c = cityScore(f, { ...s, nameKey: s.cityKey });
        if (c) return { score: Math.min(0.9, c), reason: `In ${place(sel.city, sel.stateName)} (${sel.postalCode ?? sel.name})` };
      }
      return null;
    }
    case 'city': {
      const c = cityScore(f, s);
      if (c) return { score: c, reason: `In ${place(f.loc.city ?? sel.city ?? sel.name, f.loc.state ?? sel.stateName, countryName(f.cc ?? s.cc))}` };
      return null;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Remote eligibility                                                  */
/* ------------------------------------------------------------------ */

function scopeLabel(scope: RemoteScope): string {
  const names = [
    ...scope.regions.map((r) => getRegion(r)?.name ?? r),
    ...scope.countries.map((c) => countryName(c) ?? c),
  ];
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', ');
}

function remoteMatch(job: MatchJob, sels: SelKey[]): { score: number; reason: string } | null {
  if (job.remoteType !== 'remote') return null;
  const scope = job.remoteScope;
  if (scope.type === 'worldwide') return { score: 0.5, reason: 'Remote (worldwide)' };
  const eligible = new Set([...scope.countries, ...regionCountries(scope.regions)].map((c) => c.toUpperCase()));
  if (!eligible.size) return { score: 0.35, reason: 'Remote (eligibility not specified)' };
  for (const s of sels) {
    if (s.sel.kind === 'region' && s.sel.regionId && scope.regions.includes(s.sel.regionId)) return { score: 0.5, reason: `Remote (${scopeLabel(scope)})` };
    const target = s.sel.kind === 'region' ? s.regionCountries : s.ccs;
    for (const c of target) if (eligible.has(c)) return { score: 0.5, reason: `Remote (${scopeLabel(scope)})` };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Exclusion                                                           */
/* ------------------------------------------------------------------ */

function excludedBy(job: MatchJob, fs: Fact[], excl: SelKey[]): SelKey | null {
  if (!excl.length) return null;
  const geoFacts = fs.filter((f) => f.hasGeo);
  if (geoFacts.length) {
    let first: SelKey | null = null;
    for (const f of geoFacts) {
      const hit = excl.find((s) => physicalMatch(f, s));
      if (!hit) return null; // a non-excluded location remains
      first ??= hit;
    }
    return first;
  }
  // No geography on the locations: a restricted remote scope lying entirely in excluded areas.
  const scope = job.remoteScope;
  if (job.remoteType === 'remote' && (scope.type === 'countries' || scope.type === 'regions')) {
    const eligible = [...new Set([...scope.countries, ...regionCountries(scope.regions)])];
    if (!eligible.length) return null;
    let first: SelKey | null = null;
    for (const c of eligible) {
      const hit = excl.find((s) => (s.sel.kind === 'region' ? s.regionCountries : s.sel.kind === 'country' ? s.ccs : new Set<string>()).has(c));
      if (!hit) return null;
      first ??= hit;
    }
    return first;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export function matchLocation(
  job: MatchJob,
  include: LocationSelection[],
  exclude: LocationSelection[],
  opts: LocationMatchOptions,
): LocationMatch {
  if (!include.length && !exclude.length) return { match: true, score: 1, reason: null };
  const fs = facts(job.locations ?? []);
  const excl = exclude.map(selKey);
  const ex = excludedBy(job, fs, excl);
  if (ex) return { match: false, score: 0, reason: `Excluded: ${ex.sel.label}` };
  if (!include.length) return { match: true, score: 1, reason: null };

  const sels = include.map(selKey);
  let best: { score: number; reason: string } | null = null;
  const physicalFacts = fs.filter((f) => f.hasGeo && !(f.isRemote && job.remoteType === 'remote'));
  for (const f of physicalFacts) {
    for (const s of sels) {
      const m = physicalMatch(f, s);
      if (m && (!best || m.score > best.score)) best = m;
      if (best?.score === 1) break;
    }
  }
  if (opts.includeRemote && (!best || best.score < 0.5)) {
    const r = remoteMatch(job, sels);
    if (r && (!best || r.score > best.score)) best = r;
  }
  return best ? { match: true, score: best.score, reason: best.reason } : { match: false, score: 0, reason: null };
}
