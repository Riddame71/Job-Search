'use client';
/**
 * Left results panel (PRD §8): header (real count, source progress, sort),
 * virtualized job list, and the welcome / loading / empty / error states.
 * Selecting a card calls selectJob(id) + setMobilePane('details').  OWNER: U1.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Spinner } from '@/components/ui/primitives';
import { useAppStore } from '@/store/app-store';
import { useResults } from '@/store/hooks';
import type { DatePosted } from '@/lib/types';
import { groupCounts } from '@/components/filters/filter-utils';
import { appendUnique, sameText } from '@/components/search/search-utils';
import { ResultsHeader } from './ResultsHeader';
import { ResultsList } from './ResultsList';
import { AllFailedState, CancelledState, NoResultsState, NoSourcesState, SkeletonCards, WelcomeState } from './ResultsStates';
import { summarizeSources } from './card-utils';
import { useNow } from './use-now';

/** Auto-select the first result only where the details pane is visible next to the list (SplitView ≥ md). */
const SPLIT_LAYOUT_QUERY = '(min-width: 768px)';

export function ResultsPanel() {
  const results = useResults();
  const visible = results.jobs;

  const hasSearched = useAppStore((s) => s.hasSearched);
  const searching = useAppStore((s) => s.searching);
  const searchId = useAppStore((s) => s.searchId);
  const isStale = useAppStore((s) => s.isStale);
  const sourceStatus = useAppStore((s) => s.sourceStatus);
  const selectedId = useAppStore((s) => s.selectedJobId);
  const sort = useAppStore((s) => s.sort);
  const filters = useAppStore((s) => s.filters);
  const advanced = useAppStore((s) => s.query.advanced);
  const includeRemote = useAppStore((s) => s.query.includeRemote);
  const excludedLocations = useAppStore((s) => s.query.excludedLocations);
  const density = useAppStore((s) => s.settings.density);
  const perPage = useAppStore((s) => s.settings.resultsPerPage);
  const preferredTitles = useAppStore((s) => s.settings.preferredTitles);
  const defaultDate = useAppStore((s) => s.settings.defaultDatePosted);
  const disabledSources = useAppStore((s) => s.settings.disabledSources);
  const enabledSources = useAppStore((s) => s.settings.enabledSources);
  const sources = useAppStore((s) => s.sources);
  const sourcesLoaded = useAppStore((s) => s.sourcesLoaded);
  const sourcesError = useAppStore((s) => s.sourcesError);

  const selectJob = useAppStore((s) => s.selectJob);
  const setMobilePane = useAppStore((s) => s.setMobilePane);
  const setView = useAppStore((s) => s.setView);
  const setSort = useAppStore((s) => s.setSort);
  const setFilters = useAppStore((s) => s.setFilters);
  const resetFilters = useAppStore((s) => s.resetFilters);
  const search = useAppStore((s) => s.search);
  const loadMore = useAppStore((s) => s.loadMore);
  const loadSources = useAppStore((s) => s.loadSources);
  const addTitle = useAppStore((s) => s.addTitle);
  const setTitles = useAppStore((s) => s.setTitles);

  const now = useNow();
  const [loadingMore, setLoadingMore] = useState(false);
  const progress = useMemo(() => summarizeSources(sourceStatus), [sourceStatus]);
  const compact = density === 'compact';
  const hiddenByFilters = Math.max(0, results.matchedCount - visible.length);

  // Replaced result set (new search, sort, filters, keyword options) → list resets to the top.
  const filtersKey = useMemo(() => JSON.stringify(filters), [filters]);
  const advancedKey = useMemo(() => JSON.stringify(advanced), [advanced]);
  const resetKey = `${searchId}|${sort}|${filtersKey}|${advancedKey}|${includeRemote}|${excludedLocations.map((l) => l.id).join(',')}`;

  const enabledSourceCount = useMemo(() => {
    if (!sourcesLoaded) return null;
    const disabled = new Set(disabledSources);
    const enabled = new Set(enabledSources);
    return sources.filter((s) => s.configured && !disabled.has(s.id) && (s.enabledByDefault || enabled.has(s.id))).length;
  }, [sourcesLoaded, sources, disabledSources, enabledSources]);

  const onActivate = useCallback(
    (id: string) => {
      selectJob(id);
      setMobilePane('details');
    },
    [selectJob, setMobilePane],
  );

  // Desktop: show the first result's details once per search when nothing is selected (LinkedIn-like).
  const autoSelectedFor = useRef<number | null>(null);
  const firstId = visible[0]?.id ?? null;
  useEffect(() => {
    if (!firstId || selectedId || autoSelectedFor.current === searchId) return;
    autoSelectedFor.current = searchId;
    if (window.matchMedia(SPLIT_LAYOUT_QUERY).matches) selectJob(firstId);
  }, [firstId, selectedId, searchId, selectJob]);

  const viewSources = () => setView('sources');
  const runSearch = () => void search();

  const quickSearch = (title: string | null) => {
    const current = useAppStore.getState().query.titles;
    if (title === null) setTitles(appendUnique(current, preferredTitles));
    else if (!current.some((t) => sameText(t, title))) addTitle(title);
    void search();
  };

  const onLoadMore = async () => {
    setLoadingMore(true);
    try {
      await loadMore();
    } finally {
      setLoadingMore(false);
    }
  };

  const retryAll = async () => {
    if (sourcesError) await loadSources();
    await search();
  };

  const filtersActive = Object.values(groupCounts(filters, defaultDate)).some((n) => n > 0);

  let body: ReactNode;
  if (!hasSearched && !searching) {
    body = (
      <div className="scroll-thin h-full overflow-y-auto">
        <WelcomeState
          preferredTitles={preferredTitles}
          sourceCount={enabledSourceCount}
          onQuickSearch={quickSearch}
          onOpenSettings={() => setView('settings')}
          onViewSources={viewSources}
        />
      </div>
    );
  } else if (visible.length === 0 && searching) {
    body = <SkeletonCards compact={compact} />;
  } else if (visible.length === 0) {
    let state: ReactNode;
    if (progress.total === 0) {
      state = <NoSourcesState message={sourcesError} onRetry={() => void retryAll()} onViewSources={viewSources} />;
    } else if (progress.allFailed) {
      state = <AllFailedState errors={progress.errors} onRetry={runSearch} onViewSources={viewSources} />;
    } else if (progress.cancelled > 0 && results.matchedCount === 0 && progress.ok === 0) {
      state = <CancelledState onSearch={runSearch} />;
    } else {
      state = (
        <NoResultsState
          hiddenByFilters={hiddenByFilters}
          datePosted={filters.datePosted}
          onWiden={(datePosted: DatePosted) => setFilters({ datePosted })}
          onResetFilters={resetFilters}
          filtersActive={filtersActive}
        />
      );
    }
    body = <div className="scroll-thin h-full overflow-y-auto">{state}</div>;
  } else {
    const footer = searching ? (
      <p className="flex items-center justify-center gap-2 text-xs text-ink-muted">
        <Spinner className="h-3.5 w-3.5" label="" />
        More results are arriving as sources respond…
      </p>
    ) : progress.anyHasMore ? (
      <Button variant="outline-brand" size="sm" className="w-full" loading={loadingMore} onClick={() => void onLoadMore()}>
        Load more from sources
      </Button>
    ) : (
      <p className="text-center text-xs text-ink-faint">
        End of results · {visible.length.toLocaleString()} job{visible.length === 1 ? '' : 's'}
      </p>
    );
    body = (
      <ResultsList
        jobs={visible}
        selectedId={selectedId}
        compact={compact}
        perPage={perPage}
        resetKey={resetKey}
        now={now}
        busy={searching}
        label={`${visible.length} job results`}
        footer={footer}
        onActivate={onActivate}
        onMove={selectJob}
      />
    );
  }

  return (
    <section aria-label="Job results" className="flex h-full min-h-0 flex-1 flex-col bg-surface">
      {(hasSearched || searching) && (
        <ResultsHeader
          count={visible.length}
          hiddenByFilters={hiddenByFilters}
          searching={searching}
          hasSearched={hasSearched}
          progress={progress}
          sort={sort}
          onSort={setSort}
          onViewSources={viewSources}
          isStale={isStale}
          onSearch={runSearch}
          booleanError={results.booleanError}
        />
      )}
      <div className="relative min-h-0 flex-1">{body}</div>
    </section>
  );
}
