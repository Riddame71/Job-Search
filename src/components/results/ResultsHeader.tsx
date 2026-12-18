'use client';
/** Results header: real result count, source progress, sort, stale/boolean notices. */
import { useId, type ReactNode } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { SORT_OPTIONS, type SortOption } from '@/lib/types';
import { SORT_LABELS } from '@/lib/format';
import { Button, Select, Spinner, cx } from '@/components/ui/primitives';
import type { SourceProgress } from './card-utils';

function plural(n: number, one: string, many = `${one}s`) {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

export function ResultsHeader({
  count,
  hiddenByFilters,
  searching,
  hasSearched,
  progress,
  sort,
  onSort,
  onViewSources,
  isStale,
  onSearch,
  booleanError,
}: {
  count: number;
  hiddenByFilters: number;
  searching: boolean;
  hasSearched: boolean;
  progress: SourceProgress;
  sort: SortOption;
  onSort: (s: SortOption) => void;
  onViewSources: () => void;
  isStale: boolean;
  onSearch: () => void;
  booleanError: string | null;
}) {
  const sortId = useId();
  const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  let sourceLine: ReactNode = null;
  if (searching && progress.total > 0) {
    sourceLine = <span>Searching {progress.done.toLocaleString()} of {plural(progress.total, 'source')}…</span>;
  } else if (searching) {
    sourceLine = <span>Starting search…</span>;
  } else if (hasSearched && progress.total > 0) {
    sourceLine = (
      <span>
        {progress.cancelled > 0 ? 'Search cancelled · ' : ''}
        {progress.ok.toLocaleString()} of {plural(progress.total, 'source')} responded
        {progress.failed > 0 && <span className="text-warning"> · {progress.failed.toLocaleString()} failed</span>}
      </span>
    );
  }

  return (
    <div className="relative flex-none border-b border-line bg-surface">
      <div className="flex items-center gap-3 px-4 py-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-ink">
            {searching && count === 0 ? 'Searching…' : plural(count, 'result')}
            {searching && count > 0 && <span className="font-normal text-ink-muted"> so far</span>}
            {hiddenByFilters > 0 && <span className="font-normal text-ink-muted"> · {hiddenByFilters.toLocaleString()} hidden by filters</span>}
          </h2>
          {sourceLine && (
            <p className="flex min-w-0 items-center gap-1.5 text-xs text-ink-muted">
              {searching && <Spinner className="h-3 w-3" label="" />}
              <span className="truncate">{sourceLine}</span>
              <button type="button" onClick={onViewSources} className="flex-none font-semibold text-brand hover:underline">
                View sources
              </button>
            </p>
          )}
        </div>
        <label htmlFor={sortId} className="sr-only">
          Sort results
        </label>
        <Select id={sortId} value={sort} onChange={(e) => onSort(e.target.value as SortOption)} className="h-8 flex-none text-xs">
          {SORT_OPTIONS.map((o) => (
            <option key={o} value={o}>
              {SORT_LABELS[o]}
            </option>
          ))}
        </Select>
      </div>
      {isStale && hasSearched && !searching && (
        <div className="flex items-center justify-between gap-2 border-t border-line bg-brand-soft px-4 py-1.5 text-xs text-brand">
          <span>Your search changed — these results are from the previous search.</span>
          <Button variant="primary" size="xs" onClick={onSearch} className="flex-none">
            <RefreshCw className="h-3 w-3" aria-hidden />
            Update results
          </Button>
        </div>
      )}
      {booleanError && (
        <div role="alert" className="flex items-start gap-1.5 border-t border-line bg-danger-soft px-4 py-1.5 text-xs text-danger">
          <AlertCircle className="mt-px h-3.5 w-3.5 flex-none" aria-hidden />
          <span>
            Boolean query can&apos;t be applied: {booleanError}. Fix it under Advanced search.
          </span>
        </div>
      )}
      {searching && (
        <div
          role="progressbar"
          aria-label="Sources searched"
          aria-valuemin={0}
          aria-valuemax={progress.total || 1}
          aria-valuenow={progress.done}
          aria-valuetext={`${progress.done} of ${progress.total} sources responded`}
          className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden bg-surface-3"
        >
          <div className={cx('h-full bg-brand transition-[width] duration-300')} style={{ width: `${Math.max(pct, 4)}%` }} />
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {hasSearched && !searching ? `Search finished: ${plural(count, 'result')}.` : ''}
      </p>
    </div>
  );
}
