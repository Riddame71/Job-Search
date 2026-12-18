/**
 * Remote OK — official public JSON feed of the latest remote jobs.
 * https://remoteok.com/api  (first array element is the legal notice)
 *
 * Terms: link back to the Remote OK job URL and mention Remote OK as the
 * source; do not use the logo. The feed has no query parameters, so the whole
 * feed is cached for an hour and titles are matched on our side.
 */
import type { RawJobInput } from '@/lib/types';
import type { SourceAdapter } from '@/lib/sources/types';
import { fixMojibake, isoDate, isVacancyUrl, positiveNumber, remoteOnlySupport, str } from './util';

const FEED_URL = 'https://remoteok.com/api';
const FEED_TTL = 3600;

interface RemoteOkJob {
  id?: string | number;
  slug?: string;
  epoch?: number;
  date?: string;
  company?: string;
  company_logo?: string;
  logo?: string;
  position?: string;
  tags?: string[];
  description?: string;
  location?: string;
  apply_url?: string;
  salary_min?: number;
  salary_max?: number;
  url?: string;
  verified?: boolean;
  original?: boolean;
}

/** Remote OK job → RawJobInput. Returns null for the legal-notice element and malformed rows. */
export function mapRemoteOkJob(j: RemoteOkJob): RawJobInput | null {
  const id = str(j.id);
  const title = str(fixMojibake(j.position ?? ''));
  const company = str(fixMojibake(j.company ?? ''));
  const url = str(j.url) ?? (j.slug ? `https://remoteok.com/remote-jobs/${j.slug}` : null);
  if (!id || !title || !company || !url) return null;

  const location = str(fixMojibake(j.location ?? ''));
  const min = positiveNumber(j.salary_min);
  const max = positiveNumber(j.salary_max);
  // apply_url is currently always the Remote OK page itself; only expose a distinct, vacancy-specific link.
  const apply = str(j.apply_url);
  const applyUrl = apply && !/remoteok\.com/i.test(apply) && isVacancyUrl(apply) ? apply : null;

  return {
    externalId: id,
    title,
    company,
    url,
    applyUrl,
    companyLogo: str(j.company_logo) ?? str(j.logo),
    locations: location ? [location] : [],
    remote: 'remote',
    remoteScopeText: location,
    // Remote OK salaries are advertised as annual USD ranges (0 = not disclosed).
    salary: min || max ? { min, max, currency: 'USD', period: 'year', raw: null } : null,
    postedAt: isoDate(j.epoch ?? j.date),
    descriptionHtml: str(fixMojibake(j.description ?? '')),
    tags: (j.tags ?? []).filter((t): t is string => !!str(t)),
    metadata: { verified: j.verified ?? null },
  };
}

export const remoteok: SourceAdapter = {
  def: {
    id: 'remoteok',
    name: 'Remote OK',
    homepage: 'https://remoteok.com',
    category: 'remote',
    method: 'official_api',
    description: 'Latest remote jobs from the official Remote OK JSON feed (tech, sales, support, marketing…).',
    countries: 'global',
    remoteOnly: true,
    jobTypes: ['all'],
    capabilities: { keywordSearch: false, locationSearch: false, pagination: false, details: false, salary: true, postedDate: true },
    rateLimit: 'Public feed without documented limits; fetched at most once per hour (cached).',
    cacheTtlSeconds: FEED_TTL,
    timeoutMs: 20000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: [
      'The public feed only contains the ~100 most recent listings (about the last week); there is no search or paging.',
      'Apply links point to the Remote OK listing page.',
    ],
    attribution: 'Jobs from Remote OK (remoteok.com) — every listing links back to its Remote OK page as required by the API terms.',
    tested: { date: '2026-12-18', ok: true, note: 'HTTP 200, 100 jobs + legal notice; try-source ok (1 PM/BA, 4 software-engineer matches); mojibake repair verified.' },
  },
  supports: (params) => remoteOnlySupport(params, 'Remote OK'),
  async search(_params, ctx) {
    const data = await ctx.fetchJson<unknown>(FEED_URL, { ttlSeconds: FEED_TTL });
    if (!Array.isArray(data)) throw new Error('Unexpected Remote OK response (not an array)');
    const jobs = (data as RemoteOkJob[]).map(mapRemoteOkJob).filter((j): j is RawJobInput => !!j);
    return { jobs, total: null, hasMore: false };
  },
};
