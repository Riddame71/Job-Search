'use client';
/**
 * Derived-state hooks.  OWNER: search-engine agent (L2).  TEMPORARY STUB (signatures are the contract).
 */
import { useMemo } from 'react';
import type { Job, TrackerRecord } from '@/lib/types';
import { useAppStore } from './app-store';
import { computeResults, type ComputedResults } from '@/lib/engine/results';

/** Find the tracker record for a job (matches job.id, job.allIds and normalized URLs). */
export function findTrackerRecord(tracker: Record<string, TrackerRecord>, job: Pick<Job, 'id' | 'allIds' | 'url'>): TrackerRecord | undefined {
  return tracker[job.id] ?? job.allIds.map((id) => tracker[id]).find(Boolean);
}

export function useTrackerRecord(job: Pick<Job, 'id' | 'allIds' | 'url'> | null | undefined): TrackerRecord | undefined {
  const tracker = useAppStore((s) => s.tracker);
  return useMemo(() => (job ? findTrackerRecord(tracker, job) : undefined), [tracker, job]);
}

/** Filtered + sorted results for the current search (memoized). */
export function useResults(): ComputedResults {
  const jobs = useAppStore((s) => s.jobs);
  const query = useAppStore((s) => s.query);
  const filters = useAppStore((s) => s.filters);
  const sort = useAppStore((s) => s.sort);
  const tracker = useAppStore((s) => s.tracker);
  const seen = useAppStore((s) => s.seen);
  const rates = useAppStore((s) => s.rates);
  const settings = useAppStore((s) => s.settings);
  return useMemo(
    () =>
      computeResults(jobs, query, filters, sort, {
        tracker, seen, rates, now: new Date(),
        excludedKeywords: settings.excludedKeywords,
        excludedCompanies: settings.excludedCompanies,
      }),
    [jobs, query, filters, sort, tracker, seen, rates, settings.excludedKeywords, settings.excludedCompanies],
  );
}

/** The selected job: details-enriched version when loaded, else from results, else from tracker snapshot. */
export function useSelectedJob(): Job | null {
  const id = useAppStore((s) => s.selectedJobId);
  const jobs = useAppStore((s) => s.jobs);
  const details = useAppStore((s) => s.details);
  const tracker = useAppStore((s) => s.tracker);
  return useMemo(() => {
    if (!id) return null;
    const d = details[id]?.job;
    if (d) return d;
    const j = jobs.find((x) => x.id === id || x.allIds.includes(id));
    if (j) return j;
    const rec = tracker[id] ?? Object.values(tracker).find((r) => r.aliases.includes(id));
    return rec?.job ?? null;
  }, [id, jobs, details, tracker]);
}
