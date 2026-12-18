/**
 * Server-side pre-filter applied to every source's normalized jobs before they
 * are returned to the client.  OWNER: search-engine agent (L2).
 * TEMPORARY STUB — pass-through.
 *
 * Contract: lenient. Keep a job when its title matches ANY requested title
 * (expanded with related titles when params.relatedTitles), or — when no
 * titles are given — when any keyword matches title/description. Drop jobs
 * whose KNOWN postedAt is older than params.maxAgeDays (keep unknown dates).
 * Never filter by location/other facets here (the client does that).
 */
import type { Job, SourceSearchParams } from '@/lib/types';

export function prefilterJobs(jobs: Job[], params: SourceSearchParams): Job[] {
  void params;
  return jobs;
}
