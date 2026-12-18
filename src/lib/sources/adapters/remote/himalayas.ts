/**
 * Himalayas — official public Remote Jobs API (search endpoint).
 * https://himalayas.app/jobs/api/search?q=…&sort=recent&page=N[&country=XX]
 * Docs: https://himalayas.app/docs/remote-jobs-api  (OpenAPI: /docs/openapi.json)
 *
 * - 20 results per page; one query per title (OR semantics), newest first.
 * - `country` takes one country per request and includes worldwide jobs.
 * - `pubDate` is documented as "when the job was last updated", so it is
 *   exposed as `updatedAt`, never as `postedAt` (golden rule 3). A job last
 *   updated before the date window was necessarily posted before it too, so
 *   such jobs are dropped here.
 * - Terms: Apply must use `applicationLink`; credit Himalayas visibly.
 * - Optional HIMALAYAS_API_KEY (free) raises the shared public rate limit.
 */
import type { RawJobInput, SourceSearchParams } from '@/lib/types';
import type { AdapterContext, SourceAdapter } from '@/lib/sources/types';
import {
  cutoffMs,
  dedupeByExternalId,
  errText,
  isoDate,
  mapLimit,
  parseDate,
  plannedQueries,
  positiveNumber,
  remoteOnlySupport,
  salaryPeriod,
  str,
} from './util';

const API = 'https://himalayas.app/jobs/api/search';
const TTL = 3600;
const MAX_QUERIES = 6;
const MAX_PAGES = 2;
const MAX_COUNTRIES = 2;
const PAGE_SIZE = 20;

interface HimalayasJob {
  title?: string;
  excerpt?: string;
  companyName?: string;
  companySlug?: string;
  companyLogo?: string;
  employmentType?: string;
  minSalary?: number | null;
  maxSalary?: number | null;
  salaryPeriod?: string;
  seniority?: string[];
  currency?: string;
  locationRestrictions?: string[];
  timezoneRestrictions?: number[];
  categories?: string[];
  parentCategories?: string[];
  description?: string;
  pubDate?: number;
  expiryDate?: number;
  applicationLink?: string;
  guid?: string;
}

interface HimalayasResponse {
  totalCount?: number;
  jobs?: HimalayasJob[];
}

