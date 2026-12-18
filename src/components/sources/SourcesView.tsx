'use client';
/**
 * Source coverage transparency (PRD §11.4): what is searched, what worked in
 * the last search, what failed, what needs configuration, what does not apply,
 * and which major sites are not integrated (and why).
 */
import { useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Ban,
  CircleCheck,
  Database,
  Info,
  KeyRound,
  Power,
  RefreshCw,
  Search,
} from 'lucide-react';
import type { SourceCategory, SourceInfo } from '@/lib/sources/types';
import { formatDateTime, formatRelative } from '@/lib/format';
import { useAppStore } from '@/store/app-store';
import { Button, Card, EmptyState, Segmented, TextInput, cx } from '@/components/ui/primitives';
import { useNow } from '@/components/layout/hooks';
import { SourceRow } from './SourceRow';
import { CATEGORY_LABELS, CATEGORY_ORDER, lastSuccessfulSync, summarizeRun } from './summary';

type ListFilter = 'all' | 'issues' | 'disabled';

const nf = new Intl.NumberFormat();

function Tile({ label, value, caption, icon }: { label: string; value: ReactNode; caption: ReactNode; icon: ReactNode }) {
  return (
    <Card className="flex min-w-0 flex-col gap-1 p-3">
      <div className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
        <span aria-hidden className="flex-none">
          {icon}
        </span>
        <span className="min-w-0">{label}</span>
      </div>
      <div className="text-2xl font-semibold leading-tight tabular-nums text-ink">{value}</div>
      <div className="text-xs leading-4 text-ink-faint">{caption}</div>
    </Card>
  );
}

function categoryLabel(c: string): string {
  return CATEGORY_LABELS[c as SourceCategory] ?? c.charAt(0).toUpperCase() + c.slice(1);
}

