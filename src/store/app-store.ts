'use client';
/**
 * App store implementation (zustand).  OWNER: search-engine agent (L2).
 * Implements the AppStore contract in ./types.ts exactly.
 *
 * Data flow
 * - init(): settings / title history / source health / last search from
 *   LocalStorage, tracker + seen from IndexedDB, then GET /api/sources and
 *   GET /api/rates; optional auto-search. Idempotent (StrictMode-safe).
 * - search(): builds SourceSearchParams, plans sources (enabled /
 *   unconfigured / disabled), streams results through the orchestrator.
 *   Results are replaced per source as each answers ("progressive
 *   replacement"): the client filters always reflect the current query, so
 *   the previous results of a still-loading source are never shown out of
 *   context, and auto re-runs do not flash an empty list.
 * - Fetch-affecting inputs: titles / locations / related / exact / include
 *   keywords → isStale; datePosted / workplace / source toggles / custom
 *   boards → debounced automatic re-run once a search has run. Everything
 *   else is client-side (useResults()).
 */
import { create } from 'zustand';
import type { AppStore, DetailsState, ImportResult } from './types';
import type {
  ExchangeRates,
  Job,
  JobDetailsResponse,
  SearchFilters,
  Settings,
  SourceHealth,
  SourceRunState,
  SourceRunStatus,
  SourceSearchResponse,
  TrackerRecord,
} from '@/lib/types';
import type { SourceInfo } from '@/lib/sources/types';
import type { UnavailableSource } from '@/lib/sources/unavailable';
import { DEFAULT_SETTINGS } from '@/lib/defaults';
import { buildSearchParams, hasSearchInput, isSourceEnabledIn, planSources, searchParamsKey, type ClientSearchParams } from '@/lib/engine/params';
import { CLIENT_CONCURRENCY, runSources, type FetchLike } from '@/lib/engine/orchestrator';
import { dedupeJobs } from '@/lib/engine/dedupe';
import { enrichJob, needsDetails, pickDetailsSource, resolveJobById } from '@/lib/engine/details';
import {
  browserStorage,
  filtersFromSettings,
  loadLastSearch,
  loadSettings,
  loadSourceHealth,
  loadTitleHistory,
  pushTitleHistory,
  queryFromSettings,
  sanitizeSettings,
  saveLastSearch,
  saveSettings,
  saveSourceHealth,
  saveTitleHistory,
  updateSourceHealth,
  type KeyValueStorage,
} from '@/lib/storage/local';
import { createIndexedDb, type BrowserDb } from '@/lib/storage/idb';
import {
  applyNotes,
  applyStatus,
  exportAppliedCsv,
  exportTrackerJson,
  lookupTrackerRecord,
  mergeTrackerImport,
  parseTrackerImport,
  snapshotJob,
  type HtmlSanitizer,
} from '@/lib/storage/tracker';
import { APPLICATION_STATUSES } from '@/lib/types';

/** Internal (non-contract) state used by the hooks in ./hooks.ts. */
export interface AppStoreInternals {
  /** Last resolved copy of the selected job, so the details pane survives a re-search. */
  selectedSnapshot: Job | null;
}

export type AppStoreState = AppStore & AppStoreInternals;

/** Injectable dependencies (tests pass fakes; the app uses the browser defaults). */
export interface AppStoreDeps {
  fetchImpl: FetchLike;
  getStorage: () => KeyValueStorage | null;
  getDb: () => BrowserDb;
  now: () => Date;
  /** Debounce for automatic re-runs (datePosted/workplace/sources). */
  rerunDebounceMs: number;
  /** Debounce for persisting the last search. */
  persistDebounceMs: number;
  /** Batch window for applying streamed responses (0 = apply immediately). */
  flushDelayMs: number;
  concurrency: number;
  applyAppearance: (settings: Settings) => void;
  loadHtmlSanitizer: () => Promise<HtmlSanitizer | undefined>;
}

/* ------------------------------------------------------------------ */
/* Browser defaults                                                    */
/* ------------------------------------------------------------------ */

function applyAppearanceDom(s: Settings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const prefersDark = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  root.classList.toggle('dark', s.theme === 'dark' || (s.theme === 'system' && prefersDark));
  if (s.density === 'compact') root.dataset.density = 'compact';
  else delete root.dataset.density;
}

