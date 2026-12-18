/**
 * Server-side HTTP helpers: timeouts, retries, per-host concurrency,
 * in-flight de-duplication and in-memory TTL caching.
 */
import { MemoryCache } from './cache';

export const USER_AGENT =
  'Mozilla/5.0 (compatible; GlobalJobSearch/1.0; personal job aggregator)';

export interface FetchOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  /** Request body (string). For JSON use `json` instead. */
  body?: string;
  /** JSON body; sets content-type automatically. */
  json?: unknown;
  /** Per-request timeout. Default 15000ms. */
  timeoutMs?: number;
  /** Cache successful responses in memory for this many seconds (0 = off). */
  ttlSeconds?: number;
  /** Retries on network error / 429 / 5xx. Default 1. */
  retries?: number;
  signal?: AbortSignal;
}

export class HttpError extends Error {
  constructor(
    message: string,
    public status: number,
    public url: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

const responseCache = new MemoryCache<string>(400);
const inflight = new Map<string, Promise<string>>();

/* ---------------- per-host concurrency ---------------- */

/** Max parallel requests per upstream host (ATS APIs serve many company boards from one host). */
const HOST_CONCURRENCY = 20;
const hostActive = new Map<string, number>();
const hostQueue = new Map<string, (() => void)[]>();

async function acquireHost(host: string): Promise<() => void> {
  const active = hostActive.get(host) ?? 0;
  if (active >= HOST_CONCURRENCY) {
    await new Promise<void>((resolve) => {
      const q = hostQueue.get(host) ?? [];
      q.push(resolve);
      hostQueue.set(host, q);
    });
  }
  hostActive.set(host, (hostActive.get(host) ?? 0) + 1);
  return () => {
    hostActive.set(host, Math.max(0, (hostActive.get(host) ?? 1) - 1));
    const q = hostQueue.get(host);
    const next = q?.shift();
    if (next) next();
  };
}

/* ---------------- core ---------------- */

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(signal.reason ?? new Error('aborted'));
    });
  });
}

async function doFetch(url: string, opts: FetchOptions): Promise<string> {
  const host = (() => {
    try {
      return new URL(url).host;
    } catch {
      return 'invalid';
    }
  })();
  const retries = opts.retries ?? 1;
  const timeoutMs = opts.timeoutMs ?? 15000;
  let lastErr: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (opts.signal?.aborted) throw opts.signal.reason ?? new Error('aborted');
    const release = await acquireHost(host);
    const controller = new AbortController();
    const onAbort = () => controller.abort(opts.signal?.reason);
    opts.signal?.addEventListener('abort', onAbort);
    const timer = setTimeout(() => controller.abort(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs);
    try {
      const headers: Record<string, string> = {
        'user-agent': USER_AGENT,
        accept: 'application/json, application/xml, text/xml, text/html;q=0.9, */*;q=0.8',
        ...(opts.headers ?? {}),
      };
      let body = opts.body;
      if (opts.json !== undefined) {
        body = JSON.stringify(opts.json);
        headers['content-type'] = headers['content-type'] ?? 'application/json';
      }
      const res = await fetch(url, {
        method: opts.method ?? (body ? 'POST' : 'GET'),
        headers,
        body,
        signal: controller.signal,
        cache: 'no-store',
        redirect: 'follow',
      });
      if (!res.ok) {
        const retryable = res.status === 429 || res.status >= 500;
        const err = new HttpError(`HTTP ${res.status} ${res.statusText || ''}`.trim(), res.status, url);
        if (retryable && attempt < retries) {
          lastErr = err;
          await sleep(400 * (attempt + 1), opts.signal);
          continue;
        }
        throw err;
      }
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (err instanceof HttpError) throw err;
      if (opts.signal?.aborted) throw err;
      if (attempt < retries) {
        await sleep(300 * (attempt + 1), opts.signal).catch(() => {});
        continue;
      }
      throw err instanceof Error ? err : new Error(String(err));
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      release();
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Request failed');
}

/** Fetch text with caching + in-flight de-duplication (GET only is cached). */
export async function fetchText(url: string, opts: FetchOptions = {}): Promise<string> {
  const method = opts.method ?? (opts.body || opts.json !== undefined ? 'POST' : 'GET');
  const ttl = opts.ttlSeconds ?? 0;
  const key = `${method} ${url} ${opts.json !== undefined ? JSON.stringify(opts.json) : (opts.body ?? '')}`;
  if (ttl > 0) {
    const hit = responseCache.get(key);
    if (hit !== undefined) return hit;
    const pending = inflight.get(key);
    if (pending) return pending;
  }
  const p = doFetch(url, opts).then((text) => {
    if (ttl > 0) responseCache.set(key, text, ttl);
    return text;
  });
  if (ttl > 0) {
    inflight.set(key, p);
    p.finally(() => inflight.delete(key)).catch(() => {});
  }
  return p;
}

export async function fetchJson<T = unknown>(url: string, opts: FetchOptions = {}): Promise<T> {
  const text = await fetchText(url, {
    ...opts,
    headers: { accept: 'application/json', ...(opts.headers ?? {}) },
  });
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Invalid JSON from ${new URL(url).host}`);
  }
}

/** Simple concurrency limiter. */
export function createLimiter(concurrency: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  const next = () => {
    active--;
    queue.shift()?.();
  };
  return async function limit<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= concurrency) await new Promise<void>((r) => queue.push(r));
    active++;
    try {
      return await fn();
    } finally {
      next();
    }
  };
}

export function errorMessage(err: unknown): string {
  if (err instanceof HttpError) return `${err.message} (${new URL(err.url).host})`;
  if (err instanceof Error) {
    if (err.name === 'AbortError') return 'Request aborted (timeout)';
    return err.message;
  }
  return String(err);
}
