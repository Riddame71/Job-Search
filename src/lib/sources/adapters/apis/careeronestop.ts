/**
 * CareerOneStop (US Department of Labor) — Job Search ("List Jobs") web API, backed by the
 * National Labor Exchange (NLx): state job banks plus employer career sites.
 * Key: https://www.careeronestop.org/Developers/WebAPI/registration.aspx (free user id + token)
 *
 *  GET https://api.careeronestop.org/v2/jobsearch/{userId}/{keyword}/{location}/{radius}/{sortColumns}
 *      /{sortOrder}/{startRecord}/{pageSize}/{days}?enableJobDescriptionSnippet=true
 *  header: Authorization: Bearer <token>
 *  → { Jobs: [{ JvId, JobTitle, Company, AccquisitionDate, URL, Location, Fc }], JobCount }
 *
 * Provenance: AccquisitionDate (sic) is the date the NLx first received the posting — the
 * date CareerOneStop shows as the posting date — → postedAt. URL → the vacancy page.
 * Fc → federal-contractor flag (metadata). Snippets (when returned) are marked truncated.
 */
import type { RawJobInput, SourceSearchParams } from '@/lib/types';
import type { AdapterContext, AdapterSearchResult, SourceAdapter } from '@/lib/sources/types';
import { bareStateCode, cleanText, countrySupport, dedupeRaw, locationQueries, placeText, searchTerms, settleAll } from './shared';

const NAME = 'CareerOneStop (US DOL)';
const PAGE_SIZE = 100;
const MAX_REQUESTS = 8;

export interface CosJob {
  JvId?: string;
  JobTitle?: string;
  Company?: string;
  AccquisitionDate?: string;
  AcquisitionDate?: string;
  URL?: string;
  Location?: string;
  Fc?: boolean | string;
  Description?: string;
  DescriptionSnippet?: string;
  JobDescriptionSnippet?: string;
}
interface CosResponse {
  Jobs?: CosJob[];
  JobCount?: number | string;
}

/** "12/15/2026 10:20:00 AM" | "2026-12-15T10:20:00" → ISO date/time; null when unparseable. */
export function cosDate(s?: string): string | null {
  if (!s) return null;
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s.trim());
  if (us) return `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(s.trim());
  if (iso) return iso[1];
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function mapCosJob(r: CosJob): RawJobInput | null {
  const title = cleanText(r.JobTitle);
  if (!r.JvId || !title || !r.URL) return null;
  const snippet = r.JobDescriptionSnippet ?? r.DescriptionSnippet ?? r.Description ?? null;
  return {
    externalId: String(r.JvId),
    title,
    company: cleanText(r.Company),
    url: r.URL,
    locations: r.Location ? [cleanText(r.Location)] : [],
    countryCode: 'US',
    postedAt: cosDate(r.AccquisitionDate ?? r.AcquisitionDate),
    descriptionHtml: snippet || null,
    descriptionTruncated: !!snippet,
    metadata: { federalContractor: r.Fc === undefined ? null : r.Fc === true || r.Fc === 'true' },
  };
}

/** Location path segments: "US" nationwide, else "City, ST" / state code / ZIP. */
export function cosLocations(params: Pick<SourceSearchParams, 'locations'>): string[] {
  const queries = locationQueries(params.locations, ['US']);
  if (!queries.length || queries.some((q) => !q.place)) return ['US'];
  return queries.map((q) => {
    const p = q.place!;
    const st = bareStateCode(p.stateCode);
    if (p.kind === 'state') return st ?? placeText(p);
    if (p.kind === 'city' && st) return `${placeText(p)}, ${st}`;
    return placeText(p);
  });
}

export const careeronestop: SourceAdapter = {
  def: {
    id: 'careeronestop',
    name: NAME,
    homepage: 'https://www.careeronestop.org/Toolkit/Jobs/find-jobs.aspx',
    category: 'government',
    method: 'official_api',
    description: 'US Department of Labor job search over the National Labor Exchange (state job banks and employer career sites).',
    countries: ['US'],
    remoteOnly: false,
    jobTypes: ['all'],
    capabilities: { keywordSearch: true, locationSearch: true, pagination: true, details: false, salary: false, postedDate: true },
    rateLimit: 'Per-token fair use. Up to 8 requests per search, cached 1 h.',
    cacheTtlSeconds: 3600,
    timeoutMs: 20000,
    requiresConfig: {
      env: ['CAREERONESTOP_USER_ID', 'CAREERONESTOP_TOKEN'],
      signupUrl: 'https://www.careeronestop.org/Developers/WebAPI/registration.aspx',
      note: 'Free registration returns a user id and an API token.',
    },
    enabledByDefault: true,
    limitations: ['United States only.', 'No full description or salary in search results — open the posting for details.'],
    attribution: 'Job listings provided by CareerOneStop, sponsored by the U.S. Department of Labor, and the National Labor Exchange.',
    tested: null,
  },

  isConfigured: (env) => !!env.CAREERONESTOP_USER_ID && !!env.CAREERONESTOP_TOKEN,

  supports(params) {
    return countrySupport(params, ['US'], 'CareerOneStop only lists jobs in the United States.');
  },

  async search(params: SourceSearchParams, ctx: AdapterContext): Promise<AdapterSearchResult> {
    const userId = encodeURIComponent(ctx.env.CAREERONESTOP_USER_ID ?? '');
    const headers = { authorization: `Bearer ${ctx.env.CAREERONESTOP_TOKEN ?? ''}`, accept: 'application/json' };
    const terms = searchTerms(params, 6, ctx, NAME);
    const locs = cosLocations(params);
    let combos = (terms.length ? terms : ['0']).flatMap((t) => locs.map((l) => ({ t, l })));
    if (combos.length > MAX_REQUESTS) {
      ctx.warn(`CareerOneStop: searched ${MAX_REQUESTS} of ${combos.length} title × location combinations.`);
      combos = combos.slice(0, MAX_REQUESTS);
    }
    const start = (params.page - 1) * PAGE_SIZE;
    const days = params.maxAgeDays ? Math.min(30, Math.ceil(params.maxAgeDays)) : 0;
    const pages = await settleAll(
      ctx,
      combos.map(({ t, l }) => () => {
        const path = [userId, encodeURIComponent(t), encodeURIComponent(l), '25', '0', '0', String(start), String(PAGE_SIZE), String(days)].join('/');
        return ctx.fetchJson<CosResponse>(`https://api.careeronestop.org/v2/jobsearch/${path}?enableJobDescriptionSnippet=true&enableMetaData=false`, {
          headers,
          ttlSeconds: 1800,
        });
      }),
      NAME,
    );
    const jobs: RawJobInput[] = [];
    let hasMore = false;
    for (const p of pages) {
      for (const r of p.Jobs ?? []) {
        const j = mapCosJob(r);
        if (j) jobs.push(j);
      }
      if (Number(p.JobCount ?? 0) > start + PAGE_SIZE) hasMore = true;
    }
    const count = combos.length === 1 && pages.length === 1 ? Number(pages[0].JobCount) : NaN;
    return { jobs: dedupeRaw(jobs), total: Number.isFinite(count) ? count : null, hasMore, nextPage: hasMore ? params.page + 1 : null };
  },
};
