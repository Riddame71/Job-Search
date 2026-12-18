/**
 * SERVER-ONLY (imports the large GeoNames-derived dataset).  OWNER: geo agent (L1a).
 * Parses free-text job locations into structured JobLocation entries.
 *
 * Handles, among others: "San Francisco, CA", "San Francisco, California, United States",
 * "London, England, United Kingdom", "Berlin, DE", "US-CA-San Jose", "Toronto, ON",
 * "Bengaluru, Karnataka, India", "Dubai - United Arab Emirates", "10115 Berlin",
 * "SW1A 1AA London", "NYC", "Remote - US", "Remote (EMEA)", "Hybrid - New York, NY",
 * lists split by ; | " / " " or ", "Multiple locations", native names (München, Köln, Zürich).
 *
 * Ambiguous names resolve by population unless a state/country (or the source's
 * country hint) says otherwise: Paris → FR, "Paris, TX" → US, London → GB,
 * "London, ON" → CA. Bare codes are read in context: "Berlin, DE" → Germany,
 * "Wilmington, DE" → Delaware, "Toronto, CA" → Canada, "San Diego, CA" → California.
 * Unknown parts stay null — nothing is invented.
 */
import type { JobLocation } from '@/lib/types';
import { countryName, matchCountry as matchCountryRaw, type CountryMatch } from './countries';
import { cityAdmin1, cityCounty, geo, type Admin1, type City } from './data';
import { extractMarkers } from './markers';
import { findRegion } from './regions';
import { US_STATE_FIRST_CODES } from './scan';
import { fold } from './text';

export { extractMarkers } from './markers';

/* Small memo caches: the same parts ("CA", "Germany", "San Francisco") recur across thousands of jobs. */
const FOLD_MEMO = new Map<string, string>();
const COUNTRY_MEMO = new Map<string, CountryMatch | null>();
function ffold(s: string): string {
  let v = FOLD_MEMO.get(s);
  if (v === undefined) {
    if (FOLD_MEMO.size > 20_000) FOLD_MEMO.clear();
    v = fold(s);
    FOLD_MEMO.set(s, v);
  }
  return v;
}
function matchCountry(s: string): CountryMatch | undefined {
  let v = COUNTRY_MEMO.get(s);
  if (v === undefined) {
    if (COUNTRY_MEMO.size > 20_000) COUNTRY_MEMO.clear();
    v = matchCountryRaw(s) ?? null;
    COUNTRY_MEMO.set(s, v);
  }
  return v ?? undefined;
}

export interface ParseLocationHints {
  /** ISO2 the source guarantees (per-country endpoint). */
  countryCode?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
}

/* ------------------------------------------------------------------ */
/* Splitting                                                           */
/* ------------------------------------------------------------------ */

const SEGMENT_SPLIT_RE = /\s*(?:;|\||\n|•|·|\s\/\s|\s+or\s+)\s*/i;
const MARKER_WORD_RE = /\b(?:remote|hybrid|on-?site|wfh|anywhere|worldwide|global|virtual)\b/i;

/** Split one source string into separate locations. */
export function splitLocationText(text: string): string[] {
  const out: string[] = [];
  for (const seg of text.split(SEGMENT_SPLIT_RE)) {
    const s = seg.trim();
    if (!s) continue;
    // "Berlin/Munich", "US/Canada" (no spaces): split only when no side is a remote marker or contains digits.
    if (s.includes('/') && !/\d/.test(s)) {
      const sides = s.split('/').map((x) => x.trim());
      if (sides.length > 1 && sides.every((x) => /\p{L}{2,}/u.test(x) && !MARKER_WORD_RE.test(x))) {
        out.push(...sides.filter(Boolean));
        continue;
      }
    }
    out.push(s);
  }
  return out;
}

/** Remove a trailing standalone code: "New York NY" → ["New York", "NY"], "Sydney NSW" → ["Sydney", "NSW"]. */
function splitTrailingCode(part: string): string[] {
  const m = /^(.*\p{L}.*?)\s+([A-Z]{2,3}|D\.C\.)$/u.exec(part);
  if (!m) return [part];
  const code = m[2].replace(/\./g, '');
  const g = geo();
  if (g.usCaAuCodes.has(code) || matchCountry(code)) return [m[1].trim(), code];
  return [part];
}

