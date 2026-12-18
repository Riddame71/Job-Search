'use client';
/** One source in the Sources panel: identity, method, coverage, live status, health and an expandable fact sheet. */
import { useId, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  ChevronDown,
  CircleCheck,
  CircleDashed,
  CircleOff,
  CircleX,
  Clock,
  KeyRound,
  X,
} from 'lucide-react';
import type { SourceHealth, SourceRunStatus } from '@/lib/types';
import type { SourceInfo } from '@/lib/sources/types';
import { formatDate, formatDateTime, formatRelative } from '@/lib/format';
import { Badge, IconButton, Spinner, Switch, cx } from '@/components/ui/primitives';
import { countryName } from '@/components/details/labels';
import { METHOD_LABELS, durationLabel, ttlLabel } from './summary';

const nf = new Intl.NumberFormat();

export function coverageShort(s: Pick<SourceInfo, 'countries'>): string {
  if (s.countries === 'global') return 'Global';
  const list = s.countries;
  if (!list.length) return 'Coverage not stated';
  if (list.length <= 4) return list.join(', ');
  return `${list.slice(0, 3).join(', ')} +${list.length - 3}`;
}

function relOrExact(iso: string, now: number | null): string {
  return now !== null ? formatRelative(iso, new Date(now)) : formatDate(iso);
}

interface ChipSpec {
  icon: ReactNode;
  label: string;
  cls: string;
}

function statusChip(st: SourceRunStatus | undefined, enabled: boolean): ChipSpec {
  const i = 'h-3.5 w-3.5 flex-none';
  if (!st) {
    if (!enabled) return { icon: <CircleOff className={i} aria-hidden />, label: 'Disabled', cls: 'text-ink-muted' };
    return { icon: <CircleDashed className={i} aria-hidden />, label: 'Not searched yet', cls: 'text-ink-muted' };
  }
  switch (st.state) {
    case 'pending':
      return { icon: <Clock className={i} aria-hidden />, label: 'Queued', cls: 'text-ink-muted' };
    case 'loading':
      return { icon: <Spinner className="h-3.5 w-3.5" label="Searching" />, label: 'Searching…', cls: 'text-ink-muted' };
    case 'ok':
      return { icon: <CircleCheck className={cx(i, 'text-success')} aria-hidden />, label: `OK · ${nf.format(st.count)} ${st.count === 1 ? 'job' : 'jobs'}`, cls: 'text-ink' };
    case 'error':
      return { icon: <AlertTriangle className={cx(i, 'text-danger')} aria-hidden />, label: 'Error', cls: 'text-ink' };
    case 'unsupported':
      return { icon: <Ban className={i} aria-hidden />, label: 'Not applicable', cls: 'text-ink-muted' };
    case 'unconfigured':
      return { icon: <KeyRound className={cx(i, 'text-warning')} aria-hidden />, label: 'Needs configuration', cls: 'text-ink' };
    case 'disabled':
      return { icon: <CircleOff className={i} aria-hidden />, label: 'Disabled', cls: 'text-ink-muted' };
    case 'cancelled':
      return { icon: <CircleX className={i} aria-hidden />, label: 'Cancelled', cls: 'text-ink-muted' };
  }
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-0.5 py-1.5 sm:grid-cols-[10rem_1fr]">
      <dt className="text-xs font-semibold text-ink-muted">{label}</dt>
      <dd className="min-w-0 text-sm text-ink">{children}</dd>
    </div>
  );
}

const CAPABILITIES: { key: keyof SourceInfo['capabilities']; label: string }[] = [
  { key: 'keywordSearch', label: 'Keyword search' },
  { key: 'locationSearch', label: 'Location filter' },
  { key: 'pagination', label: 'Pagination' },
  { key: 'details', label: 'Full details' },
  { key: 'salary', label: 'Salary data' },
  { key: 'postedDate', label: 'Posting dates' },
];

