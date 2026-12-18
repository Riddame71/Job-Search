/**
 * Client-side results pipeline: query match → facets → filters → relevance → sort.
 * OWNER: search-engine agent (L2).  Client-safe, pure.
 *
 * Stage 1 — query matching (defines the facet universe):
 *   titles (OR; exact/related per Advanced options), settings exclusions
 *   (keywords over all fields, companies), Advanced include/exclude keywords
 *   and boolean query over `searchIn` fields, location include/exclude via
 *   matchLocation() honouring `includeRemote` (remote roles whose eligibility
 *   covers the selection stay — PRD §5.1).
 * Stage 2 — facets: counts over the stage-1 matches.
 * Stage 3 — every SearchFilters field (date window, workplace, visa, salary,
 *   company, tracker status …).
 * Stage 4 — relevance score + sort (SORT_OPTIONS).
 *
 * Unknown data never satisfies a specific filter (e.g. "Full-time" excludes
 * jobs whose employment type is unknown) except where noted
 * (maxYearsExperience keeps jobs that state no requirement).
 */
import type {
  EducationLevel,
  EmploymentType,
  ExchangeRates,
  ExperienceLevel,
  Facets,
  Job,
  PostedBy,
  RemoteType,
  SearchField,
  SearchFilters,
  SearchQuery,
  SortOption,
  TrackerRecord,
  VisaStatus,
} from '@/lib/types';
import { NEW_JOB_WINDOW_HOURS } from '@/lib/defaults';
import { matchLocation } from '@/lib/geo/match';
import { salaryToComparable } from '@/lib/normalize/salary';
import { getTitleMatcher } from '@/lib/search/title-match';
import { compileTerm, evaluateBoolean, parseBooleanQuery, positiveTerms, type BoolNode } from '@/lib/search/boolean';
import { isAppliedStage, lookupTrackerRecord } from '@/lib/storage/tracker';
import { normalizeCompany } from './dedupe';

export interface ResultsContext {
  tracker: Record<string, TrackerRecord>;
  /** job id → first-seen ISO. */
  seen: Record<string, string>;
  rates: ExchangeRates | null;
  now: Date;
  /** Settings-level exclusions always applied. */
  excludedKeywords: string[];
  excludedCompanies: string[];
  /** Currency for salary sorting (settings.defaultCurrency). Default: filters.salaryCurrency. */
  currency?: string;
}

export interface ComputedResults {
  jobs: Job[];
  facets: Facets;
  /** Jobs matching the query before facet filters. */
  matchedCount: number;
  /** Relevance score per job id (for debugging/"why" UI). */
  scores: Record<string, number>;
  /** Present when the boolean query failed to parse. */
  booleanError: string | null;
}

export function emptyFacets(): Facets {
  return {
    total: 0,
    workplace: { remote: 0, hybrid: 0, onsite: 0, unknown: 0 },
    remoteScope: { worldwide: 0, restricted: 0, unknown: 0 },
    visa: { offered: 0, not_offered: 0, unknown: 0 },
    employmentTypes: { full_time: 0, part_time: 0, contract: 0, temporary: 0, freelance: 0, internship: 0, apprenticeship: 0 },
    experienceLevels: { internship: 0, entry: 0, associate: 0, mid_senior: 0, senior: 0, director: 0, executive: 0 },
    noExperienceRequired: 0,
    withYearsExperience: 0,
    salaryDisclosed: 0,
    education: { none_required: 0, high_school: 0, associate_degree: 0, bachelor: 0, master: 0, phd: 0 },
    postedBy: { employer: 0, agency: 0, unknown: 0 },
    englishSpeaking: 0,
    languages: {},
    securityClearance: 0,
    equity: 0,
    relocation: 0,
    hasDeadline: 0,
    newlyDiscovered: 0,
    easyApply: 0,
    unknownDate: 0,
    sources: {},
    companies: [],
    industries: {},
    companySizes: {},
  };
}

/* ------------------------------------------------------------------ */
/* Per-job caches (jobs are immutable objects in the store)            */
/* ------------------------------------------------------------------ */

