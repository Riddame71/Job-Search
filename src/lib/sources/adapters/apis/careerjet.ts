/**
 * Careerjet — job-search engine with 90+ country sites (Partner API v4).
 * Docs: https://www.careerjet.com/partners/api  · Key: Careerjet publisher account.
 *
 *  GET https://search.api.careerjet.net/v4/query?locale_code=en_GB&keywords=&location=&sort=date&page=&page_size=100
 *      &user_ip=<end-user IP>&user_agent=<end-user UA>       (HTTP Basic auth: API key as user, empty password)
 *  → { type: 'JOBS', hits, pages, jobs: [{ title, company, date, description, locations, salary,
 *       salary_min, salary_max, salary_type (Y/M/W/D/H), salary_currency_code, url }] }
 *
 * `user_ip` and `user_agent` are REQUIRED by Careerjet (fraud protection). They come from the
 * request context when the server forwards them, or from CAREERJET_USER_IP / CAREERJET_USER_AGENT.
 * Jobs have no id: the externalId is a hash of the job URL. `description` is an excerpt.
 */
import { createHash } from 'node:crypto';
import type { RawJobInput, SalaryPeriod, SourceSearchParams } from '@/lib/types';
import type { AdapterContext, AdapterSearchResult, SourceAdapter } from '@/lib/sources/types';
import { basicAuth, cleanText, dedupeRaw, locationQueries, placeText, positive, searchTerms, settleAll } from './shared';

const NAME = 'Careerjet';
const PAGE_SIZE = 100;
const MAX_REQUESTS = 10;

/** ISO2 → Careerjet locale code (country sites listed by Careerjet). */
export const CAREERJET_LOCALES: Record<string, string> = {
  AE: 'en_AE', AR: 'es_AR', AT: 'de_AT', AU: 'en_AU', BD: 'en_BD', BE: 'nl_BE', BH: 'en_BH', BO: 'es_BO',
  BR: 'pt_BR', CA: 'en_CA', CH: 'de_CH', CL: 'es_CL', CN: 'zh_CN', CO: 'es_CO', CR: 'es_CR', CZ: 'cs_CZ',
  DE: 'de_DE', DK: 'da_DK', DO: 'es_DO', EC: 'es_EC', EG: 'en_EG', ES: 'es_ES', FI: 'fi_FI', FR: 'fr_FR',
  GB: 'en_GB', GR: 'el_GR', GT: 'es_GT', HK: 'en_HK', HU: 'hu_HU', ID: 'id_ID', IE: 'en_IE', IN: 'en_IN',
  IT: 'it_IT', JP: 'ja_JP', KE: 'en_KE', KR: 'ko_KR', KW: 'en_KW', LU: 'fr_LU', MA: 'fr_MA', MX: 'es_MX',
  MY: 'en_MY', NG: 'en_NG', NL: 'nl_NL', NO: 'no_NO', NZ: 'en_NZ', OM: 'en_OM', PA: 'es_PA', PE: 'es_PE',
  PH: 'en_PH', PK: 'en_PK', PL: 'pl_PL', PR: 'es_PR', PT: 'pt_PT', PY: 'es_PY', QA: 'en_QA', RO: 'ro_RO',
  RU: 'ru_RU', SA: 'en_SA', SE: 'sv_SE', SG: 'en_SG', SK: 'sk_SK', TH: 'th_TH', TR: 'tr_TR', TW: 'en_TW',
  UA: 'uk_UA', US: 'en_US', UY: 'es_UY', VE: 'es_VE', VN: 'vi_VN', ZA: 'en_ZA',
};
const DEFAULT_COUNTRIES = ['US', 'GB', 'IN', 'CA', 'AU', 'DE'];

const PERIOD: Record<string, SalaryPeriod> = { Y: 'year', M: 'month', W: 'week', D: 'day', H: 'hour' };

export interface CareerjetJob {
  title?: string;
  company?: string;
  date?: string;
  description?: string;
  locations?: string;
  salary?: string;
  salary_min?: number | string;
  salary_max?: number | string;
  salary_type?: string;
  salary_currency_code?: string;
  url?: string;
  site?: string;
}
interface CareerjetResponse {
  type?: string;
  hits?: number;
  pages?: number;
  message?: string;
  jobs?: CareerjetJob[];
}

