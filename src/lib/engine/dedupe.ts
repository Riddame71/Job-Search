/**
 * Duplicate detection across sources (PRD §13).  OWNER: search-engine agent (L2).
 *
 * Two copies are merged only with high confidence:
 *   same normalized company AND same normalized title AND one of
 *     - a shared canonical posting/apply URL, or
 *     - a shared external id, or
 *     - compatible locations + description similarity ≥ 0.5 (+ posting dates
 *       within 45 days of each other).
 * Copies from the SAME source are never merged (different external ids are
 * different postings), and the location check runs against every member of a
 * group, so "Berlin" and "Munich" vacancies never end up together through a
 * country-only copy.
 *
 * The merged job keeps every SourceRef and id, prefers the employer/ATS copy
 * (and its apply URL), the earliest publication date and the richest
 * description. Client-safe, O(n) with bucketing.
 */
import type { Job, JobLocation, RemoteScope, SourceRef, VisaInfo } from '@/lib/types';
import { foldText, tokenizeTitle } from '@/lib/search/normalize-title';
import { getRegion } from '@/lib/geo/regions';
import { canonicalUrl, isSpecificUrl } from './url';

export interface MergeOptions {
  /** Higher = preferred as the primary copy (e.g. 2 for employer ATS sources). */
  sourceRank?: (sourceId: string) => number;
}

/** Description similarity threshold for the location+description rule. */
export const DESCRIPTION_SIMILARITY_THRESHOLD = 0.5;
const MAX_POSTED_GAP_MS = 45 * 86_400_000;
const MIN_WORDS_FOR_SIMILARITY = 12;

/* ------------------------------------------------------------------ */
/* Normalization                                                       */
/* ------------------------------------------------------------------ */

const LEGAL_SUFFIXES = new Set([
  'inc', 'incorporated', 'llc', 'llp', 'lp', 'ltd', 'limited', 'corp', 'corporation', 'co', 'company',
  'gmbh', 'ag', 'se', 'sa', 'sas', 'sarl', 'srl', 'spa', 'bv', 'nv', 'plc', 'pty', 'pvt', 'private',
  'oy', 'oyj', 'ab', 'as', 'asa', 'aps', 'kk', 'kg', 'ug', 'pte', 'sdn', 'bhd', 'and',
]);

const companyCache = new Map<string, string>();

/** "Stripe, Inc." → "stripe"; "The Home Depot" → "home depot"; "X GmbH & Co. KG" → "x". */
export function normalizeCompany(name: string): string {
  const hit = companyCache.get(name);
  if (hit !== undefined) return hit;
  const tokens = foldText(name ?? '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  while (tokens.length > 1 && tokens[0] === 'the') tokens.shift();
  while (tokens.length > 1 && LEGAL_SUFFIXES.has(tokens[tokens.length - 1])) tokens.pop();
  const out = tokens.join(' ');
  if (companyCache.size > 20_000) companyCache.clear();
  companyCache.set(name, out);
  return out;
}

const WORKPLACE_WORDS = new Set(['remote', 'remotely', 'hybrid', 'onsite', 'on', 'site', 'wfh', 'anywhere', 'worldwide', 'global', 'fully', 'full', 'work', 'from', 'home', 'only', 'based']);

function placeWords(job: Job): Set<string> {
  const words = new Set<string>();
  const add = (s: string | null | undefined) => {
    if (!s) return;
    for (const w of foldText(s).split(/[^\p{L}\p{N}]+/u)) if (w) words.add(w);
  };
  for (const l of job.locations) {
    add(l.city);
    add(l.state);
    add(l.stateCode);
    add(l.country);
    add(l.countryCode);
    add(l.county);
  }
  add(job.locationText);
  return words;
}

/**
 * Normalized title for duplicate keys: title tokens without trailing segments
 * that only name the workplace or the job's own location ("Product Manager (Remote)",
 * "Product Manager - Berlin").
 */
export function dedupeTitleKey(job: Job): string {
  const t = tokenizeTitle(job.title ?? '');
  if (t.segments.length <= 1) return t.tokens.join(' ');
  let places: Set<string> | null = null;
  const kept = t.segments.filter((seg, i) => {
    if (i === 0) return true;
    places ??= placeWords(job);
    const p = places;
    return !seg.every((w) => WORKPLACE_WORDS.has(w) || p.has(w));
  });
  return kept.flat().join(' ');
}

/* ------------------------------------------------------------------ */
/* Similarity helpers                                                  */
/* ------------------------------------------------------------------ */

const STOPWORDS = new Set(
  'the and for with you your our are will have this that from they their about into who what when where which while also can all any not but has was were been more other such than then them these those its it’s it is be to of in on at by or as an a we us'.split(' '),
);

const wordSetCache = new WeakMap<Job, Set<string>>();

function descriptionWords(job: Job): Set<string> {
  const hit = wordSetCache.get(job);
  if (hit) return hit;
  const set = new Set<string>();
  const text = foldText((job.descriptionText ?? '').slice(0, 8000));
  const re = /[\p{L}\p{N}]{3,}/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && set.size < 500) {
    if (!STOPWORDS.has(m[0])) set.add(m[0]);
  }
  wordSetCache.set(job, set);
  return set;
}

