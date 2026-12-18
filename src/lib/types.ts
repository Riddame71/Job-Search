/**
 * Shared domain model for the Global Job Search Engine.
 *
 * CONTRACT FILE — every module (server adapters, normalization, client engine,
 * storage, UI) codes against these types. Do not make breaking changes.
 * Additive, optional fields are fine.
 *
 * Golden rule: never fabricate data. Unknown values are `null`, `[]`,
 * `'unknown'`, or a Signal with `value: null`.
 */

/* ------------------------------------------------------------------ */
/* Enumerations                                                        */
/* ------------------------------------------------------------------ */

export const WORKPLACE_TYPES = ['remote', 'hybrid', 'onsite'] as const;
/** Workplace arrangement. 'unknown' when the posting does not say. */
export type RemoteType = (typeof WORKPLACE_TYPES)[number] | 'unknown';

/** Geographic eligibility of a remote role. */
export type RemoteScopeType = 'worldwide' | 'countries' | 'regions' | 'unknown';

export interface RemoteScope {
  type: RemoteScopeType;
  /** ISO 3166-1 alpha-2 codes the remote role is restricted to (type 'countries'). */
  countries: string[];
  /** Region ids from `@/lib/geo/regions` (type 'regions'), e.g. 'europe', 'emea'. */
  regions: string[];
  /** The phrase that established the scope, e.g. "Remote (US only)". */
  raw: string | null;
}

export const EMPLOYMENT_TYPES = [
  'full_time',
  'part_time',
  'contract',
  'temporary',
  'freelance',
  'internship',
  'apprenticeship',
] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const EXPERIENCE_LEVELS = [
  'internship',
  'entry',
  'associate',
  'mid_senior',
  'senior',
  'director',
  'executive',
] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];

export const VISA_STATUSES = ['offered', 'not_offered', 'unknown'] as const;
/** offered = explicitly offers sponsorship; not_offered = explicitly does not; unknown = nothing found. */
export type VisaStatus = (typeof VISA_STATUSES)[number];

export const SALARY_PERIODS = ['year', 'month', 'week', 'day', 'hour'] as const;
export type SalaryPeriod = (typeof SALARY_PERIODS)[number];

export const POSTED_BY = ['employer', 'agency', 'unknown'] as const;
export type PostedBy = (typeof POSTED_BY)[number];

export const EDUCATION_LEVELS = [
  'none_required',
  'high_school',
  'associate_degree',
  'bachelor',
  'master',
  'phd',
] as const;
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];