interface JobText {
  title: string;
  description: string;
  company: string;
  skills: string;
  combined: Map<string, string>;
}

const textCache = new WeakMap<Job, JobText>();

function jobText(job: Job): JobText {
  let t = textCache.get(job);
  if (!t) {
    t = {
      title: (job.title ?? '').toLowerCase(),
      description: (job.descriptionText ?? '').toLowerCase(),
      company: (job.company ?? '').toLowerCase(),
      skills: [...(job.skills ?? []), ...(job.tags ?? [])].join(' | ').toLowerCase(),
      combined: new Map(),
    };
    textCache.set(job, t);
  }
  return t;
}

const ALL_FIELDS: SearchField[] = ['title', 'description', 'company', 'skills'];

function fieldText(t: JobText, f: SearchField): string {
  switch (f) {
    case 'title':
      return t.title;
    case 'description':
      return t.description;
    case 'company':
      return t.company;
    case 'skills':
      return t.skills;
  }
}

/** One text over the selected fields (for boolean queries spanning fields). */
function combinedText(t: JobText, fields: SearchField[], key: string): string {
  let s = t.combined.get(key);
  if (s === undefined) {
    s = fields.map((f) => fieldText(t, f)).join('\n|\n');
    t.combined.set(key, s);
  }
  return s;
}

type Matcher = (lowerText: string) => boolean;

function compileKeywords(list: string[]): Matcher[] {
  const out: Matcher[] = [];
  for (const k of list) {
    const clean = typeof k === 'string' ? k.trim() : '';
    if (clean) out.push(compileTerm(clean, /\s/.test(clean)));
  }
  return out;
}

function anyField(t: JobText, fields: SearchField[], m: Matcher): boolean {
  for (const f of fields) if (m(fieldText(t, f))) return true;
  return false;
}