function memoNonNull<T>(fn: () => T | null): () => T | null {
  let value: T | null = null;
  return () => (value ??= fn());
}

function memo<T>(fn: () => T): () => T {
  let value: { v: T } | null = null;
  return () => (value ??= { v: fn() }).v;
}

const defaultDeps: AppStoreDeps = {
  fetchImpl: (input, init) => fetch(input, init),
  getStorage: memoNonNull(browserStorage),
  getDb: memo(createIndexedDb),
  now: () => new Date(),
  rerunDebounceMs: 300,
  persistDebounceMs: 400,
  flushDelayMs: 16,
  concurrency: CLIENT_CONCURRENCY,
  applyAppearance: applyAppearanceDom,
  loadHtmlSanitizer: async () => {
    if (typeof window === 'undefined') return undefined;
    const mod = await import('dompurify');
    const purify = mod.default;
    if (!purify?.isSupported) return undefined;
    return (html: string) => purify.sanitize(html, { USE_PROFILES: { html: true } });
  },
};

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function emptyStatus(sourceId: string, state: SourceRunState): SourceRunStatus {
  return { sourceId, state, count: 0, total: null, error: null, warnings: [], durationMs: null, cached: false, fetchedAt: null, hasMore: false, nextPage: null };
}

function errorText(err: unknown): string {
  return err instanceof Error && err.message ? err.message : String(err ?? 'Unknown error');
}

function sameList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

function isSourceInfo(v: unknown): v is SourceInfo {
  const o = v as SourceInfo;
  return !!o && typeof o === 'object' && typeof o.id === 'string' && typeof o.name === 'string' && !!o.capabilities && typeof o.timeoutMs === 'number';
}

function isUnavailable(v: unknown): v is UnavailableSource {
  const o = v as UnavailableSource;
  return !!o && typeof o === 'object' && typeof o.name === 'string' && typeof o.reason === 'string';
}

function isRates(v: unknown): v is ExchangeRates {
  const o = v as ExchangeRates;
  return !!o && typeof o === 'object' && o.base === 'USD' && !!o.rates && typeof o.rates === 'object';
}

function isTrackerRecord(v: unknown): v is TrackerRecord {
  const r = v as TrackerRecord;
  return (
    !!r &&
    typeof r === 'object' &&
    typeof r.id === 'string' &&
    APPLICATION_STATUSES.includes(r.status) &&
    !!r.job &&
    typeof r.job.id === 'string' &&
    typeof r.job.title === 'string' &&
    Array.isArray(r.statusHistory)
  );
}

function mergeWarnings(a: string[], b: string[]): string[] {
  return [...new Set([...a, ...b])].slice(0, 20);
}

/* ------------------------------------------------------------------ */
/* Store factory                                                       */
/* ------------------------------------------------------------------ */

