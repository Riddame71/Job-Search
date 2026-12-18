/**
 * JSearch (OpenWeb Ninja, via RapidAPI) — third-party aggregator over Google for Jobs,
 * which indexes LinkedIn, Indeed, Glassdoor, ZipRecruiter, employer career sites and more.
 * Key: https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch (free tier ≈ 200 requests/month).
 *
 *  GET https://jsearch.p.rapidapi.com/search?query=<title> jobs in <place>&page=1&num_pages=1
 *      &date_posted=today|3days|week|month|all&country=<iso2>&work_from_home=true
 *  GET https://jsearch.p.rapidapi.com/job-details?job_id=<id>&country=<iso2>
 *  headers: x-rapidapi-key, x-rapidapi-host: jsearch.p.rapidapi.com
 *
 * Provenance: job_title, employer_name/logo/website, job_city/state/country/location,
 * job_is_remote → remote (true only), job_employment_types, job_min/max_salary +
 * job_salary_period (+ currency) → salary, job_posted_at_datetime_utc → postedAt,
 * job_offer_expiration_datetime_utc → applicationDeadline, job_description (full text),
 * job_highlights → metadata, job_apply_link / apply_options[].is_direct → url / applyUrl.
 */
import type { RawJobInput, SalaryPeriod, SourceSearchParams } from '@/lib/types';
import type { AdapterContext, AdapterSearchResult, SourceAdapter } from '@/lib/sources/types';
import { cleanText, dedupeRaw, onlyRemoteRequested, placeText, positive, searchTerms, selectionCountries, settleAll } from './shared';

const NAME = 'JSearch (Google for Jobs)';
const HOST = 'jsearch.p.rapidapi.com';
const MAX_REQUESTS = 6;

interface ApplyOption {
  publisher?: string;
  apply_link?: string;
  is_direct?: boolean;
}
export interface JSearchJob {
  job_id: string;
  job_title?: string;
  employer_name?: string;
  employer_logo?: string | null;
  employer_website?: string | null;
  employer_company_type?: string | null;
  job_publisher?: string | null;
  job_employment_type?: string | null;
  job_employment_types?: string[] | null;
  job_apply_link?: string | null;
  job_apply_is_direct?: boolean | null;
  apply_options?: ApplyOption[] | null;
  job_google_link?: string | null;
  job_description?: string | null;
  job_is_remote?: boolean | null;
  job_posted_at_timestamp?: number | null;
  job_posted_at_datetime_utc?: string | null;
  job_location?: string | null;
  job_city?: string | null;
  job_state?: string | null;
  job_country?: string | null;
  job_latitude?: number | null;
  job_longitude?: number | null;
  job_benefits?: string[] | null;
  job_offer_expiration_datetime_utc?: string | null;
  job_offer_expiration_timestamp?: number | null;
  job_required_experience?: {
    no_experience_required?: boolean | null;
    required_experience_in_months?: number | null;
    experience_mentioned?: boolean | null;
  } | null;
  job_required_education?: Record<string, boolean | null> | null;
  job_min_salary?: number | null;
  job_max_salary?: number | null;
  job_salary_currency?: string | null;
  job_salary_period?: string | null;
  job_highlights?: { Qualifications?: string[]; Responsibilities?: string[]; Benefits?: string[] } | null;
  job_onet_soc?: string | null;
  job_naics_name?: string | null;
}
interface JSearchResponse {
  status?: string;
  data?: JSearchJob[];
  error?: { message?: string };
}

const PERIOD: Record<string, SalaryPeriod> = { YEAR: 'year', MONTH: 'month', WEEK: 'week', DAY: 'day', HOUR: 'hour' };

export function datePostedParam(days: number | null): string {
  if (!days) return 'all';
  if (days <= 1) return 'today';
  if (days <= 3) return '3days';
  if (days <= 7) return 'week';
  if (days <= 31) return 'month';
  return 'all';
}