function parseTime(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

/** First-seen time of a job (seen map over all its ids, else discoveredAt). */
export function firstSeenTime(job: Job, seen: Record<string, string>): number | null {
  let best: number | null = null;
  const ids = job.allIds?.length ? job.allIds : [job.id];
  for (const id of ids) {
    const t = parseTime(seen[id]);
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best ?? parseTime(job.discoveredAt);
}

/** "Amazon" excludes "Amazon Web Services" but not "Amazonia Ltd". */
function companyMatches(normCompany: string, normNeedle: string): boolean {
  if (!normNeedle) return false;
  if (normCompany === normNeedle) return true;
  return ` ${normCompany} `.includes(` ${normNeedle} `);
}

function lowerSet(values: string[]): Set<string> {
  return new Set(values.map((v) => (typeof v === 'string' ? v.trim().toLowerCase() : '')).filter(Boolean));
}

function salaryDisclosed(job: Job): boolean {
  return !!job.salary && (job.salary.min !== null || job.salary.max !== null);
}

/**
 * Stage-1 outcome per job for the latest query signature. Jobs are immutable,
 * so when only filters/sort/tracker change (the common interaction) matching
 * is a WeakMap lookup instead of title/keyword/boolean/location work.
 */
interface Stage1 {
  sig: string;
  ok: boolean;
  titleScore: number;
  locationScore: number;
  keywordScore: number;
}

const stage1Cache = new WeakMap<Job, Stage1>();

function querySignature(query: SearchQuery, ctx: ResultsContext): string {
  const a = query.advanced;
  return JSON.stringify([
    query.titles,
    !!a.relatedTitles,
    !!a.exactTitle,
    a.searchIn,
    a.includeKeywords,
    a.includeMode,
    a.excludeKeywords,
    a.booleanQuery,
    query.locations.map((l) => l.id),
    query.excludedLocations.map((l) => l.id),
    !!query.includeRemote,
    ctx.excludedKeywords,
    ctx.excludedCompanies,
  ]);
}

/* ------------------------------------------------------------------ */
/* Pipeline                                                            */
/* ------------------------------------------------------------------ */

interface Entry {
  job: Job;
  titleScore: number;
  locationScore: number;
  keywordScore: number;
  posted: number | null;
  firstSeen: number | null;
  score: number;
  salarySort: number | null;
}

const DAY_MS = 86_400_000;

export function computeResults(
  jobs: Job[],
  query: SearchQuery,
  filters: SearchFilters,
  sort: SortOption,
  ctx: ResultsContext,
): ComputedResults {
  const now = ctx.now.getTime();
  const adv = query.advanced;

  /* ---------- compile the query once ---------- */
  const titles = query.titles.filter((t) => typeof t === 'string' && t.trim());
  const titleMatcher = titles.length ? getTitleMatcher(titles, { related: !!adv.relatedTitles, exact: !!adv.exactTitle }) : null;
  const fields: SearchField[] = adv.searchIn?.length ? adv.searchIn : ALL_FIELDS;
  const fieldsKey = fields.join(',');
  const include = compileKeywords(adv.includeKeywords ?? []);
  const includeAll = adv.includeMode === 'all';
  const excludeAdvanced = compileKeywords(adv.excludeKeywords ?? []);
  const excludeSettings = compileKeywords(ctx.excludedKeywords ?? []);
  const excludedCompaniesSettings = (ctx.excludedCompanies ?? []).map(normalizeCompany).filter(Boolean);

  let booleanNode: BoolNode | null = null;
  let booleanError: string | null = null;
  if (adv.booleanQuery?.trim()) {
    const parsed = parseBooleanQuery(adv.booleanQuery);
    if (parsed.ok) booleanNode = parsed.node;
    else booleanError = parsed.error;
  }
  const booleanTerms = positiveTerms(booleanNode).map((t) => compileTerm(t.value, t.phrase));
  const locationActive = query.locations.length > 0 || query.excludedLocations.length > 0;
  const hasTracker = Object.keys(ctx.tracker).length > 0;

  /* ---------- stage 1: query matches ---------- */
  const needsText = excludeSettings.length > 0 || excludeAdvanced.length > 0 || include.length > 0 || booleanNode !== null;
  const matchJob = (job: Job): Omit<Stage1, 'sig'> => {
    const no = { ok: false, titleScore: 0, locationScore: 0, keywordScore: 0 };
    let titleScore = 1;
    if (titleMatcher) {
      const d = titleMatcher(job.title ?? '');
      if (d.score <= 0) return no;
      titleScore = d.score;
    }
    if (excludedCompaniesSettings.length) {
      const nc = normalizeCompany(job.company ?? '');
      if (excludedCompaniesSettings.some((x) => companyMatches(nc, x))) return no;
    }
    const text = needsText ? jobText(job) : null;
    if (text && excludeSettings.length && excludeSettings.some((m) => anyField(text, ALL_FIELDS, m))) return no;
    if (text && excludeAdvanced.length && excludeAdvanced.some((m) => anyField(text, fields, m))) return no;

    let keywordScore = 0;
    if (text && include.length) {
      let hits = 0;
      let titleHits = 0;
      for (const m of include) {
        if (anyField(text, fields, m)) {
          hits++;
          if (m(text.title)) titleHits++;
        }
      }
      if (includeAll ? hits < include.length : hits === 0) return no;
      keywordScore += (15 * hits) / include.length + (5 * titleHits) / include.length;
    }
    if (text && booleanNode) {
      const hay = combinedText(text, fields, fieldsKey);
      if (!evaluateBoolean(booleanNode, hay)) return no;
      let hits = 0;
      for (const m of booleanTerms) if (m(hay)) hits++;
      keywordScore += Math.min(10, hits * 2);
    }

    let locationScore = 1;
    if (locationActive) {
      const m = matchLocation(job, query.locations, query.excludedLocations, { includeRemote: query.includeRemote });
      if (!m.match) return no;
      locationScore = m.score;
    }
    return { ok: true, titleScore, locationScore, keywordScore };
  };

  const sig = querySignature(query, ctx);
  const matched: Entry[] = [];
  for (const job of jobs) {
    let s1 = stage1Cache.get(job);
    if (!s1 || s1.sig !== sig) {
      s1 = { sig, ...matchJob(job) };
      stage1Cache.set(job, s1);
    }
    if (!s1.ok) continue;
    matched.push({
      job,
      titleScore: s1.titleScore,
      locationScore: s1.locationScore,
      keywordScore: s1.keywordScore,
      posted: parseTime(job.postedAt),
      firstSeen: firstSeenTime(job, ctx.seen),
      score: 0,
      salarySort: null,
    });
  }

  /* ---------- stage 2: facets ---------- */
  const facets = emptyFacets();
  facets.total = matched.length;
  const newCutoff = now - NEW_JOB_WINDOW_HOURS * 3_600_000;
  const companies = new Map<string, { name: string; count: number }>();
  const languageNames = new Map<string, string>();
  for (const e of matched) {
    const j = e.job;
    const rt: RemoteType = j.remoteType in facets.workplace ? j.remoteType : 'unknown';
    facets.workplace[rt]++;
    if (rt === 'remote') {
      const t = j.remoteScope?.type;
      if (t === 'worldwide') facets.remoteScope.worldwide++;
      else if (t === 'countries' || t === 'regions') facets.remoteScope.restricted++;
      else facets.remoteScope.unknown++;
    }
    const vs: VisaStatus = j.visa?.status in facets.visa ? j.visa.status : 'unknown';
    facets.visa[vs]++;
    for (const et of new Set(j.employmentTypes ?? [])) if (et in facets.employmentTypes) facets.employmentTypes[et]++;
    if (j.experienceLevel && j.experienceLevel in facets.experienceLevels) facets.experienceLevels[j.experienceLevel]++;
    if (j.noExperienceRequired) facets.noExperienceRequired++;
    if (j.yearsExperienceMin !== null || j.yearsExperienceMax !== null) facets.withYearsExperience++;
    if (salaryDisclosed(j)) facets.salaryDisclosed++;
    for (const ed of new Set(j.education ?? [])) if (ed in facets.education) facets.education[ed]++;
    const pb: PostedBy = j.postedBy in facets.postedBy ? j.postedBy : 'unknown';
    facets.postedBy[pb]++;
    if (j.englishSpeaking === true) facets.englishSpeaking++;
    for (const lang of new Set((j.languages ?? []).map((l) => l.trim()).filter(Boolean))) {
      const k = lang.toLowerCase();
      const name = languageNames.get(k) ?? lang;
      languageNames.set(k, name);
      facets.languages[name] = (facets.languages[name] ?? 0) + 1;
    }
    if (j.securityClearance?.value === true) facets.securityClearance++;
    if (j.equity?.value === true) facets.equity++;
    if (j.relocation?.value === true) facets.relocation++;
    if (j.applicationDeadline) facets.hasDeadline++;
    if (e.firstSeen !== null && e.firstSeen >= newCutoff) facets.newlyDiscovered++;
    if (j.easyApply === true) facets.easyApply++;
    if (e.posted === null) facets.unknownDate++;
    const srcIds = j.sources?.length ? new Set(j.sources.map((s) => s.sourceId)) : new Set([j.sourceId]);
    for (const s of srcIds) facets.sources[s] = (facets.sources[s] ?? 0) + 1;
    const companyName = (j.company ?? '').trim();
    if (companyName) {
      const key = normalizeCompany(companyName) || companyName.toLowerCase();
      const c = companies.get(key);
      if (c) c.count++;
      else companies.set(key, { name: companyName, count: 1 });
    }
    const industry = j.companyIndustry?.trim();
    if (industry) facets.industries[industry] = (facets.industries[industry] ?? 0) + 1;
    const size = j.companySize?.trim();
    if (size) facets.companySizes[size] = (facets.companySizes[size] ?? 0) + 1;
  }
  facets.companies = [...companies.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 200);

  /* ---------- stage 3: filters ---------- */
  const f = filters;
  const workplace = new Set(f.workplace ?? []);
  const visa = new Set(f.visa ?? []);
  const employment = new Set<EmploymentType>(f.employmentTypes ?? []);
  const levels = new Set<ExperienceLevel>(f.experienceLevels ?? []);
  const education = new Set<EducationLevel>(f.education ?? []);
  const postedBy = new Set<PostedBy>(f.postedBy ?? []);
  const sourcesFilter = new Set(f.sources ?? []);
  const industries = lowerSet(f.industries ?? []);
  const sizes = lowerSet(f.companySizes ?? []);
  const languages = lowerSet(f.languages ?? []);
  const companyFilter = (f.companies ?? []).map(normalizeCompany).filter(Boolean);
  const companyExclude = (f.excludedCompanies ?? []).map(normalizeCompany).filter(Boolean);
  const salaryRange = f.salaryMin !== null || f.salaryMax !== null;
  const salaryCurrency = f.salaryCurrency || 'USD';
  const salaryPeriod = f.salaryPeriod || 'year';

  let dateFrom: number | null = null;
  let dateTo: number | null = null;
  if (typeof f.datePosted === 'number' && Number.isFinite(f.datePosted) && f.datePosted > 0) dateFrom = now - f.datePosted * DAY_MS;
  else if (f.datePosted === 'older_than_14') dateTo = now - 14 * DAY_MS;

  const passes = (e: Entry): boolean => {
    const j = e.job;
    // Date posted: rolling N×24h on the ORIGINAL publication date.
    if (e.posted === null) {
      if (!f.includeUnknownDates) return false;
    } else {
      if (dateFrom !== null && e.posted < dateFrom) return false;
      if (dateTo !== null && e.posted >= dateTo) return false;
    }
    if (workplace.size && !workplace.has(j.remoteType)) return false;
    if (f.remoteScope !== 'any' && j.remoteType === 'remote') {
      const t = j.remoteScope?.type;
      if (f.remoteScope === 'worldwide' && t !== 'worldwide') return false;
      if (f.remoteScope === 'restricted' && t !== 'countries' && t !== 'regions') return false;
    }
    if (visa.size && !visa.has(j.visa?.status ?? 'unknown')) return false;
    if (employment.size && !(j.employmentTypes ?? []).some((t) => employment.has(t))) return false;
    if (levels.size && !(j.experienceLevel && levels.has(j.experienceLevel))) return false;
    if (f.noExperienceRequired && !j.noExperienceRequired) return false;
    if (f.maxYearsExperience !== null && f.maxYearsExperience !== undefined) {
      // Jobs that state no years requirement are kept; stated minimums above the max are not.
      const min = j.noExperienceRequired ? 0 : j.yearsExperienceMin;
      if (min !== null && min > f.maxYearsExperience) return false;
    }
    const disclosed = salaryDisclosed(j);
    if (f.salaryDisclosure === 'disclosed' && !disclosed) return false;
    if (f.salaryDisclosure === 'undisclosed') {
      if (disclosed) return false;
    } else if (salaryRange) {
      if (!disclosed || !j.salary) return false;
      const c = salaryToComparable(j.salary, salaryCurrency, salaryPeriod, ctx.rates);
      if (!c) return false;
      const hi = c.max ?? c.min;
      const lo = c.min ?? c.max;
      if (f.salaryMin !== null && (hi === null || hi < f.salaryMin)) return false;
      if (f.salaryMax !== null && (lo === null || lo > f.salaryMax)) return false;
    }
    if (companyFilter.length || companyExclude.length) {
      const nc = normalizeCompany(j.company ?? '');
      if (companyFilter.length && !companyFilter.some((x) => companyMatches(nc, x))) return false;
      if (companyExclude.some((x) => companyMatches(nc, x))) return false;
    }
    if (industries.size && !(j.companyIndustry && industries.has(j.companyIndustry.trim().toLowerCase()))) return false;
    if (sizes.size && !(j.companySize && sizes.has(j.companySize.trim().toLowerCase()))) return false;
    if (f.excludeAgencies && j.postedBy === 'agency') return false;
    if (postedBy.size && !postedBy.has(j.postedBy)) return false;
    if (education.size && !(j.education ?? []).some((ed) => education.has(ed))) return false;
    if (f.englishSpeaking && j.englishSpeaking !== true) return false;
    if (languages.size && !(j.languages ?? []).some((l) => languages.has(l.trim().toLowerCase()))) return false;
    if (f.securityClearance === 'required' && j.securityClearance?.value !== true) return false;
    if (f.securityClearance === 'exclude' && j.securityClearance?.value === true) return false;
    if (f.equity && j.equity?.value !== true) return false;
    if (f.relocation && j.relocation?.value !== true) return false;
    if (f.hasDeadline && !j.applicationDeadline) return false;
    if (f.newlyDiscovered && !(e.firstSeen !== null && e.firstSeen >= newCutoff)) return false;
    if (f.easyApply && j.easyApply !== true) return false;
    if (sourcesFilter.size) {
      const ids = j.sources?.length ? j.sources.map((s) => s.sourceId) : [j.sourceId];
      if (!ids.some((id) => sourcesFilter.has(id))) return false;
    }
    if (hasTracker && (f.hideNotInterested || f.hideApplied)) {
      const status = lookupTrackerRecord(ctx.tracker, j)?.status;
      if (f.hideNotInterested && status === 'not_interested') return false;
      if (f.hideApplied && isAppliedStage(status)) return false;
    }
    return true;
  };

  const results = matched.filter(passes);

  /* ---------- stage 4: relevance + sort ---------- */
  const sortCurrency = ctx.currency || salaryCurrency;
  const needSalary = sort === 'salary_desc' || sort === 'salary_asc';
  for (const e of results) {
    const j = e.job;
    let recency = 0;
    if (e.posted !== null) {
      const ageDays = Math.max(0, (now - e.posted) / DAY_MS);
      recency = 10 * Math.pow(0.5, ageDays / 7);
    }
    const descLen = j.descriptionText?.length ?? 0;
    const completeness =
      (salaryDisclosed(j) ? 3 : 0) +
      (descLen > 400 && !j.descriptionTruncated ? 2 : descLen > 0 ? 1 : 0) +
      (j.locations?.length || j.remoteType !== 'unknown' ? 1 : 0) +
      (j.employmentTypes?.length ? 1 : 0) +
      (e.posted !== null ? 1 : 0);
    e.score = 50 * e.titleScore + 20 * e.locationScore + e.keywordScore + recency + completeness;
    if (needSalary && j.salary && salaryDisclosed(j)) {
      const c = salaryToComparable(j.salary, sortCurrency, 'year', ctx.rates);
      if (c) e.salarySort = sort === 'salary_desc' ? (c.max ?? c.min) : (c.min ?? c.max);
    }
  }

  const byScore = (a: Entry, b: Entry) => b.score - a.score || (b.posted ?? -Infinity) - (a.posted ?? -Infinity) || (a.job.id < b.job.id ? -1 : a.job.id > b.job.id ? 1 : 0);
  /** Unknown values always sort last, regardless of direction. */
  const nullsLast = (a: number | null, b: number | null, dir: 1 | -1): number => {
    if (a === null && b === null) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return dir * (a - b);
  };
  let cmp: (a: Entry, b: Entry) => number;
  switch (sort) {
    case 'newest':
      cmp = (a, b) => nullsLast(a.posted, b.posted, -1) || byScore(a, b);
      break;
    case 'oldest':
      cmp = (a, b) => nullsLast(a.posted, b.posted, 1) || byScore(a, b);
      break;
    case 'salary_desc':
      cmp = (a, b) => nullsLast(a.salarySort, b.salarySort, -1) || byScore(a, b);
      break;
    case 'salary_asc':
      cmp = (a, b) => nullsLast(a.salarySort, b.salarySort, 1) || byScore(a, b);
      break;
    case 'discovered':
      cmp = (a, b) => nullsLast(a.firstSeen, b.firstSeen, -1) || byScore(a, b);
      break;
    case 'relevance':
    default:
      cmp = byScore;
  }
  results.sort(cmp);

  const scores: Record<string, number> = {};
  for (const e of results) scores[e.job.id] = Math.round(e.score * 100) / 100;

  return {
    jobs: results.map((e) => e.job),
    facets,
    matchedCount: matched.length,
    scores,
    booleanError,
  };
}
