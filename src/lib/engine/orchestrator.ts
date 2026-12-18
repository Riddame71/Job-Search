/**
 * Progressive, parallel source fetching (PRD §8.3, §14).
 * OWNER: search-engine agent (L2).  Client-side.
 *
 * - GET /api/search/:id?q=<JSON params> for each source, at most
 *   `concurrency` (default 6) in flight; results are delivered through
 *   `onResult` as soon as each source answers — never blocked on the slowest.
 * - Per-source timeout (def.timeoutMs + 5 s by default) → an 'error' response.
 * - HTTP/network/JSON failures become 'error' responses for that source only.
 * - Aborting `signal` cancels everything; cancelled sources are reported via
 *   `onCancel` (not as results) and nothing further is started.
 */
import type { Job, SourceResponseStatus, SourceSearchParams, SourceSearchResponse } from '@/lib/types';

export type FetchLike = (input: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export interface OrchestratedSource {
  id: string;
  /** The source's server budget (SourceDefinition.timeoutMs). */
  timeoutMs: number;
}

export interface RunSourcesOptions {
  sources: OrchestratedSource[];
  /** Request params per source (allows per-source pages for "load more"). */
  params: (sourceId: string) => SourceSearchParams;
  /** Max requests in flight. Default 6. */
  concurrency?: number;
  /** Added to each source's own timeout for the client-side deadline. Default 5000 ms. */
  extraTimeoutMs?: number;
  /** Cancels the whole run. */
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
  /** Prefix for API URLs (default '' = same origin). */
  baseUrl?: string;
  onStart?(sourceId: string): void;
  onResult(response: SourceSearchResponse): void;
  onCancel?(sourceId: string): void;
}

export interface RunSummary {
  completed: number;
  failed: number;
  cancelled: boolean;
}

export const CLIENT_CONCURRENCY = 6;
export const CLIENT_EXTRA_TIMEOUT_MS = 5000;

const STATUSES: SourceResponseStatus[] = ['ok', 'error', 'unsupported', 'unconfigured', 'disabled'];

/** URL of one source search. */
export function searchUrl(sourceId: string, params: SourceSearchParams, baseUrl = ''): string {
  return `${baseUrl}/api/search/${encodeURIComponent(sourceId)}?q=${encodeURIComponent(JSON.stringify(params))}`;
}

function errorResponse(sourceId: string, error: string, durationMs: number): SourceSearchResponse {
  return {
    sourceId,
    status: 'error',
    jobs: [],
    total: null,
    hasMore: false,
    nextPage: null,
    fetchedAt: new Date().toISOString(),
    cached: false,
    durationMs,
    error,
    warnings: [],
    requests: 0,
  };
}

function isJobLike(j: unknown): j is Job {
  if (!j || typeof j !== 'object') return false;
  const o = j as Record<string, unknown>;
  return typeof o.id === 'string' && typeof o.title === 'string' && typeof o.sourceId === 'string';
}

/** Defensive normalization of a server payload (never trust shapes across the wire). */
export function coerceResponse(sourceId: string, raw: unknown, durationMs: number): SourceSearchResponse {
  if (!raw || typeof raw !== 'object') return errorResponse(sourceId, 'Invalid response from server', durationMs);
  const o = raw as Record<string, unknown>;
  const status = STATUSES.includes(o.status as SourceResponseStatus) ? (o.status as SourceResponseStatus) : 'error';
  const jobs = Array.isArray(o.jobs) ? o.jobs.filter(isJobLike) : [];
  // Fill array/object fields older servers might omit, so the client never crashes on them.
  for (const j of jobs) {
    if (!Array.isArray(j.allIds) || !j.allIds.length) j.allIds = [j.id];
    if (!Array.isArray(j.sources)) j.sources = [];
    if (!Array.isArray(j.locations)) j.locations = [];
  }
  const warnings = Array.isArray(o.warnings) ? o.warnings.filter((w): w is string => typeof w === 'string') : [];
  return {
    sourceId,
    status,
    jobs: status === 'ok' ? jobs : [],
    total: typeof o.total === 'number' && Number.isFinite(o.total) ? o.total : null,
    hasMore: o.hasMore === true,
    nextPage: typeof o.nextPage === 'number' && Number.isFinite(o.nextPage) ? o.nextPage : null,
    fetchedAt: typeof o.fetchedAt === 'string' ? o.fetchedAt : new Date().toISOString(),
    cached: o.cached === true,
    durationMs: typeof o.durationMs === 'number' ? o.durationMs : durationMs,
    error: typeof o.error === 'string' ? o.error : status === 'error' ? 'Unknown error' : null,
    warnings,
    requests: typeof o.requests === 'number' ? o.requests : 0,
  };
}

class CancelledError extends Error {}

export interface FetchSourceOptions {
  timeoutMs: number;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
  baseUrl?: string;
}

/**
 * Fetch one source. Resolves with a response (errors included); rejects only
 * with a CancelledError when `signal` aborts.
 */
export async function fetchSourceSearch(sourceId: string, params: SourceSearchParams, opts: FetchSourceOptions): Promise<SourceSearchResponse> {
  const started = Date.now();
  const doFetch: FetchLike = opts.fetchImpl ?? ((input, init) => fetch(input, init));
  if (opts.signal?.aborted) throw new CancelledError();
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.max(1000, opts.timeoutMs));
  try {
    const res = await doFetch(searchUrl(sourceId, params, opts.baseUrl), { signal: controller.signal, headers: { accept: 'application/json' } });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (opts.signal?.aborted) throw new CancelledError();
    if (!res.ok && !(body && typeof body === 'object' && 'status' in (body as object))) {
      return errorResponse(sourceId, `Server error (HTTP ${res.status})`, Date.now() - started);
    }
    return coerceResponse(sourceId, body, Date.now() - started);
  } catch (err) {
    if (err instanceof CancelledError || (opts.signal?.aborted && !timedOut)) throw new CancelledError();
    if (timedOut) {
      return errorResponse(sourceId, `No response within ${Math.round(opts.timeoutMs / 1000)}s`, Date.now() - started);
    }
    const msg = err instanceof Error && err.message ? err.message : 'Network error';
    return errorResponse(sourceId, `Request failed: ${msg}`, Date.now() - started);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

/** Run many sources with bounded concurrency; results stream through callbacks. */
export async function runSources(opts: RunSourcesOptions): Promise<RunSummary> {
  const queue = [...opts.sources];
  const concurrency = Math.max(1, Math.min(opts.concurrency ?? CLIENT_CONCURRENCY, queue.length || 1));
  const extra = opts.extraTimeoutMs ?? CLIENT_EXTRA_TIMEOUT_MS;
  const summary: RunSummary = { completed: 0, failed: 0, cancelled: false };

  const worker = async () => {
    for (;;) {
      if (opts.signal?.aborted) break;
      const source = queue.shift();
      if (!source) break;
      opts.onStart?.(source.id);
      try {
        const res = await fetchSourceSearch(source.id, opts.params(source.id), {
          timeoutMs: source.timeoutMs + extra,
          signal: opts.signal,
          fetchImpl: opts.fetchImpl,
          baseUrl: opts.baseUrl,
        });
        if (opts.signal?.aborted) {
          opts.onCancel?.(source.id);
          break;
        }
        summary.completed++;
        if (res.status === 'error') summary.failed++;
        try {
          opts.onResult(res);
        } catch (err) {
          // A consumer bug must not stop the other sources.
          console.error('[orchestrator] onResult failed for', source.id, err);
        }
      } catch {
        opts.onCancel?.(source.id);
        break;
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, worker));
  if (opts.signal?.aborted) {
    summary.cancelled = true;
    for (const s of queue) opts.onCancel?.(s.id);
  }
  return summary;
}
