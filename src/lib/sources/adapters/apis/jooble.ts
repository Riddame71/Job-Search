/**
 * Jooble — international job-search aggregator (REST API, key on request).
 * Key request form: https://jooble.org/api/about
 *
 *  POST https://jooble.org/api/{key}
 *       { keywords, location, page, ResultOnPage, datecreatedfrom: "yyyy-mm-dd" }
 *  → { totalCount, jobs: [{ id, title, location, snippet, salary, source, type, link, company, updated }] }
 *
 * Provenance: `updated` is Jooble's last-update timestamp, NOT the publication
 * date → mapped to updatedAt only (postedAt stays unknown). `datecreatedfrom`
 * restricts results upstream to jobs created inside the requested window.
 * `snippet` is an HTML excerpt → descriptionTruncated. `salary` is free text.
 */
import type { RawJobInput, SourceSearchParams } from '@/lib/types';
import type { AdapterContext, AdapterSearchResult, SourceAdapter } from '@/lib/sources/types';
import { cleanText, dedupeRaw, isoDateDaysAgo, placeText, searchTerms, settleAll } from './shared';

const NAME = 'Jooble';
const PAGE_SIZE = 50;
const MAX_REQUESTS = 10;

export interface JoobleJob {
  id?: number | string;
  title?: string;
  location?: string;
  snippet?: string;
  salary?: string;
  source?: string;
  type?: string;
  link?: string;
  company?: string;
  updated?: string;
}
interface JoobleResponse {
  totalCount?: number;
  jobs?: JoobleJob[];
}

/**
 * Jooble ids are signed 64-bit integers (e.g. -5786143236393539577) that JSON.parse would
 * round to the nearest double — corrupting ids and colliding distinct jobs. Quote them first.
 */
export function parseJoobleResponse(text: string): JoobleResponse {
  return JSON.parse(text.replace(/"id"\s*:\s*(-?\d+)/g, '"id":"$1"')) as JoobleResponse;
}

export function mapJoobleJob(r: JoobleJob): RawJobInput | null {
  const title = cleanText(r.title);
  if (r.id === undefined || r.id === null || !title || !r.link) return null;
  return {
    externalId: String(r.id),
    title,
    company: cleanText(r.company),
    url: r.link,
    locations: r.location ? [cleanText(r.location)] : [],
    employmentTypes: r.type ? [r.type] : [],
    salaryText: r.salary ? cleanText(r.salary) : null,
    updatedAt: r.updated ?? null,
    descriptionHtml: r.snippet || null,
    descriptionTruncated: true,
    metadata: { publisher: r.source ?? null },
  };
}

/** One location string per selection ("Berlin, Germany", "Texas, United States", "Germany"). */
export function joobleLocations(params: Pick<SourceSearchParams, 'locations'>): string[] {
  const out: string[] = [];
  for (const l of params.locations) {
    let s: string;
    if (l.kind === 'region' || l.kind === 'country') s = l.name;
    else s = [placeText(l), l.kind === 'city' || l.kind === 'postal' ? (l.stateName ?? null) : null, l.countryName].filter(Boolean).join(', ');
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

export const jooble: SourceAdapter = {
  def: {
    id: 'jooble',
    name: NAME,
    homepage: 'https://jooble.org',
    category: 'aggregator',
    method: 'official_api',
    description: 'International job-search engine aggregating thousands of job boards and career sites in 60+ countries.',
    countries: 'global',
    remoteOnly: false,
    jobTypes: ['all'],
    capabilities: { keywordSearch: true, locationSearch: true, pagination: true, details: false, salary: true, postedDate: false },
    rateLimit: 'Per-key quota set by Jooble. Up to 10 requests per search (titles × locations), cached 1 h.',
    cacheTtlSeconds: 3600,
    timeoutMs: 20000,
    requiresConfig: {
      env: ['JOOBLE_API_KEY'],
      signupUrl: 'https://jooble.org/api/about',
      note: 'Request a free API key with the form on the Jooble API page.',
    },
    enabledByDefault: true,
    limitations: [
      'Jooble returns a last-updated date, not the original publication date (the date is shown as unknown).',
      'Descriptions are snippets; links go through Jooble to the original posting.',
      'Salary is free text when present.',
    ],
    attribution: 'Jobs by Jooble.',
    tested: null,
  },

  isConfigured: (env) => !!env.JOOBLE_API_KEY,

  async search(params: SourceSearchParams, ctx: AdapterContext): Promise<AdapterSearchResult> {
    const key = ctx.env.JOOBLE_API_KEY ?? '';
    const terms = searchTerms(params, 6, ctx, NAME);
    const locs = joobleLocations(params);
    let combos = (terms.length ? terms : ['']).flatMap((t) => (locs.length ? locs : ['']).map((l) => ({ t, l })));
    if (combos.length > MAX_REQUESTS) {
      ctx.warn(`Jooble: searched ${MAX_REQUESTS} of ${combos.length} title × location combinations.`);
      combos = combos.slice(0, MAX_REQUESTS);
    }
    const since = params.maxAgeDays ? isoDateDaysAgo(ctx.now, Math.ceil(params.maxAgeDays)) : null;
    const pages = await settleAll(
      ctx,
      combos.map(({ t, l }) => async () =>
        parseJoobleResponse(
          await ctx.fetchText(`https://jooble.org/api/${encodeURIComponent(key)}`, {
            method: 'POST',
            json: {
              keywords: t,
              location: l,
              page: String(params.page),
              ResultOnPage: String(PAGE_SIZE),
              ...(since ? { datecreatedfrom: since } : {}),
            },
            headers: { accept: 'application/json' },
            ttlSeconds: 1800,
          }),
        ),
      ),
      NAME,
    );
    const jobs: RawJobInput[] = [];
    let hasMore = false;
    for (const p of pages) {
      for (const r of p.jobs ?? []) {
        const j = mapJoobleJob(r);
        if (j) jobs.push(j);
      }
      if ((p.totalCount ?? 0) > params.page * PAGE_SIZE) hasMore = true;
    }
    const total = combos.length === 1 && pages.length === 1 && typeof pages[0].totalCount === 'number' ? pages[0].totalCount : null;
    return { jobs: dedupeRaw(jobs), total, hasMore, nextPage: hasMore ? params.page + 1 : null };
  },
};
