/**
 * Source integration contract (server-side).
 *
 * CONTRACT FILE. Every job source is a `SourceAdapter` registered in
 * `@/lib/sources/registry`. Adapters never touch UI code. They fetch from the
 * upstream and return `RawJobInput[]` containing ONLY facts the source provides;
 * `normalizeJob()` derives everything else.
 */
import type { RawJobInput, SourceSearchParams } from '@/lib/types';
import type { FetchOptions } from '@/lib/server/http';

export type SourceCategory =
  | 'international'
  | 'remote'
  | 'tech'
  | 'ats'
  | 'regional'
  | 'government'
  | 'aggregator'
  | 'community';

export type IntegrationMethod =
  | 'official_api'
  | 'public_ats'
  | 'rss'
  | 'feed'
  | 'html'
  | 'third_party_api';

export interface SourceCapabilities {
  /** Upstream supports keyword/title search (else the server filters). */
  keywordSearch: boolean;
  /** Upstream supports location filtering. */
  locationSearch: boolean;
  /** Upstream supports paging beyond the first batch. */
  pagination: boolean;
  /** Adapter implements details() for the full description. */
  details: boolean;
  /** Source commonly provides structured salary. */
  salary: boolean;
  /** Source provides original publication dates. */
  postedDate: boolean;
}

export interface SourceDefinition {
  /** Stable id, kebab-case, e.g. 'remotive', 'greenhouse'. */
  id: string;
  name: string;
  homepage: string;
  category: SourceCategory;
  method: IntegrationMethod;
  /** One-line description shown in the Sources panel. */
  description: string;
  /** ISO2 codes covered, or 'global'. */
  countries: string[] | 'global';
  /** Only lists remote jobs. */
  remoteOnly: boolean;
  /** e.g. ['all'] or ['tech', 'design', 'product']. */
  jobTypes: string[];
  capabilities: SourceCapabilities;
  /** Human-readable rate-limit / fair-use policy. */
  rateLimit: string;
  /** Server cache TTL for this source's results. */
  cacheTtlSeconds: number;
  /** Total time budget for one search call (server aborts after this). */
  timeoutMs: number;
  /** Secret env vars required (never exposed to the client). null = works without config. */
  requiresConfig: null | { env: string[]; signupUrl: string; note?: string };
  enabledByDefault: boolean;
  /** Known limitations shown to the user. */
  limitations: string[];
  /** Attribution required by the source's terms, if any. */
  attribution?: string;
  /** Result of the live test performed during development. */
  tested: { date: string; ok: boolean; note?: string } | null;
}

/** Client-visible source metadata returned by GET /api/sources. */
export interface SourceInfo extends SourceDefinition {
  configured: boolean;
  /** ATS sources: number of company boards searched by default. */
  companyCount?: number;
}

export interface AdapterContext {
  /** Aborted when the server time budget is exhausted or the client disconnects. */
  signal: AbortSignal;
  /** JSON GET/POST with timeout, retry and optional in-memory caching (opts.ttlSeconds). */
  fetchJson<T = unknown>(url: string, opts?: FetchOptions): Promise<T>;
  /** Text GET/POST (RSS, XML, HTML) with the same behaviour. */
  fetchText(url: string, opts?: FetchOptions): Promise<string>;
  /** Concurrency limiter for fan-out (e.g. many company boards). */
  limit<T>(fn: () => Promise<T>): Promise<T>;
  /** Report a non-fatal problem (shown in the Sources panel). */
  warn(message: string): void;
  env: Record<string, string | undefined>;
  now: Date;
  /** End-user IP / user agent forwarded by the API route (some APIs require them, e.g. Careerjet). */
  clientIp?: string | null;
  clientUserAgent?: string | null;
}

export interface AdapterSearchResult {
  jobs: RawJobInput[];
  /** Reliable total from the source (never estimated). */
  total?: number | null;
  hasMore?: boolean;
  nextPage?: number | null;
}

export type SupportResult = { ok: true } | { ok: false; reason: string };

export interface SourceAdapter {
  def: SourceDefinition;
  /** Whether required env vars are present. Default: true when def.requiresConfig is null. */
  isConfigured?(env: Record<string, string | undefined>): boolean;
  /**
   * Whether this source can serve the search (e.g. country coverage).
   * Return a clear reason when not, e.g. "Reed only lists UK jobs".
   */
  supports?(params: SourceSearchParams): SupportResult;
  search(params: SourceSearchParams, ctx: AdapterContext): Promise<AdapterSearchResult>;
  /** Full details for one job (externalId as returned by search). */
  details?(externalId: string, ctx: AdapterContext): Promise<RawJobInput | null>;
  /** ATS sources: number of default company boards. */
  companyCount?: number;
}
