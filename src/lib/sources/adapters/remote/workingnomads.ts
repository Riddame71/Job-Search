/**
 * Working Nomads — official public JSON export of the latest remote jobs.
 * https://www.workingnomads.com/api/exposed_jobs/
 *
 * No query parameters: the feed is cached for an hour and titles are matched
 * on our side. `url` is Working Nomads' outbound "go" link for the vacancy.
 */
import type { RawJobInput } from '@/lib/types';
import type { SourceAdapter } from '@/lib/sources/types';
import { decodeEntities, isoDate, remoteOnlySupport, str } from './util';

const FEED_URL = 'https://www.workingnomads.com/api/exposed_jobs/';
const FEED_TTL = 3600;

interface WorkingNomadsJob {
  url?: string;
  title?: string;
  description?: string;
  company_name?: string;
  category_name?: string;
  tags?: string;
  location?: string;
  pub_date?: string;
}

/** Working Nomads job → RawJobInput. */
export function mapWorkingNomadsJob(j: WorkingNomadsJob): RawJobInput | null {
  const url = str(j.url);
  const title = str(decodeEntities(j.title ?? ''));
  const company = str(decodeEntities(j.company_name ?? ''));
  if (!url || !title || !company) return null;
  const id = url.match(/\/job\/go\/(\d+)/)?.[1] ?? url.replace(/^https?:\/\/[^/]+/, '').replace(/\W+/g, '-');
  const location = str(j.location);
  const category = str(j.category_name);
  const tags = (j.tags ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  return {
    externalId: id,
    title,
    company,
    url,
    locations: location ? [location] : [],
    remote: 'remote',
    remoteScopeText: location,
    postedAt: isoDate(j.pub_date),
    descriptionHtml: str(j.description),
    tags: [...(category ? [category] : []), ...tags],
    metadata: { category },
  };
}

export const workingnomads: SourceAdapter = {
  def: {
    id: 'workingnomads',
    name: 'Working Nomads',
    homepage: 'https://www.workingnomads.com',
    category: 'remote',
    method: 'official_api',
    description: 'Curated remote jobs from the Working Nomads public job export.',
    countries: 'global',
    remoteOnly: true,
    jobTypes: ['all'],
    capabilities: { keywordSearch: false, locationSearch: false, pagination: false, details: false, salary: false, postedDate: true },
    rateLimit: 'Public export without documented limits; fetched at most once per hour (cached).',
    cacheTtlSeconds: FEED_TTL,
    timeoutMs: 20000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: [
      'The public export only contains a few dozen recent listings (43 at test time); there is no search or paging.',
      'Salary is only available when written in the description.',
    ],
    attribution: 'Jobs from Working Nomads (workingnomads.com).',
    tested: { date: '2026-12-18', ok: true, note: 'HTTP 200, 43 jobs; try-source status ok (no PM/BA or SWE listings in the export at test time).' },
  },
  supports: (params) => remoteOnlySupport(params, 'Working Nomads'),
  async search(_params, ctx) {
    const data = await ctx.fetchJson<unknown>(FEED_URL, { ttlSeconds: FEED_TTL });
    if (!Array.isArray(data)) throw new Error('Unexpected Working Nomads response (not an array)');
    const jobs = (data as WorkingNomadsJob[]).map(mapWorkingNomadsJob).filter((j): j is RawJobInput => !!j);
    return { jobs, total: null, hasMore: false };
  },
};
