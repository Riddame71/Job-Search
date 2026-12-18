/**
 * LocalStorage persistence: settings, title history, source health, last search.
 * OWNER: search-engine agent (L2).  Client-safe (every access is guarded).
 *
 * Keys:
 *   gjs:settings      Settings (the inline theme script in app/layout.tsx reads theme/density)
 *   gjs:titleHistory  string[] (most recent first, max 50)
 *   gjs:sourceHealth  Record<sourceId, SourceHealth>
 *   gjs:lastSearch    { version, query, filters, sort, savedAt }
 *
 * Everything read back is validated and merged over defaults, so corrupted or
 * outdated storage can never crash the app.
 */
import {
  EDUCATION_LEVELS,
  EMPLOYMENT_TYPES,
  EXPERIENCE_LEVELS,
  POSTED_BY,
  SALARY_PERIODS,
  SEARCH_FIELDS,
  SORT_OPTIONS,
  VISA_STATUSES,
  type AdvancedOptions,
  type AtsKind,
  type CustomBoard,
  type DatePosted,
  type LocationKind,
  type LocationSelection,
  type RemoteType,
  type SearchFilters,
  type SearchQuery,
  type Settings,
  type SortOption,
  type SourceHealth,
  type SourceSearchResponse,
} from '@/lib/types';
import { DEFAULT_ADVANCED, DEFAULT_FILTERS, DEFAULT_QUERY, DEFAULT_SETTINGS } from '@/lib/defaults';

export const STORAGE_KEYS = {
  settings: 'gjs:settings',
  titleHistory: 'gjs:titleHistory',
  sourceHealth: 'gjs:sourceHealth',
  lastSearch: 'gjs:lastSearch',
} as const;

export const TITLE_HISTORY_MAX = 50;

/** Minimal Storage interface (window.localStorage or a test double). */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** window.localStorage when usable (not SSR, not blocked by privacy settings), else null. */
export function browserStorage(): KeyValueStorage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const probe = '__gjs_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return null;
  }
}

/** In-memory storage (tests, or when localStorage is unavailable). */
export function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & { dump(): Record<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
    dump: () => Object.fromEntries(data),
  };
}

export function readJson(storage: KeyValueStorage | null, key: string): unknown {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** Returns false when the write failed (quota exceeded, blocked storage). */
export function writeJson(storage: KeyValueStorage | null, key: string, value: unknown): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Primitive validators                                                */
/* ------------------------------------------------------------------ */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

function str(v: unknown, max = 200): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
  return s ? s.slice(0, max) : null;
}

function strList(v: unknown, maxItems = 200, maxLen = 200): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const x of v) {
    const s = str(x, maxLen);
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function num(v: unknown, min: number, max: number, fallback: number | null): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : fallback;
}

function enumOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(v as T) ? (v as T) : fallback;
}

function enumList<T extends string>(v: unknown, allowed: readonly T[]): T[] {
  return Array.isArray(v) ? [...new Set(v.filter((x): x is T => allowed.includes(x as T)))] : [];
}

const REMOTE_TYPES: readonly RemoteType[] = ['remote', 'hybrid', 'onsite', 'unknown'];
const LOCATION_KINDS: readonly LocationKind[] = ['country', 'state', 'city', 'county', 'postal', 'region'];
const ATS_KINDS: readonly AtsKind[] = ['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'personio', 'breezy', 'teamtailor', 'workday'];

export function sanitizeDatePosted(v: unknown, fallback: DatePosted): DatePosted {
  if (v === 'any' || v === 'older_than_14') return v;
  if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 14) return v;
  return fallback;
}

export function sanitizeSort(v: unknown, fallback: SortOption): SortOption {
  return enumOf(v, SORT_OPTIONS, fallback);
}

