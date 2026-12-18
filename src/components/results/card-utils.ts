/** Pure helpers for job cards and the results header (unit-tested in card-utils.test.ts). */
import type { Job, SourceRunStatus } from '@/lib/types';
import { getRegion } from '@/lib/geo/regions';
import { getCountry } from '@/lib/geo/countries';
import { NEW_JOB_WINDOW_HOURS } from '@/lib/defaults';

/** Human name for a region id ('emea' → "EMEA", 'north_america' → "North America"). */
export function regionName(id: string): string {
  const r = getRegion(id);
  if (r) return r.name;
  if (id.length <= 4) return id.toUpperCase();
  return id
    .split(/[_-]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
}

export interface WorkplaceBadge {
  kind: 'remote' | 'hybrid' | 'onsite';
  /** Short label, e.g. "Remote · US only". */
  label: string;
  /** Longer explanation for the tooltip. */
  title: string;
}

/** Workplace label with a short remote-eligibility scope. null when the posting does not say. */
export function workplaceBadge(job: Pick<Job, 'remoteType' | 'remoteScope'>): WorkplaceBadge | null {
  if (job.remoteType === 'hybrid') return { kind: 'hybrid', label: 'Hybrid', title: 'Hybrid — part remote, part on-site' };
  if (job.remoteType === 'onsite') return { kind: 'onsite', label: 'On-site', title: 'On-site' };
  if (job.remoteType !== 'remote') return null;
  const s = job.remoteScope;
  const quote = s.raw ? ` (“${s.raw}”)` : '';
  if (s.type === 'worldwide') return { kind: 'remote', label: 'Remote · Worldwide', title: `Remote, open worldwide${quote}` };
  if (s.type === 'countries' && s.countries.length) {
    const codes = s.countries.map((c) => c.toUpperCase());
    const short = codes.length === 1 ? `${codes[0]} only` : codes.length <= 3 ? codes.join(', ') : `${codes.length} countries`;
    const names = codes.map((c) => getCountry(c)?.name ?? c).join(', ');
    return { kind: 'remote', label: `Remote · ${short}`, title: `Remote, restricted to ${names}${quote}` };
  }
  if (s.type === 'regions' && s.regions.length) {
    const names = s.regions.map(regionName);
    const short = names.length <= 2 ? names.join(', ') : `${names.length} regions`;
    return { kind: 'remote', label: `Remote · ${short}`, title: `Remote, restricted to ${names.join(', ')}${quote}` };
  }
  return { kind: 'remote', label: 'Remote', title: `Remote — eligible locations not stated${quote}` };
}

/** First seen within NEW_JOB_WINDOW_HOURS of `now`. */
export function isNewJob(firstSeenIso: string | null | undefined, now: number): boolean {
  if (!firstSeenIso) return false;
  const t = Date.parse(firstSeenIso);
  if (Number.isNaN(t)) return false;
  const age = now - t;
  return age > -5 * 60_000 && age < NEW_JOB_WINDOW_HOURS * 3_600_000;
}

/** "Dec 3" (same year as now) or "Dec 3, 2025". */
export function shortDate(iso: string | null | undefined, now: number): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString(undefined, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}

const SKIPPED_STATES = new Set(['disabled', 'unconfigured', 'unsupported']);

export interface SourceProgress {
  /** Sources actually queried (not disabled / unconfigured / unsupported). */
  total: number;
  /** Queried sources that finished (ok, error or cancelled). */
  done: number;
  ok: number;
  failed: number;
  cancelled: number;
  /** Not applicable to this search (disabled, unconfigured, unsupported). */
  skipped: number;
  /** Any successful source can return another page. */
  anyHasMore: boolean;
  /** Every queried source failed. */
  allFailed: boolean;
  /** Up to three distinct error messages. */
  errors: string[];
}

export function summarizeSources(status: Record<string, SourceRunStatus>): SourceProgress {
  let total = 0;
  let done = 0;
  let ok = 0;
  let failed = 0;
  let cancelled = 0;
  let skipped = 0;
  let anyHasMore = false;
  const errors = new Set<string>();
  for (const s of Object.values(status)) {
    if (SKIPPED_STATES.has(s.state)) {
      skipped++;
      continue;
    }
    total++;
    if (s.state === 'ok') {
      ok++;
      done++;
      if (s.hasMore) anyHasMore = true;
    } else if (s.state === 'error') {
      failed++;
      done++;
      if (s.error && errors.size < 3) errors.add(s.error);
    } else if (s.state === 'cancelled') {
      cancelled++;
      done++;
    }
  }
  return { total, done, ok, failed, cancelled, skipped, anyHasMore, allFailed: total > 0 && failed === total, errors: [...errors] };
}
