import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Job, SourceSearchParams, SourceSearchResponse, TrackerRecord } from '@/lib/types';
import type { SourceInfo } from '@/lib/sources/types';
import { DEFAULT_SETTINGS } from '@/lib/defaults';
import { memoryStorage, STORAGE_KEYS } from '@/lib/storage/local';
import { createMemoryDb } from '@/lib/storage/idb';
import { applyStatus } from '@/lib/storage/tracker';
import { makeJob, makeSource, okResponse } from '@/lib/engine/test-fixtures';
import { createAppStore, type AppStoreDeps } from './app-store';
import { computeResultsShared, findTrackerRecord } from './hooks';

const NOW = new Date('2026-12-18T12:00:00.000Z');

type SearchHandler = (sourceId: string, params: SourceSearchParams) => SourceSearchResponse | Promise<SourceSearchResponse>;

interface SetupOptions {
  sources?: SourceInfo[];
  storage?: Record<string, string>;
  tracker?: TrackerRecord[];
  seen?: Record<string, string>;
  search?: SearchHandler;
  details?: (sourceId: string, id: string) => { status: number; body: unknown };
  ratesStatus?: number;
  deps?: Partial<AppStoreDeps>;
}

const DEFAULT_SOURCES = [
  makeSource({ id: 'alpha', capabilities: { keywordSearch: true, locationSearch: true, pagination: true, details: true, salary: false, postedDate: true } }),
  makeSource({ id: 'beta', category: 'ats' }),
  makeSource({ id: 'keyed', configured: false, requiresConfig: { env: ['KEYED_API_KEY'], signupUrl: 'https://keyed.example' } }),
  makeSource({ id: 'optin', enabledByDefault: false }),
];

