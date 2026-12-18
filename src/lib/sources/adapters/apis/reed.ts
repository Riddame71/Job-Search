/**
 * Reed.co.uk — the UK's largest job board (official Jobseeker API).
 * Key: https://www.reed.co.uk/developers/jobseeker  (HTTP Basic auth: key as user, empty password)
 *
 *  GET https://www.reed.co.uk/api/1.0/search?keywords=&locationName=&distanceFromLocation=&resultsToTake=100&resultsToSkip=
 *  GET https://www.reed.co.uk/api/1.0/jobs/{jobId}   (full HTML description, salary type, contract type)
 *
 * Provenance: jobTitle, employerName, locationName, date (dd/mm/yyyy, posting date) → postedAt,
 * expirationDate → applicationDeadline, minimumSalary/maximumSalary (GBP) → salary
 * (period only from the details' salaryType; the search API does not state it),
 * jobDescription (search: snippet; details: full HTML), externalUrl → applyUrl (details).
 */
import type { RawJobInput, SalaryPeriod, SourceSearchParams } from '@/lib/types';
import type { AdapterContext, AdapterSearchResult, SourceAdapter } from '@/lib/sources/types';
import {
  basicAuth,
  cleanText,
  countrySupport,
  dedupeRaw,
  dmyToIsoDate,
  locationQueries,
  placeText,
  positive,
  searchTerms,
  settleAll,
} from './shared';

const NAME = 'Reed';
const BASE = 'https://www.reed.co.uk/api/1.0';
const PAGE_SIZE = 100;
const MAX_REQUESTS = 10;

export interface ReedSearchJob {
  jobId: number;
  employerId?: number;
  employerName?: string;
  employerProfileId?: number | null;
  employerProfileName?: string | null;
  jobTitle?: string;
  locationName?: string;
  minimumSalary?: number | null;
  maximumSalary?: number | null;
  currency?: string | null;
  expirationDate?: string;
  date?: string;
  jobDescription?: string;
  applications?: number;
  jobUrl?: string;
}
export interface ReedDetails extends ReedSearchJob {
  datePosted?: string;
  externalUrl?: string | null;
  salaryType?: string | null;
  salary?: string | null;
  yearlyMinimumSalary?: number | null;
  yearlyMaximumSalary?: number | null;
  partTime?: boolean;
  fullTime?: boolean;
  contractType?: string | null;
  applicationCount?: number;
}
interface ReedSearchResponse {
  results?: ReedSearchJob[];
  totalResults?: number;
}

function salaryPeriod(type?: string | null): SalaryPeriod | null {
  if (!type) return null;
  const t = type.toLowerCase();
  if (/annum|year|annual/.test(t)) return 'year';
  if (/month/.test(t)) return 'month';
  if (/week/.test(t)) return 'week';
  if (/day|daily/.test(t)) return 'day';
  if (/hour/.test(t)) return 'hour';
  return null;
}

function jobUrl(r: ReedSearchJob): string {
  return r.jobUrl || `https://www.reed.co.uk/jobs/${r.jobId}`;
}

export function mapReedSearchJob(r: ReedSearchJob): RawJobInput | null {
  const title = cleanText(r.jobTitle);
  if (!r.jobId || !title) return null;
  const min = positive(r.minimumSalary);
  const max = positive(r.maximumSalary);
  return {
    externalId: String(r.jobId),
    title,
    company: cleanText(r.employerName),
    url: jobUrl(r),
    locations: r.locationName ? [cleanText(r.locationName)] : [],
    countryCode: 'GB',
    salary: min !== null || max !== null ? { min, max, currency: r.currency || 'GBP', period: null, raw: null } : null,
    postedAt: dmyToIsoDate(r.date),
    applicationDeadline: dmyToIsoDate(r.expirationDate),
    descriptionText: r.jobDescription ? cleanText(r.jobDescription) : null,
    descriptionTruncated: true,
    metadata: { employerId: r.employerId ?? null, applications: r.applications ?? null },
  };
}