/** Containment similarity |A∩B| / min(|A|,|B|); 0 when either description is too short to judge. */
export function descriptionSimilarity(a: Job, b: Job): number {
  const wa = descriptionWords(a);
  const wb = descriptionWords(b);
  const small = wa.size <= wb.size ? wa : wb;
  const large = small === wa ? wb : wa;
  if (small.size < MIN_WORDS_FOR_SIMILARITY) return 0;
  let shared = 0;
  for (const w of small) if (large.has(w)) shared++;
  return shared / small.size;
}

const norm = (s: string | null | undefined) => (s ? foldText(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim() : '');

/* ------------------------------------------------------------------ */
/* Per-job features (computed once per immutable job object)            */
/* ------------------------------------------------------------------ */

/** Normalized physical place of a job location. */
interface PlaceKey {
  cc: string | null;
  city: string;
  stateCode: string;
  state: string;
  raw: string;
}

interface Features {
  /** `${company}|${title}` bucket key ('' when either is missing → never merged). */
  key: string;
  sourceIds: string[];
  urls: string[];
  externalIds: string[];
  /** Physical (non-remote) locations. */
  places: PlaceKey[];
  remote: boolean;
  scope: RemoteScope;
  scopeCountries: Set<string> | null;
  locationText: string;
  posted: number | null;
  /** Normalized city names of the physical locations. */
  cityNames: string[];
  /** Every physical location names a city (enables the per-bucket city index). */
  cityOnly: boolean;
}

const UNKNOWN_SCOPE: RemoteScope = { type: 'unknown', countries: [], regions: [], raw: null };
const FEATURES = new WeakMap<Job, Features>();

function jobSourceIds(job: Job): string[] {
  const ids = new Set<string>([job.sourceId]);
  for (const s of job.sources ?? []) ids.add(s.sourceId);
  return [...ids];
}

function jobUrls(job: Job): string[] {
  const out = new Set<string>();
  const add = (u: string | null | undefined) => {
    const c = canonicalUrl(u);
    if (isSpecificUrl(c)) out.add(c);
  };
  add(job.url);
  add(job.applyUrl);
  for (const s of job.sources ?? []) {
    add(s.url);
    add(s.applyUrl);
  }
  return [...out];
}

function jobExternalIds(job: Job): string[] {
  const out = new Set<string>();
  const add = (id: string | null | undefined) => {
    const v = (id ?? '').trim();
    if (v.length >= 5) out.add(v);
  };
  add(job.externalId);
  for (const s of job.sources ?? []) add(s.externalId);
  return [...out];
}

function placeKey(l: JobLocation): PlaceKey {
  return {
    cc: l.countryCode ? l.countryCode.toUpperCase() : null,
    city: norm(l.city),
    stateCode: (l.stateCode ?? '').toUpperCase(),
    state: norm(l.state),
    raw: norm(l.raw),
  };
}

function features(job: Job): Features {
  let f = FEATURES.get(job);
  if (f) return f;
  const company = normalizeCompany(job.company ?? '');
  const title = dedupeTitleKey(job);
  const posted = job.postedAt ? Date.parse(job.postedAt) : NaN;
  const places = (job.locations ?? []).filter((l) => !l.isRemote && (l.countryCode || l.city || l.state)).map(placeKey);
  f = {
    key: company && title ? `${company}|${title}` : '',
    sourceIds: jobSourceIds(job),
    urls: jobUrls(job),
    externalIds: jobExternalIds(job),
    places,
    remote: job.remoteType === 'remote',
    scope: job.remoteScope ?? UNKNOWN_SCOPE,
    scopeCountries: null,
    locationText: norm(job.locationText),
    posted: Number.isNaN(posted) ? null : posted,
    cityNames: [...new Set(places.map((p) => p.city).filter(Boolean))],
    cityOnly: places.length > 0 && places.every((p) => p.city !== ''),
  };
  FEATURES.set(job, f);
  return f;
}

/* ------------------------------------------------------------------ */
/* Compatibility rules                                                  */
/* ------------------------------------------------------------------ */

function placesCompatible(x: PlaceKey, y: PlaceKey): boolean {
  if (x.cc && y.cc && x.cc !== y.cc) return false;
  if (!x.cc || !y.cc) {
    if (x.city && y.city) return x.city === y.city;
    return x.raw !== '' && x.raw === y.raw;
  }
  if (x.city && y.city) return x.city === y.city;
  if (x.stateCode && y.stateCode) return x.stateCode === y.stateCode;
  if (x.state && y.state) return x.state === y.state;
  return true; // one side is less specific (country only)
}

function regionCountries(scope: RemoteScope): Set<string> {
  const out = new Set(scope.countries.map((c) => c.toUpperCase()));
  for (const id of scope.regions) for (const c of getRegion(id)?.countries ?? []) out.add(c.toUpperCase());
  return out;
}

function scopeCountries(f: Features): Set<string> {
  return (f.scopeCountries ??= regionCountries(f.scope));
}

function scopesCompatible(a: Features, b: Features): boolean {
  const sa = a.scope;
  const sb = b.scope;
  if (sa.type === 'unknown' || sb.type === 'unknown') return true;
  if (sa.type === 'worldwide' || sb.type === 'worldwide') return sa.type === sb.type;
  if (sa.type === 'regions' && sb.type === 'regions' && sa.regions.some((r) => sb.regions.includes(r))) return true;
  const cb = scopeCountries(b);
  for (const c of scopeCountries(a)) if (cb.has(c)) return true;
  return false;
}

function featuresLocationsCompatible(fa: Features, fb: Features): boolean {
  const pa = fa.places;
  const pb = fb.places;
  if (!pa.length && !pb.length) {
    if (fa.remote && fb.remote) return scopesCompatible(fa, fb);
    return fa.locationText !== '' && fa.locationText === fb.locationText;
  }
  if (!pa.length || !pb.length) {
    // Only one side names a place: compatible when the other is remote within that country.
    const loose = pa.length ? fb : fa;
    const fixed = pa.length ? pa : pb;
    if (!loose.remote || loose.scope.type === 'unknown' || loose.scope.type === 'worldwide') return false;
    const countries = scopeCountries(loose);
    return fixed.some((l) => !!l.cc && countries.has(l.cc));
  }
  return pa.some((x) => pb.some((y) => placesCompatible(x, y)));
}

/** Could these two copies describe the same place of work? */
export function locationsCompatible(a: Job, b: Job): boolean {
  return featuresLocationsCompatible(features(a), features(b));
}

/* ------------------------------------------------------------------ */
/* Pair cache (jobs are immutable: a pair's verdict never changes)      */
/* ------------------------------------------------------------------ */

const PAIR_COMPAT = 1; // locations + dates compatible
const PAIR_SIMILAR = 2; // descriptions similar enough
const PAIR_SIM_KNOWN = 4;
const PAIRS = new WeakMap<Job, WeakMap<Job, number>>();

function pairBits(a: Job, b: Job): number | undefined {
  return PAIRS.get(a)?.get(b) ?? PAIRS.get(b)?.get(a);
}

function setPairBits(a: Job, b: Job, bits: number): void {
  let m = PAIRS.get(a);
  if (!m) PAIRS.set(a, (m = new WeakMap()));
  m.set(b, bits);
}

function weakCompatible(a: Job, b: Job): boolean {
  let bits = pairBits(a, b);
  if (bits === undefined) {
    const fa = features(a);
    const fb = features(b);
    const datesOk = fa.posted === null || fb.posted === null || Math.abs(fa.posted - fb.posted) <= MAX_POSTED_GAP_MS;
    bits = datesOk && featuresLocationsCompatible(fa, fb) ? PAIR_COMPAT : 0;
    setPairBits(a, b, bits);
  }
  return (bits & PAIR_COMPAT) !== 0;
}

function similar(a: Job, b: Job): boolean {
  let bits = pairBits(a, b) ?? 0;
  if (!(bits & PAIR_SIM_KNOWN)) {
    bits |= PAIR_SIM_KNOWN | (descriptionSimilarity(a, b) >= DESCRIPTION_SIMILARITY_THRESHOLD ? PAIR_SIMILAR : 0);
    setPairBits(a, b, bits);
  }
  return (bits & PAIR_SIMILAR) !== 0;
}

/* ------------------------------------------------------------------ */
/* Grouping                                                            */
/* ------------------------------------------------------------------ */

interface Group {
  /** Creation order within its bucket (first passing group wins). */
  order: number;
  members: Job[];
  sourceIds: Set<string>;
  urls: Set<string>;
  externalIds: Set<string>;
}

/**
 * Groups sharing a company|title key, with indexes so a job only checks the
 * groups it could join: strong matches (URL / external id) and, for
 * city-specific jobs, groups in the same city or groups without any
 * city-specific member. (A member whose places all name other cities can
 * never be location-compatible, and the weak rule needs EVERY member.)
 */
interface Bucket {
  groups: Group[];
  byUrl: Map<string, Group[]>;
  byExtId: Map<string, Group[]>;
  byCity: Map<string, Group[]>;
  /** Groups without a city-specific member. */
  vague: Set<Group>;
}

function pushTo(map: Map<string, Group[]>, key: string, g: Group): void {
  const list = map.get(key);
  if (!list) map.set(key, [g]);
  else if (list[list.length - 1] !== g) list.push(g);
}

function indexMember(b: Bucket, g: Group, f: Features, isFirst: boolean): void {
  for (const u of f.urls) pushTo(b.byUrl, u, g);
  for (const e of f.externalIds) pushTo(b.byExtId, e, g);
  if (f.cityOnly) {
    for (const c of f.cityNames) pushTo(b.byCity, c, g);
    b.vague.delete(g);
  } else if (isFirst) {
    b.vague.add(g);
  }
}

function newGroup(b: Bucket | null, job: Job, f: Features): Group {
  const g: Group = { order: b ? b.groups.length : 0, members: [job], sourceIds: new Set(f.sourceIds), urls: new Set(f.urls), externalIds: new Set(f.externalIds) };
  if (b) {
    b.groups.push(g);
    indexMember(b, g, f, true);
  }
  return g;
}

function addMember(b: Bucket, g: Group, job: Job, f: Features): void {
  g.members.push(job);
  for (const s of f.sourceIds) g.sourceIds.add(s);
  for (const u of f.urls) g.urls.add(u);
  for (const e of f.externalIds) g.externalIds.add(e);
  indexMember(b, g, f, false);
}

/** The first group (in creation order) the job can join, if any. */
function findGroup(b: Bucket, job: Job, f: Features): Group | undefined {
  if (!f.cityOnly) return b.groups.find((g) => canJoin(g, job, f));
  const cand = new Set<Group>();
  for (const u of f.urls) for (const g of b.byUrl.get(u) ?? []) cand.add(g);
  for (const e of f.externalIds) for (const g of b.byExtId.get(e) ?? []) cand.add(g);
  for (const c of f.cityNames) for (const g of b.byCity.get(c) ?? []) cand.add(g);
  for (const g of b.vague) cand.add(g);
  if (!cand.size) return undefined;
  return [...cand].sort((x, y) => x.order - y.order).find((g) => canJoin(g, job, f));
}

function canJoin(g: Group, job: Job, f: Features): boolean {
  for (const s of f.sourceIds) if (g.sourceIds.has(s)) return false;
  for (const u of f.urls) if (g.urls.has(u)) return true;
  for (const e of f.externalIds) if (g.externalIds.has(e)) return true;
  // Weak rule: compatible with EVERY member (no chaining through vague copies), similar to one.
  for (const m of g.members) if (!weakCompatible(m, job)) return false;
  return g.members.some((m) => similar(m, job));
}

/* ------------------------------------------------------------------ */
/* Merging                                                             */
/* ------------------------------------------------------------------ */

/** Constituent copies of merged jobs created here (lets mergeJobs() re-merge incrementally). */
const CONSTITUENTS = new WeakMap<Job, Job[]>();

function priority(job: Job, opts: MergeOptions): number {
  const rank = opts.sourceRank?.(job.sourceId) ?? 0;
  return rank * 1000 + (job.postedBy === 'employer' ? 100 : 0) + (job.descriptionTruncated ? 0 : 50) + Math.min(49, (job.descriptionText?.length ?? 0) / 500);
}

function descriptionScore(job: Job): number {
  return (job.descriptionTruncated ? 0 : 1_000_000) + (job.descriptionText?.length ?? 0) + (job.descriptionHtml ? 1 : 0);
}

function earliest(values: (string | null)[]): string | null {
  let best: string | null = null;
  let bestT = Infinity;
  for (const v of values) {
    if (!v) continue;
    const t = Date.parse(v);
    if (!Number.isNaN(t) && t < bestT) {
      bestT = t;
      best = v;
    }
  }
  return best;
}

function latest(values: (string | null)[]): string | null {
  let best: string | null = null;
  let bestT = -Infinity;
  for (const v of values) {
    if (!v) continue;
    const t = Date.parse(v);
    if (!Number.isNaN(t) && t > bestT) {
      bestT = t;
      best = v;
    }
  }
  return best;
}

function union<T>(lists: T[][]): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    for (const v of list ?? []) {
      const k = typeof v === 'string' ? v.toLowerCase() : JSON.stringify(v);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(v);
    }
  }
  return out;
}