function setup(o: SetupOptions = {}) {
  const sources = o.sources ?? DEFAULT_SOURCES;
  const storage = memoryStorage(o.storage);
  const db = createMemoryDb({ tracker: o.tracker, seen: o.seen });
  const calls: string[] = [];
  const searchCalls: { sourceId: string; params: SourceSearchParams }[] = [];
  const search: SearchHandler =
    o.search ?? ((id, params) => okResponse(id, [makeJob({ id: `${id}:${params.page}`, sourceId: id, externalId: String(params.page), title: params.titles[0] ?? 'Job', company: `${id} corp` })]));
  const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
  const fetchImpl: AppStoreDeps['fetchImpl'] = async (url) => {
    calls.push(url);
    if (url === '/api/sources') return json({ sources, unavailable: [{ name: 'LinkedIn', homepage: 'https://linkedin.com', category: 'international', reason: 'No public API' }] });
    if (url === '/api/rates') {
      return o.ratesStatus && o.ratesStatus !== 200
        ? json({ error: 'down' }, o.ratesStatus)
        : json({ base: 'USD', rates: { USD: 1, EUR: 0.9 }, fetchedAt: NOW.toISOString(), provider: 'test' });
    }
    if (url.startsWith('/api/search/')) {
      const u = new URL(url, 'http://localhost');
      const id = decodeURIComponent(u.pathname.split('/').pop()!);
      const params = JSON.parse(u.searchParams.get('q')!) as SourceSearchParams;
      searchCalls.push({ sourceId: id, params });
      return json(await search(id, params));
    }
    if (url.startsWith('/api/job/')) {
      const u = new URL(url, 'http://localhost');
      const id = decodeURIComponent(u.pathname.split('/').pop()!);
      const r = o.details?.(id, u.searchParams.get('id')!) ?? { status: 404, body: { job: null, error: 'Not found' } };
      return json(r.body, r.status);
    }
    return json({ error: 'unexpected' }, 404);
  };
  const applyAppearance = vi.fn();
  const store = createAppStore({
    fetchImpl,
    getStorage: () => storage,
    getDb: () => db,
    now: () => NOW,
    rerunDebounceMs: 20,
    persistDebounceMs: 5,
    flushDelayMs: 0,
    applyAppearance,
    loadHtmlSanitizer: async () => (html: string) => html.replace(/<script[\s\S]*?<\/script>/gi, ''),
    ...o.deps,
  });
  return { store, storage, db, calls, searchCalls, applyAppearance };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

afterEach(() => {
  vi.useRealTimers();
});

describe('init', () => {
  it('hydrates settings, last search, tracker and seen; loads sources + rates; idempotent', async () => {
    const tracked = applyStatus(undefined, makeJob({ id: 'x:1' }), 'saved', NOW);
    const { store, calls, applyAppearance } = setup({
      storage: {
        [STORAGE_KEYS.settings]: JSON.stringify({ ...DEFAULT_SETTINGS, theme: 'dark', preferredTitles: ['Nurse'] }),
        [STORAGE_KEYS.titleHistory]: JSON.stringify(['Nurse', 'Doctor']),
      },
      tracker: [tracked],
      seen: { 'alpha:1': '2026-12-10T00:00:00.000Z' },
    });
    const p1 = store.getState().init();
    const p2 = store.getState().init(); // StrictMode double-invocation
    expect(p1).toBe(p2);
    await p1;
    const s = store.getState();
    expect(s.hydrated).toBe(true);
    expect(s.settings.theme).toBe('dark');
    expect(applyAppearance).toHaveBeenCalled();
    expect(s.query.titles).toEqual(['Nurse']); // from preferredTitles (no last search)
    expect(s.filters.datePosted).toBe(DEFAULT_SETTINGS.defaultDatePosted);
    expect(s.titleHistory).toEqual(['Nurse', 'Doctor']);
    expect(Object.keys(s.tracker)).toEqual(['x:1']);
    expect(s.seen['alpha:1']).toBe('2026-12-10T00:00:00.000Z');
    expect(s.sourcesLoaded).toBe(true);
    expect(s.sources.map((x) => x.id)).toEqual(['alpha', 'beta', 'keyed', 'optin']);
    expect(s.unavailableSources).toHaveLength(1);
    expect(s.rates?.rates.EUR).toBe(0.9);
    expect(calls.filter((c) => c === '/api/sources')).toHaveLength(1);
    expect(s.hasSearched).toBe(false); // autoSearchOnLoad is off by default
  });

  it('restores the last search over settings defaults', async () => {
    const { store } = setup({
      storage: {
        [STORAGE_KEYS.lastSearch]: JSON.stringify({ version: 1, query: { titles: ['Chef'] }, filters: { datePosted: 'any', visa: ['offered'] }, sort: 'newest', savedAt: NOW.toISOString() }),
      },
    });
    await store.getState().init();
    expect(store.getState().query.titles).toEqual(['Chef']);
    expect(store.getState().filters.datePosted).toBe('any');
    expect(store.getState().filters.visa).toEqual(['offered']);
    expect(store.getState().sort).toBe('newest');
  });

  it('rates failure → null; autoSearchOnLoad runs the default search', async () => {
    const { store, searchCalls } = setup({
      ratesStatus: 503,
      storage: { [STORAGE_KEYS.settings]: JSON.stringify({ ...DEFAULT_SETTINGS, autoSearchOnLoad: true, preferredTitles: ['Welder'] }) },
    });
    await store.getState().init();
    expect(store.getState().rates).toBeNull();
    await vi.waitFor(() => expect(store.getState().searching).toBe(false));
    await vi.waitFor(() => expect(searchCalls.length).toBe(2));
    expect(store.getState().hasSearched).toBe(true);
  });
});

describe('search', () => {
  it('builds params, skips unconfigured/disabled sources without requests and streams merged results', async () => {
    const { store, searchCalls, db, storage } = setup();
    await store.getState().init();
    store.getState().setTitles(['Product Manager']);
    store.getState().setFilters({ datePosted: 3 });
    store.getState().updateSettings({ customBoards: [{ ats: 'greenhouse', slug: 'acme' }] });
    await store.getState().search();
    const s = store.getState();

    expect(searchCalls.map((c) => c.sourceId).sort()).toEqual(['alpha', 'beta']);
    expect(searchCalls[0].params).toMatchObject({ titles: ['Product Manager'], maxAgeDays: 3, page: 1, limit: 300, customBoards: [{ ats: 'greenhouse', slug: 'acme' }] });
    expect(s.sourceStatus.keyed.state).toBe('unconfigured');
    expect(s.sourceStatus.keyed.error).toContain('KEYED_API_KEY');
    expect(s.sourceStatus.optin.state).toBe('disabled');
    expect(s.sourceStatus.alpha).toMatchObject({ state: 'ok', count: 1 });
    expect(s.jobs.map((j) => j.id).sort()).toEqual(['alpha:1', 'beta:1']);
    expect(s.searching).toBe(false);
    expect(s.hasSearched).toBe(true);
    expect(s.isStale).toBe(false);
    expect(s.searchId).toBe(1);

    // First discovery stamped (and persisted), overriding discoveredAt.
    expect(s.seen['alpha:1']).toBe(NOW.toISOString());
    expect(s.jobs[0].discoveredAt).toBe(NOW.toISOString());
    expect(db.seen.get('alpha:1')).toBe(NOW.toISOString());
    // Health, history and last search persisted.
    expect(s.sourceHealth.alpha.lastCount).toBe(1);
    expect(JSON.parse(storage.getItem(STORAGE_KEYS.sourceHealth)!).alpha.lastCount).toBe(1);
    expect(s.titleHistory[0]).toBe('Product Manager');
    expect(JSON.parse(storage.getItem(STORAGE_KEYS.titleHistory)!)[0]).toBe('Product Manager');
    expect(JSON.parse(storage.getItem(STORAGE_KEYS.lastSearch)!).query.titles).toEqual(['Product Manager']);
  });

  it('keeps an earlier first-seen time for jobs seen before', async () => {
    const { store } = setup({ seen: { 'alpha:1': '2026-12-01T00:00:00.000Z' } });
    await store.getState().init();
    store.getState().setTitles(['Product Manager']);
    await store.getState().search();
    const job = store.getState().jobs.find((j) => j.id === 'alpha:1')!;
    expect(job.discoveredAt).toBe('2026-12-01T00:00:00.000Z');
  });

  it('a failing source does not hide the others and is recorded in health', async () => {
    const { store } = setup({
      search: (id, params) => (id === 'beta' ? { ...okResponse(id, []), status: 'error', error: 'Upstream HTTP 500' } : okResponse(id, [makeJob({ id: `${id}:1`, sourceId: id, title: params.titles[0] })])),
    });
    await store.getState().init();
    store.getState().setTitles(['Product Manager']);
    await store.getState().search();
    const s = store.getState();
    expect(s.sourceStatus.beta).toMatchObject({ state: 'error', error: 'Upstream HTTP 500' });
    expect(s.sourceHealth.beta.lastError).toBe('Upstream HTTP 500');
    expect(s.jobs).toHaveLength(1);
  });

  it('deduplicates across sources (ATS copy preferred)', async () => {
    const { store } = setup({
      search: (id) =>
        okResponse(id, [
          makeJob({ id: `${id}:1`, sourceId: id, externalId: id === 'alpha' ? 'a-1' : 'b-1', title: 'Product Manager', company: 'Acme', url: id === 'beta' ? 'https://boards.greenhouse.io/acme/jobs/1' : 'https://agg.example/1', applyUrl: id === 'alpha' ? 'https://boards.greenhouse.io/acme/jobs/1' : null }),
        ]),
    });
    await store.getState().init();
    store.getState().setTitles(['Product Manager']);
    await store.getState().search();
    const jobs = store.getState().jobs;
    expect(jobs).toHaveLength(1);
    expect(jobs[0].id).toBe('beta:1'); // 'beta' is an ATS source
    expect(jobs[0].allIds.sort()).toEqual(['alpha:1', 'beta:1']);
  });

  it('a new search cancels the previous one; results of the old search are ignored', async () => {
    let release: (() => void) | null = null;
    const { store } = setup({
      search: async (id, params) => {
        if (params.titles[0] === 'Slow') await new Promise<void>((r) => (release = r));
        return okResponse(id, [makeJob({ id: `${id}:${params.titles[0]}`, sourceId: id, title: params.titles[0] })]);
      },
      sources: [DEFAULT_SOURCES[0]],
    });
    await store.getState().init();
    store.getState().setTitles(['Slow']);
    const first = store.getState().search();
    await vi.waitFor(() => expect(release).not.toBeNull());
    store.getState().setTitles(['Fast']);
    await store.getState().search();
    release!();
    await first;
    expect(store.getState().jobs.map((j) => j.id)).toEqual(['alpha:Fast']);
    expect(store.getState().searchId).toBe(2);
  });

  it('cancelSearch marks pending sources cancelled', async () => {
    const { store } = setup({ search: () => new Promise<SourceSearchResponse>(() => {}), sources: [DEFAULT_SOURCES[0], DEFAULT_SOURCES[1]] });
    await store.getState().init();
    store.getState().setTitles(['Product Manager']);
    void store.getState().search();
    await vi.waitFor(() => expect(store.getState().searching).toBe(true));
    store.getState().cancelSearch();
    const s = store.getState();
    expect(s.searching).toBe(false);
    expect(s.sourceStatus.alpha.state).toBe('cancelled');
    expect(s.sourceStatus.beta.state).toBe('cancelled');
  });

  it('loadMore fetches the next page for sources with hasMore and appends', async () => {
    const { store, searchCalls } = setup({
      sources: [DEFAULT_SOURCES[0]],
      search: (id, params) =>
        okResponse(id, [makeJob({ id: `${id}:${params.page}`, sourceId: id, externalId: `p${params.page}`, title: 'Product Manager', company: `Co ${params.page}` })], {
          hasMore: params.page < 2,
          nextPage: params.page < 2 ? params.page + 1 : null,
        }),
    });
    await store.getState().init();
    store.getState().setTitles(['Product Manager']);
    await store.getState().search();
    expect(store.getState().sourceStatus.alpha.hasMore).toBe(true);
    await store.getState().loadMore();
    expect(searchCalls.map((c) => c.params.page)).toEqual([1, 2]);
    expect(store.getState().jobs.map((j) => j.id).sort()).toEqual(['alpha:1', 'alpha:2']);
    expect(store.getState().sourceStatus.alpha).toMatchObject({ state: 'ok', count: 2, hasMore: false });
  });
});

describe('stale handling + automatic re-runs', () => {
  it('titles/locations/advanced title options mark stale without fetching', async () => {
    const { store, searchCalls } = setup();
    await store.getState().init();
    store.getState().setTitles(['Product Manager']);
    await store.getState().search();
    const n = searchCalls.length;
    store.getState().addTitle('Data Scientist');
    expect(store.getState().isStale).toBe(true);
    await store.getState().search();
    expect(store.getState().isStale).toBe(false);
    store.getState().setAdvanced({ relatedTitles: false });
    expect(store.getState().isStale).toBe(true);
    await store.getState().search();
    store.getState().setAdvanced({ booleanQuery: 'python' }); // client-side only
    expect(store.getState().isStale).toBe(false);
    await sleep(40);
    expect(searchCalls.length).toBe(n + 4); // 2 sources × 2 explicit searches
  });

  it('datePosted / workplace changes re-run (debounced) once a search has run; client filters do not', async () => {
    const { store, searchCalls } = setup();
    await store.getState().init();
    store.getState().setFilters({ datePosted: 1 }); // before any search: no re-run
    await sleep(40);
    expect(searchCalls).toHaveLength(0);

    store.getState().setTitles(['Product Manager']);
    await store.getState().search();
    expect(searchCalls).toHaveLength(2);

    store.getState().setFilters({ datePosted: 2 });
    store.getState().setFilters({ datePosted: 3 }); // debounced into one run
    await vi.waitFor(() => expect(searchCalls).toHaveLength(4));
    expect(searchCalls[3].params.maxAgeDays).toBe(3);

    store.getState().setFilters({ visa: ['offered'], salaryMin: 50000 }); // client-side
    store.getState().setFilters({ workplace: [] }); // unchanged fetch params
    await sleep(60);
    expect(searchCalls).toHaveLength(4);

    store.getState().setFilters({ workplace: ['remote'] });
    await vi.waitFor(() => expect(searchCalls).toHaveLength(6));
    expect(searchCalls[5].params.workplace).toEqual(['remote']);
  });

  it('source toggles re-run the search', async () => {
    const { store, searchCalls } = setup();
    await store.getState().init();
    store.getState().setTitles(['Product Manager']);
    await store.getState().search();
    store.getState().setSourceEnabled('optin', true);
    expect(store.getState().isSourceEnabled('optin')).toBe(true);
    expect(store.getState().settings.enabledSources).toEqual(['optin']);
    await vi.waitFor(() => expect(searchCalls.filter((c) => c.sourceId === 'optin')).toHaveLength(1));
    store.getState().setSourceEnabled('alpha', false);
    expect(store.getState().settings.disabledSources).toEqual(['alpha']);
    await vi.waitFor(() => expect(store.getState().sourceStatus.alpha.state).toBe('disabled'));
    expect(store.getState().jobs.some((j) => j.sourceId === 'alpha')).toBe(false);
  });
});

describe('details', () => {
  it('fetches details for truncated jobs from sources that support them and keeps identity', async () => {
    const { store, calls } = setup({
      details: (sourceId, id) => ({
        status: 200,
        body: { job: makeJob({ id: `${sourceId}:${id}`, sourceId, externalId: id, descriptionText: 'Full description with all requirements.', descriptionTruncated: false, applicationDeadline: '2027-01-15' }), error: null },
      }),
    });
    await store.getState().init();
    const listed = makeJob({ id: 'alpha:ext-1', sourceId: 'alpha', externalId: 'ext-1', descriptionText: 'Short snippet…', descriptionTruncated: true, allIds: ['alpha:ext-1', 'beta:9'] });
    await store.getState().loadDetails(listed);
    expect(calls).toContain('/api/job/alpha?id=ext-1');
    const d = store.getState().details[listed.id];
    expect(d.status).toBe('loaded');
    expect(d.job?.id).toBe('alpha:ext-1');
    expect(d.job?.allIds).toEqual(['alpha:ext-1', 'beta:9']);
    expect(d.job?.descriptionText).toBe('Full description with all requirements.');
    expect(d.job?.applicationDeadline).toBe('2027-01-15');
  });

  it('errors are reported; unsupported sources and complete descriptions are not fetched', async () => {
    const { store, calls } = setup({ details: () => ({ status: 502, body: { job: null, error: 'Upstream timeout' } }) });
    await store.getState().init();
    const truncated = makeJob({ id: 'alpha:2', sourceId: 'alpha', externalId: '2', descriptionTruncated: true, descriptionText: 'x' });
    await store.getState().loadDetails(truncated);
    expect(store.getState().details['alpha:2']).toMatchObject({ status: 'error', error: 'Upstream timeout' });
    const n = calls.length;
    await store.getState().loadDetails(makeJob({ id: 'beta:1', sourceId: 'beta', descriptionTruncated: true }));
    await store.getState().loadDetails(makeJob({ id: 'alpha:3', sourceId: 'alpha', descriptionText: 'Complete text', descriptionTruncated: false }));
    expect(calls.length).toBe(n);
  });
});

describe('tracker', () => {
  const job: Job = makeJob({ id: 'alpha:7', sourceId: 'alpha', externalId: '7', url: 'https://jobs.example.com/7?utm_source=x' });

  it('setStatus / setNotes / removeTracked persist to IndexedDB', async () => {
    const { store, db } = setup();
    await store.getState().init();
    await store.getState().setStatus(job, 'applied');
    const rec = store.getState().tracker['alpha:7'];
    expect(rec.appliedAt).toBe(NOW.toISOString());
    expect(db.tracker.get('alpha:7')?.status).toBe('applied');
    // Found again through a merged copy or the same URL.
    expect(findTrackerRecord(store.getState().tracker, makeJob({ id: 'other:1', url: 'https://jobs.example.com/7' }))?.id).toBe('alpha:7');

    await store.getState().setNotes(job, 'Follow up Friday');
    expect(store.getState().tracker['alpha:7'].notes).toBe('Follow up Friday');
    expect(store.getState().tracker['alpha:7'].status).toBe('applied');

    await store.getState().setStatus(job, null);
    expect(store.getState().tracker['alpha:7']).toBeUndefined();
    expect(db.tracker.has('alpha:7')).toBe(false);

    await store.getState().setNotes(job, 'New note');
    expect(store.getState().tracker['alpha:7'].status).toBe('saved');
  });

  it('export → clear → import round trip with counts', async () => {
    const { store, db } = setup();
    await store.getState().init();
    await store.getState().setStatus(job, 'interviewing');
    await store.getState().setStatus(makeJob({ id: 'beta:1', sourceId: 'beta', title: 'Designer' }), 'saved');
    const json = store.getState().exportTrackerJson();
    const csv = store.getState().exportAppliedCsv();
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv.split('\r\n')).toHaveLength(3); // header + 1 applied-stage row + trailing

    await store.getState().clearTracker();
    expect(store.getState().tracker).toEqual({});
    expect(db.tracker.size).toBe(0);

    const result = await store.getState().importTrackerJson(json);
    expect(result).toEqual({ added: 2, updated: 0, skipped: 0, errors: [] });
    expect(Object.keys(store.getState().tracker).sort()).toEqual(['alpha:7', 'beta:1']);
    expect(db.tracker.size).toBe(2);

    const again = await store.getState().importTrackerJson(json);
    expect(again).toEqual({ added: 0, updated: 0, skipped: 2, errors: [] });

    const bad = await store.getState().importTrackerJson('{"nope":1}');
    expect(bad.added).toBe(0);
    expect(bad.errors[0]).toMatch(/not a Global Job Search tracker export/);
  });
});

