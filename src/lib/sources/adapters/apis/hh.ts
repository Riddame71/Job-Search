/**
 * HeadHunter (hh.ru / hh.kz / rabota.by …) — the largest job board in Russia and much of
 * the CIS. Public API (no key for vacancy search; a descriptive User-Agent is required).
 * Docs: https://api.hh.ru/openapi/redoc · https://github.com/hhru/api
 *
 *  GET https://api.hh.ru/vacancies?text=&search_field=name&area=<id>&period=<days>&per_page=100&page=<0-based>
 *      &order_by=publication_time&work_format=REMOTE
 *  GET https://api.hh.ru/vacancies/{id}   (full HTML description, key skills)
 *
 * NOT REGISTERED in index.ts: it could not be live-tested from the development network
 * (corporate proxy denies Russian hosts). Register it after a successful
 * `npx tsx scripts/try-source.ts hh "product manager"` from an unrestricted network.
 *
 * Provenance: name → title, employer.name → company, created_at (first publication) → postedAt,
 * published_at (re-publication date when different) → updatedAt, salary_range/salary → salary
 * (monthly unless the range mode says otherwise; RUR → RUB), work_format/schedule → remote,
 * employment_form/employment → types, snippet → truncated description, apply_alternate_url → applyUrl.
 */
import type { RawJobInput, SalaryPeriod, SourceSearchParams } from '@/lib/types';
import type { AdapterContext, AdapterSearchResult, SourceAdapter } from '@/lib/sources/types';
import { cleanText, countrySupport, dedupeRaw, locationQueries, onlyRemoteRequested, positive, searchTerms, settleAll } from './shared';

const NAME = 'HeadHunter (hh.ru)';
const API = 'https://api.hh.ru';
const PAGE_SIZE = 100;
const MAX_REQUESTS = 8;

/** hh.ru top-level area ids per country. */
export const HH_AREAS: Record<string, string> = { RU: '113', KZ: '40', BY: '16', UZ: '97', KG: '48', AZ: '9', GE: '28' };

interface HhIdName {
  id?: string;
  name?: string;
}
interface HhSalary {
  from?: number | null;
  to?: number | null;
  currency?: string | null;
  gross?: boolean | null;
  mode?: HhIdName | null;
}
export interface HhVacancy {
  id: string;
  name?: string;
  area?: HhIdName & { url?: string };
  salary?: HhSalary | null;
  salary_range?: HhSalary | null;
  address?: { city?: string | null; street?: string | null; raw?: string | null } | null;
  published_at?: string | null;
  created_at?: string | null;
  archived?: boolean;
  alternate_url?: string;
  apply_alternate_url?: string | null;
  employer?: { id?: string; name?: string; logo_urls?: Record<string, string> | null; alternate_url?: string | null } | null;
  snippet?: { requirement?: string | null; responsibility?: string | null } | null;
  schedule?: HhIdName | null;
  work_format?: HhIdName[] | null;
  employment?: HhIdName | null;
  employment_form?: HhIdName | null;
  experience?: HhIdName | null;
  professional_roles?: HhIdName[] | null;
  description?: string | null;
  key_skills?: { name?: string }[] | null;
  type?: HhIdName | null;
}
interface HhSearchResponse {
  items?: HhVacancy[];
  found?: number;
  pages?: number;
  page?: number;
}

const CURRENCY: Record<string, string> = { RUR: 'RUB', BYR: 'BYN' };
const MODE: Record<string, SalaryPeriod> = { MONTH: 'month', HOUR: 'hour', SHIFT: 'day', DAY: 'day', WEEK: 'week', YEAR: 'year' };