/** "Wed,15 Nov 2025 19:13:43 GMT" → ISO; null when unparseable. */
export function careerjetDate(s?: string): string | null {
  if (!s) return null;
  const d = new Date(s.replace(/,(\S)/, ', $1'));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function mapCareerjetJob(r: CareerjetJob, countryCode: string | null): RawJobInput | null {
  const title = cleanText(r.title);
  if (!title || !r.url) return null;
  const min = positive(r.salary_min);
  const max = positive(r.salary_max);
  const period = r.salary_type ? (PERIOD[r.salary_type.toUpperCase()] ?? null) : null;
  const locations = (r.locations ?? '')
    .split(/\s*;\s*/)
    .map((s) => cleanText(s))
    .filter(Boolean);
  return {
    externalId: createHash('sha1').update(r.url).digest('hex').slice(0, 20),
    title,
    company: cleanText(r.company),
    url: r.url,
    locations,
    countryCode,
    salary:
      min !== null || max !== null
        ? { min, max, currency: r.salary_currency_code || null, period, raw: r.salary ? cleanText(r.salary) : null }
        : null,
    salaryText: min === null && max === null && r.salary ? cleanText(r.salary) : null,
    postedAt: careerjetDate(r.date),
    descriptionHtml: r.description || null,
    descriptionTruncated: true,
    metadata: { publisher: r.site ?? null },
  };
}

type CtxWithClient = AdapterContext & { clientIp?: string | null; clientUserAgent?: string | null };

export const careerjet: SourceAdapter = {
  def: {
    id: 'careerjet',
    name: NAME,
    homepage: 'https://www.careerjet.com',
    category: 'aggregator',
    method: 'official_api',
    description: 'Job-search engine indexing employer sites and job boards across 90+ countries (Partner API).',
    countries: Object.keys(CAREERJET_LOCALES),
    remoteOnly: false,
    jobTypes: ['all'],
    capabilities: { keywordSearch: true, locationSearch: true, pagination: true, details: false, salary: true, postedDate: true },
    rateLimit: 'Publisher API; up to 10 requests per search (titles × country sites), cached 1 h.',
    cacheTtlSeconds: 3600,
    timeoutMs: 20000,
    requiresConfig: {
      env: ['CAREERJET_API_KEY'],
      signupUrl: 'https://www.careerjet.com/partners/',
      note: 'Create a publisher account to get an API key. Careerjet also requires the end user\'s IP and user agent per request (forwarded by the server, or CAREERJET_USER_IP / CAREERJET_USER_AGENT).',
    },
    enabledByDefault: true,
    limitations: [
      'Descriptions are excerpts; links go through Careerjet to the original posting.',
      'Without a selected location only the US, UK, India, Canada, Australia and Germany sites are searched.',
    ],
    attribution: 'Jobs by Careerjet.',
    tested: null,
  },

  isConfigured: (env) => !!env.CAREERJET_API_KEY,

  supports(params) {
    if (!params.locations.length) return { ok: true };
    return locationQueries(params.locations, Object.keys(CAREERJET_LOCALES)).length
      ? { ok: true }
      : { ok: false, reason: 'Careerjet has no country site for the selected locations.' };
  },

  async search(params: SourceSearchParams, ctx: AdapterContext): Promise<AdapterSearchResult> {
    const c = ctx as CtxWithClient;
    const userIp = c.clientIp || ctx.env.CAREERJET_USER_IP;
    const userAgent = c.clientUserAgent || ctx.env.CAREERJET_USER_AGENT || 'Mozilla/5.0';
    if (!userIp) {
      throw new Error("Careerjet requires the end user's IP address: set CAREERJET_USER_IP (or have the server forward the client IP).");
    }
    let targets = locationQueries(params.locations, Object.keys(CAREERJET_LOCALES)).map((q) => ({
      cc: q.countryCode,
      location: q.place ? placeText(q.place) : null,
    }));
    if (!params.locations.length) {
      targets = DEFAULT_COUNTRIES.map((cc) => ({ cc, location: null }));
      ctx.warn('Careerjet: no location selected — searched the US, UK, India, Canada, Australia and Germany sites only.');
    }
    const terms = searchTerms(params, 6, ctx, NAME);
    let combos = (terms.length ? terms : ['']).flatMap((t) => targets.map((tg) => ({ t, ...tg })));
    if (combos.length > MAX_REQUESTS) {
      ctx.warn(`Careerjet: searched ${MAX_REQUESTS} of ${combos.length} title × location combinations.`);
      combos = combos.slice(0, MAX_REQUESTS);
    }
    const auth = { authorization: basicAuth(ctx.env.CAREERJET_API_KEY ?? '') };
    const page = Math.min(10, params.page);
    const results = await settleAll(
      ctx,
      combos.map((cb) => async () => {
        const u = new URL('https://search.api.careerjet.net/v4/query');
        u.searchParams.set('locale_code', CAREERJET_LOCALES[cb.cc]);
        if (cb.t) u.searchParams.set('keywords', cb.t);
        if (cb.location) u.searchParams.set('location', cb.location);
        u.searchParams.set('sort', 'date');
        u.searchParams.set('page', String(page));
        u.searchParams.set('page_size', String(PAGE_SIZE));
        u.searchParams.set('fragment_size', '300');
        u.searchParams.set('user_ip', userIp);
        u.searchParams.set('user_agent', userAgent);
        return { cb, res: await ctx.fetchJson<CareerjetResponse>(u.toString(), { headers: auth, ttlSeconds: 1800 }) };
      }),
      NAME,
    );
    const jobs: RawJobInput[] = [];
    let hasMore = false;
    for (const { cb, res } of results) {
      if (res.type && res.type !== 'JOBS') {
        ctx.warn(`Careerjet: "${cb.location ?? cb.cc}" was ambiguous for the ${CAREERJET_LOCALES[cb.cc]} site and returned no jobs.`);
        continue;
      }
      for (const r of res.jobs ?? []) {
        const j = mapCareerjetJob(r, cb.cc); // each Careerjet country site lists jobs in that country
        if (j) jobs.push(j);
      }
      if ((res.pages ?? 0) > page && page < 10) hasMore = true;
    }
    const total = combos.length === 1 && results.length === 1 && typeof results[0].res.hits === 'number' ? results[0].res.hits : null;
    return { jobs: dedupeRaw(jobs), total, hasMore, nextPage: hasMore ? page + 1 : null };
  },
};
