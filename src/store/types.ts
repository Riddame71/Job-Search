/**
 * App store contract (zustand).  CONTRACT FILE — UI codes against this.
 * Implementation: `src/store/app-store.ts` (OWNER: search-engine agent L2).
 */
import type {
  AdvancedOptions,
  ApplicationStatus,
  ExchangeRates,
  Job,
  LocationSelection,
  SearchFilters,
  SearchQuery,
  Settings,
  SortOption,
  SourceHealth,
  SourceRunStatus,
  TrackerRecord,
} from '@/lib/types';
import type { SourceInfo } from '@/lib/sources/types';
import type { UnavailableSource } from '@/lib/sources/unavailable';

export type AppView = 'search' | 'tracker' | 'sources' | 'settings';

export interface DetailsState {
  status: 'idle' | 'loading' | 'loaded' | 'error';
  /** Job enriched with the source's full details (when supported). */
  job: Job | null;
  error: string | null;
}

export interface ImportResult {
  added: number;
  updated: number;
  skipped: number;
  errors: string[];
}

export interface AppStore {
  /* ---------- lifecycle ---------- */
  /** true once settings, tracker, seen-jobs and history are loaded from browser storage. */
  hydrated: boolean;
  /** Call once on mount: hydrate storage, apply default settings to query/filters, load sources + rates, optional auto-search. */
  init(): Promise<void>;

  /* ---------- settings (LocalStorage) ---------- */
  settings: Settings;
  updateSettings(patch: Partial<Settings>): void;
  resetSettings(): void;

  /* ---------- search inputs ---------- */
  query: SearchQuery;
  addTitle(title: string): void;
  removeTitle(title: string): void;
  setTitles(titles: string[]): void;
  addLocation(loc: LocationSelection): void;
  removeLocation(id: string): void;
  addExcludedLocation(loc: LocationSelection): void;
  removeExcludedLocation(id: string): void;
  setIncludeRemote(v: boolean): void;
  setAdvanced(patch: Partial<AdvancedOptions>): void;
  filters: SearchFilters;
  /** Client-side filters apply instantly; fetch-affecting ones (datePosted, workplace) re-run the search when one has run. */
  setFilters(patch: Partial<SearchFilters>): void;
  resetFilters(): void;
  sort: SortOption;
  setSort(sort: SortOption): void;
  /** Previously searched titles, most recent first (persisted). */
  titleHistory: string[];

  /* ---------- execution ---------- */
  /** Run the search with the current query; cancels any in-flight search. Results stream in per source. */
  search(): Promise<void>;
  cancelSearch(): void;
  /** Fetch the next page from sources that reported hasMore. */
  loadMore(): Promise<void>;
  searching: boolean;
  searchId: number;
  hasSearched: boolean;
  lastSearchAt: string | null;
  /** Titles/locations/etc. changed since the last executed search (show "Search" CTA). */
  isStale: boolean;
  /** Per-source state for the current search. */
  sourceStatus: Record<string, SourceRunStatus>;
  /** Merged + deduplicated jobs of the current search (before client filters). */
  jobs: Job[];

  /* ---------- selection + details ---------- */
  selectedJobId: string | null;
  selectJob(id: string | null): void;
  /** Keyed by job id. */
  details: Record<string, DetailsState>;
  /** Fetch full details when the source supports it and the description is missing/truncated. */
  loadDetails(job: Job): Promise<void>;

  /* ---------- tracker (IndexedDB) ---------- */
  /** Keyed by TrackerRecord.id. Use findTrackerRecord()/useTrackerRecord() to look up a Job. */
  tracker: Record<string, TrackerRecord>;
  /** null removes the job from the tracker. Setting 'applied' stamps appliedAt. */
  setStatus(job: Job, status: ApplicationStatus | null): Promise<void>;
  /** Creates a record with status 'saved' when the job is not tracked yet. */
  setNotes(job: Job, notes: string): Promise<void>;
  removeTracked(recordId: string): Promise<void>;
  exportTrackerJson(): string;
  exportAppliedCsv(): string;
  importTrackerJson(text: string): Promise<ImportResult>;
  clearTracker(): Promise<void>;

  /* ---------- discovery ---------- */
  /** job id → first-seen ISO timestamp (IndexedDB). */
  seen: Record<string, string>;

  /* ---------- sources ---------- */
  sources: SourceInfo[];
  unavailableSources: UnavailableSource[];
  sourcesLoaded: boolean;
  sourcesError: string | null;
  loadSources(): Promise<void>;
  /** Persisted per-source health across searches. */
  sourceHealth: Record<string, SourceHealth>;
  isSourceEnabled(id: string): boolean;
  setSourceEnabled(id: string, enabled: boolean): void;

  /* ---------- exchange rates ---------- */
  rates: ExchangeRates | null;

  /* ---------- UI ---------- */
  view: AppView;
  setView(v: AppView): void;
  /** Mobile only: which screen is visible. */
  mobilePane: 'list' | 'details';
  setMobilePane(p: 'list' | 'details'): void;
}
