/**
 * Executes one source search on the server: config/support checks, caching,
 * time budget, normalization and server-side pre-filtering. Errors are
 * isolated per source and always returned as a structured response.
 */
import type { Job, RawJobInput, SourceSearchParams, SourceSearchResponse } from '@/lib/types';
import type { AdapterContext, SourceAdapter } from '@/lib/sources/types';
import { getAdapter, isAdapterConfigured } from '@/lib/sources/registry';
import { createLimiter, errorMessage, fetchJson, fetchText } from './http';
import { MemoryCache } from './cache';
import { normalizeJob } from '@/lib/normalize';
import { prefilterJobs } from '@/lib/search/prefilter';
import { matchLocation } from '@/lib/geo/match';

const resultCache = new MemoryCache<SourceSearchResponse>(300);

export const DEFAULT_PARAMS: SourceSearchParams = {
  titles: [],
  relatedTitles: false,
  exactTitle: false,
  keywords: [],
  locations: [],
  workplace: [],
  maxAgeDays: 7,
  page: 1,
  limit: 300,
  customBoards: [],
};

/** Parse and sanitize the `q` JSON param. */
export function parseSearchParams(q: string | null): SourceSearchParams {
  let input: Partial<SourceSearchParams> = {};
  if (q) {
    try {
      input = JSON.parse(q);
    } catch {
      input = {};
    }
  }
  const strArr = (v: unknown, max = 25) =>
    Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x: string) => x.trim().slice(0, 120)).slice(0, max) : [];
  return {
    titles: strArr(input.titles, 15),
    relatedTitles: !!input.relatedTitles,
    exactTitle: !!input.exactTitle,
    keywords: strArr(input.keywords, 15),
    locations: Array.isArray(input.locations) ? input.locations.slice(0, 30) : [],
    workplace: Array.isArray(input.workplace)
      ? input.workplace.filter((w): w is SourceSearchParams['workplace'][number] => ['remote', 'hybrid', 'onsite', 'unknown'].includes(w as string))
      : [],
    maxAgeDays:
      typeof input.maxAgeDays === 'number' && input.maxAgeDays > 0 ? Math.min(input.maxAgeDays, 3650) : null,
    minAgeDays:
      typeof input.minAgeDays === 'number' && input.minAgeDays > 0 ? Math.min(input.minAgeDays, 3650) : null,
    page: typeof input.page === 'number' && input.page >= 1 ? Math.floor(input.page) : 1,
    limit: typeof input.limit === 'number' ? Math.max(10, Math.min(1000, Math.floor(input.limit))) : 300,
    customBoards: Array.isArray(input.customBoards)
      ? input.customBoards
          .filter((b) => b && typeof b.slug === 'string' && typeof b.ats === 'string')
          .slice(0, 200)
      : [],
  };
}

function cacheKey(sourceId: string, p: SourceSearchParams): string {
  return `${sourceId}|${JSON.stringify({
    t: [...p.titles].map((s) => s.toLowerCase()).sort(),
    r: p.relatedTitles,
    e: p.exactTitle,
    k: [...p.keywords].map((s) => s.toLowerCase()).sort(),
    l: p.locations.map((l) => l.id).sort(),
    w: [...p.workplace].sort(),
    d: p.maxAgeDays,
    md: p.minAgeDays ?? null,
    pg: p.page,
    lim: p.limit,
    b: p.customBoards.map((b) => `${b.ats}:${b.slug}`).sort(),
  })}`;
}

function base(sourceId: string, start: number): Omit<SourceSearchResponse, 'status'> {
  return {
    sourceId,
    jobs: [],
    total: null,
    hasMore: false,
    nextPage: null,
    fetchedAt: new Date().toISOString(),
    cached: false,
    durationMs: Date.now() - start,
    error: null,
    warnings: [],
    requests: 0,
  };
}

export interface ClientInfo {
  ip: string | null;
  userAgent: string | null;
}

export function makeContext(
  adapter: SourceAdapter,
  signal: AbortSignal,
  warnings: string[],
  counter: { n: number },
  client: ClientInfo | null = null,
): AdapterContext {
  return {
    signal,
    fetchJson: (url, opts) => {
      counter.n++;
      return fetchJson(url, { timeoutMs: Math.min(adapter.def.timeoutMs, 20000), ...opts, signal });
    },
    fetchText: (url, opts) => {
      counter.n++;
      return fetchText(url, { timeoutMs: Math.min(adapter.def.timeoutMs, 20000), ...opts, signal });
    },
    limit: createLimiter(20),
    warn: (m) => {
      if (warnings.length < 20) warnings.push(m);
    },
    env: process.env,
    now: new Date(),
    clientIp: client?.ip ?? null,
    clientUserAgent: client?.userAgent ?? null,
  };
}

