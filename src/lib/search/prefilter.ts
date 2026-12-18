/**
 * Server-side pre-filter applied to every source's normalized jobs before they
 * are returned to the client.  OWNER: search-engine agent (L2).
 *
 * Contract: lenient. Keep a job when its title matches ANY requested title
 * (expanded with related titles when params.relatedTitles), or — when no
 * titles are given — when any keyword matches title/description. Drop jobs
 * whose KNOWN postedAt is older than params.maxAgeDays (keep unknown dates).
 * Never filter by location/other facets here (the client does that).
 *
 * Lenient details:
 *  - `exactTitle` is NOT applied here; the client refines exact matches, so the
 *    server result is always a superset of what the client can show.
 *  - Date windows get a 12 h grace for client/server clock skew and cached
 *    responses (the client applies the precise rolling N×24h window).
 *  - Optional extension `minAgeDays` (sent for "older than 14 days"): drops
 *    jobs whose known postedAt is NEWER than that, so per-source result limits
 *    keep the older listings the user asked for. Ignored when absent.
 */
import type { Job, SourceSearchParams } from '@/lib/types';
import { getTitleMatcher } from './title-match';
import { compileTerm } from './boolean';

const DAY_MS = 86_400_000;
const DATE_GRACE_MS = 12 * 3_600_000;

/** SourceSearchParams plus the optional (additive) fields this module understands. */
export type PrefilterParams = SourceSearchParams & { minAgeDays?: number | null };

export interface PrefilterOptions {
  /** Reference time (tests); default now. */
  now?: Date;
}

export function prefilterJobs(jobs: Job[], params: SourceSearchParams, opts: PrefilterOptions = {}): Job[] {
  const p = params as PrefilterParams;
  const now = (opts.now ?? new Date()).getTime();

  const titles = (p.titles ?? []).filter((t) => typeof t === 'string' && t.trim());
  const keywords = (p.keywords ?? []).map((k) => (typeof k === 'string' ? k.trim() : '')).filter(Boolean);
  const matcher = titles.length ? getTitleMatcher(titles, { related: !!p.relatedTitles, exact: false }) : null;
  const keywordMatchers = !matcher && keywords.length ? keywords.map((k) => compileTerm(k, /\s/.test(k))) : null;

  const maxAge = typeof p.maxAgeDays === 'number' && p.maxAgeDays > 0 ? p.maxAgeDays : null;
  const oldestAllowed = maxAge !== null ? now - maxAge * DAY_MS - DATE_GRACE_MS : null;
  const minAge = typeof p.minAgeDays === 'number' && p.minAgeDays > 0 ? p.minAgeDays : null;
  const newestAllowed = minAge !== null ? now - minAge * DAY_MS + DATE_GRACE_MS : null;

  return jobs.filter((job) => {
    if ((oldestAllowed !== null || newestAllowed !== null) && job.postedAt) {
      const t = Date.parse(job.postedAt);
      if (!Number.isNaN(t)) {
        if (oldestAllowed !== null && t < oldestAllowed) return false;
        if (newestAllowed !== null && t > newestAllowed) return false;
      }
    }
    if (matcher) return matcher(job.title ?? '').score > 0;
    if (keywordMatchers) {
      const text = `${job.title ?? ''}\n${job.descriptionText ?? ''}`.toLowerCase();
      return keywordMatchers.some((m) => m(text));
    }
    return true;
  });
}