export function createAppStore(overrides: Partial<AppStoreDeps> = {}) {
  const deps: AppStoreDeps = { ...defaultDeps, ...overrides };

  return create<AppStoreState>()((set, get) => {
    /* ---------- closure state (per store instance) ---------- */
    let initPromise: Promise<void> | null = null;
    let sourcesPromise: Promise<void> | null = null;
    let inputsRestored = false;
    let themeWatcher = false;

    /** Bumped by every new search and by cancelSearch(); stale callbacks compare against it. */
    let generation = 0;
    let controller: AbortController | null = null;
    let activeRuns = 0;
    /** Per-source jobs of the current search (after seen-stamping), merged by dedupeJobs(). */
    const rawBySource: Record<string, Job[]> = {};
    /** Sources that answered page 1 in the current generation. */
    let responded = new Set<string>();
    /** State to restore when a load-more is cancelled. */
    const stateBeforeLoadMore = new Map<string, SourceRunState>();
    let lastParams: ClientSearchParams | null = null;
    let lastParamsKey: string | null = null;

    let rerunTimer: ReturnType<typeof setTimeout> | null = null;
    let persistTimer: ReturnType<typeof setTimeout> | null = null;
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let queue: { gen: number; res: SourceSearchResponse; append: boolean }[] = [];

    const storage = () => deps.getStorage();
    const db = () => deps.getDb();

    /* ---------- persistence ---------- */

    function persistLastSearchNow() {
      if (persistTimer) {
        clearTimeout(persistTimer);
        persistTimer = null;
      }
      if (!inputsRestored) return;
      const { query, filters, sort } = get();
      saveLastSearch(storage(), { query, filters, sort, savedAt: deps.now().toISOString() });
    }

    function persistLastSearchSoon() {
      if (!inputsRestored) return;
      if (persistTimer) clearTimeout(persistTimer);
      persistTimer = setTimeout(persistLastSearchNow, deps.persistDebounceMs);
    }

    /* ---------- re-run scheduling ---------- */

    function scheduleRerun() {
      if (!get().hasSearched) return;
      if (rerunTimer) clearTimeout(rerunTimer);
      rerunTimer = setTimeout(() => {
        rerunTimer = null;
        void get().search();
      }, deps.rerunDebounceMs);
    }

    /**
     * Re-run only when the request parameters actually changed: e.g. 7 → 3 days
     * changes maxAgeDays, 'any' ↔ 'older_than_14' changes minAgeDays, while
     * re-selecting the same workplace set changes nothing.
     */
    function rerunIfParamsChanged() {
      if (!get().hasSearched) return;
      const { query, filters, settings } = get();
      if (searchParamsKey(buildSearchParams(query, filters, settings)) === lastParamsKey) return;
      scheduleRerun();
    }

    /* ---------- run bookkeeping ---------- */

    function beginRun(gen: number) {
      if (gen !== generation) return;
      activeRuns++;
      if (!get().searching) set({ searching: true });
    }

    function endRun(gen: number) {
      if (gen !== generation) return;
      flush();
      activeRuns = Math.max(0, activeRuns - 1);
      if (activeRuns === 0) set({ searching: false });
    }

    function sourceRank(sourceId: string): number {
      return get().sources.find((s) => s.id === sourceId)?.category === 'ats' ? 2 : 0;
    }

    function rebuildJobs(): Job[] {
      const order = get().sources.map((s) => s.id);
      const known = new Set(order);
      for (const id of Object.keys(rawBySource)) if (!known.has(id)) order.push(id);
      const all: Job[] = [];
      for (const id of order) {
        const list = rawBySource[id];
        if (list) for (const j of list) all.push(j);
      }
      return dedupeJobs(all, { sourceRank });
    }

    function snapshotFor(jobs: Job[]): Job | null {
      const { selectedJobId, details, tracker, selectedSnapshot } = get();
      return resolveJobById(selectedJobId, jobs, details, tracker, selectedSnapshot);
    }

    function patchStatus(sourceId: string, patch: Partial<SourceRunStatus>) {
      const prev = get().sourceStatus[sourceId] ?? emptyStatus(sourceId, 'pending');
      set({ sourceStatus: { ...get().sourceStatus, [sourceId]: { ...prev, ...patch } } });
    }

    /** Stamp first-seen times (overrides discoveredAt); returns new seen entries. */
    function stampSeen(jobs: Job[], seen: Record<string, string>, nowIso: string, added: Record<string, string>): Job[] {
      return jobs.map((job) => {
        let first: string | undefined = seen[job.id] ?? added[job.id];
        if (!first) {
          for (const id of job.allIds ?? []) {
            const s = seen[id] ?? added[id];
            if (s && (!first || s < first)) first = s;
          }
        }
        if (!first) {
          first = nowIso;
          added[job.id] = nowIso;
        }
        return job.discoveredAt === first ? job : { ...job, discoveredAt: first };
      });
    }

    function enqueue(gen: number, res: SourceSearchResponse, append: boolean) {
      queue.push({ gen, res, append });
      if (deps.flushDelayMs <= 0) flush();
      else if (!flushTimer) flushTimer = setTimeout(flush, deps.flushDelayMs);
    }

    /** Apply all queued responses of the current generation in one state update. */
    function flush() {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      const items = queue.filter((q) => q.gen === generation);
      queue = [];
      if (!items.length) return;

      const now = deps.now();
      const nowIso = now.toISOString();
      const state = get();
      const added: Record<string, string> = {};
      const statuses = { ...state.sourceStatus };
      let health: Record<string, SourceHealth> = state.sourceHealth;

      for (const { res, append } of items) {
        const id = res.sourceId;
        const prev = statuses[id];
        let list: Job[];
        if (res.status === 'ok') {
          const stamped = stampSeen(res.jobs, state.seen, nowIso, added);
          if (append) {
            const ids = new Set(stamped.map((j) => j.id));
            list = [...(rawBySource[id] ?? []).filter((j) => !ids.has(j.id)), ...stamped];
          } else {
            list = stamped;
          }
          rawBySource[id] = list;
        } else if (append) {
          list = rawBySource[id] ?? [];
        } else {
          // No current results for this source: drop what an earlier search left behind.
          delete rawBySource[id];
          list = [];
        }
        if (!append) responded.add(id);
        stateBeforeLoadMore.delete(id);

        const keepPaging = append && res.status === 'error';
        statuses[id] = {
          sourceId: id,
          state: res.status,
          count: list.length,
          total: res.total ?? (append ? (prev?.total ?? null) : null),
          error: res.error,
          warnings: append ? mergeWarnings(prev?.warnings ?? [], res.warnings) : res.warnings,
          durationMs: res.durationMs,
          cached: res.cached,
          fetchedAt: res.fetchedAt,
          hasMore: res.status === 'ok' ? res.hasMore : keepPaging ? (prev?.hasMore ?? false) : false,
          nextPage: res.status === 'ok' ? res.nextPage : keepPaging ? (prev?.nextPage ?? null) : null,
        };
        health = updateSourceHealth(health, { sourceId: id, status: res.status, error: res.error, count: list.length }, now);
      }

      const jobs = rebuildJobs();
      const hasNewSeen = Object.keys(added).length > 0;
      const seen = hasNewSeen ? { ...state.seen, ...added } : state.seen;
      if (health !== state.sourceHealth) saveSourceHealth(storage(), health);
      if (hasNewSeen) void db().putSeen(added);
      set({ jobs, sourceStatus: statuses, sourceHealth: health, seen, selectedSnapshot: snapshotFor(jobs) });
    }

    /* ---------- network ---------- */

    async function getJson(url: string): Promise<{ ok: boolean; status: number; body: unknown }> {
      const res = await deps.fetchImpl(url, { headers: { accept: 'application/json' } });
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      return { ok: res.ok, status: res.status, body };
    }

    async function loadRates(): Promise<void> {
      try {
        const { ok, body } = await getJson('/api/rates');
        set({ rates: ok && isRates(body) ? body : null });
      } catch {
        set({ rates: null });
      }
    }

    function watchSystemTheme() {
      if (themeWatcher || typeof window === 'undefined' || !window.matchMedia) return;
      themeWatcher = true;
      try {
        window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
          const s = get().settings;
          if (s.theme === 'system') deps.applyAppearance(s);
        });
      } catch {
        /* very old browsers: theme follows the system only on reload */
      }
    }

    /** Richest known copy of a job for tracker snapshots. */
    function richestCopy(job: Job): Job {
      const d = get().details[job.id]?.job;
      return d && (d.descriptionText?.length ?? 0) >= (job.descriptionText?.length ?? 0) ? d : job;
    }

    function applySettings(next: Settings) {
      const prev = get().settings;
      saveSettings(storage(), next);
      const patch: Partial<AppStoreState> = { settings: next };
      if (next.hideNotInterested !== prev.hideNotInterested) patch.filters = { ...get().filters, hideNotInterested: next.hideNotInterested };
      set(patch);
      if (next.theme !== prev.theme || next.density !== prev.density) deps.applyAppearance(next);
      const sourcesChanged =
        !sameList(prev.disabledSources, next.disabledSources) ||
        !sameList(prev.enabledSources, next.enabledSources) ||
        JSON.stringify(prev.customBoards) !== JSON.stringify(next.customBoards);
      if (sourcesChanged) scheduleRerun();
      if (patch.filters) persistLastSearchSoon();
    }

    function setFiltersInternal(next: SearchFilters, prev: SearchFilters) {
      set({ filters: next });
      persistLastSearchSoon();
      const fetchAffecting = next.datePosted !== prev.datePosted || !sameList([...next.workplace].sort(), [...prev.workplace].sort());
      if (fetchAffecting) rerunIfParamsChanged();
    }

    /* ---------- state + actions ---------- */
    return {
      /* lifecycle */
      hydrated: false,
      init: () => {
        if (initPromise) return initPromise;
        initPromise = (async () => {
          const store = storage();
          const settings = loadSettings(store);
          const last = loadLastSearch(store, settings);
          inputsRestored = true;
          set({
            settings,
            titleHistory: loadTitleHistory(store),
            sourceHealth: loadSourceHealth(store),
            query: last?.query ?? queryFromSettings(settings),
            filters: last?.filters ?? filtersFromSettings(settings),
            sort: last?.sort ?? settings.defaultSort,
          });
          deps.applyAppearance(settings);
          watchSystemTheme();

          const [records, seen] = await Promise.all([db().loadTracker(), db().loadSeen(deps.now())]);
          const tracker: Record<string, TrackerRecord> = {};
          for (const r of records) if (isTrackerRecord(r)) tracker[r.id] = r;
          set({ tracker: { ...tracker, ...get().tracker }, seen: { ...seen, ...get().seen }, hydrated: true });

          await Promise.all([get().loadSources(), loadRates()]);
          if (get().settings.autoSearchOnLoad && !get().hasSearched && hasSearchInput(get().query)) void get().search();
        })().catch((err) => {
          console.error('[store] init failed:', err);
          set({ hydrated: true });
        });
        return initPromise;
      },

      /* settings */
      settings: DEFAULT_SETTINGS,
      updateSettings: (patch) => applySettings(sanitizeSettings({ ...get().settings, ...patch })),
      resetSettings: () => applySettings(sanitizeSettings(DEFAULT_SETTINGS)),

      /* search inputs */
      query: queryFromSettings(DEFAULT_SETTINGS),
      addTitle: (title) => {
        const t = typeof title === 'string' ? title.trim().replace(/\s+/g, ' ') : '';
        const q = get().query;
        if (!t || q.titles.some((x) => x.toLowerCase() === t.toLowerCase())) return;
        set({ query: { ...q, titles: [...q.titles, t] }, isStale: true });
        persistLastSearchSoon();
      },
      removeTitle: (title) => {
        const q = get().query;
        const titles = q.titles.filter((x) => x.toLowerCase() !== title.trim().toLowerCase());
        if (titles.length === q.titles.length) return;
        set({ query: { ...q, titles }, isStale: true });
        persistLastSearchSoon();
      },
      setTitles: (titles) => {
        const clean: string[] = [];
        for (const t of titles) {
          const s = typeof t === 'string' ? t.trim().replace(/\s+/g, ' ') : '';
          if (s && !clean.some((x) => x.toLowerCase() === s.toLowerCase())) clean.push(s);
        }
        const q = get().query;
        if (sameList(clean, q.titles)) return;
        set({ query: { ...q, titles: clean }, isStale: true });
        persistLastSearchSoon();
      },
      addLocation: (loc) => {
        const q = get().query;
        if (!loc?.id || q.locations.some((l) => l.id === loc.id)) return;
        set({
          query: { ...q, locations: [...q.locations, loc], excludedLocations: q.excludedLocations.filter((l) => l.id !== loc.id) },
          isStale: true,
        });
        persistLastSearchSoon();
      },
      removeLocation: (id) => {
        const q = get().query;
        if (!q.locations.some((l) => l.id === id)) return;
        set({ query: { ...q, locations: q.locations.filter((l) => l.id !== id) }, isStale: true });
        persistLastSearchSoon();
      },
      addExcludedLocation: (loc) => {
        const q = get().query;
        if (!loc?.id || q.excludedLocations.some((l) => l.id === loc.id)) return;
        // Client-side only: results update instantly, no re-fetch needed.
        set({ query: { ...q, excludedLocations: [...q.excludedLocations, loc], locations: q.locations.filter((l) => l.id !== loc.id) } });
        persistLastSearchSoon();
      },
      removeExcludedLocation: (id) => {
        const q = get().query;
        set({ query: { ...q, excludedLocations: q.excludedLocations.filter((l) => l.id !== id) } });
        persistLastSearchSoon();
      },
      setIncludeRemote: (v) => {
        set({ query: { ...get().query, includeRemote: !!v } });
        persistLastSearchSoon();
      },
      setAdvanced: (patch) => {
        const q = get().query;
        const next = { ...q.advanced, ...patch };
        const stale =
          next.relatedTitles !== q.advanced.relatedTitles ||
          next.exactTitle !== q.advanced.exactTitle ||
          !sameList(next.includeKeywords, q.advanced.includeKeywords);
        set({ query: { ...q, advanced: next }, ...(stale ? { isStale: true } : {}) });
        persistLastSearchSoon();
      },
      filters: filtersFromSettings(DEFAULT_SETTINGS),
      setFilters: (patch) => {
        const prev = get().filters;
        setFiltersInternal({ ...prev, ...patch }, prev);
      },
      resetFilters: () => {
        const prev = get().filters;
        setFiltersInternal(filtersFromSettings(get().settings), prev);
      },
      sort: DEFAULT_SETTINGS.defaultSort,
      setSort: (sort) => {
        set({ sort });
        persistLastSearchSoon();
      },
      titleHistory: [],

      /* execution */
      search: async () => {
        if (rerunTimer) {
          clearTimeout(rerunTimer);
          rerunTimer = null;
        }
        if (!get().sourcesLoaded) await get().loadSources();
        if (!get().sourcesLoaded) return; // sourcesError explains why

        controller?.abort();
        flush();
        const ctrl = new AbortController();
        controller = ctrl;
        const gen = ++generation;
        activeRuns = 0;
        responded = new Set();
        stateBeforeLoadMore.clear();
        queue = [];

        const { query, filters, settings, sources } = get();
        const params = buildSearchParams(query, filters, settings);
        lastParams = params;
        lastParamsKey = searchParamsKey(params);
        const plan = planSources(sources, settings);

        // Sources not queried this time contribute nothing.
        const runIds = new Set(plan.run.map((s) => s.id));
        for (const id of Object.keys(rawBySource)) if (!runIds.has(id)) delete rawBySource[id];

        const sourceStatus: Record<string, SourceRunStatus> = {};
        for (const s of plan.run) sourceStatus[s.id] = emptyStatus(s.id, 'pending');
        for (const s of plan.unconfigured) {
          sourceStatus[s.id] = {
            ...emptyStatus(s.id, 'unconfigured'),
            error: s.requiresConfig ? `Requires configuration: ${s.requiresConfig.env.join(', ')}` : 'Requires configuration',
          };
        }
        for (const s of plan.disabled) sourceStatus[s.id] = emptyStatus(s.id, 'disabled');

        const titleHistory = query.titles.length ? pushTitleHistory(get().titleHistory, query.titles) : get().titleHistory;
        if (titleHistory !== get().titleHistory) saveTitleHistory(storage(), titleHistory);

        const jobs = rebuildJobs();
        set({
          searchId: get().searchId + 1,
          hasSearched: true,
          isStale: false,
          lastSearchAt: deps.now().toISOString(),
          sourceStatus,
          titleHistory,
          jobs,
          searching: false,
          selectedSnapshot: snapshotFor(jobs),
        });
        persistLastSearchNow();
        if (!plan.run.length) return;

        beginRun(gen);
        try {
          await runSources({
            sources: plan.run.map((s) => ({ id: s.id, timeoutMs: s.timeoutMs })),
            params: () => params,
            concurrency: deps.concurrency,
            signal: ctrl.signal,
            fetchImpl: deps.fetchImpl,
            onStart: (id) => {
              if (gen === generation) patchStatus(id, { state: 'loading' });
            },
            onResult: (res) => {
              if (gen === generation) enqueue(gen, res, false);
            },
          });
        } finally {
          endRun(gen);
        }
      },

      cancelSearch: () => {
        if (rerunTimer) {
          clearTimeout(rerunTimer);
          rerunTimer = null;
        }
        flush();
        controller?.abort();
        controller = null;
        generation++;
        activeRuns = 0;
        queue = [];
        const statuses = { ...get().sourceStatus };
        let dropped = false;
        for (const [id, s] of Object.entries(statuses)) {
          if (s.state !== 'pending' && s.state !== 'loading') continue;
          if (responded.has(id)) {
            // A load-more was cancelled: page 1 results stay.
            statuses[id] = { ...s, state: stateBeforeLoadMore.get(id) ?? 'ok' };
          } else {
            statuses[id] = { ...s, state: 'cancelled', count: 0 };
            if (rawBySource[id]) {
              delete rawBySource[id];
              dropped = true;
            }
          }
        }
        stateBeforeLoadMore.clear();
        const jobs = dropped ? rebuildJobs() : get().jobs;
        set({ searching: false, sourceStatus: statuses, jobs, selectedSnapshot: snapshotFor(jobs) });
      },

      loadMore: async () => {
        if (!lastParams) return;
        const statuses = get().sourceStatus;
        const targets = get().sources.filter((s) => {
          const st = statuses[s.id];
          return !!st && st.hasMore && st.nextPage !== null && (st.state === 'ok' || st.state === 'error') && responded.has(s.id);
        });
        if (!targets.length) return;
        const gen = generation;
        const ctrl = controller ?? new AbortController();
        controller = ctrl;
        const pages: Record<string, number> = {};
        for (const s of targets) {
          pages[s.id] = statuses[s.id].nextPage as number;
          stateBeforeLoadMore.set(s.id, statuses[s.id].state);
          patchStatus(s.id, { state: 'loading' });
        }
        const params = lastParams;
        beginRun(gen);
        try {
          await runSources({
            sources: targets.map((s) => ({ id: s.id, timeoutMs: s.timeoutMs })),
            params: (id) => ({ ...params, page: pages[id] }),
            concurrency: deps.concurrency,
            signal: ctrl.signal,
            fetchImpl: deps.fetchImpl,
            onResult: (res) => {
              if (gen === generation) enqueue(gen, res, true);
            },
          });
        } finally {
          endRun(gen);
        }
      },
      searching: false,
      searchId: 0,
      hasSearched: false,
      lastSearchAt: null,
      isStale: false,
      sourceStatus: {},
      jobs: [],

      /* selection + details */
      selectedJobId: null,
      selectedSnapshot: null,
      selectJob: (id) => {
        const { jobs, details, tracker, selectedSnapshot } = get();
        set({ selectedJobId: id, selectedSnapshot: id ? resolveJobById(id, jobs, details, tracker, selectedSnapshot) : null });
      },
      details: {},
      loadDetails: async (job) => {
        if (!job?.id) return;
        const current = get().details[job.id];
        if (current && (current.status === 'loading' || current.status === 'loaded')) return;
        if (!needsDetails(job)) return;
        const ref = pickDetailsSource(job, get().sources);
        if (!ref) return;
        const setDetails = (d: DetailsState) => set({ details: { ...get().details, [job.id]: d } });
        setDetails({ status: 'loading', job: null, error: null });
        try {
          const { ok, status, body } = await getJson(`/api/job/${encodeURIComponent(ref.sourceId)}?id=${encodeURIComponent(ref.externalId)}`);
          const payload = (body ?? {}) as Partial<JobDetailsResponse>;
          const detailed = payload.job;
          if (!detailed || typeof detailed !== 'object' || typeof detailed.title !== 'string') {
            throw new Error(payload.error || (ok ? 'Details not available for this job' : `Server error (HTTP ${status})`));
          }
          const enriched = enrichJob(job, detailed);
          setDetails({ status: 'loaded', job: enriched, error: null });
          if (get().selectedJobId && (get().selectedJobId === job.id || job.allIds.includes(get().selectedJobId as string))) {
            set({ selectedSnapshot: enriched });
          }
          // Keep tracked snapshots as complete as possible (not a user change: updatedAt untouched).
          const rec = lookupTrackerRecord(get().tracker, job);
          if (rec) {
            const next = { ...rec, job: snapshotJob(enriched) };
            set({ tracker: { ...get().tracker, [rec.id]: next } });
            await db().putTracker([next]);
          }
        } catch (err) {
          setDetails({ status: 'error', job: null, error: errorText(err) });
        }
      },

      /* tracker */
      tracker: {},
      setStatus: async (job, status) => {
        const rec = lookupTrackerRecord(get().tracker, job);
        if (status === null) {
          if (rec) await get().removeTracked(rec.id);
          return;
        }
        if (!APPLICATION_STATUSES.includes(status)) return;
        const next = applyStatus(rec, richestCopy(job), status, deps.now());
        set({ tracker: { ...get().tracker, [next.id]: next } });
        await db().putTracker([next]);
      },
      setNotes: async (job, notes) => {
        const rec = lookupTrackerRecord(get().tracker, job);
        if (!rec && !(notes ?? '').trim()) return; // nothing to save
        const next = applyNotes(rec, richestCopy(job), notes ?? '', deps.now());
        set({ tracker: { ...get().tracker, [next.id]: next } });
        await db().putTracker([next]);
      },
      removeTracked: async (recordId) => {
        if (!get().tracker[recordId]) return;
        const rest = { ...get().tracker };
        delete rest[recordId];
        set({ tracker: rest });
        await db().deleteTracker([recordId]);
      },
      exportTrackerJson: () => exportTrackerJson(Object.values(get().tracker), deps.now()),
      exportAppliedCsv: () => exportAppliedCsv(Object.values(get().tracker)),
      importTrackerJson: async (text): Promise<ImportResult> => {
        let sanitizer: HtmlSanitizer | undefined;
        try {
          sanitizer = await deps.loadHtmlSanitizer();
        } catch {
          sanitizer = undefined; // descriptions are imported as plain text only
        }
        const parsed = parseTrackerImport(typeof text === 'string' ? text : '', sanitizer);
        if (!parsed.records.length) return { added: 0, updated: 0, skipped: parsed.skipped, errors: parsed.errors };
        const merged = mergeTrackerImport(get().tracker, parsed.records);
        set({ tracker: merged.next });
        await db().putTracker(merged.changed);
        return { added: merged.added, updated: merged.updated, skipped: merged.skipped + parsed.skipped, errors: parsed.errors };
      },
      clearTracker: async () => {
        set({ tracker: {} });
        await db().clearTracker();
      },

      /* discovery */
      seen: {},

      /* sources */
      sources: [],
      unavailableSources: [],
      sourcesLoaded: false,
      sourcesError: null,
      loadSources: () => {
        if (sourcesPromise) return sourcesPromise;
        sourcesPromise = (async () => {
          try {
            const { ok, status, body } = await getJson('/api/sources');
            if (!ok) throw new Error(`HTTP ${status}`);
            const o = (body ?? {}) as { sources?: unknown; unavailable?: unknown };
            if (!Array.isArray(o.sources)) throw new Error('Invalid response');
            set({
              sources: o.sources.filter(isSourceInfo),
              unavailableSources: Array.isArray(o.unavailable) ? o.unavailable.filter(isUnavailable) : [],
              sourcesLoaded: true,
              sourcesError: null,
            });
          } catch (err) {
            set({ sourcesError: `Could not load job sources: ${errorText(err)}` });
          } finally {
            sourcesPromise = null;
          }
        })();
        return sourcesPromise;
      },
      sourceHealth: {},
      isSourceEnabled: (id) => isSourceEnabledIn(get().settings, get().sources.find((s) => s.id === id), id),
      setSourceEnabled: (id, enabled) => {
        const s = get().settings;
        const source = get().sources.find((x) => x.id === id);
        const disabledSources = s.disabledSources.filter((x) => x !== id);
        const enabledSources = s.enabledSources.filter((x) => x !== id);
        if (enabled) {
          if (source && !source.enabledByDefault) enabledSources.push(id);
        } else {
          disabledSources.push(id);
        }
        get().updateSettings({ disabledSources, enabledSources });
      },

      /* exchange rates */
      rates: null,

      /* UI */
      view: 'search',
      setView: (view) => set({ view }),
      mobilePane: 'list',
      setMobilePane: (mobilePane) => set({ mobilePane }),
    };
  });
}

/** The application store (browser defaults). */
export const useAppStore = createAppStore();
