'use client';
/**
 * Search bar: job-title + location chip autocompletes, Search / Cancel, and the
 * Advanced toggle revealing <AdvancedSearch> below.  OWNER: U1.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, Search, SlidersHorizontal, X } from 'lucide-react';
import { Button, Kbd, cx } from '@/components/ui/primitives';
import { useAppStore } from '@/store/app-store';
import { TitleInput } from './TitleInput';
import { LocationInput } from './LocationInput';
import { AdvancedSearch, useAdvancedActiveCount } from './AdvancedSearch';
import { normalizeTitle, sameText } from './search-utils';

function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
}

export function SearchBar() {
  const [titleText, setTitleText] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const advancedId = useId();

  const searching = useAppStore((s) => s.searching);
  const isStale = useAppStore((s) => s.isStale);
  const hasSearched = useAppStore((s) => s.hasSearched);
  const search = useAppStore((s) => s.search);
  const cancelSearch = useAppStore((s) => s.cancelSearch);
  const addTitle = useAppStore((s) => s.addTitle);
  const advancedCount = useAdvancedActiveCount();

  // "/" focuses the title input from anywhere (unless the user is typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      e.preventDefault();
      titleInputRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const runSearch = () => {
    // Commit a typed-but-not-added title first, so "Product Manager" + Search just works.
    const pending = normalizeTitle(titleText);
    if (pending && !useAppStore.getState().query.titles.some((t) => sameText(t, pending))) addTitle(pending);
    setTitleText('');
    void search();
  };

  const emphasize = isStale || !hasSearched;

  return (
    <div className="w-full">
      <form
        role="search"
        aria-label="Job search"
        onSubmit={(e) => {
          e.preventDefault();
          runSearch();
        }}
        className="flex flex-col gap-2 md:flex-row md:items-start"
      >
        <div className="grid min-w-0 flex-1 gap-2 md:grid-cols-2">
          <TitleInput value={titleText} onValueChange={setTitleText} inputRef={titleInputRef} onSearch={runSearch} />
          <LocationInput onSearch={runSearch} />
        </div>
        <div className="flex flex-none items-center gap-2 md:h-11">
          {(!searching || isStale) && (
            <Button
              type="submit"
              size="md"
              variant={emphasize ? 'primary' : 'outline-brand'}
              className={cx('h-11 flex-1 px-5 md:flex-none', isStale && hasSearched && 'ring-2 ring-brand/35 ring-offset-1 ring-offset-surface')}
              title={isStale && hasSearched ? 'Your search changed — run it to update the results' : 'Search all enabled sources'}
            >
              <Search className="h-4 w-4" aria-hidden />
              Search
              {isStale && hasSearched && <span className="sr-only"> (search terms changed)</span>}
            </Button>
          )}
          {searching && (
            <Button type="button" size="md" variant="secondary" className="h-11 flex-1 md:flex-none" onClick={cancelSearch} title="Stop searching the remaining sources">
              <X className="h-4 w-4" aria-hidden />
              Cancel
            </Button>
          )}
          <Button
            type="button"
            size="md"
            variant="ghost"
            className="h-11"
            aria-expanded={advancedOpen}
            aria-controls={advancedId}
            onClick={() => setAdvancedOpen((o) => !o)}
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden />
            Advanced
            {advancedCount > 0 && (
              <span className="rounded-full bg-brand px-1.5 text-[11px] leading-4 text-brand-fg" aria-label={`${advancedCount} active`}>
                {advancedCount}
              </span>
            )}
            <ChevronDown className={cx('h-4 w-4 transition-transform', advancedOpen && 'rotate-180')} aria-hidden />
          </Button>
        </div>
      </form>
      <p className="sr-only">
        Press slash to focus the job title field. Use the arrow keys to move through suggestions and Enter to add one.
      </p>
      {/* Kept mounted while collapsed so pending (debounced) edits are never dropped. */}
      <div id={advancedId} hidden={!advancedOpen} className="mt-2">
        <AdvancedSearch />
      </div>
      {!hasSearched && !advancedOpen && (
        <p className="mt-1.5 hidden text-xs text-ink-faint md:block">
          Titles combine with OR. Press <Kbd>/</Kbd> to focus search, <Kbd>Enter</Kbd> to add a suggestion.
        </p>
      )}
    </div>
  );
}