/** Comma/dash/parenthesis separated parts, most specific first. */
function splitParts(text: string): string[] {
  const s = text.replace(/[([{]([^)\]}]*)[)\]}]/g, ', $1, ');
  const parts: string[] = [];
  for (const p of s.split(/\s*,\s*/)) {
    for (const q of p.split(/\s+[-–—]\s+/)) {
      const t = q.replace(/^[\s\-–—.:]+|[\s\-–—:]+$/g, '').replace(/\s+/g, ' ').trim();
      if (t && /\p{L}/u.test(t)) parts.push(t);
    }
  }
  if (parts.length) {
    const last = parts.pop()!;
    parts.push(...splitTrailingCode(last));
  }
  return parts;
}

/* ------------------------------------------------------------------ */
/* Postal codes                                                        */
/* ------------------------------------------------------------------ */

interface PostalCand {
  value: string;
  /** Country implied by an unambiguous format (UK, Canada, Netherlands). */
  implies: string | null;
}

const POSTAL_PATTERNS: { re: RegExp; implies: string | null }[] = [
  { re: /\b(GIR ?0AA|[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2})\b/g, implies: 'GB' },
  { re: /\b([ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z] ?\d[ABCEGHJ-NPRSTV-Z]\d)\b/g, implies: 'CA' },
  { re: /\b(\d{4} ?[A-Z]{2})\b/g, implies: 'NL' },
  { re: /(?<![\d-])(\d{5}-\d{3}|\d{5}-\d{4}|\d{3}-\d{4}|\d{4}-\d{3}|\d{2}-\d{3}|\d{3} \d{2}(?!\d)|\d{3,7})(?![\d-])/g, implies: null },
];

function extractPostals(text: string): { text: string; postals: PostalCand[] } {
  if (!/\d/.test(text)) return { text, postals: [] };
  const postals: { value: string; implies: string | null; at: number }[] = [];
  let s = text;
  for (const { re, implies } of POSTAL_PATTERNS) {
    s = s.replace(re, (m, v: string, offset: number) => {
      postals.push({ value: v, implies, at: offset });
      return ' '.repeat(m.length);
    });
  }
  // Remaining tokens with digits (street numbers, "Floor 5") are not place names.
  s = s.replace(/\S*\d\S*/g, ' ').replace(/\s+/g, ' ').trim();
  postals.sort((a, b) => a.at - b.at);
  return { text: s, postals: postals.map(({ value, implies }) => ({ value, implies })) };
}

function normalizePostal(value: string, cc: string | null): string {
  const v = value.toUpperCase().replace(/\s+/g, ' ').trim();
  if ((cc === 'GB' || cc === 'CA') && !v.includes(' ') && v.length > 4) return `${v.slice(0, -3)} ${v.slice(-3)}`;
  return v;
}

