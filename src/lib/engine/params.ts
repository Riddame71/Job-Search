/**
 * Builds the per-source request parameters and the source plan for a search.
 * OWNER: search-engine agent (L2).  Pure functions, client-safe.
 */
import type { DatePosted, SearchFilters, SearchQuery, Settings, SourceSearchParams } from '@/lib/types';
import type { SourceInfo } from '@/lib/sources/types';

/** Max jobs requested from each source per page. */
export const SEARCH_LIMIT = 300;

/**
 * SourceSearchParams plus optional additive fields understood by the
 * prefilter (`minAgeDays` for "older than 14 days"). Unknown fields are
 * ignored by servers that do not support them.
 */
export type ClientSearchParams = SourceSearchParams & { minAgeDays?: number | null };

/** datePosted → upstream rolling window in days (null = any date). */
export function maxAgeDaysFor(datePosted: DatePosted): number | null {
  if (typeof datePosted === 'number' && Number.isFinite(datePosted) && datePosted > 0) {
    return Math.max(1, Math.round(datePosted));
  }
  return null;
}

/** datePosted → minimum age in days (only "older than 14 days"). */
export function minAgeDaysFor(datePosted: DatePosted): number | null {
  return datePosted === 'older_than_14' ? 14 : null;
}

function cleanList(values: string[], max: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of values) {
    if (typeof v !== 'string') continue;
    const t = v.trim().replace(/\s+/g, ' ');
    if (!t) continue;
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * SourceSearchParams for the current query + fetch-affecting filters.
 * Keys are emitted in a fixed order so identical searches produce identical
 * URLs (CDN cache hits).
 */
export function buildSearchParams(
  query: SearchQuery,
  filters: SearchFilters,
  settings: Pick<Settings, 'customBoards'>,
  page = 1,
): ClientSearchParams {
  const params: ClientSearchParams = {
    titles: cleanList(query.titles, 15),
    relatedTitles: !!query.advanced.relatedTitles,
    exactTitle: !!query.advanced.exactTitle,
    keywords: cleanList(query.advanced.includeKeywords, 15),
    locations: query.locations.slice(0, 30),
    workplace: [...new Set(filters.workplace)],
    maxAgeDays: maxAgeDaysFor(filters.datePosted),
    page: Math.max(1, Math.floor(page)),
    limit: SEARCH_LIMIT,
    customBoards: settings.customBoards ?? [],
  };
  const minAge = minAgeDaysFor(filters.datePosted);
  if (minAge !== null) params.minAgeDays = minAge;
  return params;
}

/** Stable identity of the fetch-affecting inputs (used to skip redundant re-runs). */
export function searchParamsKey(p: ClientSearchParams): string {
  return JSON.stringify({ ...p, page: 1 });
}

export type SourceToggleSettings = Pick<Settings, 'disabledSources' | 'enabledSources'>;

/** Not disabled by the user, and enabled by default or explicitly enabled. */
export function isSourceEnabledIn(settings: SourceToggleSettings, source: Pick<SourceInfo, 'id' | 'enabledByDefault'> | undefined, id?: string): boolean {
  const sourceId = source?.id ?? id ?? '';
  if (settings.disabledSources.includes(sourceId)) return false;
  if (!source) return true;
  return source.enabledByDefault || settings.enabledSources.includes(sourceId);
}

export interface SourcePlan {
  /** Sources to query. */
  run: SourceInfo[];
  /** Enabled but missing server configuration → state 'unconfigured', no request. */
  unconfigured: SourceInfo[];
  /** Disabled by the user (or off by default) → state 'disabled', no request. */
  disabled: SourceInfo[];
}

export function planSources(sources: SourceInfo[], settings: SourceToggleSettings): SourcePlan {
  const plan: SourcePlan = { run: [], unconfigured: [], disabled: [] };
  for (const s of sources) {
    if (!isSourceEnabledIn(settings, s)) plan.disabled.push(s);
    else if (!s.configured) plan.unconfigured.push(s);
    else plan.run.push(s);
  }
  return plan;
}

/** Something worth searching for (titles or include keywords). */
export function hasSearchInput(query: SearchQuery): boolean {
  return query.titles.some((t) => t.trim()) || query.advanced.includeKeywords.some((k) => k.trim());
}
