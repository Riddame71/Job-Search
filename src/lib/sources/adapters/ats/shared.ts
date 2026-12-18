/**
 * Shared machinery for ATS (applicant tracking system) job-board adapters.
 *
 * Every ATS adapter searches many company boards per query. This module owns:
 *  - board resolution (built-in company list + the user's custom boards, with
 *    URL → slug parsing and validation),
 *  - the query plan (title / keyword / "newest" pre-filtering and the
 *    `maxAgeDays` cut-off),
 *  - one generic fan-out (`fanOut`) with polite concurrency (`ctx.limit`), a
 *    total time budget, per-board error isolation and aggregated warnings,
 *  - a compact, gzip-compressed board cache (30 min) shared by all searches so
 *    different queries reuse the same upstream payloads without keeping
 *    hundreds of megabytes of raw JSON in memory.
 *
 * Adapters only describe how to load one board and how to map one job.
 * Server-only (uses node:zlib).
 */
import { gunzipSync, gzipSync } from 'node:zlib';
import { decode as decodeHtml } from 'he';
import type { AtsKind, CustomBoard, EmploymentType, RawJobInput, RemoteType, SalaryPeriod, SourceSearchParams } from '@/lib/types';
import type { AdapterContext, AdapterSearchResult, SourceDefinition } from '@/lib/sources/types';
import { MemoryCache } from '@/lib/server/cache';
import { createLimiter, errorMessage, HttpError } from '@/lib/server/http';
import { titleMatchScore } from '@/lib/search/title-match';
import { expandTitles } from '@/lib/search/titles';

/* ------------------------------------------------------------------ */
/* Boards                                                              */
/* ------------------------------------------------------------------ */

/** One entry of `src/data/ats/<ats>.json` (written by scripts/verify-ats.ts). */
export interface CompanyEntry {
  /** Board token / company slug (workday: "tenant|wdN|site"). */
  slug: string;
  name: string;
  /** Headquarters country, ISO 3166-1 alpha-2 (informational). */
  hq?: string;
  /** Date (YYYY-MM-DD) the board was last verified live (HTTP 200 + >= 1 job). */
  verifiedAt: string;
  /** Lever only: 'eu' when the board lives on the EU instance (api.eu.lever.co). */
  region?: string;
  /**
   * Very large board (> 1000 open jobs, tens of MB with descriptions): fetched as a light
   * listing; descriptions load on demand via details().
   */
  large?: boolean;
  /**
   * The board belongs to a staffing / recruitment agency that posts vacancies for
   * its clients (by its own description) — jobs are marked postedBy 'agency'.
   */
  agency?: boolean;
}

export interface AtsBoard {
  slug: string;
  /** Display name; for custom boards without a name, null until the ATS reports one. */
  name: string | null;
  hq: string | null;
  custom: boolean;
  region?: string;
  large?: boolean;
  agency?: boolean;
}

/** Who posted the board's jobs: the employer itself, or a known recruitment agency. */
export function postedByFor(board: AtsBoard): 'employer' | 'agency' {
  return board.agency ? 'agency' : 'employer';
}

