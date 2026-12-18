'use client';
/** Empty / loading / error states for the results panel (PRD §8.3, §16). */
import { AlertTriangle, Ban, Layers, SearchX, Sparkles } from 'lucide-react';
import { Button, EmptyState, Kbd, cx } from '@/components/ui/primitives';
import type { DatePosted } from '@/lib/types';

export function SkeletonCards({ count = 6, compact }: { count?: number; compact: boolean }) {
  return (
    <div aria-busy="true">
      <p className="sr-only" role="status">
        Loading results…
      </p>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} aria-hidden className={cx('flex border-b border-l-[3px] border-b-line border-l-transparent', compact ? 'gap-2.5 py-2 pl-2.5 pr-3' : 'gap-3 py-3 pl-3.5 pr-4')}>
          <div className={cx('skeleton flex-none', compact ? 'h-9 w-9' : 'h-12 w-12')} />
          <div className="min-w-0 flex-1 space-y-2 py-0.5">
            <div className="skeleton h-3.5" style={{ width: `${70 - (i % 3) * 12}%` }} />
            <div className="skeleton h-3 w-2/5" />
            <div className="skeleton h-3" style={{ width: `${55 - (i % 2) * 15}%` }} />
            {!compact && <div className="skeleton h-3 w-1/4" />}
          </div>
        </div>
      ))}
    </div>
  );
}

export function WelcomeState({
  preferredTitles,
  sourceCount,
  onQuickSearch,
  onOpenSettings,
  onViewSources,
}: {
  preferredTitles: string[];
  /** Number of enabled sources (null while the list is loading). */
  sourceCount: number | null;
  onQuickSearch: (title: string | null) => void;
  onOpenSettings: () => void;
  onViewSources: () => void;
}) {
  return (
    <EmptyState
      icon={<Sparkles className="h-8 w-8" aria-hidden />}
      title="Find your next role"
      action={
        preferredTitles.length ? (
          <div className="flex max-w-md flex-col items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Quick start</p>
            <div className="flex flex-wrap justify-center gap-1.5">
              {preferredTitles.slice(0, 8).map((t) => (
                <Button key={t} variant="outline-brand" size="sm" onClick={() => onQuickSearch(t)}>
                  {t}
                </Button>
              ))}
            </div>
            {preferredTitles.length > 1 && (
              <Button variant="ghost" size="sm" onClick={() => onQuickSearch(null)}>
                Search all {preferredTitles.length} preferred titles
              </Button>
            )}
          </div>
        ) : (
          <Button variant="secondary" size="sm" onClick={onOpenSettings}>
            Save preferred titles for one-click searches
          </Button>
        )
      }
    >
      <p>
        Add one or more job titles and locations above, then press <strong>Search</strong>. Titles combine with OR, and locations can be
        countries, states, cities, postal codes or regions.
      </p>
      <p className="mt-2">
        Results stream in from {sourceCount ? `${sourceCount} ` : ''}public job APIs, company career boards and feeds as each source responds.
        Nothing is invented: unknown dates, salaries and visa details stay unknown.{' '}
        <button type="button" onClick={onViewSources} className="font-semibold text-brand hover:underline">
          View sources
        </button>
      </p>
      <p className="mt-3 hidden text-xs text-ink-faint md:block">
        <Kbd>/</Kbd> focus search · <Kbd>↑</Kbd>
        <Kbd>↓</Kbd> or <Kbd>J</Kbd>
        <Kbd>K</Kbd> move through results · <Kbd>Enter</Kbd> open
      </p>
    </EmptyState>
  );
}

export function NoResultsState({
  hiddenByFilters,
  datePosted,
  onWiden,
  onResetFilters,
  filtersActive,
}: {
  /** Jobs were found but every one is hidden by filters/keywords. */
  hiddenByFilters: number;
  datePosted: DatePosted;
  onWiden: (d: DatePosted) => void;
  onResetFilters: () => void;
  filtersActive: boolean;
}) {
  const canWiden14 = typeof datePosted === 'number' && datePosted < 14;
  const canWidenAny = datePosted !== 'any';
  return (
    <EmptyState
      icon={<SearchX className="h-8 w-8" aria-hidden />}
      title={hiddenByFilters > 0 ? 'No jobs match your filters' : 'No jobs found'}
      action={
        <div className="flex flex-wrap justify-center gap-2">
          {canWiden14 && (
            <Button variant="outline-brand" size="sm" onClick={() => onWiden(14)}>
              Past 14 days
            </Button>
          )}
          {canWidenAny && (
            <Button variant="outline-brand" size="sm" onClick={() => onWiden('any')}>
              Any time
            </Button>
          )}
          {filtersActive && (
            <Button variant="secondary" size="sm" onClick={onResetFilters}>
              Reset filters
            </Button>
          )}
        </div>
      }
    >
      {hiddenByFilters > 0 ? (
        <p>
          {hiddenByFilters.toLocaleString()} job{hiddenByFilters === 1 ? ' was' : 's were'} found but {hiddenByFilters === 1 ? 'is' : 'are'} hidden by your
          filters or keywords. Loosen a filter or widen the date range.
        </p>
      ) : (
        <p>Try widening the date range, removing a location or keyword, adding more titles, or turning on related titles in Advanced search.</p>
      )}
    </EmptyState>
  );
}

export function AllFailedState({ errors, onRetry, onViewSources }: { errors: string[]; onRetry: () => void; onViewSources: () => void }) {
  return (
    <EmptyState
      icon={<AlertTriangle className="h-8 w-8 text-danger" aria-hidden />}
      title="Couldn't reach any job source"
      action={
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="primary" size="sm" onClick={onRetry}>
            Retry search
          </Button>
          <Button variant="secondary" size="sm" onClick={onViewSources}>
            View sources
          </Button>
        </div>
      }
    >
      <p>Every source returned an error, so no results could be loaded. This is usually temporary — check your connection and try again.</p>
      {errors.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-left text-xs text-ink-faint">
          {errors.map((e) => (
            <li key={e} className="break-words">
              {e}
            </li>
          ))}
        </ul>
      )}
    </EmptyState>
  );
}

export function NoSourcesState({ message, onRetry, onViewSources }: { message: string | null; onRetry: () => void; onViewSources: () => void }) {
  return (
    <EmptyState
      icon={<Layers className="h-8 w-8" aria-hidden />}
      title={message ? "Couldn't load the source list" : 'No source could serve this search'}
      action={
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="primary" size="sm" onClick={onRetry}>
            Try again
          </Button>
          <Button variant="secondary" size="sm" onClick={onViewSources}>
            View sources
          </Button>
        </div>
      }
    >
      <p>
        {message
          ? message
          : 'All sources are disabled, need configuration, or do not cover the selected locations or workplace types. Enable more sources or widen the search.'}
      </p>
    </EmptyState>
  );
}

export function CancelledState({ onSearch }: { onSearch: () => void }) {
  return (
    <EmptyState
      icon={<Ban className="h-8 w-8" aria-hidden />}
      title="Search cancelled"
      action={
        <Button variant="primary" size="sm" onClick={onSearch}>
          Search again
        </Button>
      }
    >
      <p>The search was stopped before any source returned results.</p>
    </EmptyState>
  );
}