/** "2026-12-15T10:00:00+0300" → ISO (adds the colon V8-safe parsing needs). */
export function hhDate(s?: string | null): string | null {
  if (!s) return null;
  const d = new Date(s.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function mapRemote(v: HhVacancy): RawJobInput['remote'] {
  const formats = (v.work_format ?? []).map((f) => f.id);
  if (formats.includes('REMOTE') && formats.length === 1) return 'remote';
  if (formats.includes('HYBRID') || (formats.includes('REMOTE') && formats.includes('ON_SITE'))) return 'hybrid';
  if (formats.length === 1 && formats[0] === 'ON_SITE') return 'onsite';
  if (v.schedule?.id === 'remote') return 'remote';
  return null;
}

function mapTypes(v: HhVacancy): string[] {
  const out = new Set<string>();
  const form = v.employment_form?.id;
  const emp = v.employment?.id;
  if (form === 'FULL' || emp === 'full') out.add('full_time');
  if (form === 'PART' || emp === 'part') out.add('part_time');
  if (form === 'PROJECT' || emp === 'project') out.add('contract');
  if (emp === 'probation') out.add('internship');
  return [...out];
}

export function mapHhVacancy(v: HhVacancy, countryCode: string | null): RawJobInput | null {
  const title = cleanText(v.name);
  if (!v?.id || !title || v.archived) return null;
  const s = v.salary_range ?? v.salary ?? null;
  const min = positive(s?.from);
  const max = positive(s?.to);
  const currency = s?.currency ? (CURRENCY[s.currency] ?? s.currency) : null;
  const period: SalaryPeriod | null = s?.mode?.id ? (MODE[s.mode.id] ?? null) : 'month'; // hh salaries are monthly by default
  const snippet = [v.snippet?.responsibility, v.snippet?.requirement].filter(Boolean).map((x) => `<p>${x}</p>`).join('');
  const created = hhDate(v.created_at);
  const published = hhDate(v.published_at);
  const place = v.address?.raw || v.area?.name || null;
  return {
    externalId: String(v.id),
    title,
    company: cleanText(v.employer?.name),
    url: v.alternate_url || `https://hh.ru/vacancy/${encodeURIComponent(v.id)}`,
    applyUrl: v.apply_alternate_url ?? null,
    companyLogo: v.employer?.logo_urls?.['240'] ?? v.employer?.logo_urls?.original ?? null,
    locations: place ? [place] : [],
    countryCode,
    city: v.address?.city ?? v.area?.name ?? null,
    remote: mapRemote(v),
    employmentTypes: mapTypes(v),
    experienceLevel: v.experience?.id === 'noExperience' ? 'Entry level' : null,
    salary: min !== null || max !== null ? { min, max, currency, period, raw: null } : null,
    postedAt: created ?? published,
    updatedAt: created && published && created !== published ? published : null,
    descriptionHtml: v.description ? v.description : snippet ? snippet.replace(/<\/?highlighttext>/g, '') : null,
    descriptionTruncated: !v.description,
    tags: [...(v.professional_roles ?? []).map((r) => r.name ?? ''), ...(v.key_skills ?? []).map((k) => k.name ?? '')].filter(Boolean),
    metadata: {
      areaId: v.area?.id ?? null,
      experience: v.experience?.name ?? null,
      salaryGross: s?.gross ?? null,
      vacancyType: v.type?.id ?? null,
    },
  };
}

function userAgent(env: Record<string, string | undefined>): string {
  return env.HH_USER_AGENT || 'GlobalJobSearch/1.0 (personal job search aggregator)';
}

export const hh: SourceAdapter = {
  def: {
    id: 'hh',
    name: NAME,
    homepage: 'https://hh.ru',
    category: 'regional',
    method: 'official_api',
    description: 'Largest job board in Russia and the CIS (hh.ru, hh.kz, rabota.by, hh.uz) via its public API.',
    countries: Object.keys(HH_AREAS),
    remoteOnly: false,
    jobTypes: ['all'],
    capabilities: { keywordSearch: true, locationSearch: true, pagination: true, details: true, salary: true, postedDate: true },
    rateLimit: 'Public API; requires a descriptive User-Agent (HH_USER_AGENT, "AppName/1.0 (email)"). Up to 8 requests per search.',
    cacheTtlSeconds: 1800,
    timeoutMs: 20000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: ['Russia and CIS countries; most postings are in Russian.', 'Search results carry snippets; the full description loads when a job is opened.'],
    attribution: 'Vacancies from HeadHunter (hh.ru).',
    tested: null,
  },

  supports(params) {
    return countrySupport(params, Object.keys(HH_AREAS), 'HeadHunter covers Russia, Kazakhstan, Belarus, Uzbekistan, Kyrgyzstan, Azerbaijan and Georgia.');
  },

  async search(params: SourceSearchParams, ctx: AdapterContext): Promise<AdapterSearchResult> {
    const headers = { 'user-agent': userAgent(ctx.env), 'hh-user-agent': userAgent(ctx.env) };
    const terms = searchTerms(params, 6, ctx, NAME);
    const countries = locationQueries(params.locations, Object.keys(HH_AREAS)).map((q) => q.countryCode);
    const areas: (string | null)[] = countries.length ? [...new Set(countries)] : [null];
    let combos = (terms.length ? terms : ['']).flatMap((t) => areas.map((cc) => ({ t, cc })));
    if (combos.length > MAX_REQUESTS) {
      ctx.warn(`HeadHunter: searched ${MAX_REQUESTS} of ${combos.length} title × country combinations.`);
      combos = combos.slice(0, MAX_REQUESTS);
    }
    const pages = await settleAll(
      ctx,
      combos.map((c) => async () => {
        const u = new URL(`${API}/vacancies`);
        if (c.t) {
          u.searchParams.set('text', c.t);
          u.searchParams.set('search_field', 'name');
        }
        if (c.cc) u.searchParams.set('area', HH_AREAS[c.cc]);
        if (params.maxAgeDays) u.searchParams.set('period', String(Math.min(30, Math.ceil(params.maxAgeDays))));
        if (onlyRemoteRequested(params)) u.searchParams.set('work_format', 'REMOTE');
        u.searchParams.set('order_by', 'publication_time');
        u.searchParams.set('per_page', String(PAGE_SIZE));
        u.searchParams.set('page', String(params.page - 1));
        return { cc: c.cc, res: await ctx.fetchJson<HhSearchResponse>(u.toString(), { headers, ttlSeconds: 900 }) };
      }),
      NAME,
    );
    const jobs: RawJobInput[] = [];
    let hasMore = false;
    for (const { cc, res } of pages) {
      for (const v of res.items ?? []) {
        const j = mapHhVacancy(v, cc);
        if (j) jobs.push(j);
      }
      if ((res.pages ?? 0) > params.page) hasMore = true;
    }
    const total = combos.length === 1 && pages.length === 1 && typeof pages[0].res.found === 'number' ? pages[0].res.found : null;
    return { jobs: dedupeRaw(jobs), total, hasMore, nextPage: hasMore ? params.page + 1 : null };
  },

  async details(externalId: string, ctx: AdapterContext): Promise<RawJobInput | null> {
    const v = await ctx.fetchJson<HhVacancy>(`${API}/vacancies/${encodeURIComponent(externalId)}`, {
      headers: { 'user-agent': userAgent(ctx.env), 'hh-user-agent': userAgent(ctx.env) },
      ttlSeconds: 3600,
    });
    const cc = Object.entries(HH_AREAS).find(([, id]) => id === v.area?.id)?.[0] ?? null;
    return mapHhVacancy(v, cc);
  },
};