/** Conflicting sponsorship statements never become 'offered'. */
function mergeVisa(members: Job[]): VisaInfo {
  const negative = members.find((m) => m.visa?.status === 'not_offered');
  if (negative) return negative.visa;
  const positive = members.find((m) => m.visa?.status === 'offered');
  if (positive) return positive.visa;
  return members[0].visa;
}

function mergeGroup(members: Job[], opts: MergeOptions): Job {
  const sorted = [...members].sort((a, b) => priority(b, opts) - priority(a, opts));
  const primary = sorted[0];
  const first = <T>(get: (j: Job) => T | null | undefined): T | null => {
    for (const j of sorted) {
      const v = get(j);
      if (v !== null && v !== undefined && v !== '') return v;
    }
    return null;
  };
  const richest = [...members].sort((a, b) => descriptionScore(b) - descriptionScore(a))[0];

  // Apply link: the employer/ATS copy when one exists (PRD §13), else the primary's.
  const ranked = opts.sourceRank ? sorted.filter((j) => (opts.sourceRank?.(j.sourceId) ?? 0) > 0) : [];
  const employerCopy = ranked[0] ?? sorted.find((j) => j.postedBy === 'employer');
  const applyUrl = employerCopy ? (employerCopy.applyUrl ?? employerCopy.url) : (primary.applyUrl ?? first((j) => j.applyUrl));

  const sources: SourceRef[] = [];
  const seenRefs = new Set<string>();
  for (const j of sorted) {
    for (const s of j.sources?.length ? j.sources : []) {
      if (seenRefs.has(s.jobId)) continue;
      seenRefs.add(s.jobId);
      sources.push(s);
    }
  }
  const allIds = union(sorted.map((j) => (j.allIds?.length ? j.allIds : [j.id])));

  const structuredSalary = sorted.find((j) => j.salary && j.salary.origin === 'structured')?.salary;
  const experienceFrom = sorted.find((j) => j.experienceLevel && j.experienceLevelOrigin === 'structured') ?? sorted.find((j) => j.experienceLevel);
  const withLocations = primary.locations.length ? primary : sorted.find((j) => j.locations.length) ?? primary;
  const withScope = primary.remoteScope.type !== 'unknown' ? primary : sorted.find((j) => j.remoteScope.type !== 'unknown') ?? primary;
  const signal = (key: 'relocation' | 'securityClearance' | 'equity') => sorted.find((j) => j[key]?.value !== null && j[key]?.value !== undefined)?.[key] ?? primary[key];
  const anyEmployer = members.some((m) => m.postedBy === 'employer');
  const anyAgency = members.some((m) => m.postedBy === 'agency');

  return {
    ...primary,
    companyLogo: first((j) => j.companyLogo),
    companyWebsite: first((j) => j.companyWebsite),
    companyDescription: first((j) => j.companyDescription),
    companyIndustry: first((j) => j.companyIndustry),
    companySize: first((j) => j.companySize),
    companyHeadquarters: first((j) => j.companyHeadquarters),
    department: first((j) => j.department),
    locationText: withLocations.locationText || primary.locationText,
    locations: withLocations.locations,
    remoteType: primary.remoteType !== 'unknown' ? primary.remoteType : (sorted.find((j) => j.remoteType !== 'unknown')?.remoteType ?? 'unknown'),
    remoteScope: withScope.remoteScope,
    employmentTypes: union(sorted.map((j) => j.employmentTypes)),
    experienceLevel: experienceFrom?.experienceLevel ?? null,
    experienceLevelOrigin: experienceFrom?.experienceLevelOrigin ?? null,
    yearsExperienceMin: first((j) => j.yearsExperienceMin),
    yearsExperienceMax: first((j) => j.yearsExperienceMax),
    noExperienceRequired: members.some((m) => m.noExperienceRequired),
    salary: primary.salary?.origin === 'structured' ? primary.salary : (structuredSalary ?? first((j) => j.salary)),
    postedAt: earliest(members.map((m) => m.postedAt)),
    updatedAt: latest(members.map((m) => m.updatedAt)),
    discoveredAt: earliest(members.map((m) => m.discoveredAt)) ?? primary.discoveredAt,
    applicationDeadline: first((j) => j.applicationDeadline),
    visa: mergeVisa(sorted),
    relocation: signal('relocation'),
    securityClearance: signal('securityClearance'),
    equity: signal('equity'),
    education: union(sorted.map((j) => j.education)),
    languages: union(sorted.map((j) => j.languages)),
    englishSpeaking: first((j) => j.englishSpeaking),
    descriptionHtml: richest.descriptionHtml,
    descriptionText: richest.descriptionText,
    descriptionTruncated: richest.descriptionTruncated,
    sections: hasSections(richest) ? richest.sections : (sorted.find(hasSections)?.sections ?? richest.sections),
    skills: union(sorted.map((j) => j.skills)),
    tags: union(sorted.map((j) => j.tags)),
    postedBy: anyEmployer ? 'employer' : anyAgency ? 'agency' : 'unknown',
    easyApply: first((j) => j.easyApply),
    applyUrl,
    sources,
    allIds,
  };
}