describe('settings + UI state', () => {
  it('updateSettings persists, applies appearance and syncs hideNotInterested', async () => {
    const { store, storage, applyAppearance } = setup();
    await store.getState().init();
    applyAppearance.mockClear();
    store.getState().updateSettings({ theme: 'dark', hideNotInterested: false });
    expect(JSON.parse(storage.getItem(STORAGE_KEYS.settings)!).theme).toBe('dark');
    expect(applyAppearance).toHaveBeenCalledTimes(1);
    expect(store.getState().filters.hideNotInterested).toBe(false);
    store.getState().resetSettings();
    expect(store.getState().settings).toEqual(DEFAULT_SETTINGS);
  });

  it('selection survives a re-search and view state updates', async () => {
    const { store } = setup({ sources: [DEFAULT_SOURCES[0]] });
    await store.getState().init();
    store.getState().setTitles(['Product Manager']);
    await store.getState().search();
    store.getState().selectJob('alpha:1');
    expect(store.getState().selectedJobId).toBe('alpha:1');
    await store.getState().search();
    expect(store.getState().selectedJobId).toBe('alpha:1');
    store.getState().setView('tracker');
    store.getState().setMobilePane('details');
    expect(store.getState().view).toBe('tracker');
    expect(store.getState().mobilePane).toBe('details');
  });

  it('computeResultsShared memoizes by input identity', async () => {
    const { store } = setup({ sources: [DEFAULT_SOURCES[0]] });
    await store.getState().init();
    store.getState().setTitles(['Product Manager']);
    store.getState().setFilters({ includeUnknownDates: true });
    await store.getState().search();
    const s = store.getState();
    const inputs = { jobs: s.jobs, query: s.query, filters: s.filters, sort: s.sort, tracker: s.tracker, seen: s.seen, rates: s.rates, excludedKeywords: s.settings.excludedKeywords, excludedCompanies: s.settings.excludedCompanies, currency: s.settings.defaultCurrency };
    const a = computeResultsShared(inputs);
    const b = computeResultsShared({ ...inputs });
    expect(b).toBe(a);
    expect(a.jobs).toHaveLength(1);
  });
});