export function normalizeAll(adapter: SourceAdapter, raws: RawJobInput[], now: Date, warnings: string[]): Job[] {
  const jobs: Job[] = [];
  let failed = 0;
  const seen = new Set<string>();
  for (const raw of raws) {
    try {
      if (!raw || !raw.externalId || !raw.title || !raw.url) {
        failed++;
        continue;
      }
      const job = normalizeJob(raw, adapter.def, now);
      if (seen.has(job.id)) continue;
      seen.add(job.id);
      jobs.push(job);
    } catch {
      failed++;
    }
  }
  if (failed) warnings.push(`${failed} listing(s) skipped because they could not be normalized.`);
  return jobs;
}

/**
 * Cut an over-long result list to params.limit. Location filtering happens on the
 * client, so jobs matching the searched locations (or remote roles open to them)
 * are kept first; within each group the most recent postings win.
 */
function capJobs(jobs: Job[], params: SourceSearchParams): Job[] {
  const locs = params.locations ?? [];
  const includeRemote = !params.workplace?.length || params.workplace.includes('remote');
  const inLocation = new Map<Job, boolean>();
  if (locs.length) {
    for (const j of jobs) {
      let ok = false;
      try {
        ok = matchLocation(j, locs, [], { includeRemote }).match;
      } catch {
        ok = false;
      }
      inLocation.set(j, ok);
    }
  }
  return [...jobs]
    .sort((a, b) => {
      if (locs.length) {
        const d = Number(inLocation.get(b)) - Number(inLocation.get(a));
        if (d) return d;
      }
      return (b.postedAt ?? '').localeCompare(a.postedAt ?? '');
    })
    .slice(0, params.limit);
}

export async function runSourceSearch(
  sourceId: string,
  params: SourceSearchParams,
  clientSignal?: AbortSignal,
  client: ClientInfo | null = null,
): Promise<SourceSearchResponse> {
  const start = Date.now();
  const adapter = getAdapter(sourceId);
  if (!adapter) return { ...base(sourceId, start), status: 'error', error: `Unknown source "${sourceId}"` };

  if (!isAdapterConfigured(adapter)) {
    return {
      ...base(sourceId, start),
      status: 'unconfigured',
      error: `Requires configuration: ${adapter.def.requiresConfig?.env.join(', ')}`,
    };
  }
  const support = adapter.supports?.(params) ?? { ok: true };
  if (!support.ok) {
    return { ...base(sourceId, start), status: 'unsupported', warnings: [support.reason] };
  }

  const key = cacheKey(sourceId, params);
  const hit = resultCache.getEntry(key);
  if (hit) {
    return { ...hit.value, cached: true, durationMs: Date.now() - start };
  }

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error(`${adapter.def.name} did not respond within ${Math.round(adapter.def.timeoutMs / 1000)}s`)),
    adapter.def.timeoutMs,
  );
  const onClientAbort = () => controller.abort(new Error('Client cancelled'));
  clientSignal?.addEventListener('abort', onClientAbort);

  const warnings: string[] = [];
  const counter = { n: 0 };
  try {
    const ctx = makeContext(adapter, controller.signal, warnings, counter, client);
    const result = await adapter.search(params, ctx);
    const now = new Date();
    const normalized = normalizeAll(adapter, result.jobs ?? [], now, warnings);
    const filtered = prefilterJobs(normalized, params);
    let jobs = filtered;
    if (jobs.length > params.limit) {
      jobs = capJobs(jobs, params);
      warnings.push(
        params.locations.length
          ? `Showing ${params.limit} of ${filtered.length} matching listings from this source: jobs in your locations first, then the most recent.`
          : `Showing the ${params.limit} most recent of ${filtered.length} matching listings from this source.`,
      );
    }
    const response: SourceSearchResponse = {
      sourceId,
      status: 'ok',
      jobs,
      total: typeof result.total === 'number' ? result.total : null,
      hasMore: !!result.hasMore,
      nextPage: result.nextPage ?? null,
      fetchedAt: now.toISOString(),
      cached: false,
      durationMs: Date.now() - start,
      error: null,
      warnings,
      requests: counter.n,
    };
    resultCache.set(key, response, adapter.def.cacheTtlSeconds);
    return response;
  } catch (err) {
    return {
      ...base(sourceId, start),
      status: 'error',
      error: errorMessage(controller.signal.aborted ? (controller.signal.reason ?? err) : err),
      warnings,
      requests: counter.n,
    };
  } finally {
    clearTimeout(timer);
    clientSignal?.removeEventListener('abort', onClientAbort);
  }
}

export async function runSourceDetails(sourceId: string, externalId: string): Promise<Job | null> {
  const adapter = getAdapter(sourceId);
  if (!adapter?.details || !isAdapterConfigured(adapter)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Details timeout')), Math.min(adapter.def.timeoutMs, 20000));
  try {
    const ctx = makeContext(adapter, controller.signal, [], { n: 0 });
    const raw = await adapter.details(externalId, ctx);
    if (!raw) return null;
    return normalizeJob(raw, adapter.def, new Date());
  } finally {
    clearTimeout(timer);
  }
}