export function SourceRow({
  source,
  status,
  health,
  enabled,
  now,
  onToggle,
}: {
  source: SourceInfo;
  status: SourceRunStatus | undefined;
  health: SourceHealth | undefined;
  enabled: boolean;
  now: number | null;
  onToggle: (id: string, enabled: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const chip = statusChip(status, enabled);
  const needsConfig = !!source.requiresConfig && !source.configured;
  const timing = [
    status?.state === 'ok' && status.total != null && status.total > status.count ? `of ${nf.format(status.total)} reported` : null,
    durationLabel(status?.durationMs ?? null),
    status?.cached ? 'cached' : null,
  ].filter(Boolean);
  const warnings = status?.warnings ?? [];

  return (
    <li className="border-b border-line last:border-b-0">
      <div className="flex items-start gap-3 px-4 py-3">
        <div className="pt-0.5">
          <Switch checked={enabled} onChange={(v) => onToggle(source.id, v)} label={`Include ${source.name} in searches`} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <a href={source.homepage} target="_blank" rel="noopener noreferrer" className={cx('font-semibold hover:underline', enabled ? 'text-ink' : 'text-ink-muted')}>
              {source.name}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            <Badge tone="muted">{METHOD_LABELS[source.method] ?? source.method}</Badge>
            <Badge tone="neutral" title={source.countries === 'global' ? 'Worldwide coverage' : source.countries.map(countryName).join(', ')}>
              {coverageShort(source)}
            </Badge>
            {source.remoteOnly && <Badge tone="brand">Remote-only</Badge>}
            {needsConfig && (
              <Badge tone="warning">
                <KeyRound className="h-3 w-3" aria-hidden /> Requires configuration
              </Badge>
            )}
          </div>
          {source.description && <p className="mt-0.5 line-clamp-2 text-sm text-ink-muted">{source.description}</p>}
          {status?.state === 'error' && status.error && (
            <p className="mt-1 flex items-start gap-1.5 text-xs text-danger">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden />
              <span className="min-w-0 break-words">{status.error}</span>
            </p>
          )}
          {warnings.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-xs text-warning">
              {warnings.slice(0, 3).map((w, i) => (
                <li key={i} className="break-words">
                  {w}
                </li>
              ))}
              {warnings.length > 3 && <li className="text-ink-muted">+{warnings.length - 3} more (see details)</li>}
            </ul>
          )}
        </div>
        <div className="hidden flex-none flex-col items-end gap-0.5 text-right sm:flex">
          <span className={cx('inline-flex items-center gap-1.5 text-sm font-semibold', chip.cls)}>
            {chip.icon}
            {chip.label}
          </span>
          {timing.length > 0 && <span className="text-xs text-ink-faint">{timing.join(' · ')}</span>}
          <span className="text-xs text-ink-faint">
            {health?.lastSuccessAt ? (
              <time dateTime={health.lastSuccessAt} title={formatDateTime(health.lastSuccessAt)}>
                Last success {relOrExact(health.lastSuccessAt, now)}
              </time>
            ) : (
              'No successful search yet'
            )}
          </span>
        </div>
        <IconButton label={open ? `Hide ${source.name} details` : `Show ${source.name} details`} size="sm" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen((o) => !o)}>
          <ChevronDown className={cx('h-4 w-4 transition-transform', open && 'rotate-180')} aria-hidden />
        </IconButton>
      </div>

      {/* Compact status line on small screens */}
      <div className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 pb-3 pl-16 text-xs sm:hidden">
        <span className={cx('inline-flex items-center gap-1.5 font-semibold', chip.cls)}>
          {chip.icon}
          {chip.label}
        </span>
        {timing.length > 0 && <span className="text-ink-faint">{timing.join(' · ')}</span>}
        {health?.lastSuccessAt && <span className="text-ink-faint">Last success {relOrExact(health.lastSuccessAt, now)}</span>}
      </div>

      {open && (
        <div id={detailsId} className="border-t border-line bg-surface-2 px-4 py-3 sm:pl-16">
          <dl className="divide-y divide-line">
            <Fact label="Coverage">
              {source.countries === 'global' ? 'Global' : source.countries.map(countryName).join(', ') || 'Not stated'}
              {source.remoteOnly && ' · remote jobs only'}
            </Fact>
            <Fact label="Job types">{source.jobTypes.includes('all') || !source.jobTypes.length ? 'All job types' : source.jobTypes.join(', ')}</Fact>
            <Fact label="Integration">{METHOD_LABELS[source.method] ?? source.method}</Fact>
            <Fact label="Capabilities">
              <ul className="flex flex-wrap gap-x-3 gap-y-1">
                {CAPABILITIES.map((c) => {
                  const yes = source.capabilities[c.key];
                  return (
                    <li key={c.key} className={cx('inline-flex items-center gap-1 text-xs', yes ? 'text-ink' : 'text-ink-faint')}>
                      {yes ? <Check className="h-3.5 w-3.5 text-success" aria-hidden /> : <X className="h-3.5 w-3.5" aria-hidden />}
                      {c.label}
                      <span className="sr-only">{yes ? ': yes' : ': no'}</span>
                    </li>
                  );
                })}
              </ul>
            </Fact>
            {source.companyCount !== undefined && (
              <Fact label="Company boards">
                {nf.format(source.companyCount)} company {source.companyCount === 1 ? 'board' : 'boards'} searched by default, plus any custom boards from Settings
              </Fact>
            )}
            {source.rateLimit && <Fact label="Rate limit">{source.rateLimit}</Fact>}
            <Fact label="Cache">
              Results cached for {ttlLabel(source.cacheTtlSeconds)} · time budget {durationLabel(source.timeoutMs) ?? 'not set'}
            </Fact>
            <Fact label="Live test">
              {source.tested ? (
                <span>
                  <span className={source.tested.ok ? 'font-semibold text-success' : 'font-semibold text-danger'}>{source.tested.ok ? 'Passed' : 'Failed'}</span>{' '}
                  on {formatDate(source.tested.date)}
                  {source.tested.note && <span className="text-ink-muted"> — {source.tested.note}</span>}
                </span>
              ) : (
                <span className="text-ink-muted">Not live-tested (requires configuration that was not available during development)</span>
              )}
            </Fact>
            <Fact label="Configuration">
              {source.requiresConfig ? (
                <div className="space-y-1">
                  <div>
                    {source.configured ? (
                      <span className="font-semibold text-success">Configured</span>
                    ) : (
                      <span className="font-semibold text-warning">Not configured</span>
                    )}{' '}
                    — server environment {source.requiresConfig.env.length === 1 ? 'variable' : 'variables'}{' '}
                    {source.requiresConfig.env.map((v, i) => (
                      <span key={v}>
                        {i > 0 && ', '}
                        <code className="rounded bg-surface-3 px-1 py-0.5 font-mono text-xs">{v}</code>
                      </span>
                    ))}
                  </div>
                  {!source.configured && (
                    <div className="text-xs text-ink-muted">
                      Set {source.requiresConfig.env.length === 1 ? 'it' : 'them'} in your deployment’s environment settings (e.g. Vercel → Project → Settings →
                      Environment Variables) and redeploy. Keys stay on the server and are never sent to the browser.
                    </div>
                  )}
                  {source.requiresConfig.note && <div className="text-xs text-ink-muted">{source.requiresConfig.note}</div>}
                  <a href={source.requiresConfig.signupUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-brand hover:underline">
                    Get an API key<span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </div>
              ) : (
                'No configuration needed'
              )}
            </Fact>
            {source.limitations.length > 0 && (
              <Fact label="Limitations">
                <ul className="list-disc space-y-0.5 pl-4">
                  {source.limitations.map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              </Fact>
            )}
            {warnings.length > 0 && (
              <Fact label="Warnings (last search)">
                <ul className="list-disc space-y-0.5 pl-4 text-warning">
                  {warnings.map((w, i) => (
                    <li key={i} className="break-words">
                      {w}
                    </li>
                  ))}
                </ul>
              </Fact>
            )}
            {source.attribution && <Fact label="Attribution">{source.attribution}</Fact>}
            <Fact label="Health">
              <div className="space-y-0.5">
                <div>
                  Last success:{' '}
                  {health?.lastSuccessAt ? (
                    <time dateTime={health.lastSuccessAt}>{formatDateTime(health.lastSuccessAt)}</time>
                  ) : (
                    <span className="text-ink-muted">none recorded in this browser</span>
                  )}
                  {health?.lastCount != null && <span className="text-ink-muted"> · {nf.format(health.lastCount)} jobs</span>}
                </div>
                {health?.lastErrorAt && (
                  <div className="text-danger">
                    Last error: <time dateTime={health.lastErrorAt}>{formatDateTime(health.lastErrorAt)}</time>
                    {health.lastError && <span className="break-words"> — {health.lastError}</span>}
                  </div>
                )}
              </div>
            </Fact>
          </dl>
        </div>
      )}
    </li>
  );
}