export function sanitizeLocationSelection(v: unknown): LocationSelection | null {
  if (!isObj(v)) return null;
  const id = str(v.id, 200);
  const kind = LOCATION_KINDS.includes(v.kind as LocationKind) ? (v.kind as LocationKind) : null;
  if (!id || !kind) return null;
  const name = str(v.name, 200) ?? str(v.label, 200) ?? id;
  const code = (x: unknown) => {
    const s = str(x, 3);
    return s && /^[A-Za-z]{2}$/.test(s) ? s.toUpperCase() : null;
  };
  return {
    id,
    kind,
    label: str(v.label, 300) ?? name,
    name,
    subtype: str(v.subtype, 60),
    countryCode: code(v.countryCode),
    countryName: str(v.countryName, 120),
    stateCode: str(v.stateCode, 10),
    stateName: str(v.stateName, 120),
    county: str(v.county, 120),
    city: str(v.city, 120),
    postalCode: str(v.postalCode, 20),
    regionId: str(v.regionId, 60),
    countryCodes: strList(v.countryCodes, 300, 3).filter((c) => /^[A-Za-z]{2}$/.test(c)).map((c) => c.toUpperCase()),
    lat: num(v.lat, -90, 90, null),
    lon: num(v.lon, -180, 180, null),
  };
}

function locationList(v: unknown, max = 30): LocationSelection[] {
  if (!Array.isArray(v)) return [];
  const out: LocationSelection[] = [];
  for (const x of v) {
    const loc = sanitizeLocationSelection(x);
    if (loc && !out.some((l) => l.id === loc.id)) out.push(loc);
    if (out.length >= max) break;
  }
  return out;
}

