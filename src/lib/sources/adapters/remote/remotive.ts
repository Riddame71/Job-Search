/**
 * Remotive — official public remote-jobs API.
 * https://remotive.com/api/remote-jobs  (docs: https://remotive.com/api-documentation)
 *
 * Live behaviour (2026-12-18): the public endpoint returns the same small,
 * 24h-delayed sample regardless of `search`, `category` or `limit`, and the
 * legal notice asks for at most ~4 requests a day. So we fetch the whole feed
 * once, cache it for 6 hours and let the server prefilter match titles.
 */
import type { RawJobInput } from '@/lib/types';
import type { SourceAdapter } from '@/lib/sources/types';
import { isoDate, remoteOnlySupport, str } from './util';

const FEED_URL = 'https://remotive.com/api/remote-jobs';
const FEED_TTL = 6 * 3600;

interface RemotiveJob {
  id: number;
  url: string;
  title: string;
  company_name: string;
  company_logo?: string | null;
  category?: string | null;
  tags?: string[] | null;
  job_type?: string | null;
  publication_date?: string | null;
  candidate_required_location?: string | null;
  salary?: string | null;
  description?: string | null;
}

interface RemotiveResponse {
  'job-count'?: number;
  jobs?: RemotiveJob[];
}

/** Remotive job → RawJobInput (only facts the API provides). */
export function mapRemotiveJob(j: RemotiveJob): RawJobInput | null {
  const title = str(j.title);
  const company = str(j.company_name);
  const url = str(j.url);
  if (!j.id || !title || !company || !url) return null;
  const scope = str(j.candidate_required_location);
  return {
    externalId: String(j.id),
    title,
    company,
    url,
    companyLogo: str(j.company_logo),
    locations: scope ? [scope] : [],
    remote: 'remote',
    remoteScopeText: scope,
    employmentTypes: str(j.job_type) ? [j.job_type as string] : [],
    salaryText: str(j.salary),
    // Remotive publishes zone-less timestamps; they are UTC.
    postedAt: isoDate(j.publication_date),
    descriptionHtml: str(j.description),
    tags: [...(j.category ? [j.category] : []), ...(j.tags ?? [])].filter((t): t is string => !!str(t)),
    metadata: { category: j.category ?? null },
  };
}

export const remotive: SourceAdapter = {
  def: {
    id: 'remotive',
    name: 'Remotive',
    homepage: 'https://remotive.com',
    category: 'remote',
    method: 'official_api',
    description: 'Curated remote jobs (tech, marketing, support, sales…) from the official Remotive public API.',
    countries: 'global',
    remoteOnly: true,
    jobTypes: ['all'],
    capabilities: { keywordSearch: false, locationSearch: false, pagination: false, details: false, salary: true, postedDate: true },
    rateLimit: 'Remotive asks for at most ~4 requests per day; the whole feed is cached for 6 hours.',
    cacheTtlSeconds: FEED_TTL,
    timeoutMs: 20000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: [
      'The free public API only exposes a small, 24-hour-delayed sample of Remotive jobs (13 listings at test time); the full catalogue needs their paid API.',
      'Upstream search/category parameters are currently ignored by the API, so titles are matched on our side.',
      'Salary is a free-text field written by the employer.',
    ],
    attribution: 'Jobs provided by Remotive (remotive.com). Every listing links back to its Remotive page as required by the API terms.',
    tested: { date: '2026-12-18', ok: true, note: 'HTTP 200; the public feed held 13 jobs (search/category/limit ignored upstream); try-source status ok.' },
  },
  supports: (params) => remoteOnlySupport(params, 'Remotive'),
  async search(_params, ctx) {
    const data = await ctx.fetchJson<RemotiveResponse>(FEED_URL, { ttlSeconds: FEED_TTL });
    if (!data || !Array.isArray(data.jobs)) throw new Error('Unexpected Remotive response (no jobs array)');
    const jobs = data.jobs.map(mapRemotiveJob).filter((j): j is RawJobInput => !!j);
    // `job-count` counts the unfiltered feed, not matches for this query → no total.
    return { jobs, total: null, hasMore: false };
  },
};
