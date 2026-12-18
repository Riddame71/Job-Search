import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SourceSearchParams, SourceSearchResponse } from '@/lib/types';
import { coerceResponse, fetchSourceSearch, runSources, searchUrl, type FetchLike } from './orchestrator';
import { makeJob, okResponse } from './test-fixtures';

const PARAMS: SourceSearchParams = {
  titles: ['Product Manager'],
  relatedTitles: true,
  exactTitle: false,
  keywords: [],
  locations: [],
  workplace: [],
  maxAgeDays: 7,
  page: 1,
  limit: 300,
  customBoards: [],
};

type Handler = (url: string, signal?: AbortSignal) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

/** A fetch whose handler can wait on the abort signal like the real fetch. */
function mockFetch(handler: Handler): FetchLike & { calls: string[] } {
  const calls: string[] = [];
  const fn = (async (input: string, init?: { signal?: AbortSignal }) => {
    calls.push(input);
    return handler(input, init?.signal);
  }) as FetchLike & { calls: string[] };
  fn.calls = calls;
  return fn;
}

function hang(signal?: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
  });
}

const sourceOf = (url: string) => decodeURIComponent(url.split('/api/search/')[1].split('?')[0]);

afterEach(() => {
  vi.useRealTimers();
});

describe('searchUrl / coerceResponse', () => {
  it('encodes the params as JSON in q', () => {
    const url = searchUrl('remote ok', PARAMS);
    expect(url.startsWith('/api/search/remote%20ok?q=')).toBe(true);
    expect(JSON.parse(decodeURIComponent(url.split('?q=')[1]))).toEqual(PARAMS);
  });

  it('validates payloads and fills missing arrays', () => {
    const job = makeJob({ id: 's:1' }) as unknown as Record<string, unknown>;
    delete job.allIds;
    const res = coerceResponse('s', { status: 'ok', jobs: [job, { nope: true }], total: 'x', hasMore: true, nextPage: 2 }, 12);
    expect(res.status).toBe('ok');
    expect(res.jobs).toHaveLength(1);
    expect(res.jobs[0].allIds).toEqual(['s:1']);
    expect(res.total).toBeNull();
    expect(res.hasMore).toBe(true);
    expect(res.nextPage).toBe(2);
    expect(coerceResponse('s', 'garbage', 1).status).toBe('error');
    expect(coerceResponse('s', { status: 'weird' }, 1).status).toBe('error');
  });
});

describe('fetchSourceSearch', () => {
  it('maps HTTP errors without a body and network failures to error responses', async () => {
    const http = await fetchSourceSearch('s', PARAMS, { timeoutMs: 5000, fetchImpl: mockFetch(async () => ({ ok: false, status: 502, json: async () => { throw new Error('no json'); } })) });
    expect(http.status).toBe('error');
    expect(http.error).toBe('Server error (HTTP 502)');
    const net = await fetchSourceSearch('s', PARAMS, { timeoutMs: 5000, fetchImpl: mockFetch(async () => { throw new TypeError('Failed to fetch'); }) });
    expect(net.status).toBe('error');
    expect(net.error).toBe('Request failed: Failed to fetch');
  });

  it('keeps structured error bodies from the server (HTTP 500 with a SourceSearchResponse)', async () => {
    const body: SourceSearchResponse = { ...okResponse('s', []), status: 'error', error: 'Upstream 429' };
    const res = await fetchSourceSearch('s', PARAMS, { timeoutMs: 5000, fetchImpl: mockFetch(async () => jsonResponse(body, 500)) });
    expect(res.error).toBe('Upstream 429');
  });

  it('times out with a clear message', async () => {
    vi.useFakeTimers();
    const p = fetchSourceSearch('slow', PARAMS, { timeoutMs: 3000, fetchImpl: mockFetch((_u, signal) => hang(signal)) });
    await vi.advanceTimersByTimeAsync(3100);
    const res = await p;
    expect(res.status).toBe('error');
    expect(res.error).toBe('No response within 3s');
  });
});

