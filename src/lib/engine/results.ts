/**
 * Client-side results pipeline: query match → facets → filters → relevance → sort.
 * OWNER: search-engine agent (L2).  TEMPORARY STUB.
 */
import type { ExchangeRates, Facets, Job, SearchFilters, SearchQuery, SortOption, TrackerRecord } from '@/lib/types';

export interface ResultsContext {
  tracker: Record<string, TrackerRecord>;
  /** job id → first-seen ISO. */
  seen: Record<string, string>;
  rates: ExchangeRates | null;
  now: Date;
  /** Settings-level exclusions always applied. */
  excludedKeywords: string[];
  excludedCompanies: string[];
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

export function computeResults(
  jobs: Job[],
  query: SearchQuery,
  filters: SearchFilters,
  sort: SortOption,
  ctx: ResultsContext,
): ComputedResults {
  void query; void filters; void sort; void ctx;
  return { jobs, facets: { ...emptyFacets(), total: jobs.length }, matchedCount: jobs.length, scores: {}, booleanError: null };
}