function hasSections(j: Job): boolean {
  const s = j.sections;
  return !!s && (s.responsibilities.length > 0 || s.requirements.length > 0 || s.benefits.length > 0 || s.preferred.length > 0 || !!s.about);
}

/**
 * Deduplicate a flat list of jobs (any order). Same id → the last copy wins
 * (keeping the first position). Single-member groups are returned as-is
 * (object identity preserved for memoization).
 */
export function dedupeJobs(jobs: Job[], opts: MergeOptions = {}): Job[] {
  const byId = new Map<string, Job>();
  for (const j of jobs) {
    if (!j || !j.id) continue;
    if (byId.has(j.id)) byId.delete(j.id); // keep the newest copy, moved to the end
    byId.set(j.id, j);
  }
  // Re-establish first-seen order with the newest copy.
  const order: Job[] = [];
  const placed = new Set<string>();
  for (const j of jobs) {
    if (!j || !j.id || placed.has(j.id)) continue;
    placed.add(j.id);
    order.push(byId.get(j.id)!);
  }

  const groups: Group[] = [];
  const buckets = new Map<string, Bucket>();
  for (const job of order) {
    const f = features(job);
    let bucket: Bucket | null = null;
    if (f.key) {
      bucket = buckets.get(f.key) ?? null;
      if (!bucket) {
        bucket = { groups: [], byUrl: new Map(), byExtId: new Map(), byCity: new Map(), vague: new Set() };
        buckets.set(f.key, bucket);
      }
      const target = findGroup(bucket, job, f);
      if (target) {
        addMember(bucket, target, job, f);
        continue;
      }
    }
    groups.push(newGroup(bucket, job, f));
  }

  return groups.map((g) => {
    if (g.members.length === 1) return g.members[0];
    // Same members (same objects) as last time → same merged object, so
    // downstream memoization (results, rendered cards) keeps working.
    const prev = MERGED.get(g.members[0]);
    if (prev && prev.sourceRank === opts.sourceRank && sameMembers(prev.members, g.members)) return prev.merged;
    const merged = mergeGroup(g.members, opts);
    CONSTITUENTS.set(merged, g.members.flatMap((m) => CONSTITUENTS.get(m) ?? [m]));
    MERGED.set(g.members[0], { members: g.members, sourceRank: opts.sourceRank, merged });
    return merged;
  });
}

/** Last merge result per group (keyed by the group's first member). */
const MERGED = new WeakMap<Job, { members: Job[]; sourceRank: MergeOptions['sourceRank']; merged: Job }>();

function sameMembers(a: Job[], b: Job[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/**
 * Merge incoming source results into an existing (deduplicated) list.
 * Same source+externalId (same id) → the incoming copy replaces the old one;
 * cross-source duplicates merge only with high confidence (see module doc).
 */
export function mergeJobs(existing: Job[], incoming: Job[], opts: MergeOptions = {}): Job[] {
  const incomingIds = new Set(incoming.map((j) => j.id));
  const flat: Job[] = [];
  for (const job of existing) {
    for (const c of CONSTITUENTS.get(job) ?? [job]) if (!incomingIds.has(c.id)) flat.push(c);
  }
  return dedupeJobs([...flat, ...incoming], opts);
}

/** The original per-source copies of a merged job (the job itself when not merged here). */
export function constituentsOf(job: Job): Job[] {
  return CONSTITUENTS.get(job) ?? [job];
}