describe('runSources', () => {
  it('streams results as each source answers (never blocked on the slowest)', async () => {
    vi.useFakeTimers();
    const delays: Record<string, number> = { a: 300, b: 50, c: 150 };
    const fetchImpl = mockFetch(async (url) => {
      const id = sourceOf(url);
      await new Promise((r) => setTimeout(r, delays[id]));
      return jsonResponse(okResponse(id, [makeJob({ id: `${id}:1`, sourceId: id })]));
    });
    const order: string[] = [];
    const started: string[] = [];
    const run = runSources({
      sources: ['a', 'b', 'c'].map((id) => ({ id, timeoutMs: 10_000 })),
      params: () => PARAMS,
      fetchImpl,
      onStart: (id) => started.push(id),
      onResult: (r) => order.push(r.sourceId),
    });
    await vi.advanceTimersByTimeAsync(400);
    const summary = await run;
    expect(order).toEqual(['b', 'c', 'a']);
    expect(started).toEqual(['a', 'b', 'c']);
    expect(summary).toEqual({ completed: 3, failed: 0, cancelled: false });
  });

  it('respects the concurrency limit', async () => {
    vi.useFakeTimers();
    let inFlight = 0;
    let peak = 0;
    const fetchImpl = mockFetch(async (url) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 20));
      inFlight--;
      return jsonResponse(okResponse(sourceOf(url), []));
    });
    const results: string[] = [];
    const run = runSources({
      sources: Array.from({ length: 14 }, (_, i) => ({ id: `s${i}`, timeoutMs: 10_000 })),
      params: () => PARAMS,
      concurrency: 6,
      fetchImpl,
      onResult: (r) => results.push(r.sourceId),
    });
    await vi.advanceTimersByTimeAsync(200);
    await run;
    expect(peak).toBe(6);
    expect(results).toHaveLength(14);
  });

  it('one failing source does not affect the others; per-source params are used', async () => {
    const fetchImpl = mockFetch(async (url) => {
      const id = sourceOf(url);
      if (id === 'bad') throw new TypeError('boom');
      const params = JSON.parse(decodeURIComponent(url.split('?q=')[1])) as SourceSearchParams;
      return jsonResponse(okResponse(id, [], { nextPage: params.page + 1 }));
    });
    const results: SourceSearchResponse[] = [];
    const summary = await runSources({
      sources: [{ id: 'good', timeoutMs: 1000 }, { id: 'bad', timeoutMs: 1000 }],
      params: (id) => ({ ...PARAMS, page: id === 'good' ? 4 : 1 }),
      fetchImpl,
      onResult: (r) => results.push(r),
    });
    expect(results.find((r) => r.sourceId === 'good')?.nextPage).toBe(5);
    expect(results.find((r) => r.sourceId === 'bad')?.status).toBe('error');
    expect(summary.failed).toBe(1);
  });

  it('abort cancels in-flight and queued sources (reported via onCancel, not as results)', async () => {
    const ctrl = new AbortController();
    const fetchImpl = mockFetch((_u, signal) => hang(signal));
    const results: string[] = [];
    const cancelled: string[] = [];
    const run = runSources({
      sources: ['a', 'b', 'c'].map((id) => ({ id, timeoutMs: 10_000 })),
      params: () => PARAMS,
      concurrency: 2,
      signal: ctrl.signal,
      fetchImpl,
      onResult: (r) => results.push(r.sourceId),
      onCancel: (id) => cancelled.push(id),
    });
    await Promise.resolve();
    ctrl.abort();
    const summary = await run;
    expect(results).toEqual([]);
    expect(cancelled.sort()).toEqual(['a', 'b', 'c']);
    expect(summary.cancelled).toBe(true);
    expect(fetchImpl.calls).toHaveLength(2);
  });
});