export const APPLICATION_STATUSES = [
  'interested',
  'saved',
  'applied',
  'interviewing',
  'rejected',
  'offer',
  'not_interested',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const SORT_OPTIONS = [
  'relevance',
  'newest',
  'oldest',
  'salary_desc',
  'salary_asc',
  'discovered',
] as const;
export type SortOption = (typeof SORT_OPTIONS)[number];

export const SEARCH_FIELDS = ['title', 'description', 'company', 'skills'] as const;
export type SearchField = (typeof SEARCH_FIELDS)[number];

/* ------------------------------------------------------------------ */
/* Normalized job                                                      */
/* ------------------------------------------------------------------ */

export interface JobLocation {
  /** Original location text as published by the source. */
  raw: string;
  city: string | null;
  county: string | null;
  /** State / province / region full name. */
  state: string | null;
  /** Subdivision code when known (e.g. 'CA' for California, 'ON' for Ontario). */
  stateCode: string | null;
  country: string | null;
  /** ISO 3166-1 alpha-2. */
  countryCode: string | null;
  postalCode: string | null;
  /** True when this entry describes a remote arrangement ("Remote - US"). */
  isRemote: boolean;
}

export interface Salary {
  min: number | null;
  max: number | null;
  /** ISO 4217 code, e.g. 'USD'. */
  currency: string | null;
  period: SalaryPeriod | null;
  /** Original advertised text, preserved for display. */
  raw: string | null;
  /** 'structured' = source field; 'description' = parsed from posting text. */
  origin: 'structured' | 'description';
}

export interface VisaInfo {
  status: VisaStatus;
  /** Sentences/phrases from the posting that justify the status. */
  evidence: string[];
  origin: 'structured' | 'description' | null;
}

/** A boolean fact with provenance. value null = no information found. */
export interface Signal {
  value: boolean | null;
  evidence: string | null;
}

export interface JobSections {
  responsibilities: string[];
  requirements: string[];
  preferred: string[];
  benefits: string[];
  /** "About the company/team" paragraph when identifiable. */
  about: string | null;
}

/** One source's copy of a vacancy. A deduplicated Job keeps all of them. */
export interface SourceRef {
  sourceId: string;
  sourceName: string;
  /** Internal id of that source's copy (`${sourceId}:${externalId}`). */
  jobId: string;
  externalId: string;
  url: string;
  applyUrl: string | null;
  postedAt: string | null;
}

export interface Job {
  /** Stable internal id: `${sourceId}:${externalId}`. */
  id: string;
  sourceId: string;
  sourceName: string;
  externalId: string;

  title: string;
  company: string;
  companyLogo: string | null;
  companyWebsite: string | null;
  companyDescription: string | null;
  companyIndustry: string | null;
  companySize: string | null;
  companyHeadquarters: string | null;
  department: string | null;

  /** Display string for the location(s). */
  locationText: string;
  locations: JobLocation[];
  remoteType: RemoteType;
  remoteScope: RemoteScope;

  employmentTypes: EmploymentType[];
  experienceLevel: ExperienceLevel | null;
  experienceLevelOrigin: 'structured' | 'inferred' | null;
  yearsExperienceMin: number | null;
  yearsExperienceMax: number | null;
  noExperienceRequired: boolean;

  salary: Salary | null;

  /** ORIGINAL publication date (ISO). null when the source does not provide it. */
  postedAt: string | null;
  /** Last-updated date from the source, if any (never used as postedAt). */
  updatedAt: string | null;
  /** When this vacancy was first discovered (server fetch time; client overrides with first-seen). */
  discoveredAt: string;
  applicationDeadline: string | null;

  visa: VisaInfo;
  relocation: Signal;
  securityClearance: Signal;
  equity: Signal;
  education: EducationLevel[];
  /** Human languages explicitly required (e.g. ['German']). */
  languages: string[];
  /** true = posting is in English / English working language; null = unknown. */
  englishSpeaking: boolean | null;

  /**
   * Sanitized HTML (safe to render). Plain-text descriptions are converted to
   * escaped paragraphs/lists by the normalizer; null only when there is no description.
   */
  descriptionHtml: string | null;
  /** Plain text used for searching and analysis. */
  descriptionText: string;
  /** true when the source only provides a snippet. */
  descriptionTruncated: boolean;
  sections: JobSections;
  skills: string[];
  tags: string[];

  postedBy: PostedBy;
  easyApply: boolean | null;
  jobStatus: 'open' | 'closed' | 'unknown';

  /** Original posting URL. */
  url: string;
  /** Direct application URL when distinct and known. Never a careers homepage. */
  applyUrl: string | null;

  /** All sources advertising this vacancy (length 1 unless merged). */
  sources: SourceRef[];
  /** Every internal id this vacancy is known by (for tracker matching). */
  allIds: string[];
  metadata: Record<string, unknown>;
}

/**
 * What a source adapter returns before normalization. Only `externalId`,
 * `title`, `company` and `url` are required; normalizeJob() derives the rest.
 * Put ONLY facts the source actually provides here.
 */
export interface RawJobInput {
  externalId: string;
  title: string;
  company: string;
  url: string;
  applyUrl?: string | null;

  companyLogo?: string | null;
  companyWebsite?: string | null;
  companyDescription?: string | null;
  companyIndustry?: string | null;
  companySize?: string | null;
  companyHeadquarters?: string | null;
  department?: string | null;

  /** One or more raw location strings as published. */
  locations?: string[];
  /** Country the source guarantees (e.g. a per-country API endpoint). ISO2. */
  countryCode?: string | null;
  /** Structured location parts when the source provides them. */
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  /** Structured workplace flag from the source. */
  remote?: RemoteType | null;
  /** Raw remote eligibility text from the source (e.g. "USA only", "Worldwide"). */
  remoteScopeText?: string | null;

  /** Raw or mapped employment types ("Full-time", "CONTRACTOR", 'full_time' ...). */
  employmentTypes?: string[];
  /** Raw seniority from the source ("Senior", "Mid Level", ...). */
  experienceLevel?: string | null;

  salary?: {
    min?: number | null;
    max?: number | null;
    currency?: string | null;
    period?: SalaryPeriod | string | null;
    raw?: string | null;
  } | null;
  /** Free-text salary string from a source field (parsed by normalizer). */
  salaryText?: string | null;

  /** Original publication date: ISO string, epoch ms/seconds, or Date. */
  postedAt?: string | number | Date | null;
  updatedAt?: string | number | Date | null;
  applicationDeadline?: string | number | Date | null;

  descriptionHtml?: string | null;
  descriptionText?: string | null;
  descriptionTruncated?: boolean;

  tags?: string[];
  /** Structured visa sponsorship flag (true/false) when the source has one. */
  visaSponsorship?: boolean | null;
  postedBy?: PostedBy | null;
  easyApply?: boolean | null;
  metadata?: Record<string, unknown>;
}

/* ------------------------------------------------------------------ */
/* Locations (search input)                                            */
/* ------------------------------------------------------------------ */

export type LocationKind = 'country' | 'state' | 'city' | 'county' | 'postal' | 'region';

export interface LocationSelection {
  /** Stable key, e.g. 'country:DE', 'state:US-CA', 'city:2950159', 'postal:US-94103', 'region:europe'. */
  id: string;
  kind: LocationKind;
  /** Display label, e.g. "Berlin, Germany". */
  label: string;
  /** Primary name, e.g. "Berlin". */
  name: string;
  /** Finer description of the kind for display: 'Province', 'Emirate', 'State'... */
  subtype?: string | null;
  countryCode: string | null;
  countryName: string | null;
  stateCode: string | null;
  stateName: string | null;
  county: string | null;
  city: string | null;
  postalCode: string | null;
  regionId: string | null;
  /** Region: member countries. Others: [countryCode] when known. */
  countryCodes: string[];
  lat: number | null;
  lon: number | null;
}

/* ------------------------------------------------------------------ */
/* Search input                                                        */
/* ------------------------------------------------------------------ */

/** 1..14 = rolling window of N×24h; 'any' = all dates; 'older_than_14' = only older than 14 days. */
export type DatePosted = number | 'any' | 'older_than_14';

export interface AdvancedOptions {
  includeKeywords: string[];
  /** Whether include keywords must ALL match or ANY. */
  includeMode: 'any' | 'all';
  excludeKeywords: string[];
  /** Prioritize/require exact title phrase matches. */
  exactTitle: boolean;
  /** Expand titles with related titles/synonyms. */
  relatedTitles: boolean;
  /** Fields keywords + boolean query are matched against. All four = "All". */
  searchIn: SearchField[];
  /** Boolean expression: AND / OR / NOT / "exact phrase" / parentheses. */
  booleanQuery: string;
}

export interface SearchQuery {
  titles: string[];
  locations: LocationSelection[];
  excludedLocations: LocationSelection[];
  /** Keep remote roles whose eligibility covers the selected locations (PRD 5.1). */
  includeRemote: boolean;
  advanced: AdvancedOptions;
}

export interface SearchFilters {
  datePosted: DatePosted;
  /** Include jobs whose publication date is unknown. */
  includeUnknownDates: boolean;
  /** [] = all. */
  workplace: RemoteType[];
  /** Remote eligibility refinement for remote jobs. */
  remoteScope: 'any' | 'worldwide' | 'restricted';
  /** [] = all. */
  visa: VisaStatus[];
  employmentTypes: EmploymentType[];
  experienceLevels: ExperienceLevel[];
  noExperienceRequired: boolean;
  /** Max years of experience required (null = any). */
  maxYearsExperience: number | null;

  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string;
  salaryPeriod: SalaryPeriod;
  salaryDisclosure: 'all' | 'disclosed' | 'undisclosed';

  companies: string[];
  excludedCompanies: string[];
  industries: string[];
  companySizes: string[];
  excludeAgencies: boolean;
  /** [] = all. ['employer'] = direct employer postings only. */
  postedBy: PostedBy[];

  /** [] = all. */
  education: EducationLevel[];
  englishSpeaking: boolean;
  /** Jobs requiring any of these languages. */
  languages: string[];
  securityClearance: 'any' | 'required' | 'exclude';
  equity: boolean;
  relocation: boolean;
  hasDeadline: boolean;
  newlyDiscovered: boolean;
  easyApply: boolean;
  /** [] = all sources. */
  sources: string[];
  /** Hide jobs the user marked 'not_interested'. */
  hideNotInterested: boolean;
  /** Hide jobs already marked applied (or later stages). */
  hideApplied: boolean;
}

/* ------------------------------------------------------------------ */
/* Server API contracts                                                */
/* ------------------------------------------------------------------ */

export type AtsKind =
  | 'greenhouse'
  | 'lever'
  | 'ashby'
  | 'workable'
  | 'smartrecruiters'
  | 'recruitee'
  | 'personio'
  | 'breezy'
  | 'teamtailor'
  | 'workday';

/** User-added company board (Settings → custom company career boards). */
export interface CustomBoard {
  ats: AtsKind;
  /** Board token / company slug / tenant (for workday: "tenant|wdN|site"). */
  slug: string;
  name?: string;
}

/** Parameters sent to GET /api/search/[source]?q=<JSON>. */
export interface SourceSearchParams {
  titles: string[];
  relatedTitles: boolean;
  exactTitle: boolean;
  /** Include keywords (used upstream only when no titles given). */
  keywords: string[];
  locations: LocationSelection[];
  /** [] = all workplace types. */
  workplace: RemoteType[];
  /** Rolling window in days; null = any date. */
  maxAgeDays: number | null;
  /** Only postings older than this many days (the 'Older than 14 days' option); null/absent = no lower bound. */
  minAgeDays?: number | null;
  /** 1-based page for paginated sources. */
  page: number;
  /** Max jobs this source should return. */
  limit: number;
  customBoards: CustomBoard[];
}

export type SourceResponseStatus = 'ok' | 'error' | 'unsupported' | 'unconfigured' | 'disabled';

export interface SourceSearchResponse {
  sourceId: string;
  status: SourceResponseStatus;
  jobs: Job[];
  /** Reliable total match count reported by the source, else null. Never fabricated. */
  total: number | null;
  hasMore: boolean;
  nextPage: number | null;
  fetchedAt: string;
  cached: boolean;
  durationMs: number;
  error: string | null;
  /** e.g. reason for 'unsupported', truncation notices, partial failures. */
  warnings: string[];
  /** Upstream HTTP requests made for this response. */
  requests: number;
}

export interface JobDetailsResponse {
  job: Job | null;
  error: string | null;
}

export interface LocationSuggestResponse {
  results: LocationSelection[];
  providers: string[];
}

export interface ExchangeRates {
  base: 'USD';
  /** Units of currency per 1 USD. */
  rates: Record<string, number>;
  fetchedAt: string;
  provider: string;
}

/* ------------------------------------------------------------------ */
/* Client state                                                        */
/* ------------------------------------------------------------------ */

export type SourceRunState =
  | 'pending'
  | 'loading'
  | 'ok'
  | 'error'
  | 'unsupported'
  | 'unconfigured'
  | 'disabled'
  | 'cancelled';

export interface SourceRunStatus {
  sourceId: string;
  state: SourceRunState;
  count: number;
  total: number | null;
  error: string | null;
  warnings: string[];
  durationMs: number | null;
  cached: boolean;
  fetchedAt: string | null;
  hasMore: boolean;
  nextPage: number | null;
}

/** Persisted per-source health (localStorage), across searches. */
export interface SourceHealth {
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
  lastCount: number | null;
}

export interface TrackerRecord {
  /** job.id at the time it was first tracked. */
  id: string;
  /** All ids + normalized URLs this vacancy is known by (for re-matching). */
  aliases: string[];
  status: ApplicationStatus;
  notes: string;
  /** Snapshot of the job when saved (kept even if the posting disappears). */
  job: Job;
  createdAt: string;
  updatedAt: string;
  /** Date the job was marked as applied (null if never). */
  appliedAt: string | null;
  statusHistory: { status: ApplicationStatus; at: string }[];
}

export interface TrackerExport {
  app: 'global-job-search';
  kind: 'tracker';
  version: 1;
  exportedAt: string;
  records: TrackerRecord[];
}

export interface Settings {
  version: 1;
  defaultDatePosted: DatePosted;
  defaultSort: SortOption;
  /** [] = all. */
  defaultWorkplace: RemoteType[];
  preferredLocations: LocationSelection[];
  preferredTitles: string[];
  excludedKeywords: string[];
  excludedCompanies: string[];
  defaultCurrency: string;
  density: 'comfortable' | 'compact';
  theme: 'light' | 'dark' | 'system';
  /** Results rendered per page/batch in the results list. */
  resultsPerPage: number;
  relatedTitlesDefault: boolean;
  hideNotInterested: boolean;
  /** Source ids the user disabled. */
  disabledSources: string[];
  /** Source ids the user explicitly enabled (overrides enabledByDefault=false). */
  enabledSources: string[];
  customBoards: CustomBoard[];
  /** Run the default search automatically when the app opens. */
  autoSearchOnLoad: boolean;
}

/** Facet counts computed over the current query's matches (before facet filters). */
export interface Facets {
  total: number;
  workplace: Record<RemoteType, number>;
  remoteScope: { worldwide: number; restricted: number; unknown: number };
  visa: Record<VisaStatus, number>;
  employmentTypes: Record<EmploymentType, number>;
  experienceLevels: Record<ExperienceLevel, number>;
  noExperienceRequired: number;
  withYearsExperience: number;
  salaryDisclosed: number;
  education: Record<EducationLevel, number>;
  postedBy: Record<PostedBy, number>;
  englishSpeaking: number;
  languages: Record<string, number>;
  securityClearance: number;
  equity: number;
  relocation: number;
  hasDeadline: number;
  newlyDiscovered: number;
  easyApply: number;
  unknownDate: number;
  sources: Record<string, number>;
  companies: { name: string; count: number }[];
  industries: Record<string, number>;
  companySizes: Record<string, number>;
}