/** Characters allowed in a board slug (prevents URL/path injection). */
const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const WORKDAY_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}\|wd\d{1,3}\|[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;

/**
 * Turn user input (a slug or a pasted careers URL) into the canonical board slug
 * for that ATS, or null when it cannot be understood. Exported for the Settings UI.
 *
 * Examples: "https://boards.greenhouse.io/airbnb" → "airbnb",
 * "https://jobs.lever.co/palantir" → "palantir",
 * "https://workday.wd5.myworkdayjobs.com/en-US/Workday" → "workday|wd5|Workday".
 */
export function parseBoardInput(ats: AtsKind, input: string): string | null {
  const raw = (input ?? '').trim();
  if (!raw) return null;
  if (ats === 'workday') {
    if (WORKDAY_SLUG_RE.test(raw)) return raw;
    const url = toUrl(raw);
    if (!url) return null;
    const m = url.hostname.match(/^([a-z0-9_-]+)\.(wd\d{1,3})\.myworkdayjobs\.com$/i);
    if (!m) return null;
    // Path: /[locale/]<site>[/job/...]; the CXS form is /wday/cxs/<tenant>/<site>/...
    const parts = url.pathname.split('/').filter(Boolean);
    let site: string | undefined;
    if (parts[0] === 'wday' && parts[1] === 'cxs') site = parts[3];
    else site = /^[a-z]{2}-[A-Z]{2}$/.test(parts[0] ?? '') ? parts[1] : parts[0];
    const slug = site ? `${m[1]}|${m[2].toLowerCase()}|${site}` : null;
    return slug && WORKDAY_SLUG_RE.test(slug) ? slug : null;
  }
  // A bare slug (a few contain dots, e.g. Ashby "kraken.com") unless it is a
  // hostname of this ATS such as "bunq.recruitee.com".
  if (SLUG_RE.test(raw) && !ATS_HOSTS[ats]?.test(raw.toLowerCase())) return raw;
  const url = toUrl(raw);
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  // Only URLs on the ATS's own domain are understood.
  if (!ATS_HOSTS[ats]?.test(host)) return null;
  const path = url.pathname.split('/').filter(Boolean);
  const sub = host.split('.')[0];
  let slug: string | null | undefined = null;
  switch (ats) {
    case 'greenhouse':
      slug = url.searchParams.get('for') ?? (path[0] === 'v1' && path[1] === 'boards' ? path[2] : path[0]);
      break;
    case 'lever':
      slug = path[0] === 'v0' && path[1] === 'postings' ? path[2] : path[0];
      break;
    case 'ashby':
      slug = path[0] === 'posting-api' ? path[2] : path[0];
      break;
    case 'workable':
      slug = host === 'apply.workable.com' ? (path[0] === 'api' ? path[4] : path[0]) : host.endsWith('.workable.com') ? sub : null;
      break;
    case 'smartrecruiters':
      slug = path[0] === 'v1' && path[1] === 'companies' ? path[2] : path[0];
      break;
    case 'recruitee':
    case 'personio':
    case 'breezy':
    case 'teamtailor':
      slug = sub;
      break;
  }
  return slug && SLUG_RE.test(slug) ? slug : null;
}

/** Hosts on which each ATS serves its boards (for parsing pasted URLs). */
const ATS_HOSTS: Partial<Record<AtsKind, RegExp>> = {
  greenhouse: /(^|\.)greenhouse\.io$/,
  lever: /(^|\.)lever\.co$/,
  ashby: /(^|\.)ashbyhq\.com$/,
  workable: /(^|\.)workable\.com$/,
  smartrecruiters: /(^|\.)smartrecruiters\.com$/,
  recruitee: /\.recruitee\.com$/,
  personio: /\.jobs\.personio\.(de|com)$/,
  breezy: /\.breezy\.hr$/,
  teamtailor: /\.teamtailor\.com$/,
};

function toUrl(raw: string): URL | null {
  try {
    return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
}

/**
 * Default boards for this ATS plus the user's custom boards (deduplicated by
 * slug, case-insensitive). Invalid custom slugs are reported via `invalid`.
 */
export function resolveBoards(
  ats: AtsKind,
  defaults: CompanyEntry[],
  custom: CustomBoard[],
): { boards: AtsBoard[]; invalid: string[] } {
  const boards: AtsBoard[] = [];
  const seen = new Set<string>();
  const invalid: string[] = [];
  for (const c of custom) {
    if (c.ats !== ats) continue;
    const slug = parseBoardInput(ats, c.slug);
    if (!slug) {
      invalid.push(c.slug);
      continue;
    }
    const key = slug.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const known = defaults.find((d) => d.slug.toLowerCase() === key);
    boards.push({
      slug,
      name: c.name?.trim() || known?.name || null,
      hq: known?.hq ?? null,
      custom: true,
      region: known?.region,
      large: known?.large,
      agency: known?.agency,
    });
  }
  for (const d of defaults) {
    const key = d.slug.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    boards.push({ slug: d.slug, name: d.name, hq: d.hq ?? null, custom: false, region: d.region, large: d.large, agency: d.agency });
  }
  return { boards, invalid };
}

/** Readable fallback name from a slug ("acme-corp" → "Acme Corp"). Only used when the ATS reports no name. */
export function nameFromSlug(slug: string): string {
  const base = slug.split('|')[0];
  return base
    .replace(/[-_.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function boardName(board: AtsBoard, reported?: string | null): string {
  return board.name || reported?.trim() || nameFromSlug(board.slug);
}

/** Look up a board by slug for details() calls (custom boards fall back to a bare board). */
export function findBoard(defaults: CompanyEntry[], slug: string): AtsBoard {
  const d = defaults.find((x) => x.slug.toLowerCase() === slug.toLowerCase());
  return d
    ? { slug: d.slug, name: d.name, hq: d.hq ?? null, custom: false, region: d.region, large: d.large, agency: d.agency }
    : { slug, name: null, hq: null, custom: true };
}

/** externalId = `${slug}:${id}` (slugs never contain ':'). */
export function makeExternalId(slug: string, id: string | number): string {
  return `${slug}:${id}`;
}

export function splitExternalId(externalId: string): { slug: string; id: string } | null {
  const i = externalId.indexOf(':');
  if (i <= 0 || i === externalId.length - 1) return null;
  return { slug: externalId.slice(0, i), id: externalId.slice(i + 1) };
}

/* ------------------------------------------------------------------ */
/* Query plan                                                          */
/* ------------------------------------------------------------------ */

export interface QueryPlan {
  /** 'titles' = titleMatchScore; 'keywords' = include keywords vs title; 'newest' = no query. */
  mode: 'titles' | 'keywords' | 'newest';
  /** Upstream search terms (expanded titles or keywords), deduplicated, original order. */
  terms: string[];
  /** Whether a job title passes the pre-filter. */
  matches(title: string): boolean;
  /** Earliest acceptable publication time (epoch ms), from maxAgeDays; null = any date. */
  cutoffMs: number | null;
  maxAgeDays: number | null;
}

const DAY_MS = 86_400_000;

function normalizeForMatch(s: string): string {
  return ` ${s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9+#]+/g, ' ')
    .trim()} `;
}

/** Whole-word/phrase containment, case- and accent-insensitive. */
export function containsPhrase(text: string, phrase: string): boolean {
  const p = normalizeForMatch(phrase);
  if (p.trim() === '') return false;
  return normalizeForMatch(text).includes(p);
}

export function buildQueryPlan(params: SourceSearchParams, now: Date): QueryPlan {
  const maxAgeDays = params.maxAgeDays && params.maxAgeDays > 0 ? params.maxAgeDays : null;
  const cutoffMs = maxAgeDays ? now.getTime() - maxAgeDays * DAY_MS : null;
  const uniq = (arr: string[]) => {
    const seen = new Set<string>();
    return arr.filter((t) => {
      const k = t.trim().toLowerCase();
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };
  if (params.titles.length) {
    const titles = uniq(expandTitles(params.titles, params.relatedTitles));
    const opts = { related: params.relatedTitles, exact: params.exactTitle };
    return {
      mode: 'titles',
      terms: titles,
      matches: (title) => titleMatchScore(title, titles, opts) > 0,
      cutoffMs,
      maxAgeDays,
    };
  }
  const keywords = uniq(params.keywords);
  if (keywords.length) {
    return { mode: 'keywords', terms: keywords, matches: (title) => keywords.some((k) => containsPhrase(title, k)), cutoffMs, maxAgeDays };
  }
  return { mode: 'newest', terms: [], matches: () => true, cutoffMs, maxAgeDays };
}

/* ------------------------------------------------------------------ */
/* Compact compressed board cache                                      */
/* ------------------------------------------------------------------ */

/** What an adapter's loader returns for one unit (a board, or a board × search term). */
export interface BoardPayload<J> {
  jobs: J[];
  /** Company display name reported by the ATS. */
  companyName?: string | null;
  /** Company logo URL provided by the ATS (never guessed). */
  companyLogo?: string | null;
  /** Company description provided by the ATS (plain text). */
  companyDescription?: string | null;
  /** Upstream total for term searches (number of matches reported). */
  total?: number | null;
  /** More upstream results existed than were fetched (page cap). */
  truncated?: boolean;
}

interface CachedUnit {
  fetchedAtMs: number;
  titles: string[];
  published: (number | null)[];
  minAge: (number | null)[];
  meta: Omit<BoardPayload<unknown>, 'jobs'>;
  packed: Buffer;
}

/** Loaded unit: index + lazily decompressed jobs. */
interface LoadedUnit<J> {
  fetchedAtMs: number;
  titles: string[];
  published: (number | null)[];
  minAge: (number | null)[];
  meta: Omit<BoardPayload<J>, 'jobs'>;
  jobs(): J[];
  fromCache: boolean;
}

/** Cache key of a whole-board unit (shared by search fan-out and details()). */
export function boardUnitKey(ats: AtsKind, slug: string): string {
  return `${ats}|${slug.toLowerCase()}`;
}

/** Board payload cache TTL (seconds). Different searches reuse boards for 30 minutes. */
export const BOARD_TTL_SECONDS = 1800;
const unitCache = new MemoryCache<CachedUnit>(4000);
const inflight = new Map<string, { promise: Promise<LoadedUnit<unknown>>; signal: AbortSignal }>();

export interface UnitIndexer<J> {
  title(job: J): string;
  /** Publication time (epoch ms) when the source states it, else null. */
  publishedAtMs(job: J, fetchedAtMs: number): number | null;
  /** Known minimum age in days when the exact date is unknown (e.g. Workday "30+ Days Ago"). */
  minAgeDays?(job: J): number | null;
}

function buildUnit<J>(payload: BoardPayload<J>, idx: UnitIndexer<J>, fetchedAtMs: number): { cached: CachedUnit; loaded: LoadedUnit<J> } {
  const { jobs, ...meta } = payload;
  const titles = jobs.map((j) => idx.title(j) ?? '');
  const published = jobs.map((j) => idx.publishedAtMs(j, fetchedAtMs));
  const minAge = jobs.map((j) => idx.minAgeDays?.(j) ?? null);
  const packed = gzipSync(JSON.stringify(jobs), { level: 1 });
  return {
    cached: { fetchedAtMs, titles, published, minAge, meta, packed },
    loaded: { fetchedAtMs, titles, published, minAge, meta, jobs: () => jobs, fromCache: false },
  };
}

function fromCached<J>(c: CachedUnit): LoadedUnit<J> {
  let jobs: J[] | null = null;
  return {
    fetchedAtMs: c.fetchedAtMs,
    titles: c.titles,
    published: c.published,
    minAge: c.minAge,
    meta: c.meta as Omit<BoardPayload<J>, 'jobs'>,
    jobs: () => (jobs ??= JSON.parse(gunzipSync(c.packed).toString('utf8')) as J[]),
    fromCache: true,
  };
}

/**
 * Load one unit through the compressed cache with in-flight de-duplication.
 * If another search's in-flight load is aborted (client cancelled), retry with our own context.
 */
export async function loadUnit<J>(
  key: string,
  ctx: AdapterContext,
  idx: UnitIndexer<J>,
  loader: () => Promise<BoardPayload<J>>,
  ttlSeconds = BOARD_TTL_SECONDS,
): Promise<LoadedUnit<J>> {
  const hit = unitCache.get(key);
  if (hit) return fromCached<J>(hit);
  const pending = inflight.get(key);
  if (pending && pending.signal !== ctx.signal) {
    try {
      return (await pending.promise) as LoadedUnit<J>;
    } catch (err) {
      if (!(pending.signal.aborted && !ctx.signal.aborted)) throw err;
      // The other search was cancelled: fall through and load with our own signal.
    }
  }
  const promise = (async () => {
    const payload = await loader();
    const { cached, loaded } = buildUnit(payload, idx, Date.now());
    unitCache.set(key, cached, ttlSeconds);
    return loaded as LoadedUnit<unknown>;
  })();
  inflight.set(key, { promise, signal: ctx.signal });
  promise.then(
    () => inflight.get(key)?.promise === promise && inflight.delete(key),
    () => inflight.get(key)?.promise === promise && inflight.delete(key),
  );
  return (await promise) as LoadedUnit<J>;
}

/* ------------------------------------------------------------------ */
/* Fan-out                                                             */
/* ------------------------------------------------------------------ */

export interface FanOutSpec<J> extends UnitIndexer<J> {
  ats: AtsKind;
  /** Human label used in warnings, e.g. 'Greenhouse'. */
  label: string;
  /**
   * 'board': one request per board, filtered locally.
   * 'term': one upstream keyword search per board × term (SmartRecruiters, Workday).
   */
  queryMode: 'board' | 'term';
  /** Term mode: max upstream terms per search (rest is reported in a warning). */
  maxTerms?: number;
  /** Load one board (term = null in board mode; '' in term mode when there is no query). */
  load(board: AtsBoard, term: string | null, ctx: AdapterContext, plan: QueryPlan): Promise<BoardPayload<J>>;
  /** Term mode: cache key part depending on the plan beyond the term (e.g. maxAgeDays). */
  termCacheKey?(plan: QueryPlan): string;
  /** Stable key of a job inside a board (dedupes the same job found by several terms). */
  jobKey(job: J): string;
  map(job: J, board: AtsBoard, meta: Omit<BoardPayload<J>, 'jobs'>, fetchedAtMs: number): RawJobInput | null;
  /** Total time budget for the whole fan-out (ms). Keep below def.timeoutMs. */
  budgetMs: number;
  /** Newest jobs kept per board when there is no title/keyword query. Default 20. */
  newestPerBoard?: number;
  /**
   * Max parallel upstream requests for this ATS, shared by all concurrent searches
   * (on top of ctx.limit). For hosts that rate-limit bursts (e.g. Workable).
   */
  concurrency?: number;
  /** Board cache lifetime (seconds). Default BOARD_TTL_SECONDS (30 min). */
  ttlSeconds?: number;
}

/** Per-ATS limiters (module-level so concurrent searches share them). */
const atsLimiters = new Map<AtsKind, ReturnType<typeof createLimiter>>();
function atsLimiter(ats: AtsKind, concurrency: number | undefined): <T>(fn: () => Promise<T>) => Promise<T> {
  if (!concurrency) return (fn) => fn();
  let l = atsLimiters.get(ats);
  if (!l) {
    l = createLimiter(concurrency);
    atsLimiters.set(ats, l);
  }
  return l;
}

export interface FanOutStats {
  boards: number;
  okBoards: number;
  failed: { board: AtsBoard; error: string }[];
  timedOut: AtsBoard[];
  /** Boards not requested because the ATS was rate-limiting us (HTTP 429). */
  throttled: AtsBoard[];
  cachedUnits: number;
  fetchedUnits: number;
  matched: number;
}

/** Short, user-readable error ("HTTP 404", "timeout"). */
export function shortError(err: unknown): string {
  if (err instanceof HttpError) return `HTTP ${err.status}`;
  const msg = errorMessage(err);
  if (/timeout|timed out|aborted/i.test(msg)) return 'timeout';
  return msg.length > 60 ? `${msg.slice(0, 57)}…` : msg;
}

function listNames(boards: { name: string }[], max = 6): string {
  const shown = boards.slice(0, max).map((b) => b.name);
  return boards.length > max ? `${shown.join(', ')} and ${boards.length - max} more` : shown.join(', ');
}

/** Wait `ms` unless the search is aborted. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(t);
      resolve();
    }, { once: true });
  });
}

/* Rate-limit breaker: once an ATS answers HTTP 429 even after a back-off, no new
 * requests go to it (from any search) for a cool-down period. Cached boards are
 * still served; the boards that were not requested are reported in a warning. */
const THROTTLE_COOLDOWN_MS = 90_000;
const throttledUntil = new Map<AtsKind, number>();

/** Thrown instead of requesting a board while its ATS is rate-limiting us. */
export class AtsThrottledError extends Error {
  constructor(ats: AtsKind) {
    super(`${ats} is rate-limiting requests (HTTP 429)`);
    this.name = 'AtsThrottledError';
  }
}

export function isThrottled(ats: AtsKind, now = Date.now()): boolean {
  const until = throttledUntil.get(ats);
  return until !== undefined && now < until;
}

/** For tests: forget breaker state. */
export function resetThrottle(ats?: AtsKind): void {
  if (ats) throttledUntil.delete(ats);
  else throttledUntil.clear();
}

const isRateLimit = (err: unknown) => err instanceof AtsThrottledError || (err instanceof HttpError && err.status === 429);

/**
 * Retry policy for one board request (adapters fetch with `retries: 0`):
 *  - HTTP 429 (rate limited): one retry after 2s (the limiter slot is held while waiting,
 *    slowing the fan-out down); a second 429 trips the per-ATS breaker (see above);
 *  - HTTP 5xx / network errors: one retry after 500ms;
 *  - never retries when the remaining budget is too small, or on 4xx (e.g. 404 unknown board).
 */
export async function withBackoff<T>(
  fn: () => Promise<T>,
  deadline: number,
  ctx: AdapterContext,
  stopped: () => boolean,
  ats?: AtsKind,
): Promise<T> {
  let rateLimited = false;
  let otherRetried = false;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      if (stopped() || ctx.signal.aborted || err instanceof AtsThrottledError) throw err;
      const status = err instanceof HttpError ? err.status : null;
      let delay: number | null = null;
      if (status === 429) {
        const canRetry = !rateLimited && !(ats && isThrottled(ats)) && Date.now() + 2000 + 8000 <= deadline;
        if (!canRetry) {
          if (ats) throttledUntil.set(ats, Date.now() + THROTTLE_COOLDOWN_MS);
          throw err;
        }
        rateLimited = true;
        delay = 2000;
      } else if ((status === null || status >= 500) && !otherRetried && !/timeout|timed out/i.test(errorMessage(err))) {
        delay = 500;
        otherRetried = true;
      }
      // Leave enough time for the retry itself (~8s) before the budget ends.
      if (delay === null || Date.now() + delay + 8000 > deadline) throw err;
      await pause(delay, ctx.signal);
    }
  }
}

/**
 * Search all default + custom boards of one ATS. Pre-filters by title/keywords
 * and known publication date before mapping, aggregates failures into one
 * warning, and returns whatever finished within the time budget.
 */
export async function fanOut<J>(
  spec: FanOutSpec<J>,
  defaults: CompanyEntry[],
  params: SourceSearchParams,
  ctx: AdapterContext,
): Promise<AdapterSearchResult & { stats: FanOutStats }> {
  const startedAt = Date.now();
  const deadline = startedAt + spec.budgetMs;
  const atsLimit = atsLimiter(spec.ats, spec.concurrency);
  const plan = buildQueryPlan(params, ctx.now);
  const { boards, invalid } = resolveBoards(spec.ats, defaults, params.customBoards ?? []);
  if (invalid.length) {
    ctx.warn(`Ignored ${invalid.length} invalid ${spec.label} custom board(s): ${invalid.slice(0, 5).join(', ')}`);
  }

  // Units: one per board, or board × term.
  let terms: (string | null)[] = [null];
  if (spec.queryMode === 'term') {
    const all = plan.terms.length ? plan.terms : [''];
    const max = spec.maxTerms ?? 6;
    terms = all.slice(0, max);
    if (all.length > max) {
      ctx.warn(
        `${spec.label}: searched ${max} of ${all.length} title variants upstream (${all.slice(max, max + 4).join(', ')}${all.length > max + 4 ? ', …' : ''} not searched).`,
      );
    }
  }

  const stats: FanOutStats = {
    boards: boards.length,
    okBoards: 0,
    failed: [],
    timedOut: [],
    throttled: [],
    cachedUnits: 0,
    fetchedUnits: 0,
    matched: 0,
  };
  const jobsOut: RawJobInput[] = [];
  const truncatedBoards: AtsBoard[] = [];
  let mapFailures = 0;
  let stopped = false;

  const boardTasks = boards.map(async (board) => {
    const seen = new Set<string>();
    const candidates: { job: J; published: number | null; meta: Omit<BoardPayload<J>, 'jobs'>; fetchedAtMs: number }[] = [];
    let unitErrors = 0;
    let throttledUnits = 0;
    let firstError: unknown = null;
    let pendingUnits = terms.length;
    let anyTruncated = false;

    await Promise.all(
      terms.map((term) =>
        atsLimit(() => ctx.limit(async () => {
          if (stopped || ctx.signal.aborted) return; // budget exhausted before start → reported as timed out
          const key =
            spec.queryMode === 'term'
              ? `${boardUnitKey(spec.ats, board.slug)}|t:${(term ?? '').toLowerCase()}|${spec.termCacheKey?.(plan) ?? ''}`
              : boardUnitKey(spec.ats, board.slug);
          try {
            // Cache hits are served even while the ATS is throttling; only misses are blocked.
            const loader = () => {
              if (isThrottled(spec.ats)) return Promise.reject(new AtsThrottledError(spec.ats));
              return spec.load(board, term, ctx, plan);
            };
            const unit = await withBackoff(() => loadUnit<J>(key, ctx, spec, loader, spec.ttlSeconds), deadline, ctx, () => stopped, spec.ats);
            if (stopped) return;
            if (unit.fromCache) stats.cachedUnits++;
            else stats.fetchedUnits++;
            if (unit.meta.truncated) anyTruncated = true;
            // Index-only filtering first: decompress jobs only when something matches.
            const picked: number[] = [];
            for (let i = 0; i < unit.titles.length; i++) {
              const published = unit.published[i];
              if (plan.cutoffMs !== null) {
                if (published !== null && published < plan.cutoffMs) continue;
                const minAge = unit.minAge[i];
                if (published === null && minAge !== null && plan.maxAgeDays !== null && minAge > plan.maxAgeDays) continue;
              }
              if (plan.mode !== 'newest' && !plan.matches(unit.titles[i])) continue;
              picked.push(i);
            }
            if (!picked.length) return;
            const jobs = unit.jobs();
            for (const i of picked) {
              const job = jobs[i];
              if (!job) continue;
              const k = spec.jobKey(job);
              if (seen.has(k)) continue;
              seen.add(k);
              candidates.push({ job, published: unit.published[i], meta: unit.meta, fetchedAtMs: unit.fetchedAtMs });
            }
          } catch (err) {
            if (stopped) return;
            unitErrors++;
            if (isRateLimit(err)) throttledUnits++;
            else firstError ??= err;
          } finally {
            pendingUnits--;
          }
        })),
      ),
    );

    if (stopped) return;
    if (pendingUnits > 0 || (unitErrors === 0 && candidates.length === 0 && ctx.signal.aborted)) return;
    if (unitErrors > 0) {
      if (throttledUnits === unitErrors) stats.throttled.push(board);
      else stats.failed.push({ board, error: shortError(firstError) });
      if (unitErrors === terms.length) return;
    }
    stats.okBoards++;
    if (anyTruncated) truncatedBoards.push(board);

    let chosen = candidates;
    if (plan.mode === 'newest') {
      chosen = [...candidates]
        .sort((a, b) => (b.published ?? -Infinity) - (a.published ?? -Infinity))
        .slice(0, spec.newestPerBoard ?? 20);
    }
    for (const c of chosen) {
      try {
        const raw = spec.map(c.job, board, c.meta, c.fetchedAtMs);
        if (raw) jobsOut.push(raw);
        else mapFailures++;
      } catch {
        // A single malformed posting must not break the board; counted and reported below.
        mapFailures++;
      }
    }
    stats.matched += chosen.length;
  });

  // Wait for all boards, or until the budget is exhausted.
  const settled = new Set<number>();
  boardTasks.forEach((t, i) => t.finally(() => settled.add(i)).catch(() => {}));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const budget = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), Math.max(0, deadline - Date.now()));
  });
  const outcome = await Promise.race([Promise.allSettled(boardTasks).then(() => 'done' as const), budget]);
  clearTimeout(timer);
  stopped = true;
  if (outcome === 'timeout' || ctx.signal.aborted) {
    boards.forEach((b, i) => {
      if (!settled.has(i)) stats.timedOut.push(b);
    });
  }

  // Aggregated warnings (one per kind).
  const named = (b: AtsBoard) => ({ name: boardName(b) });
  if (stats.failed.length) {
    ctx.warn(
      `${stats.failed.length} of ${boards.length} ${spec.label} boards failed: ${listNames(
        stats.failed.map((f) => ({ name: `${boardName(f.board)} (${f.error})` })),
      )}`,
    );
  }
  if (stats.throttled.length) {
    ctx.warn(
      `${spec.label} is rate-limiting requests (HTTP 429): ${stats.throttled.length} of ${boards.length} boards were not searched this time, so results are partial. Searching again in a few minutes fills the gaps (boards already loaded stay cached for ${Math.round((spec.ttlSeconds ?? BOARD_TTL_SECONDS) / 60)} minutes).`,
    );
  }
  if (stats.timedOut.length) {
    ctx.warn(
      `${stats.timedOut.length} of ${boards.length} ${spec.label} boards did not respond within ${Math.round(spec.budgetMs / 1000)}s and were skipped: ${listNames(stats.timedOut.map(named))}`,
    );
  }
  if (truncatedBoards.length) {
    ctx.warn(
      `${spec.label}: ${truncatedBoards.length} board(s) have more upstream matches than were checked (first pages only): ${listNames(truncatedBoards.map(named))}`,
    );
  }
  if (mapFailures) {
    ctx.warn(`${spec.label}: ${mapFailures} matching posting(s) skipped because they were incomplete or malformed.`);
  }
  // Nothing worked at all → surface as a source error rather than an empty "ok".
  if (boards.length > 0 && stats.okBoards === 0 && stats.timedOut.length === 0) {
    if (stats.failed.length === 0 && stats.throttled.length > 0) {
      throw new Error(`${spec.label} is rate-limiting requests (HTTP 429) — try again in a few minutes.`);
    }
    if (stats.failed.length > 0) throw new Error(`All ${boards.length} ${spec.label} boards failed (${stats.failed[0].error})`);
  }
  return { jobs: jobsOut, total: null, hasMore: false, stats };
}

/* ------------------------------------------------------------------ */
/* Mapping helpers                                                     */
/* ------------------------------------------------------------------ */

/** Parse a date-ish value to epoch ms; null when missing/invalid. Accepts "2026-12-15 10:26:39 UTC". */
export function toMs(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? (v < 1e12 ? v * 1000 : v) : null;
  if (typeof v !== 'string') return null;
  let s = v.trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(UTC|GMT|Z)?$/i);
  if (m) s = `${m[1]}T${m[2]}${m[3] ? 'Z' : ''}`;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

export function toIso(v: unknown): string | null {
  const ms = toMs(v);
  return ms === null ? null : new Date(ms).toISOString();
}

/** Decode HTML entities (Greenhouse `content` is entity-escaped HTML). */
export function decodeEntities(s: string | null | undefined): string {
  return s ? decodeHtml(s) : '';
}

/** Lightweight HTML → text for short fields (company descriptions). */
export function htmlToPlain(html: string | null | undefined): string | null {
  if (!html) return null;
  const text = decodeHtml(
      html
        .replace(/<(br|\/p|\/div|\/li|\/h\d)\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text || null;
}

export function cleanStr(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim();
  return s || null;
}

/**
 * Join city / region / country, dropping parts that merely repeat the country
 * (city-states): "Singapore, Singapore, Singapore" → "Singapore". Other repeats
 * carry meaning and are kept ("New York, New York, United States").
 */
export function joinPlace(parts: (string | null | undefined)[]): string {
  const clean = parts.map(cleanStr).filter((p): p is string => !!p);
  const last = clean[clean.length - 1]?.toLowerCase();
  return clean.filter((p, i) => i === clean.length - 1 || p.toLowerCase() !== last).join(', ');
}

export function uniqStrings(arr: (string | null | undefined)[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const a of arr) {
    const s = cleanStr(a);
    if (!s) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out;
}

/** Map a structured workplace label ("Hybrid", "OnSite", "Remote", "In-office") to RemoteType; null when unclear. */
export function workplaceFromLabel(label: unknown): RemoteType | null {
  const s = cleanStr(label)?.toLowerCase();
  if (!s) return null;
  if (/hybrid|flex/.test(s)) return 'hybrid';
  const remote = /remote|virtual|work from home|wfh|distributed|anywhere|telecommut/.test(s);
  const onsite = /on-?\s?site|in[- ]?office|office[- ]based|in[- ]person|on[- ]premise/.test(s);
  if (remote && onsite) return null;
  if (remote) return 'remote';
  if (onsite) return 'onsite';
  return null;
}

/** Map common ATS employment-type labels to canonical ids; unknown labels are passed through raw. */
export function employmentTypesFrom(labels: (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const l of labels) {
    const s = cleanStr(l);
    if (!s) continue;
    const k = s.toLowerCase().replace(/[\s_-]+/g, '');
    let mapped: EmploymentType | null = null;
    if (/^(fulltime|fulltimepermanent|fulltimefixedterm|permanentfulltime|regular|fulltimeemployee)$/.test(k)) mapped = 'full_time';
    else if (/^(parttime|parttimepermanent|parttimefixedterm)$/.test(k)) mapped = 'part_time';
    else if (/^(contract|contractor|contracttohire|fixedtermcontract)$/.test(k)) mapped = 'contract';
    else if (/^(temporary|temp|seasonal)$/.test(k)) mapped = 'temporary';
    else if (/^(freelance|freelancer)$/.test(k)) mapped = 'freelance';
    else if (/^(intern|internship|workingstudent|traineeship)$/.test(k)) mapped = 'internship';
    else if (/^(apprentice|apprenticeship)$/.test(k)) mapped = 'apprenticeship';
    const v = mapped ?? s;
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

/** Map interval strings ("1 YEAR", "per-year-salary", "hourly", "month") to SalaryPeriod. */
export function salaryPeriodFrom(v: unknown): SalaryPeriod | null {
  const s = cleanStr(v)?.toLowerCase();
  if (!s) return null;
  if (/year|annual|annum|yearly/.test(s)) return 'year';
  if (/month/.test(s)) return 'month';
  if (/week/.test(s)) return 'week';
  if (/day|daily/.test(s)) return 'day';
  if (/hour/.test(s)) return 'hour';
  return null;
}

export function positiveNumber(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}

/* ------------------------------------------------------------------ */
/* Definition helper                                                   */
/* ------------------------------------------------------------------ */

/** Common SourceDefinition fields of ATS sources. */
export function atsDefinition(
  d: Pick<SourceDefinition, 'id' | 'name' | 'homepage' | 'description' | 'capabilities' | 'rateLimit' | 'timeoutMs' | 'limitations' | 'tested'> &
    Partial<SourceDefinition>,
): SourceDefinition {
  return {
    category: 'ats',
    method: 'public_ats',
    countries: 'global',
    remoteOnly: false,
    jobTypes: ['all'],
    cacheTtlSeconds: 900,
    requiresConfig: null,
    enabledByDefault: true,
    ...d,
  };
}

/** Fan-out budget for a definition: leave headroom before run-source aborts the search. */
export function budgetFor(def: SourceDefinition): number {
  return Math.max(5000, def.timeoutMs - 3000);
}