export function SourcesView() {
  const sources = useAppStore((s) => s.sources);
  const unavailable = useAppStore((s) => s.unavailableSources);
  const sourcesLoaded = useAppStore((s) => s.sourcesLoaded);
  const sourcesError = useAppStore((s) => s.sourcesError);
  const loadSources = useAppStore((s) => s.loadSources);
  const sourceStatus = useAppStore((s) => s.sourceStatus);
  const sourceHealth = useAppStore((s) => s.sourceHealth);
  const hasSearched = useAppStore((s) => s.hasSearched);
  const searching = useAppStore((s) => s.searching);
  const lastSearchAt = useAppStore((s) => s.lastSearchAt);
  const isSourceEnabled = useAppStore((s) => s.isSourceEnabled);
  const setSourceEnabled = useAppStore((s) => s.setSourceEnabled);
  // Re-render when enable/disable settings change (isSourceEnabled reads them).
  const disabledSources = useAppStore((s) => s.settings.disabledSources);
  const enabledSources = useAppStore((s) => s.settings.enabledSources);
  const now = useNow();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ListFilter>('all');
  const [refreshing, setRefreshing] = useState(false);

  const enabledMap = useMemo(() => {
    void disabledSources;
    void enabledSources;
    return Object.fromEntries(sources.map((s) => [s.id, isSourceEnabled(s.id)])) as Record<string, boolean>;
  }, [sources, isSourceEnabled, disabledSources, enabledSources]);

  const run = useMemo(() => summarizeRun(sourceStatus), [sourceStatus]);
  const lastSync = useMemo(() => lastSuccessfulSync(sourceHealth), [sourceHealth]);
  const active = sources.filter((s) => enabledMap[s.id] && s.configured).length;
  const needConfig = sources.filter((s) => s.requiresConfig && !s.configured).length;

  const hasIssue = (s: SourceInfo): boolean => {
    const st = sourceStatus[s.id];
    if (st?.state === 'error') return true;
    if (s.requiresConfig && !s.configured) return true;
    const h = sourceHealth[s.id];
    if (h?.lastErrorAt && (!h.lastSuccessAt || new Date(h.lastErrorAt) > new Date(h.lastSuccessAt))) return true;
    return false;
  };

  const q = query.trim().toLowerCase();
  const filtered = sources.filter((s) => {
    if (filter === 'disabled' && enabledMap[s.id]) return false;
    if (filter === 'issues' && !hasIssue(s)) return false;
    if (!q) return true;
    return s.name.toLowerCase().includes(q) || s.id.includes(q) || s.description.toLowerCase().includes(q);
  });

  const known = new Set<string>(CATEGORY_ORDER);
  const groups = [...CATEGORY_ORDER, ...Array.from(new Set(filtered.map((s) => s.category))).filter((c) => !known.has(c))]
    .map((cat) => ({ cat, items: filtered.filter((s) => s.category === cat).sort((a, b) => a.name.localeCompare(b.name)) }))
    .filter((g) => g.items.length > 0);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await loadSources();
    } finally {
      setRefreshing(false);
    }
  };

  const noSearchCaption = searching ? 'Search in progress…' : 'Run a search to see live status';
  const runValue = (n: number) => (hasSearched || searching ? nf.format(n) : '—');

  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1100px] px-3 py-4 sm:px-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-ink">Sources</h1>
            <p className="text-sm text-ink-muted">
              {lastSearchAt ? (
                <>
                  Last search: <time dateTime={lastSearchAt}>{formatDateTime(lastSearchAt)}</time>
                  {searching && ' · searching…'}
                </>
              ) : searching ? (
                'Search in progress…'
              ) : (
                'No search has run in this session yet.'
              )}
            </p>
          </div>
          <Button size="sm" onClick={() => void refresh()} loading={refreshing} title="Reload the source registry from the server">
            {!refreshing && <RefreshCw className="h-4 w-4" aria-hidden />} Refresh list
          </Button>
        </div>

        <div role="note" className="mt-3 flex items-start gap-2.5 rounded-lg border border-line bg-brand-soft p-3 text-sm text-ink">
          <Info className="mt-0.5 h-4 w-4 flex-none text-brand" aria-hidden />
          <div>
            <p className="font-semibold">Searches the sources listed below — not every job board on the internet.</p>
            <p className="mt-0.5 text-ink-muted">
              Each source is queried independently, so one failing source never blocks the others. Major sites without permitted public access are listed
              under “Not integrated” with the reason.
            </p>
          </div>
        </div>

        {sourcesError && (
          <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-danger-soft p-3 text-sm text-danger">
            <AlertTriangle className="h-4 w-4 flex-none" aria-hidden />
            <span className="min-w-0 flex-1">Couldn’t load the source list: {sourcesError}</span>
            <Button size="xs" onClick={() => void refresh()}>
              Retry
            </Button>
          </div>
        )}

        {/* Summary tiles */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
          {!sourcesLoaded && !sourcesError ? (
            Array.from({ length: 7 }, (_, i) => <div key={i} aria-hidden className="skeleton h-[92px]" />)
          ) : (
            <>
              <Tile icon={<Database className="h-3.5 w-3.5" />} label="Configured sources" value={nf.format(sources.length)} caption="Integrated in the source registry" />
              <Tile icon={<Power className="h-3.5 w-3.5" />} label="Active" value={nf.format(active)} caption="Enabled and ready to search" />
              <Tile
                icon={<CircleCheck className="h-3.5 w-3.5 text-success" />}
                label="Working"
                value={runValue(run.ok)}
                caption={hasSearched ? 'Responded in the last search' : noSearchCaption}
              />
              <Tile
                icon={<AlertTriangle className="h-3.5 w-3.5 text-warning" />}
                label="Temporarily unavailable"
                value={runValue(run.failed)}
                caption={hasSearched ? 'Failed in the last search' : noSearchCaption}
              />
              <Tile icon={<KeyRound className="h-3.5 w-3.5" />} label="Require configuration" value={nf.format(needConfig)} caption="Missing server API keys" />
              <Tile
                icon={<Ban className="h-3.5 w-3.5" />}
                label="Not applicable"
                value={runValue(run.unsupported)}
                caption={hasSearched ? 'Do not cover the current search' : noSearchCaption}
              />
              <Tile
                icon={<RefreshCw className="h-3.5 w-3.5" />}
                label="Last successful sync"
                value={
                  lastSync ? (
                    <time dateTime={lastSync} title={formatDateTime(lastSync)} className="text-xl">
                      {now !== null ? formatRelative(lastSync, new Date(now)) : formatDateTime(lastSync)}
                    </time>
                  ) : (
                    '—'
                  )
                }
                caption={lastSync ? formatDateTime(lastSync) : 'No successful search recorded'}
              />
            </>
          )}
        </div>

        {/* List controls */}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
            <TextInput
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter sources"
              aria-label="Filter sources by name"
              className="pl-8"
            />
          </div>
          <Segmented<ListFilter>
            label="Show sources"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'issues', label: 'With issues' },
              { value: 'disabled', label: 'Disabled' },
            ]}
          />
        </div>

        {/* Grouped source list */}
        <div className="mt-3 space-y-4">
          {!sourcesLoaded && !sourcesError ? (
            <div aria-hidden className="skeleton h-64" />
          ) : sources.length === 0 ? (
            <Card>
              <EmptyState icon={<Database className="h-10 w-10" aria-hidden />} title="No sources available">
                The server did not report any integrated sources.
              </EmptyState>
            </Card>
          ) : groups.length === 0 ? (
            <Card>
              <EmptyState title="No sources match">Try another name or switch the filter back to “All”.</EmptyState>
            </Card>
          ) : (
            groups.map((g) => {
              const enabledCount = g.items.filter((s) => enabledMap[s.id]).length;
              return (
                <section key={g.cat} aria-labelledby={`src-cat-${g.cat}`}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-2 px-1">
                    <h2 id={`src-cat-${g.cat}`} className="text-sm font-semibold text-ink">
                      {categoryLabel(g.cat)} <span className="font-normal text-ink-faint">· {g.items.length}</span>
                    </h2>
                    <span className="text-xs text-ink-faint">
                      {enabledCount} of {g.items.length} enabled
                    </span>
                  </div>
                  <Card className="overflow-hidden">
                    <ul>
                      {g.items.map((s) => (
                        <SourceRow
                          key={s.id}
                          source={s}
                          status={sourceStatus[s.id]}
                          health={sourceHealth[s.id]}
                          enabled={enabledMap[s.id] ?? false}
                          now={now}
                          onToggle={setSourceEnabled}
                        />
                      ))}
                    </ul>
                  </Card>
                </section>
              );
            })
          )}
        </div>

        {/* Not integrated */}
        {unavailable.length > 0 && (
          <section aria-labelledby="src-not-integrated" className="mt-8">
            <h2 id="src-not-integrated" className="px-1 text-sm font-semibold text-ink">
              Not integrated <span className="font-normal text-ink-faint">· {unavailable.length}</span>
            </h2>
            <p className="mb-2 px-1 text-xs text-ink-muted">These sites are not searched. Each one lists the reason (no permitted public access, a discontinued API, or a technical block).</p>
            <Card className="overflow-hidden">
              <ul className="divide-y divide-line">
                {unavailable.map((u) => (
                  <li key={u.name} className="px-4 py-3">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <a href={u.homepage} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink hover:underline">
                        {u.name}
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                      <span className="text-xs text-ink-faint">{categoryLabel(u.category)}</span>
                    </div>
                    <p className={cx('mt-0.5 text-sm text-ink-muted')}>{u.reason}</p>
                  </li>
                ))}
              </ul>
            </Card>
          </section>
        )}

        {/* Data attribution (required by the licenses of the location data) */}
        <section aria-labelledby="src-attribution" className="mt-8 px-1 pb-4">
          <h2 id="src-attribution" className="text-sm font-semibold text-ink">
            Data credits
          </h2>
          <p className="mt-1 text-xs text-ink-muted">
            Places and postal codes:{' '}
            <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer" className="underline hover:text-ink">
              GeoNames
            </a>{' '}
            (
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer" className="underline hover:text-ink">
              CC BY 4.0
            </a>
            ). Additional place search by{' '}
            <a href="https://photon.komoot.io/" target="_blank" rel="noopener noreferrer" className="underline hover:text-ink">
              Photon
            </a>
            , data ©{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline hover:text-ink">
              OpenStreetMap contributors
            </a>{' '}
            (ODbL).{' '}
            <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer" className="underline hover:text-ink">
              Rates By Exchange Rate API
            </a>
            , with{' '}
            <a href="https://frankfurter.dev/" target="_blank" rel="noopener noreferrer" className="underline hover:text-ink">
              Frankfurter
            </a>{' '}
            (ECB reference rates) as a fallback.
          </p>
        </section>
      </div>
    </div>
  );
}
