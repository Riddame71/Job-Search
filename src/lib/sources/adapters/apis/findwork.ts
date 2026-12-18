/**
 * Findwork.dev — developer/tech job aggregator (official REST API, free key).
 * Key: https://findwork.dev/developers/   Header: Authorization: Token <key>
 *
 *  GET https://findwork.dev/api/jobs/?search=&location=&remote=true&sort_by=date&page=
 *  → { count, next, previous, results: [{ id, role, company_name, company_num_employees, employment_type,
 *       location, remote, logo, url, text (HTML), date_posted, keywords[], source }] }
 *
 * Provenance: role → title, company_name → company, date_posted → postedAt, text → descriptionHtml,
 * remote (boolean) → remote (true only), employment_type → types, company_num_employees → companySize.
 */
import type { RawJobInput, SourceSearchParams } from '@/lib/types';
import type { AdapterContext, AdapterSearchResult, SourceAdapter } from '@/lib/sources/types';
import { cleanText, dedupeRaw, onlyRemoteRequested, placeText, searchTerms, settleAll } from './shared';

const NAME = 'Findwork';
const MAX_REQUESTS = 8;

export interface FindworkJob {
  id: number | string;
  role?: string;
  company_name?: string;
  company_num_employees?: string | number | null;
  employment_type?: string | null;
  location?: string | null;
  remote?: boolean | null;
  logo?: string | null;
  url?: string;
  text?: string | null;
  date_posted?: string | null;
  keywords?: string[] | null;
  source?: string | null;
}
interface FindworkResponse {
  count?: number;
  next?: string | null;
  results?: FindworkJob[];
}

export function mapFindworkJob(r: FindworkJob): RawJobInput | null {
  const title = cleanText(r.role);
  if (r.id === undefined || r.id === null || !title || !r.url) return null;
  return {
    externalId: String(r.id),
    title,
    company: cleanText(r.company_name),
    url: r.url,
    companyLogo: r.logo ?? null,
    companySize: r.company_num_employees !== null && r.company_num_employees !== undefined && r.company_num_employees !== '' ? String(r.company_num_employees) : null,
    locations: r.location ? [cleanText(r.location)] : [],
    remote: r.remote === true ? 'remote' : null,
    employmentTypes: r.employment_type ? [r.employment_type] : [],
    postedAt: r.date_posted ?? null,
    descriptionHtml: r.text ?? null,
    tags: (r.keywords ?? []).filter(Boolean),
    metadata: { publisher: r.source ?? null },
  };
}

export const findwork: SourceAdapter = {
  def: {
    id: 'findwork',
    name: NAME,
    homepage: 'https://findwork.dev',
    category: 'tech',
    method: 'official_api',
    description: 'Software-development and tech jobs aggregated from many boards and communities (official API).',
    countries: 'global',
    remoteOnly: false,
    jobTypes: ['tech', 'engineering', 'design', 'product'],
    capabilities: { keywordSearch: true, locationSearch: true, pagination: true, details: false, salary: false, postedDate: true },
    rateLimit: 'Free key; fair use. Up to 8 requests per search, cached 1 h.',
    cacheTtlSeconds: 3600,
    timeoutMs: 20000,
    requiresConfig: {
      env: ['FINDWORK_API_KEY'],
      signupUrl: 'https://findwork.dev/developers/',
      note: 'Create a free account and copy the API token.',
    },
    enabledByDefault: true,
    limitations: ['Mostly software/tech roles.', 'No structured salary.'],
    attribution: 'Jobs via Findwork.dev.',
    tested: null,
  },

  isConfigured: (env) => !!env.FINDWORK_API_KEY,

  async search(params: SourceSearchParams, ctx: AdapterContext): Promise<AdapterSearchResult> {
    const headers = { authorization: `Token ${ctx.env.FINDWORK_API_KEY ?? ''}` };
    const terms = searchTerms(params, 6, ctx, NAME);
    const places = [...new Set(params.locations.filter((l) => l.kind !== 'region').map((l) => (l.kind === 'country' ? (l.countryName ?? l.name) : placeText(l))))];
    let combos = (terms.length ? terms : ['']).flatMap((t) => (places.length ? places : [null]).map((p) => ({ t, p })));
    if (combos.length > MAX_REQUESTS) {
      ctx.warn(`Findwork: searched ${MAX_REQUESTS} of ${combos.length} title × location combinations.`);
      combos = combos.slice(0, MAX_REQUESTS);
    }
    const pages = await settleAll(
      ctx,
      combos.map(({ t, p }) => () => {
        const u = new URL('https://findwork.dev/api/jobs/');
        if (t) u.searchParams.set('search', t);
        if (p) u.searchParams.set('location', p);
        if (onlyRemoteRequested(params)) u.searchParams.set('remote', 'true');
        u.searchParams.set('sort_by', 'date');
        if (params.page > 1) u.searchParams.set('page', String(params.page));
        return ctx.fetchJson<FindworkResponse>(u.toString(), { headers, ttlSeconds: 1800 });
      }),
      NAME,
    );
    const jobs: RawJobInput[] = [];
    let hasMore = false;
    for (const p of pages) {
      for (const r of p.results ?? []) {
        const j = mapFindworkJob(r);
        if (j) jobs.push(j);
      }
      if (p.next) hasMore = true;
    }
    const total = combos.length === 1 && pages.length === 1 && typeof pages[0].count === 'number' ? pages[0].count : null;
    return { jobs: dedupeRaw(jobs), total, hasMore, nextPage: hasMore ? params.page + 1 : null };
  },
};
