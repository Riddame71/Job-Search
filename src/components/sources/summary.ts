/** Source-status summaries shared by the Sources view and the header status dot. */
import type { SourceHealth, SourceRunStatus } from '@/lib/types';
import type { IntegrationMethod, SourceCategory } from '@/lib/sources/types';

export type RunHealth = 'none' | 'running' | 'ok' | 'partial' | 'failed';

export interface RunSummary {
  health: RunHealth;
  /** Sources that were actually queried (ok or error). */
  attempted: number;
  ok: number;
  failed: number;
  running: number;
  unsupported: number;
  unconfigured: number;
}

export function summarizeRun(status: Record<string, SourceRunStatus>): RunSummary {
  let ok = 0;
  let failed = 0;
  let running = 0;
  let unsupported = 0;
  let unconfigured = 0;
  for (const s of Object.values(status)) {
    if (s.state === 'ok') ok++;
    else if (s.state === 'error') failed++;
    else if (s.state === 'loading' || s.state === 'pending') running++;
    else if (s.state === 'unsupported') unsupported++;
    else if (s.state === 'unconfigured') unconfigured++;
  }
  const attempted = ok + failed;
  let health: RunHealth = 'none';
  if (running > 0 && failed === 0) health = 'running';
  else if (failed > 0 && ok === 0 && running === 0) health = 'failed';
  else if (failed > 0) health = 'partial';
  else if (ok > 0) health = 'ok';
  return { health, attempted, ok, failed, running, unsupported, unconfigured };
}

/** Most recent successful sync across all sources (ISO) or null. */
export function lastSuccessfulSync(health: Record<string, SourceHealth>): string | null {
  let best: string | null = null;
  let bestT = -Infinity;
  for (const h of Object.values(health)) {
    if (!h.lastSuccessAt) continue;
    const t = new Date(h.lastSuccessAt).getTime();
    if (!Number.isNaN(t) && t > bestT) {
      bestT = t;
      best = h.lastSuccessAt;
    }
  }
  return best;
}

export const CATEGORY_LABELS: Record<SourceCategory, string> = {
  international: 'International job boards',
  aggregator: 'Aggregators',
  remote: 'Remote job boards',
  tech: 'Technology & startup jobs',
  ats: 'Company career pages (ATS)',
  regional: 'Regional & country job boards',
  government: 'Government employment portals',
  community: 'Community job boards',
};

export const CATEGORY_ORDER: SourceCategory[] = ['international', 'aggregator', 'remote', 'tech', 'ats', 'regional', 'government', 'community'];

export const METHOD_LABELS: Record<IntegrationMethod, string> = {
  official_api: 'Official API',
  public_ats: 'Public ATS endpoint',
  rss: 'RSS',
  feed: 'Feed',
  html: 'Public HTML page',
  third_party_api: 'Third-party API',
};

/** 3600 → "1 h", 900 → "15 min", 86400 → "1 day". */
export function ttlLabel(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'Not cached';
  if (seconds < 60) return `${Math.round(seconds)} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  if (seconds < 86400) {
    const h = seconds / 3600;
    return `${Number.isInteger(h) ? h : h.toFixed(1)} h`;
  }
  const d = seconds / 86400;
  return `${Number.isInteger(d) ? d : d.toFixed(1)} day${d === 1 ? '' : 's'}`;
}

/** 1234 → "1.2 s", 350 → "350 ms". */
export function durationLabel(ms: number | null): string | null {
  if (ms == null || !Number.isFinite(ms)) return null;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
}