export function mapReedDetails(d: ReedDetails): RawJobInput | null {
  const base = mapReedSearchJob(d);
  if (!base) return null;
  const period = salaryPeriod(d.salaryType);
  const min = positive(d.minimumSalary);
  const max = positive(d.maximumSalary);
  const types: string[] = [];
  if (d.fullTime) types.push('full_time');
  if (d.partTime) types.push('part_time');
  if (d.contractType) types.push(d.contractType); // "Permanent" / "Contract" / "Temporary"
  return {
    ...base,
    applyUrl: d.externalUrl && /^https?:\/\//i.test(d.externalUrl) ? d.externalUrl : null,
    employmentTypes: types,
    salary:
      min !== null || max !== null
        ? { min, max, currency: d.currency || 'GBP', period, raw: d.salary ? cleanText(d.salary) : null }
        : null,
    salaryText: min === null && max === null && d.salary ? cleanText(d.salary) : null,
    postedAt: dmyToIsoDate(d.datePosted ?? d.date),
    descriptionHtml: d.jobDescription || null,
    descriptionText: null,
    descriptionTruncated: false,
    metadata: { ...base.metadata, applications: d.applicationCount ?? d.applications ?? null, salaryType: d.salaryType ?? null },
  };
}

export const reed: SourceAdapter = {
  def: {
    id: 'reed',
    name: NAME,
    homepage: 'https://www.reed.co.uk',
    category: 'regional',
    method: 'official_api',
    description: "The UK's largest job board (official Jobseeker API), employers and recruitment agencies.",
    countries: ['GB'],
    remoteOnly: false,
    jobTypes: ['all'],
    capabilities: { keywordSearch: true, locationSearch: true, pagination: true, details: true, salary: true, postedDate: true },
    rateLimit: 'Fair use per key (Reed allows ~1,000 requests/hour). Up to 10 search requests per search, cached 1 h.',
    cacheTtlSeconds: 3600,
    timeoutMs: 20000,
    requiresConfig: {
      env: ['REED_API_KEY'],
      signupUrl: 'https://www.reed.co.uk/developers/jobseeker',
      note: 'Free key for the Reed Jobseeker API.',
    },
    enabledByDefault: true,
    limitations: [
      'UK only. Search results carry a snippet; the full description loads when a job is opened.',
      'The search API does not say whether a salary is annual, daily or hourly — that comes from the job details.',
      'Many listings are posted by recruitment agencies.',
    ],
    attribution: 'Jobs by Reed.co.uk.',
    tested: null,
  },

  isConfigured: (env) => !!env.REED_API_KEY,

  supports(params) {
    return countrySupport(params, ['GB'], 'Reed only lists jobs in the United Kingdom.');
  },

  async search(params: SourceSearchParams, ctx: AdapterContext): Promise<AdapterSearchResult> {
    const auth = { authorization: basicAuth(ctx.env.REED_API_KEY ?? '') };
    const terms = searchTerms(params, 8, ctx, NAME);
    const places = locationQueries(params.locations, ['GB']).map((q) => (q.place ? placeText(q.place) : null));
    let combos = (terms.length ? terms : ['']).flatMap((t) => (places.length ? places : [null]).map((p) => ({ t, p })));
    if (combos.length > MAX_REQUESTS) {
      ctx.warn(`Reed: searched ${MAX_REQUESTS} of ${combos.length} title × location combinations.`);
      combos = combos.slice(0, MAX_REQUESTS);
    }
    const skip = (params.page - 1) * PAGE_SIZE;
    const pages = await settleAll(
      ctx,
      combos.map(({ t, p }) => () => {
        const u = new URL(`${BASE}/search`);
        if (t) u.searchParams.set('keywords', t);
        if (p) {
          u.searchParams.set('locationName', p);
          u.searchParams.set('distanceFromLocation', '15');
        }
        u.searchParams.set('resultsToTake', String(PAGE_SIZE));
        if (skip) u.searchParams.set('resultsToSkip', String(skip));
        return ctx.fetchJson<ReedSearchResponse>(u.toString(), { headers: auth, ttlSeconds: 1800 });
      }),
      NAME,
    );
    const jobs: RawJobInput[] = [];
    let hasMore = false;
    for (const p of pages) {
      for (const r of p.results ?? []) {
        const j = mapReedSearchJob(r);
        if (j) jobs.push(j);
      }
      if ((p.totalResults ?? 0) > skip + PAGE_SIZE) hasMore = true;
    }
    const total = combos.length === 1 && pages.length === 1 && typeof pages[0].totalResults === 'number' ? pages[0].totalResults : null;
    return { jobs: dedupeRaw(jobs), total, hasMore, nextPage: hasMore ? params.page + 1 : null };
  },

  async details(externalId: string, ctx: AdapterContext): Promise<RawJobInput | null> {
    const d = await ctx.fetchJson<ReedDetails>(`${BASE}/jobs/${encodeURIComponent(externalId)}`, {
      headers: { authorization: basicAuth(ctx.env.REED_API_KEY ?? '') },
      ttlSeconds: 3600,
    });
    return mapReedDetails(d);
  },
};
