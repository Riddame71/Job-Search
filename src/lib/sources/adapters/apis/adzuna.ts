/**
 * Adzuna — job-search API covering 19 countries (aggregator of employer sites,
 * agencies and job boards). Free developer key: https://developer.adzuna.com/
 *
 *  GET https://api.adzuna.com/v1/api/jobs/{cc}/search/{page}
 *      ?app_id&app_key&results_per_page=50&what_phrase=&where=&max_days_old=&sort_by=date&content-type=application/json
 *
 * Field provenance: title, company.display_name, location.display_name/area,
 * created (publication date) → postedAt, redirect_url → url (Adzuna's tracked link
 * to the vacancy), description → snippet (descriptionTruncated), contract_type /
 * contract_time → employment types, salary_min/max → salary ONLY when
 * salary_is_predicted !== "1" (Adzuna's estimates are not advertised salaries).
 * Adzuna reports salaries as annual figures in the endpoint country's currency.
 */
import type { RawJobInput, SourceSearchParams } from '@/lib/types';
import type { AdapterContext, AdapterSearchResult, SourceAdapter } from '@/lib/sources/types';
import { bareStateCode, cleanText, dedupeRaw, locationQueries, placeText, positive, searchTerms, settleAll } from './shared';

const NAME = 'Adzuna';
const PAGE_SIZE = 50;
const MAX_REQUESTS = 12;

/** Adzuna endpoint country → ISO 4217 currency of its salaries. */
export const ADZUNA_COUNTRIES: Record<string, string> = {
  gb: 'GBP',
  us: 'USD',
  at: 'EUR',
  au: 'AUD',
  be: 'EUR',
  br: 'BRL',
  ca: 'CAD',
  ch: 'CHF',
  de: 'EUR',
  es: 'EUR',
  fr: 'EUR',
  in: 'INR',
  it: 'EUR',
  mx: 'MXN',
  nl: 'EUR',
  nz: 'NZD',
  pl: 'PLN',
  sg: 'SGD',
  za: 'ZAR',
};
const SUPPORTED = Object.keys(ADZUNA_COUNTRIES).map((c) => c.toUpperCase());
/** Searched when the user selected no location (reported via ctx.warn). */
export const ADZUNA_DEFAULT_COUNTRIES = ['us', 'gb', 'de', 'ca', 'au', 'in'];

export interface AdzunaJob {
  id: string | number;
  adref?: string;
  title?: string;
  description?: string;
  created?: string;
  redirect_url?: string;
  company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] };
  category?: { label?: string; tag?: string };
  salary_min?: number;
  salary_max?: number;
  salary_is_predicted?: string | number;
  contract_type?: string;
  contract_time?: string;
  latitude?: number;
  longitude?: number;
}
interface AdzunaResponse {
  count?: number;
  results?: AdzunaJob[];
}

/** ISO2 → Adzuna endpoint code (GB → gb; UK alias handled by the geo layer). */
function endpointFor(cc: string): string | null {
  const c = cc.toLowerCase() === 'uk' ? 'gb' : cc.toLowerCase();
  return c in ADZUNA_COUNTRIES ? c : null;
}

export function mapAdzunaJob(r: AdzunaJob, cc: string): RawJobInput | null {
  const title = cleanText(r.title);
  if (r.id === undefined || r.id === null || !title || !r.redirect_url) return null;
  const predicted = String(r.salary_is_predicted ?? '0') === '1';
  const min = positive(r.salary_min);
  const max = positive(r.salary_max);
  const currency = ADZUNA_COUNTRIES[cc] ?? null;
  const types: string[] = [];
  if (r.contract_time === 'full_time') types.push('full_time');
  if (r.contract_time === 'part_time') types.push('part_time');
  if (r.contract_type === 'contract') types.push('contract');
  // contract_type 'permanent' is not an employment type in our model — kept in metadata.
  const area = r.location?.area ?? [];
  return {
    externalId: `${cc}-${r.id}`,
    title,
    company: cleanText(r.company?.display_name),
    url: r.redirect_url,
    locations: r.location?.display_name ? [cleanText(r.location.display_name)] : [],
    countryCode: cc.toUpperCase(),
    employmentTypes: types,
    salary:
      !predicted && (min !== null || max !== null)
        ? { min, max, currency, period: 'year', raw: null }
        : null,
    postedAt: r.created ?? null,
    descriptionText: r.description ? cleanText(r.description) : null,
    descriptionTruncated: true,
    tags: r.category?.label ? [r.category.label] : [],
    metadata: {
      adzunaId: String(r.id),
      endpoint: cc,
      locationArea: area,
      contractType: r.contract_type ?? null,
      category: r.category?.tag ?? null,
      salaryIsPredicted: predicted,
      ...(predicted && (min !== null || max !== null) ? { predictedSalary: { min, max, currency } } : {}),
      ...(typeof r.latitude === 'number' && typeof r.longitude === 'number' ? { lat: r.latitude, lon: r.longitude } : {}),
    },
  };
}

interface Combo {
  cc: string;
  where: string | null;
  term: string;
}

