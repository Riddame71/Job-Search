'use client';
/**
 * Derived-state hooks.  OWNER: search-engine agent (L2).
 * Exported names/signatures of the original contract are kept; extra hooks
 * (useSearchProgress, useTitleSuggestions) are additive.
 */
import { useMemo } from 'react';
import type { Job, SearchFilters, SearchQuery, Settings, SortOption, TrackerRecord, ExchangeRates } from '@/lib/types';
import { useAppStore } from './app-store';
import { computeResults, type ComputedResults } from '@/lib/engine/results';
import { resolveJobById } from '@/lib/engine/details';
import { lookupTrackerRecord } from '@/lib/storage/tracker';
import { suggestTitles, type TitleSuggestion } from '@/lib/search/titles';

type TrackerLookupKeys = Pick<Job, 'id' | 'allIds' | 'url'> & Partial<Pick<Job, 'applyUrl' | 'sources'>>;

/**
 * Find the tracker record for a job: matches the record id, job.id, any of
 * job.allIds / source job ids, or a canonical URL (utm_* and other tracking
 * params, fragments, trailing slash and host case ignored).
 */
export function findTrackerRecord(tracker: Record<string, TrackerRecord>, job: TrackerLookupKeys): TrackerRecord | undefined {
  if (!job) return undefined;
  return lookupTrackerRecord(tracker, job);
}

export function useTrackerRecord(job: TrackerLookupKeys | null | undefined): TrackerRecord | undefined {
  const tracker = useAppStore((s) => s.tracker);
  return useMemo(() => (job ? findTrackerRecord(tracker, job) : undefined), [tracker, job]);
}

/* ------------------------------------------------------------------ */
/* Results (shared memo across hook instances)                          */
/* ------------------------------------------------------------------ */

interface ResultsInputs {
  jobs: Job[];
  query: SearchQuery;
  filters: SearchFilters;
  sort: SortOption;
  tracker: Record<string, TrackerRecord>;
  seen: Record<string, string>;
  rates: ExchangeRates | null;
  excludedKeywords: string[];
  excludedCompanies: string[];
  currency: string;
}

let lastInputs: ResultsInputs | null = null;
let lastOutput: ComputedResults | null = null;

function sameInputs(a: ResultsInputs, b: ResultsInputs): boolean {
  return (
    a.jobs === b.jobs &&
    a.query === b.query &&
    a.filters === b.filters &&
    a.sort === b.sort &&
    a.tracker === b.tracker &&
    a.seen === b.seen &&
    a.rates === b.rates &&
    a.excludedKeywords === b.excludedKeywords &&
    a.excludedCompanies === b.excludedCompanies &&
    a.currency === b.currency
  );
}

/**
 * computeResults() memoized by input identity at module level, so the list,
 * the facet panel and the header can all call useResults() without
 * recomputing for every component.
 */
export function computeResultsShared(inputs: ResultsInputs): ComputedResults {
  if (lastInputs && lastOutput && sameInputs(lastInputs, inputs)) return lastOutput;
  const out = computeResults(inputs.jobs, inputs.query, inputs.filters, inputs.sort, {
    tracker: inputs.tracker,
    seen: inputs.seen,
    rates: inputs.rates,
    now: new Date(),
    excludedKeywords: inputs.excludedKeywords,
    excludedCompanies: inputs.excludedCompanies,
    currency: inputs.currency,
  });
  lastInputs = inputs;
  lastOutput = out;
  return out;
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
  const excludedKeywords = useAppStore((s) => s.settings.excludedKeywords);
  const excludedCompanies = useAppStore((s) => s.settings.excludedCompanies);
  const currency = useAppStore((s) => s.settings.defaultCurrency);
  return useMemo(
    () => computeResultsShared({ jobs, query, filters, sort, tracker, seen, rates, excludedKeywords, excludedCompanies, currency }),
    [jobs, query, filters, sort, tracker, seen, rates, excludedKeywords, excludedCompanies, currency],
  );
}

/* ------------------------------------------------------------------ */
/* Selection                                                           */
/* ------------------------------------------------------------------ */

/** The selected job: details-enriched version when loaded, else from results, else from tracker snapshot. */
export function useSelectedJob(): Job | null {
  const id = useAppStore((s) => s.selectedJobId);
  const jobs = useAppStore((s) => s.jobs);
  const details = useAppStore((s) => s.details);
  const tracker = useAppStore((s) => s.tracker);
  const snapshot = useAppStore((s) => s.selectedSnapshot);
  return useMemo(() => resolveJobById(id, jobs, details, tracker, snapshot), [id, jobs, details, tracker, snapshot]);
}

/* ------------------------------------------------------------------ */
/* Extras                                                              */
/* ------------------------------------------------------------------ */

export interface SearchProgress {
  /** Sources queried by the current search. */
  total: number;
  /** Sources that answered (any terminal state). */
  done: number;
  loading: number;
  failed: number;
  /** Sources skipped without a request (disabled / needs configuration). */
  skipped: number;
}

/** Progress of the current search across sources (for "12 of 18 sources" style headers). */
export function useSearchProgress(): SearchProgress {
  const status = useAppStore((s) => s.sourceStatus);
  return useMemo(() => {
    const p: SearchProgress = { total: 0, done: 0, loading: 0, failed: 0, skipped: 0 };
    for (const s of Object.values(status)) {
      if (s.state === 'disabled' || s.state === 'unconfigured') {
        p.skipped++;
        continue;
      }
      p.total++;
      if (s.state === 'pending' || s.state === 'loading') p.loading++;
      else p.done++;
      if (s.state === 'error') p.failed++;
    }
    return p;
  }, [status]);
}

/** Title autocomplete (PRD §4.1): history first, then the dictionary; already-chosen titles are excluded. */
export function useTitleSuggestions(input: string, limit = 8): TitleSuggestion[] {
  const history = useAppStore((s) => s.titleHistory);
  const chosen = useAppStore((s) => s.query.titles);
  return useMemo(() => suggestTitles(input, history, limit, { exclude: chosen, includeCustom: true }), [input, history, limit, chosen]);
}

/** Convenience for components that only need one settings field without re-rendering on others. */
export function useSetting<K extends keyof Settings>(key: K): Settings[K] {
  return useAppStore((s) => s.settings[key]);
}