function customBoards(v: unknown): CustomBoard[] {
  if (!Array.isArray(v)) return [];
  const out: CustomBoard[] = [];
  for (const x of v) {
    if (!isObj(x)) continue;
    const ats = ATS_KINDS.includes(x.ats as AtsKind) ? (x.ats as AtsKind) : null;
    const slug = str(x.slug, 200);
    if (!ats || !slug) continue;
    if (out.some((b) => b.ats === ats && b.slug.toLowerCase() === slug.toLowerCase())) continue;
    const name = str(x.name, 120);
    out.push(name ? { ats, slug, name } : { ats, slug });
    if (out.length >= 200) break;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

/** Validate stored settings and merge them over DEFAULT_SETTINGS. */
export function sanitizeSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  if (!isObj(raw)) return { ...d };
  const currency = str(raw.defaultCurrency, 3);
  return {
    version: 1,
    defaultDatePosted: sanitizeDatePosted(raw.defaultDatePosted, d.defaultDatePosted),
    defaultSort: sanitizeSort(raw.defaultSort, d.defaultSort),
    defaultWorkplace: enumList(raw.defaultWorkplace, REMOTE_TYPES),
    preferredLocations: locationList(raw.preferredLocations),
    preferredTitles: strList(raw.preferredTitles, 15, 120),
    excludedKeywords: strList(raw.excludedKeywords, 200, 120),
    excludedCompanies: strList(raw.excludedCompanies, 500, 200),
    defaultCurrency: currency && /^[A-Za-z]{3}$/.test(currency) ? currency.toUpperCase() : d.defaultCurrency,
    density: enumOf(raw.density, ['comfortable', 'compact'] as const, d.density),
    theme: enumOf(raw.theme, ['light', 'dark', 'system'] as const, d.theme),
    resultsPerPage: Math.round(num(raw.resultsPerPage, 10, 500, d.resultsPerPage) ?? d.resultsPerPage),
    relatedTitlesDefault: bool(raw.relatedTitlesDefault, d.relatedTitlesDefault),
    hideNotInterested: bool(raw.hideNotInterested, d.hideNotInterested),
    disabledSources: strList(raw.disabledSources, 500, 80),
    enabledSources: strList(raw.enabledSources, 500, 80),
    customBoards: customBoards(raw.customBoards),
    autoSearchOnLoad: bool(raw.autoSearchOnLoad, d.autoSearchOnLoad),
  };
}

export function loadSettings(storage: KeyValueStorage | null): Settings {
  return sanitizeSettings(readJson(storage, STORAGE_KEYS.settings));
}

export function saveSettings(storage: KeyValueStorage | null, settings: Settings): boolean {
  return writeJson(storage, STORAGE_KEYS.settings, settings);
}

/* ------------------------------------------------------------------ */
/* Query / filters (last search)                                       */
/* ------------------------------------------------------------------ */

export function sanitizeAdvanced(raw: unknown, d: AdvancedOptions = DEFAULT_ADVANCED): AdvancedOptions {
  if (!isObj(raw)) return { ...d, includeKeywords: [...d.includeKeywords], excludeKeywords: [...d.excludeKeywords], searchIn: [...d.searchIn] };
  const searchIn = enumList(raw.searchIn, SEARCH_FIELDS);
  return {
    includeKeywords: strList(raw.includeKeywords, 30, 120),
    includeMode: enumOf(raw.includeMode, ['any', 'all'] as const, d.includeMode),
    excludeKeywords: strList(raw.excludeKeywords, 50, 120),
    exactTitle: bool(raw.exactTitle, d.exactTitle),
    relatedTitles: bool(raw.relatedTitles, d.relatedTitles),
    searchIn: searchIn.length ? searchIn : [...d.searchIn],
    booleanQuery: typeof raw.booleanQuery === 'string' ? raw.booleanQuery.slice(0, 2000) : d.booleanQuery,
  };
}

export function sanitizeQuery(raw: unknown, d: SearchQuery = DEFAULT_QUERY): SearchQuery {
  if (!isObj(raw)) return { ...d, advanced: sanitizeAdvanced(null, d.advanced) };
  return {
    titles: strList(raw.titles, 20, 120),
    locations: locationList(raw.locations),
    excludedLocations: locationList(raw.excludedLocations),
    includeRemote: bool(raw.includeRemote, d.includeRemote),
    advanced: sanitizeAdvanced(raw.advanced, d.advanced),
  };
}

export function sanitizeFilters(raw: unknown, d: SearchFilters = DEFAULT_FILTERS): SearchFilters {
  if (!isObj(raw)) return { ...d };
  const currency = str(raw.salaryCurrency, 3);
  const salary = (v: unknown) => num(v, 0, 1e9, null);
  return {
    datePosted: sanitizeDatePosted(raw.datePosted, d.datePosted),
    includeUnknownDates: bool(raw.includeUnknownDates, d.includeUnknownDates),
    workplace: enumList(raw.workplace, REMOTE_TYPES),
    remoteScope: enumOf(raw.remoteScope, ['any', 'worldwide', 'restricted'] as const, d.remoteScope),
    visa: enumList(raw.visa, VISA_STATUSES),
    employmentTypes: enumList(raw.employmentTypes, EMPLOYMENT_TYPES),
    experienceLevels: enumList(raw.experienceLevels, EXPERIENCE_LEVELS),
    noExperienceRequired: bool(raw.noExperienceRequired, d.noExperienceRequired),
    maxYearsExperience: num(raw.maxYearsExperience, 0, 60, null),
    salaryMin: salary(raw.salaryMin),
    salaryMax: salary(raw.salaryMax),
    salaryCurrency: currency && /^[A-Za-z]{3}$/.test(currency) ? currency.toUpperCase() : d.salaryCurrency,
    salaryPeriod: enumOf(raw.salaryPeriod, SALARY_PERIODS, d.salaryPeriod),
    salaryDisclosure: enumOf(raw.salaryDisclosure, ['all', 'disclosed', 'undisclosed'] as const, d.salaryDisclosure),
    companies: strList(raw.companies, 100, 200),
    excludedCompanies: strList(raw.excludedCompanies, 200, 200),
    industries: strList(raw.industries, 100, 120),
    companySizes: strList(raw.companySizes, 50, 60),
    excludeAgencies: bool(raw.excludeAgencies, d.excludeAgencies),
    postedBy: enumList(raw.postedBy, POSTED_BY),
    education: enumList(raw.education, EDUCATION_LEVELS),
    englishSpeaking: bool(raw.englishSpeaking, d.englishSpeaking),
    languages: strList(raw.languages, 30, 60),
    securityClearance: enumOf(raw.securityClearance, ['any', 'required', 'exclude'] as const, d.securityClearance),
    equity: bool(raw.equity, d.equity),
    relocation: bool(raw.relocation, d.relocation),
    hasDeadline: bool(raw.hasDeadline, d.hasDeadline),
    newlyDiscovered: bool(raw.newlyDiscovered, d.newlyDiscovered),
    easyApply: bool(raw.easyApply, d.easyApply),
    sources: strList(raw.sources, 500, 80),
    hideNotInterested: bool(raw.hideNotInterested, d.hideNotInterested),
    hideApplied: bool(raw.hideApplied, d.hideApplied),
  };
}

/** Query defaults derived from settings (preferred titles/locations, related-titles default). */
export function queryFromSettings(s: Settings): SearchQuery {
  return {
    ...DEFAULT_QUERY,
    titles: [...s.preferredTitles],
    locations: [...s.preferredLocations],
    excludedLocations: [],
    advanced: { ...DEFAULT_ADVANCED, relatedTitles: s.relatedTitlesDefault, searchIn: [...DEFAULT_ADVANCED.searchIn] },
  };
}

/** Filter defaults derived from settings (date window, workplace, currency, hide not-interested). */
export function filtersFromSettings(s: Settings): SearchFilters {
  return {
    ...DEFAULT_FILTERS,
    datePosted: s.defaultDatePosted,
    workplace: [...s.defaultWorkplace],
    salaryCurrency: s.defaultCurrency,
    hideNotInterested: s.hideNotInterested,
  };
}

export interface LastSearch {
  version: 1;
  query: SearchQuery;
  filters: SearchFilters;
  sort: SortOption;
  savedAt: string;
}

export function loadLastSearch(storage: KeyValueStorage | null, settings: Settings): LastSearch | null {
  const raw = readJson(storage, STORAGE_KEYS.lastSearch);
  if (!isObj(raw) || raw.version !== 1) return null;
  return {
    version: 1,
    query: sanitizeQuery(raw.query, queryFromSettings(settings)),
    filters: sanitizeFilters(raw.filters, filtersFromSettings(settings)),
    sort: sanitizeSort(raw.sort, settings.defaultSort),
    savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : new Date(0).toISOString(),
  };
}

export function saveLastSearch(storage: KeyValueStorage | null, value: Omit<LastSearch, 'version'>): boolean {
  return writeJson(storage, STORAGE_KEYS.lastSearch, { version: 1, ...value });
}

/* ------------------------------------------------------------------ */
/* Title history                                                       */
/* ------------------------------------------------------------------ */

export function loadTitleHistory(storage: KeyValueStorage | null): string[] {
  return strList(readJson(storage, STORAGE_KEYS.titleHistory), TITLE_HISTORY_MAX, 120);
}

export function saveTitleHistory(storage: KeyValueStorage | null, history: string[]): boolean {
  return writeJson(storage, STORAGE_KEYS.titleHistory, history.slice(0, TITLE_HISTORY_MAX));
}

/** Most recent first, case-insensitive dedupe, capped. `titles` keep their order at the top. */
export function pushTitleHistory(history: string[], titles: string[], max = TITLE_HISTORY_MAX): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of [...titles, ...history]) {
    const clean = typeof t === 'string' ? t.trim().replace(/\s+/g, ' ') : '';
    if (!clean) continue;
    const k = clean.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Source health                                                       */
/* ------------------------------------------------------------------ */

export function loadSourceHealth(storage: KeyValueStorage | null): Record<string, SourceHealth> {
  const raw = readJson(storage, STORAGE_KEYS.sourceHealth);
  if (!isObj(raw)) return {};
  const out: Record<string, SourceHealth> = {};
  for (const [id, v] of Object.entries(raw)) {
    if (!isObj(v) || id.length > 80) continue;
    out[id] = {
      lastSuccessAt: typeof v.lastSuccessAt === 'string' ? v.lastSuccessAt : null,
      lastErrorAt: typeof v.lastErrorAt === 'string' ? v.lastErrorAt : null,
      lastError: str(v.lastError, 500),
      lastCount: num(v.lastCount, 0, 1e7, null),
    };
  }
  return out;
}

export function saveSourceHealth(storage: KeyValueStorage | null, health: Record<string, SourceHealth>): boolean {
  return writeJson(storage, STORAGE_KEYS.sourceHealth, health);
}

/** Health after a response: 'ok' records success + count, 'error' records the error; other states leave it unchanged. */
export function updateSourceHealth(
  health: Record<string, SourceHealth>,
  res: Pick<SourceSearchResponse, 'sourceId' | 'status' | 'error'> & { count: number },
  now: Date,
): Record<string, SourceHealth> {
  const prev = health[res.sourceId] ?? { lastSuccessAt: null, lastErrorAt: null, lastError: null, lastCount: null };
  if (res.status === 'ok') {
    return { ...health, [res.sourceId]: { ...prev, lastSuccessAt: now.toISOString(), lastCount: res.count } };
  }
  if (res.status === 'error') {
    return { ...health, [res.sourceId]: { ...prev, lastErrorAt: now.toISOString(), lastError: res.error ?? 'Unknown error' } };
  }
  return health;
}