export function adzunaUrl(c: Combo, params: Pick<SourceSearchParams, 'maxAgeDays' | 'page'>, env: Record<string, string | undefined>): string {
  const u = new URL(`https://api.adzuna.com/v1/api/jobs/${c.cc}/search/${params.page}`);
  u.searchParams.set('app_id', env.ADZUNA_APP_ID ?? '');
  u.searchParams.set('app_key', env.ADZUNA_APP_KEY ?? '');
  u.searchParams.set('results_per_page', String(PAGE_SIZE));
  if (c.term) u.searchParams.set('what_phrase', c.term);
  if (c.where) u.searchParams.set('where', c.where);
  if (params.maxAgeDays) u.searchParams.set('max_days_old', String(Math.ceil(params.maxAgeDays)));
  u.searchParams.set('sort_by', 'date');
  u.searchParams.set('content-type', 'application/json');
  return u.toString();
}

/** Selection → (endpoint, where) pairs. States/cities/postal codes become `where`. */
export function adzunaTargets(params: Pick<SourceSearchParams, 'locations'>): { cc: string; where: string | null }[] {
  const out: { cc: string; where: string | null }[] = [];
  for (const q of locationQueries(params.locations, SUPPORTED)) {
    const cc = endpointFor(q.countryCode);
    if (!cc) continue;
    if (!q.place) out.push({ cc, where: null });
    else if (q.place.kind === 'city' && cc === 'us' && q.place.stateCode) out.push({ cc, where: `${placeText(q.place)}, ${bareStateCode(q.place.stateCode)}` });
    else out.push({ cc, where: placeText(q.place) });
  }
  return out;
}

export const adzuna: SourceAdapter = {
  def: {
    id: 'adzuna',
    name: NAME,
    homepage: 'https://www.adzuna.com',
    category: 'aggregator',
    method: 'official_api',
    description: 'Large job-search engine aggregating employer sites, agencies and boards in 19 countries (official API).',
    countries: SUPPORTED,
    remoteOnly: false,
    jobTypes: ['all'],
    capabilities: { keywordSearch: true, locationSearch: true, pagination: true, details: false, salary: true, postedDate: true },
    rateLimit: 'Free tier ≈ 25 requests/min and 250/day. Up to 12 requests per search (titles × countries), cached 1 h.',
    cacheTtlSeconds: 3600,
    timeoutMs: 20000,
    requiresConfig: {
      env: ['ADZUNA_APP_ID', 'ADZUNA_APP_KEY'],
      signupUrl: 'https://developer.adzuna.com/signup',
      note: 'Free developer account; create an application to get the app id and key.',
    },
    enabledByDefault: true,
    limitations: [
      'Descriptions are short snippets — open the job on Adzuna for the full text.',
      'Links go through Adzuna (redirect to the employer or board).',
      "Salaries Adzuna estimates ('predicted') are never shown as advertised salaries.",
      'Without a selected location only US, UK, Germany, Canada, Australia and India are searched.',
    ],
    attribution: 'Jobs by Adzuna.',
    tested: null,
  },

  isConfigured: (env) => !!env.ADZUNA_APP_ID && !!env.ADZUNA_APP_KEY,

  supports(params) {
    if (!params.locations.length) return { ok: true };
    return adzunaTargets(params).length
      ? { ok: true }
      : { ok: false, reason: 'Adzuna does not cover the selected countries (it covers 19 countries such as US, UK, DE, FR, IN, AU, CA).' };
  },

  async search(params: SourceSearchParams, ctx: AdapterContext): Promise<AdapterSearchResult> {
    let targets = adzunaTargets(params);
    if (!params.locations.length) {
      targets = ADZUNA_DEFAULT_COUNTRIES.map((cc) => ({ cc, where: null }));
      ctx.warn('Adzuna: no location selected — searched US, UK, Germany, Canada, Australia and India only.');
    }
    const terms = searchTerms(params, 6, ctx, NAME);
    let combos: Combo[] = (terms.length ? terms : ['']).flatMap((term) => targets.map((t) => ({ ...t, term })));
    if (combos.length > MAX_REQUESTS) {
      ctx.warn(`Adzuna: searched ${MAX_REQUESTS} of ${combos.length} title × location combinations (free-tier rate limit).`);
      combos = combos.slice(0, MAX_REQUESTS);
    }
    const pages = await settleAll(
      ctx,
      combos.map((c) => async () => ({ c, res: await ctx.fetchJson<AdzunaResponse>(adzunaUrl(c, params, ctx.env), { ttlSeconds: 1800 }) })),
      NAME,
    );
    const jobs: RawJobInput[] = [];
    let hasMore = false;
    for (const { c, res } of pages) {
      for (const r of res.results ?? []) {
        const j = mapAdzunaJob(r, c.cc);
        if (j) jobs.push(j);
      }
      if ((res.count ?? 0) > params.page * PAGE_SIZE) hasMore = true;
    }
    const total = combos.length === 1 && pages.length === 1 && typeof pages[0].res.count === 'number' ? pages[0].res.count : null;
    return { jobs: dedupeRaw(jobs), total, hasMore, nextPage: hasMore ? params.page + 1 : null };
  },
};
