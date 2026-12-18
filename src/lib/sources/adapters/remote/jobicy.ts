/**
 * Jobicy — official public Jobs API (unified endpoint).
 * https://jobicy.com/api/jobs?count=100&tag=<alt1>,<alt2>[&cursor=…]
 * Docs: https://jobi.cy/apidocs
 *
 * - The feed only covers listings published in the last 7 days (3 h delay).
 * - `tag` is a keyword search over title + description: comma-separated
 *   alternatives are OR'ed, words inside one alternative are AND'ed; 2–140
 *   characters in total. Titles are packed into as few tag groups as fit.
 * - `pubDate` is documented as the original publication date.
 * - Terms: credit Jobicy and send applicants to the listing URL from the feed.
 */
import type { RawJobInput } from '@/lib/types';
import type { AdapterContext, SourceAdapter } from '@/lib/sources/types';
import {
  cutoffMs,
  decodeEntities,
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

const API = 'https://jobicy.com/api/jobs';
const TTL = 3600;
const MAX_TERMS = 12;
const MAX_PAGES = 3;
const TAG_MAX_LEN = 140;

interface JobicyJob {
  id?: number;
  url?: string;
  jobTitle?: string;
  companyName?: string;
  companyLogo?: string;
  companySlug?: string | null;
  jobIndustry?: string[];
  jobType?: string[];
  jobGeo?: string;
  jobLevel?: string;
  jobExcerpt?: string;
  jobDescription?: string;
  pubDate?: string;
  expiryDate?: string | null;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryPeriod?: string;
}

interface JobicyResponse {
  success?: boolean;
  error?: string;
  jobs?: JobicyJob[];
  nextCursor?: string | null;
  hasMore?: boolean;
}

/**
 * Pack search terms into comma-separated `tag` values of at most 140 characters.
 * Multi-word terms are quoted so Jobicy matches the phrase (live test: 33% vs 6%
 * of results had the title in it for "product manager").
 */
export function packJobicyTags(terms: string[]): string[] {
  const groups: string[] = [];
  let cur = '';
  for (const raw of terms) {
    const plain = raw.replace(/[,"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, TAG_MAX_LEN - 2);
    if (plain.length < 2) continue;
    const t = plain.includes(' ') ? `"${plain}"` : plain;
    const next = cur ? `${cur},${t}` : t;
    if (next.length > TAG_MAX_LEN) {
      if (cur) groups.push(cur);
      cur = t;
    } else {
      cur = next;
    }
  }
  if (cur) groups.push(cur);
  return groups;
}

/** Jobicy job → RawJobInput. */
export function mapJobicyJob(j: JobicyJob): RawJobInput | null {
  const title = str(decodeEntities(j.jobTitle ?? ''));
  const company = str(decodeEntities(j.companyName ?? ''));
  const url = str(j.url);
  if (!j.id || !title || !company || !url) return null;
  const geo = str(j.jobGeo);
  const min = positiveNumber(j.salaryMin);
  const max = positiveNumber(j.salaryMax);
  return {
    externalId: String(j.id),
    title,
    company,
    url,
    companyLogo: str(j.companyLogo),
    locations: geo
      ? geo
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [],
    remote: 'remote',
    remoteScopeText: geo,
    employmentTypes: (j.jobType ?? []).filter((t): t is string => !!str(t)),
    experienceLevel: str(j.jobLevel) && !/^any$/i.test(j.jobLevel as string) ? (j.jobLevel as string) : null,
    salary: min || max ? { min, max, currency: str(j.salaryCurrency), period: salaryPeriod(j.salaryPeriod), raw: null } : null,
    postedAt: isoDate(j.pubDate),
    descriptionHtml: str(j.jobDescription),
    tags: (j.jobIndustry ?? []).map((t) => decodeEntities(t)),
    metadata: { listingExpiresAt: isoDate(j.expiryDate), companySlug: j.companySlug ?? null },
  };
}

async function runTag(tag: string | null, cutoff: number | null, ctx: AdapterContext): Promise<{ jobs: RawJobInput[]; capped: boolean }> {
  const jobs: RawJobInput[] = [];
  let cursor: string | null = null;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const sp = new URLSearchParams({ count: '100' });
    if (tag) sp.set('tag', tag);
    if (cursor) sp.set('cursor', cursor);
    const data: JobicyResponse = await ctx.fetchJson<JobicyResponse>(`${API}?${sp}`, { ttlSeconds: TTL });
    if (data?.success === false) throw new Error(data.error ?? 'Jobicy API error');
    const batch = Array.isArray(data?.jobs) ? data.jobs : [];
    let old = 0;
    for (const j of batch) {
      const posted = parseDate(j.pubDate)?.getTime() ?? null;
      if (cutoff !== null && posted !== null && posted < cutoff) {
        old++;
        continue;
      }
      const raw = mapJobicyJob(j);
      if (raw) jobs.push(raw);
    }
    cursor = data?.nextCursor ?? null;
    // Default order is newest first, so older jobs mean the window is exhausted.
    if (!cursor || !data.hasMore || old > 0 || batch.length === 0) return { jobs, capped: false };
  }
  return { jobs, capped: true };
}

export const jobicy: SourceAdapter = {
  def: {
    id: 'jobicy',
    name: 'Jobicy',
    homepage: 'https://jobicy.com',
    category: 'remote',
    method: 'official_api',
    description: 'Remote jobs published on Jobicy in the last 7 days, via the official Jobicy Jobs API.',
    countries: 'global',
    remoteOnly: true,
    jobTypes: ['all'],
    capabilities: { keywordSearch: true, locationSearch: false, pagination: true, details: false, salary: true, postedDate: true },
    rateLimit: '30 requests/second per IP (shared quota); we cache every response for 1 h and read at most 3 pages of 100 per query.',
    cacheTtlSeconds: TTL,
    timeoutMs: 20000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: [
      'The public API only returns listings published in the last 7 days (with a ~3 hour delay).',
      'Keyword search matches title and description; titles are re-checked on our side.',
      'Apply links lead to the Jobicy listing page (direct ATS links require their paid API).',
    ],
    attribution: 'Jobs from Jobicy (jobicy.com) — listings link to their Jobicy page as required by the API notice.',
    tested: { date: '2026-12-18', ok: true, note: 'Unified /api/jobs HTTP 200 (quoted-phrase tag OR-search, cursor paging); try-source ok (50 PM/BA, 68 SWE).' },
  },
  supports: (params) => remoteOnlySupport(params, 'Jobicy'),
  async search(params, ctx) {
    const terms = plannedQueries(params, ctx, 'Jobicy', MAX_TERMS);
    const tags: (string | null)[] = terms.length ? packJobicyTags(terms) : [null];
    const cutoff = cutoffMs(params, ctx.now);
    let failed = 0;
    let capped = 0;
    const results = await mapLimit(tags, 2, async (tag) => {
      try {
        const r = await runTag(tag, cutoff, ctx);
        if (r.capped) capped++;
        return r.jobs;
      } catch (err) {
        if (ctx.signal.aborted) throw err;
        failed++;
        ctx.warn(`Jobicy: search "${tag ?? 'latest'}" failed: ${errText(err)}`);
        return [];
      }
    });
    if (failed === tags.length) throw new Error('All Jobicy requests failed');
    if (capped) ctx.warn(`Jobicy: only the newest ${MAX_PAGES * 100} results per search were read; more matches exist upstream.`);
    return { jobs: dedupeByExternalId(results.flat()), total: null, hasMore: capped > 0 };
  },
};
