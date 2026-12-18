'use client';
/**
 * Top-level client app: header, view navigation, the LinkedIn-style
 * search layout (search + filters on top, results | details below) and the
 * Tracker / Sources / Settings views. No login, no onboarding — the search UI
 * renders immediately; browser storage hydrates in the background.
 *
 * Keyboard: "/" focuses the job-title input (`[data-title-input]` or
 * `#title-search-input`, rendered by SearchBar).
 */
import { Suspense, useEffect } from 'react';
import { useAppStore } from '@/store/app-store';
import { Toaster, toast } from '@/components/ui/toast';
import { cx } from '@/components/ui/primitives';
import { SearchBar } from '@/components/search/SearchBar';
import { FilterBar } from '@/components/filters/FilterBar';
import { ResultsPanel } from '@/components/results/ResultsPanel';
import { DetailsPanel } from '@/components/details/DetailsPanel';
import { TrackerView } from '@/components/tracker/TrackerView';
import { SourcesView } from '@/components/sources/SourcesView';
import { SettingsView } from '@/components/settings/SettingsView';
import { AppHeader } from '@/components/layout/AppHeader';
import { SplitView } from '@/components/layout/SplitView';
import { useThemeSync } from '@/components/layout/useThemeSync';
import { focusTitleInput } from '@/components/layout/browser';

/** init() must run once per page load (StrictMode mounts effects twice in development). */
let initStarted = false;

function useInitOnce() {
  const init = useAppStore((s) => s.init);
  useEffect(() => {
    if (initStarted) return;
    initStarted = true;
    init().catch((e: unknown) => {
      console.error('App initialisation failed', e);
      toast('Some saved data could not be loaded from this browser.', { tone: 'error' });
    });
  }, [init]);
}

/**
 * "/" → focus the job title input, switching to the search view (and, on
 * mobile, the list screen) first. SearchBar may handle "/" itself while it is
 * visible; this handler covers the other views, so it does not bail out on
 * defaultPrevented.
 */
function useSlashShortcut() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || t.closest('input, textarea, select, [contenteditable="true"], [role="combobox"]'))) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      const st = useAppStore.getState();
      if (st.view !== 'search') st.setView('search');
      if (st.mobilePane !== 'list') st.setMobilePane('list');
      let tries = 0;
      const attempt = () => {
        if (!focusTitleInput() && tries++ < 10) requestAnimationFrame(attempt);
      };
      requestAnimationFrame(attempt);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

function BarFallback({ height }: { height: string }) {
  return <div aria-hidden className={cx('skeleton w-full', height)} />;
}

function ListFallback() {
  return (
    <div aria-hidden className="space-y-3 p-4">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex gap-3">
          <div className="skeleton h-12 w-12 flex-none" />
          <div className="flex-1 space-y-2">
            <div className="skeleton h-3.5 w-3/4" />
            <div className="skeleton h-3 w-1/2" />
            <div className="skeleton h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

function SearchView({ active }: { active: boolean }) {
  const mobilePane = useAppStore((s) => s.mobilePane);
  const hasSelection = useAppStore((s) => s.selectedJobId !== null);
  const showDetails = mobilePane === 'details' && hasSelection;

  return (
    <div className={cx('min-h-0 flex-1 flex-col', active ? 'flex' : 'hidden')}>
      {/* Search + filters stay visible while browsing (mobile: hidden on the details screen). */}
      <div className={cx('flex-none border-b border-line bg-surface', showDetails && 'hidden md:block')}>
        <div className="mx-auto w-full max-w-[1400px] px-3 pt-2.5 sm:px-4">
          <Suspense fallback={<BarFallback height="h-10" />}>
            <SearchBar />
          </Suspense>
        </div>
        <div className="mx-auto w-full max-w-[1400px] px-3 py-2 sm:px-4">
          <Suspense fallback={<BarFallback height="h-8" />}>
            <FilterBar />
          </Suspense>
        </div>
      </div>
      <div className="mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 md:px-4 md:py-3">
        <SplitView
          showDetails={showDetails}
          listScrolls={false}
          list={
            <Suspense fallback={<ListFallback />}>
              <ResultsPanel />
            </Suspense>
          }
          details={
            <Suspense fallback={null}>
              <DetailsPanel />
            </Suspense>
          }
        />
      </div>
    </div>
  );
}

export function AppShell() {
  const hydrated = useAppStore((s) => s.hydrated);
  const theme = useAppStore((s) => s.settings.theme);
  const density = useAppStore((s) => s.settings.density);
  const view = useAppStore((s) => s.view);

  useInitOnce();
  useThemeSync(theme, density, hydrated);
  useSlashShortcut();

  return (
    <div className="flex h-full flex-col bg-canvas">
      <a
        href="#main-content"
        className="sr-only z-[300] rounded-md bg-brand px-3 py-2 text-sm font-semibold text-brand-fg focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to main content
      </a>
      <AppHeader />
      <main id="main-content" tabIndex={-1} className="flex min-h-0 flex-1 flex-col focus:outline-none">
        {/* The search view stays mounted so results, scroll position and inputs survive view switches. */}
        <SearchView active={view === 'search'} />
        {view === 'tracker' && <TrackerView />}
        {view === 'sources' && <SourcesView />}
        {view === 'settings' && <SettingsView />}
      </main>
      <Toaster />
    </div>
  );
}