/** Himalayas job → RawJobInput. */
export function mapHimalayasJob(j: HimalayasJob): RawJobInput | null {
  const title = str(j.title);
  const company = str(j.companyName);
  const guid = str(j.guid);
  if (!title || !company || !guid) return null;
  const id = guid.match(/himalayas\.app\/companies\/([^?#]+)/)?.[1] ?? guid;

  const restrictions = (j.locationRestrictions ?? []).filter((c): c is string => !!str(c));
  // Documented: an empty locationRestrictions array means open worldwide.
  const scope = restrictions.length ? restrictions.join(', ') : 'Worldwide';
  const min = positiveNumber(j.minSalary);
  const max = positiveNumber(j.maxSalary);
  const periodRaw = str(j.salaryPeriod) ?? 'annual';
  const period = salaryPeriod(periodRaw);
  const currency = str(j.currency);
  const salary =
    min || max
      ? {
          min,
          max,
          currency,
          period,
          // 'fortnightly' has no SalaryPeriod equivalent: keep the advertised figures as raw text.
          raw: period ? null : `${currency ?? ''} ${min ?? ''}${max && max !== min ? `–${max}` : ''} per ${periodRaw}`.trim(),
        }
      : null;

  return {
    externalId: id,
    title,
    company,
    url: guid,
    applyUrl: str(j.applicationLink),
    companyLogo: str(j.companyLogo),
    // Very long country lists (e.g. 150 EMEA countries) stay in remoteScopeText only.
    locations: restrictions.length && restrictions.length <= 10 ? restrictions : [],
    remote: 'remote',
    remoteScopeText: scope,
    employmentTypes: str(j.employmentType) ? [j.employmentType as string] : [],
    experienceLevel: (j.seniority ?? []).find((s) => !!str(s)) ?? null,
    salary,
    postedAt: null,
    updatedAt: isoDate(j.pubDate),
    descriptionHtml: str(j.description),
    tags: (j.categories ?? []).map((c) => c.replace(/-/g, ' ')).slice(0, 15),
    metadata: {
      seniority: j.seniority ?? [],
      parentCategories: j.parentCategories ?? [],
      timezoneRestrictions: j.timezoneRestrictions ?? [],
      listingExpiresAt: isoDate(j.expiryDate),
      companySlug: j.companySlug ?? null,
    },
  };
}

/** Country filters worth sending upstream: only plain country selections, at most two. */
function upstreamCountries(params: SourceSearchParams): (string | null)[] {
  const locs = params.locations;
  if (!locs.length || locs.length > MAX_COUNTRIES) return [null];
  if (!locs.every((l) => l.kind !== 'region' && l.countryCode)) return [null];
  return [...new Set(locs.map((l) => l.countryCode as string))];
}

async function runQuery(
  q: string | null,
  country: string | null,
  cutoff: number | null,
  ctx: AdapterContext,
  headers: Record<string, string>,
): Promise<{ jobs: RawJobInput[]; capped: boolean }> {
  const jobs: RawJobInput[] = [];
  let seen = 0;
  let total = 0;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const sp = new URLSearchParams({ sort: 'recent', page: String(page) });
    if (q) sp.set('q', q);
    if (country) sp.set('country', country);
    const data = await ctx.fetchJson<HimalayasResponse>(`${API}?${sp}`, { ttlSeconds: TTL, headers });
    const batch = Array.isArray(data?.jobs) ? data.jobs : [];
    total = typeof data?.totalCount === 'number' ? data.totalCount : 0;
    seen += batch.length;
    let old = 0;
    for (const j of batch) {
      const updated = parseDate(j.pubDate)?.getTime() ?? null;
      if (cutoff !== null && updated !== null && updated < cutoff) {
        old++;
        continue;
      }
      const raw = mapHimalayasJob(j);
      if (raw) jobs.push(raw);
    }
    // Newest-first: once a page reaches jobs older than the window, later pages are older still.
    if (batch.length === 0 || old > 0 || seen >= total) return { jobs, capped: false };
  }
  return { jobs, capped: total > seen };
}

export const himalayas: SourceAdapter = {
  def: {
    id: 'himalayas',
    name: 'Himalayas',
    homepage: 'https://himalayas.app',
    category: 'remote',
    method: 'official_api',
    description: 'Large remote-jobs marketplace (100k+ listings) via the official Himalayas search API.',
    countries: 'global',
    remoteOnly: true,
    jobTypes: ['all'],
    capabilities: { keywordSearch: true, locationSearch: true, pagination: true, details: false, salary: true, postedDate: false },
    rateLimit:
      'Free public API; requests without a key share one public allowance (keyed: 60/min). Search answers are cached upstream ~1 h; we cache 1 h and send at most ~6 queries × 2 pages.',
    cacheTtlSeconds: TTL,
    timeoutMs: 25000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: [
      'Himalayas only exposes a "last updated" timestamp, so original posting dates are unknown (listed under unknown dates). Jobs last updated before the selected window are excluded.',
      'Search returns 20 jobs per page; we read the newest 40 per title and country.',
      'A country filter is sent upstream only when one or two countries are selected (it also returns worldwide jobs).',
    ],
    attribution: 'Jobs from Himalayas (himalayas.app). Apply buttons use the Himalayas application link as required by the API terms.',
    tested: { date: '2026-12-18', ok: true, note: 'Search API HTTP 200 (20/page, sort=recent); try-source ok (26 PM/BA, 12 SWE; country=DE filter: 13 PM).' },
  },
  supports: (params) => remoteOnlySupport(params, 'Himalayas'),
  async search(params, ctx) {
    const key = ctx.env.HIMALAYAS_API_KEY;
    const headers: Record<string, string> = key ? { authorization: `Bearer ${key}` } : {};
    const queries: (string | null)[] = plannedQueries(params, ctx, 'Himalayas', MAX_QUERIES);
    if (!queries.length) queries.push(null); // no titles/keywords → newest jobs
    const countries = upstreamCountries(params);
    const cutoff = cutoffMs(params, ctx.now);

    const tasks = queries.flatMap((q) => countries.map((c) => ({ q, c })));
    let failed = 0;
    let capped = 0;
    // Modest concurrency: unkeyed requests share one public allowance.
    const results = await mapLimit(tasks, 3, async (t) => {
      try {
        const r = await runQuery(t.q, t.c, cutoff, ctx, headers);
        if (r.capped) capped++;
        return r.jobs;
      } catch (err) {
        if (ctx.signal.aborted) throw err;
        failed++;
        ctx.warn(`Himalayas: query "${t.q ?? 'latest'}"${t.c ? ` (${t.c})` : ''} failed: ${errText(err)}`);
        return [];
      }
    });
    if (failed === tasks.length) throw new Error('All Himalayas queries failed');
    if (capped) {
      ctx.warn(`Himalayas: only the newest ${MAX_PAGES * PAGE_SIZE} results per query were read; ${capped} quer${capped === 1 ? 'y has' : 'ies have'} more matches upstream.`);
    }
    return { jobs: dedupeByExternalId(results.flat()), total: null, hasMore: capped > 0 };
  },
};