function choosePostal(cands: PostalCand[], cc: string | null): string | null {
  const g = geo();
  for (let i = cands.length - 1; i >= 0; i--) {
    const v = normalizePostal(cands[i].value, cc);
    if (cc) {
      const re = g.postal.get(cc);
      if (re && re.test(v)) return v;
      continue;
    }
    if (cands[i].implies || v.replace(/\D/g, '').length >= 4) return v;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Dataset lookups                                                     */
/* ------------------------------------------------------------------ */

interface CityHit {
  city: City;
  by: 'primary' | 'alias';
}

function pickCity(ids: number[] | undefined, cc: string | null, a1: Admin1 | null): City | null {
  if (!ids) return null;
  const { cities } = geo();
  for (const i of ids) {
    const c = cities[i];
    if (cc && c.cc !== cc) continue;
    if (a1 && (c.cc !== a1.cc || c.a1 !== a1.code)) continue;
    return c;
  }
  return null;
}

const METRO_PREFIX_RE = /^greater\s+/i;
const METRO_SUFFIX_RE = /\s+(?:metropolitan\s+(?:area|region)|metro(?:politan)?\s+area|metroplex|metro|bay\s+area|city\s+region|area|region)$/i;

function cityFor(part: string, cc: string | null, a1: Admin1 | null, depth = 0): CityHit | null {
  const k = ffold(part);
  if (!k) return null;
  const g = geo();
  // "PA", "DE", "ON" written in capitals are codes, not the towns Pa (BF) or De; aliases (NYC, SF) still apply.
  const codeLike = /^[A-Z]{2,3}$/.test(part.trim());
  const primary = codeLike ? null : pickCity(g.cityPrimary.get(k), cc, a1);
  if (primary) return { city: primary, by: 'primary' };
  const alias = pickCity(g.cityAlias.get(k), cc, a1);
  if (alias) return { city: alias, by: 'alias' };
  if (depth > 1) return null;
  // "Greater Boston Area" → "Boston"; "Dallas-Fort Worth Metroplex" → "Dallas".
  const stripped = part.replace(METRO_PREFIX_RE, '').replace(METRO_SUFFIX_RE, '').trim();
  if (stripped && stripped !== part) {
    const hit = cityFor(stripped, cc, a1, depth + 1);
    if (hit) return { city: hit.city, by: 'alias' };
  }
  if (/[-–]/.test(part)) {
    const first = part.split(/\s*[-–]\s*/)[0];
    if (first && first !== part) {
      const hit = cityFor(first, cc, a1, depth + 1);
      if (hit) return { city: hit.city, by: 'alias' };
    }
  }
  return null;
}

interface StateHit {
  a1: Admin1;
  score: number;
  by: 'name' | 'code';
}

function statesFor(part: string, cc: string | null): StateHit[] {
  const g = geo();
  const out: StateHit[] = [];
  const k = ffold(part);
  for (const a of g.admin1ByName.get(k) ?? []) {
    if (cc && a.cc !== cc) continue;
    out.push({ a1: a, score: 2.6, by: 'name' });
    if (out.length >= 3) break;
  }
  const trimmed = part.trim();
  if (/^[A-Za-z]{2,3}$|^[A-Za-z]\.[A-Za-z]\.?$/.test(trimmed)) {
    const code = trimmed.replace(/\./g, '').toUpperCase();
    if (cc) {
      const a = g.admin1ByCode.get(`${cc}:${code}`);
      if (a && !out.some((o) => o.a1 === a)) out.push({ a1: a, score: 2.0, by: 'code' });
    } else {
      // GA/PA/MA… read as US states before the (rarer in job data) countries Gabon/Panama/Morocco.
      const bonus = US_STATE_FIRST_CODES.has(code) ? 0.3 : 0;
      for (const a of g.usCaAuCodes.get(code) ?? []) if (!out.some((o) => o.a1 === a)) out.push({ a1: a, score: 2.0 + bonus, by: 'code' });
    }
  }
  return out;
}

function countyFor(part: string, cc: string | null, a1: Admin1 | null): { name: string; cc: string; a1: string } | null {
  if (!cc && !a1) return null;
  const g = geo();
  for (const i of g.admin2ByName.get(ffold(part)) ?? []) {
    const a = g.admin2[i];
    if (cc && a.cc !== cc) continue;
    if (a1 && (a.cc !== a1.cc || a.a1 !== a1.code)) continue;
    return { name: a.name, cc: a.cc, a1: a.a1 };
  }
  return null;
}

const NOT_A_PLACE_RE = /^(?:area|region|metro|city|town|county|district|state|province|country|location|site|team|n|na|none|null|unknown|various|ok)$/i;

function looksLikePlace(part: string): boolean {
  if (part.length < 2 || part.length > 40) return false;
  if (/^[A-Z]{2,3}$/.test(part) || /\d/.test(part)) return false;
  if (NOT_A_PLACE_RE.test(part.trim())) return false;
  return part.split(/\s+/).length <= 5 && /\p{L}{2,}/u.test(part);
}

/* ------------------------------------------------------------------ */
/* Resolution                                                          */
/* ------------------------------------------------------------------ */

interface Cand {
  score: number;
  /** Every part matched a dataset entity (no leftover/unknown text). */
  strict: boolean;
  /** Matched only by bare codes (never used as a list element). */
  byCodeOnly: boolean;
  cc: string | null;
  a1: Admin1 | null;
  city: City | null;
  cityText: string | null;
  county: string | null;
}

const STATE_FIRST_COUNTRIES = new Set(['US', 'CA', 'AU']);

/** Best (city, state, country) reading of parts ordered most-specific → least-specific. */
function resolveHierarchy(parts: string[], hintCC: string | null): Cand | null {
  const n = parts.length;
  if (!n) return null;
  let best: Cand | null = null;
  const consider = (c: Cand) => {
    if (!best || c.score > best.score) best = c;
  };
  const last = parts[n - 1];
  const cm = matchCountry(last);
  const countryOpts: ({ cc: string; score: number; by: 'name' | 'code' } | null)[] = [null];
  if (cm) {
    let score = cm.by === 'name' ? 3 : 2;
    if (hintCC && cm.country.code !== hintCC) score -= 1;
    if (cm.by === 'code' && US_STATE_FIRST_CODES.has(last.trim().toUpperCase())) score -= 0.3;
    countryOpts.unshift({ cc: cm.country.code, score, by: cm.by });
  }
  // Implicit-country penalty: a city/state outside the source's guaranteed country.
  const offHint = (cc: string | null, explicit: boolean) => (hintCC && cc && cc !== hintCC && !explicit ? -2.5 : 0);

  for (const co of countryOpts) {
    const rest = co ? parts.slice(0, -1) : parts;
    const cc = co?.cc ?? hintCC;
    if (!rest.length) {
      // Country only — "England"/"Scotland" are also GB subdivisions.
      const a1 = co && co.by === 'name' ? statesFor(last, co.cc).find((s) => s.by === 'name')?.a1 ?? null : null;
      consider({ score: co!.score + (a1 ? 0.3 : 0), strict: true, byCodeOnly: co!.by === 'code', cc: co!.cc, a1, city: null, cityText: null, county: null });
      continue;
    }
    const sPart = rest[rest.length - 1];
    for (const so of [...statesFor(sPart, cc), null]) {
      const rest2 = so ? rest.slice(0, -1) : rest;
      const scc = so?.a1.cc ?? cc;
      const base = (co?.score ?? 0) + (so?.score ?? 0);
      const codeOnly = (!co || co.by === 'code') && (!so || so.by === 'code');
      if (!rest2.length) {
        if (!so) continue;
        let s = base + offHint(so.a1.cc, !!co);
        if (so.by === 'name') {
          // A same-named city outside this state ("Washington" → WA, not D.C.) favours the state.
          const sameName = cityFor(sPart, so.a1.cc, null);
          if (!sameName || sameName.city.a1 !== so.a1.code) s += sameName ? 1.0 : 0.4;
          // LinkedIn style "New York, United States" / "Quebec, Canada" = the state/province.
          if (co && STATE_FIRST_COUNTRIES.has(so.a1.cc)) s += 1.2;
        }
        consider({ score: s, strict: true, byCodeOnly: codeOnly, cc: so.a1.cc, a1: so.a1, city: null, cityText: null, county: null });
        continue;
      }
      const cPart = rest2[rest2.length - 1];
      const extra = rest2.length - 1;
      const hit = cityFor(cPart, scc, so?.a1 ?? null);
      if (hit) {
        const s = base + (hit.by === 'primary' ? 3 : 2.6) + Math.log10(hit.city.pop + 10) * 0.08 - extra * 0.3 + offHint(hit.city.cc, !!co);
        consider({ score: s, strict: extra === 0, byCodeOnly: false, cc: hit.city.cc, a1: so?.a1 ?? cityAdmin1(hit.city) ?? null, city: hit.city, cityText: null, county: null });
        continue;
      }
      const county = countyFor(cPart, scc, so?.a1 ?? null);
      if (county) {
        const a1 = so?.a1 ?? geo().admin1ByKey.get(`${county.cc}.${county.a1}`) ?? null;
        consider({ score: base + 2.2 - extra * 0.3 + offHint(county.cc, !!co), strict: extra === 0, byCodeOnly: false, cc: county.cc, a1, city: null, cityText: null, county: county.name });
        continue;
      }
      const ccOut = so?.a1.cc ?? co?.cc ?? hintCC ?? null;
      if ((so || co) && looksLikePlace(cPart)) {
        // Small place not in the dataset, but the structure is clear: keep the published name.
        consider({ score: base + 0.4 - extra * 0.3, strict: false, byCodeOnly: false, cc: ccOut, a1: so?.a1 ?? null, city: null, cityText: cPart, county: null });
      } else {
        consider({ score: base - 1.5 - extra * 0.3, strict: false, byCodeOnly: false, cc: ccOut, a1: so?.a1 ?? null, city: null, cityText: null, county: null });
      }
    }
  }
  return best;
}

/** Resolve parts into one location, or several when the parts are a list ("London, Paris, Berlin"). */
function resolveParts(parts: string[], hintCC: string | null): Cand[] {
  const h = resolveHierarchy(parts, hintCC);
  if (!h || h.strict || parts.length < 2) return h ? [h] : [];
  // Country-first order: "Germany, Berlin".
  if (matchCountry(parts[0])?.by === 'name') {
    const r = resolveHierarchy([...parts].reverse(), hintCC);
    if (r?.strict) return [r];
  }
  // A list of peers: every part resolves on its own by name (bare codes are hierarchy, not list items).
  const codeLike = (p: string) => /^[A-Za-z.]{2,4}$/.test(p.trim()) && matchCountry(p)?.by !== 'name';
  if (parts.some(codeLike)) return [h];
  const items = parts.map((p) => resolveHierarchy([p], hintCC));
  if (items.every((c): c is Cand => !!c && c.strict && !c.byCodeOnly && c.score > 2)) {
    const out: Cand[] = [];
    for (const c of items) {
      const prev = out[out.length - 1];
      // "Paris, France, London, UK" → drop the country that only qualifies the previous city.
      if (prev && !c.city && !c.a1 && prev.cc === c.cc) continue;
      out.push(c);
    }
    return out;
  }
  return [h];
}

/* ------------------------------------------------------------------ */
/* Segment → JobLocation[]                                             */
/* ------------------------------------------------------------------ */

/** Bay-Area-style names that denote a region of a state rather than a city. */
const SPECIAL_AREAS: Record<string, { cc: string; state: string }> = {
  'bay area': { cc: 'US', state: 'CA' },
  'silicon valley': { cc: 'US', state: 'CA' },
  'socal': { cc: 'US', state: 'CA' },
  'southern california': { cc: 'US', state: 'CA' },
  'northern california': { cc: 'US', state: 'CA' },
  'research triangle': { cc: 'US', state: 'NC' },
  'twin cities': { cc: 'US', state: 'MN' },
};

function emptyLocation(raw: string, isRemote: boolean, cc: string | null): JobLocation {
  return { raw, city: null, county: null, state: null, stateCode: null, country: countryName(cc), countryCode: cc, postalCode: null, isRemote };
}

function toLocation(raw: string, c: Cand, postal: string | null, isRemote: boolean): JobLocation {
  const a1 = c.a1 ?? (c.city ? cityAdmin1(c.city) ?? null : null);
  return {
    raw,
    city: c.city?.name ?? c.cityText ?? null,
    county: c.county ?? (c.city ? cityCounty(c.city) : null),
    state: a1?.name ?? null,
    stateCode: a1?.iso ?? null,
    country: countryName(c.cc),
    countryCode: c.cc,
    postalCode: postal,
    isRemote,
  };
}

/** "US-CA-San Jose", "USA-NY-New York", "IND-Bangalore" (Workday-style prefixes). */
function workdayParts(text: string): string[] | null {
  let m = /^([A-Z]{2,3})\s*-\s*([A-Z0-9]{1,3})\s*-\s*(\p{L}.*)$/u.exec(text);
  if (m && matchCountry(m[1])) return [...splitParts(m[3]), m[2], m[1]];
  m = /^([A-Z]{2,3})\s*-\s*(\p{L}[\p{L} .'’]+)$/u.exec(text);
  if (m && matchCountry(m[1]) && !matchCountry(m[2])) return [...splitParts(m[2]), m[1]];
  return null;
}

const REGION_MEMO = new Map<string, boolean>();
function isRegionName(part: string): boolean {
  let v = REGION_MEMO.get(part);
  if (v === undefined) {
    if (REGION_MEMO.size > 20_000) REGION_MEMO.clear();
    v = !!findRegion(part);
    REGION_MEMO.set(part, v);
  }
  return v;
}

function parseSegment(raw: string, hintCC: string | null): JobLocation[] {
  const mk = extractMarkers(raw);
  const isRemote = (mk.remote || mk.worldwide) && !mk.hybrid;
  const rest = mk.rest;
  // "Worldwide"/"Anywhere" with nothing else: no country (even on a per-country source).
  if (!rest) return [emptyLocation(raw, isRemote, mk.worldwide ? null : hintCC)];

  const special = SPECIAL_AREAS[ffold(rest)];
  if (special) {
    const a1 = geo().admin1ByCode.get(`${special.cc}:${special.state}`) ?? null;
    return [toLocation(raw, { score: 0, strict: true, byCodeOnly: false, cc: special.cc, a1, city: null, cityText: null, county: null }, null, isRemote)];
  }

  const { text, postals } = extractPostals(rest);
  // Region names ("EMEA", "APAC", "Europe") are eligibility areas, not places: never resolve them
  // as towns (Apac is also a town in Uganda). remote.ts reads them from the raw text.
  const parts = (workdayParts(text) ?? splitParts(text)).filter((p) => !isRegionName(p));
  const implied = postals.find((p) => p.implies)?.implies ?? null;
  if (!parts.length) {
    const cc = hintCC ?? implied;
    const loc = emptyLocation(raw, isRemote, cc);
    loc.postalCode = choosePostal(postals, cc);
    return [loc];
  }
  const cands = resolveParts(parts, hintCC ?? implied);
  if (!cands.length || cands.every((c) => !c.cc && !c.city && !c.cityText && !c.a1)) {
    return [emptyLocation(raw, isRemote, mk.worldwide ? null : hintCC)];
  }
  return cands.map((c) => toLocation(raw, c, cands.length === 1 ? choosePostal(postals, c.cc) : null, isRemote));
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

const MEMO = new Map<string, JobLocation[]>();
const MEMO_MAX = 50_000;

/** Parse one raw location string (may yield several locations). */
export function parseLocationText(text: string, hintCountry: string | null = null): JobLocation[] {
  const hint = hintCountry ? hintCountry.toUpperCase() : null;
  const key = `${hint ?? ''}\u0001${text}`;
  let res = MEMO.get(key);
  if (!res) {
    res = [];
    for (const seg of splitLocationText(text.replace(/\s+/g, ' ').trim())) res.push(...parseSegment(seg, hint));
    if (MEMO.size >= MEMO_MAX) MEMO.clear();
    MEMO.set(key, res);
  }
  return res.map((l) => ({ ...l }));
}

function sameLocation(a: JobLocation, b: JobLocation): boolean {
  return (
    a.city === b.city && a.state === b.state && a.countryCode === b.countryCode && a.postalCode === b.postalCode &&
    a.county === b.county && a.isRemote === b.isRemote && (a.city !== null || a.state !== null || a.countryCode !== null || a.raw === b.raw)
  );
}

/**
 * Parse every raw location string of a job. Structured hints from the source
 * fill gaps: the country hint constrains ambiguous names, and when no text is
 * given a location is built from the hints alone.
 */
export function parseLocations(texts: string[], hints: ParseLocationHints = {}): JobLocation[] {
  const hintCC = hints.countryCode && /^[A-Za-z]{2}$/.test(hints.countryCode) ? hints.countryCode.toUpperCase() : null;
  const out: JobLocation[] = [];
  for (const t of texts) {
    if (typeof t !== 'string' || !t.trim()) continue;
    for (const loc of parseLocationText(t, hintCC)) if (!out.some((o) => sameLocation(o, loc))) out.push(loc);
  }
  const hasHints = !!(hints.city || hints.state || hints.postalCode);
  if (!out.length && (hintCC || hasHints)) {
    const text = [hints.postalCode, hints.city, hints.state].filter(Boolean).join(', ');
    const parsed = text ? parseLocationText(text, hintCC) : [];
    const loc = parsed[0] ?? emptyLocation(text, false, hintCC);
    loc.raw = [hints.city, hints.state, countryName(hintCC)].filter(Boolean).join(', ') || loc.raw;
    if (!loc.city && hints.city) loc.city = hints.city.trim();
    if (!loc.postalCode && hints.postalCode) loc.postalCode = hints.postalCode.trim().toUpperCase();
    if (!loc.countryCode && hintCC) {
      loc.countryCode = hintCC;
      loc.country = countryName(hintCC);
    }
    out.push(loc);
  } else if (out.length === 1 && hasHints) {
    // One location + structured parts from the source: fill only what is missing.
    const loc = out[0];
    if (!loc.postalCode && hints.postalCode) loc.postalCode = hints.postalCode.trim().toUpperCase();
    if (!loc.city && hints.city && !loc.isRemote) loc.city = hints.city.trim();
  }
  return out;
}