export function mapJSearchJob(r: JSearchJob): RawJobInput | null {
  const title = cleanText(r.job_title);
  const direct = (r.apply_options ?? []).find((o) => o.is_direct && o.apply_link && /^https?:\/\//i.test(o.apply_link));
  const url = r.job_apply_link || direct?.apply_link || r.job_google_link;
  if (!r.job_id || !title || !url) return null;
  const min = positive(r.job_min_salary);
  const max = positive(r.job_max_salary);
  const period = r.job_salary_period ? (PERIOD[r.job_salary_period.toUpperCase()] ?? null) : null;
  const types = r.job_employment_types?.length ? r.job_employment_types : r.job_employment_type ? r.job_employment_type.split(/\s*,\s*/) : [];
  const parts = [r.job_city, r.job_state, r.job_country].filter(Boolean) as string[];
  const location = r.job_location || parts.join(', ');
  const applyUrl = r.job_apply_is_direct && r.job_apply_link ? r.job_apply_link : (direct?.apply_link ?? null);
  const exp = r.job_required_experience;
  return {
    externalId: r.job_id,
    title,
    company: cleanText(r.employer_name),
    url,
    applyUrl,
    companyLogo: r.employer_logo ?? null,
    companyWebsite: r.employer_website ?? null,
    companyIndustry: r.job_naics_name ?? null,
    locations: location ? [location] : [],
    countryCode: r.job_country && /^[A-Z]{2}$/i.test(r.job_country) ? r.job_country.toUpperCase() : null,
    city: r.job_city ?? null,
    state: r.job_state ?? null,
    remote: r.job_is_remote === true ? 'remote' : null,
    employmentTypes: types,
    salary: min !== null || max !== null ? { min, max, currency: r.job_salary_currency ?? null, period, raw: null } : null,
    postedAt: r.job_posted_at_datetime_utc ?? (r.job_posted_at_timestamp ? r.job_posted_at_timestamp * 1000 : null),
    applicationDeadline: r.job_offer_expiration_datetime_utc ?? (r.job_offer_expiration_timestamp ? r.job_offer_expiration_timestamp * 1000 : null),
    descriptionText: r.job_description ?? null,
    metadata: {
      publisher: r.job_publisher ?? null,
      applyIsDirect: r.job_apply_is_direct ?? null,
      applyOptions: (r.apply_options ?? []).map((o) => ({ publisher: o.publisher ?? null, url: o.apply_link ?? null, direct: !!o.is_direct })),
      highlights: r.job_highlights ?? null,
      benefits: r.job_benefits ?? [],
      employerType: r.employer_company_type ?? null,
      noExperienceRequired: exp?.no_experience_required ?? null,
      requiredExperienceMonths: exp?.required_experience_in_months ?? null,
      requiredEducation: r.job_required_education ?? null,
      onetSoc: r.job_onet_soc ?? null,
      ...(typeof r.job_latitude === 'number' && typeof r.job_longitude === 'number' ? { lat: r.job_latitude, lon: r.job_longitude } : {}),
    },
  };
}

interface Target {
  country: string;
  place: string | null;
}

/** Selection → JSearch targets (country param + optional place text in the query). */
export function jsearchTargets(params: Pick<SourceSearchParams, 'locations'>): Target[] {
  const out: Target[] = [];
  const seen = new Set<string>();
  const push = (t: Target) => {
    const k = `${t.country}|${t.place ?? ''}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push(t);
    }
  };
  for (const l of params.locations) {
    if (l.kind === 'region') for (const cc of selectionCountries(l)) push({ country: cc.toLowerCase(), place: null });
    else if (l.kind === 'country' && l.countryCode) push({ country: l.countryCode.toLowerCase(), place: l.countryName ?? l.name });
    else if (l.countryCode) push({ country: l.countryCode.toLowerCase(), place: l.label || placeText(l) });
  }
  return out;
}

export const jsearch: SourceAdapter = {
  def: {
    id: 'jsearch',
    name: NAME,
    homepage: 'https://www.openwebninja.com/api/jsearch',
    category: 'aggregator',
    method: 'third_party_api',
    description: 'Aggregator over Google for Jobs — reaches listings from LinkedIn, Indeed, Glassdoor, ZipRecruiter and employer sites.',
    countries: 'global',
    remoteOnly: false,
    jobTypes: ['all'],
    capabilities: { keywordSearch: true, locationSearch: true, pagination: true, details: true, salary: true, postedDate: true },
    rateLimit: 'RapidAPI quota (free plan ≈ 200 requests/month). Up to 6 requests per search, cached 6 h to save quota.',
    cacheTtlSeconds: 21600,
    timeoutMs: 25000,
    requiresConfig: {
      env: ['RAPIDAPI_KEY'],
      signupUrl: 'https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch',
      note: 'Subscribe to JSearch on RapidAPI (free Basic plan available). Optional JSEARCH_NUM_PAGES (1–5, default 1; each page = 10 jobs and costs one request).',
    },
    enabledByDefault: true,
    limitations: [
      'Third-party aggregator: coverage depends on what Google for Jobs indexed.',
      'Small free quota — searches are capped and cached.',
      'Without a location, JSearch searches the United States.',
    ],
    attribution: 'Results via JSearch (OpenWeb Ninja) from Google for Jobs.',
    tested: null,
  },

  isConfigured: (env) => !!env.RAPIDAPI_KEY,

  async search(params: SourceSearchParams, ctx: AdapterContext): Promise<AdapterSearchResult> {
    const headers = { 'x-rapidapi-key': ctx.env.RAPIDAPI_KEY ?? '', 'x-rapidapi-host': HOST };
    const numPages = Math.max(1, Math.min(5, Number(ctx.env.JSEARCH_NUM_PAGES) || 1));
    let targets = jsearchTargets(params);
    if (!targets.length) {
      targets = [{ country: 'us', place: null }];
      if (!params.locations.length) ctx.warn('JSearch: no location selected — searched the United States (JSearch default).');
    }
    const terms = searchTerms(params, 4, ctx, NAME);
    let combos = (terms.length ? terms : ['jobs']).flatMap((t) => targets.map((tg) => ({ t, ...tg })));
    if (combos.length > MAX_REQUESTS) {
      ctx.warn(`JSearch: searched ${MAX_REQUESTS} of ${combos.length} title × location combinations (API quota).`);
      combos = combos.slice(0, MAX_REQUESTS);
    }
    const datePosted = datePostedParam(params.maxAgeDays);
    const pages = await settleAll(
      ctx,
      combos.map((c) => () => {
        const u = new URL(`https://${HOST}/search`);
        u.searchParams.set('query', c.place ? `${c.t} jobs in ${c.place}` : c.t);
        u.searchParams.set('page', String((params.page - 1) * numPages + 1));
        u.searchParams.set('num_pages', String(numPages));
        u.searchParams.set('date_posted', datePosted);
        u.searchParams.set('country', c.country);
        if (onlyRemoteRequested(params)) u.searchParams.set('work_from_home', 'true');
        return ctx.fetchJson<JSearchResponse>(u.toString(), { headers, ttlSeconds: 21600 });
      }),
      NAME,
      2,
    );
    const jobs: RawJobInput[] = [];
    let hasMore = false;
    for (const p of pages) {
      if (p.status && p.status !== 'OK') {
        ctx.warn(`JSearch: ${p.error?.message ?? `status ${p.status}`}`);
        continue;
      }
      const data = p.data ?? [];
      for (const r of data) {
        const j = mapJSearchJob(r);
        if (j) jobs.push(j);
      }
      if (data.length >= numPages * 10) hasMore = true;
    }
    return { jobs: dedupeRaw(jobs), total: null, hasMore, nextPage: hasMore ? params.page + 1 : null };
  },

  async details(externalId: string, ctx: AdapterContext): Promise<RawJobInput | null> {
    const u = new URL(`https://${HOST}/job-details`);
    u.searchParams.set('job_id', externalId);
    const res = await ctx.fetchJson<JSearchResponse>(u.toString(), {
      headers: { 'x-rapidapi-key': ctx.env.RAPIDAPI_KEY ?? '', 'x-rapidapi-host': HOST },
      ttlSeconds: 21600,
    });
    const r = res.data?.[0];
    return r ? mapJSearchJob(r) : null;
  },
};
