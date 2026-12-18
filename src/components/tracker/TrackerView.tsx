'use client';
/**
 * Application tracker (PRD §10): status tabs (Applied first), filter, tracked
 * job cards (newest activity first) and the saved job's details on the right.
 */
import { useMemo, useState, type KeyboardEvent } from 'react';
import { HardDrive, ListChecks, Search } from 'lucide-react';
import { STATUS_LABELS } from '@/lib/format';
import type { ApplicationStatus } from '@/lib/types';
import { useAppStore } from '@/store/app-store';
import { Button, EmptyState, TextInput, cx } from '@/components/ui/primitives';
import { JobDetails } from '@/components/details/JobDetails';
import { SplitView } from '@/components/layout/SplitView';
import { DataToolbar } from './DataToolbar';
import { TrackerCard } from './TrackerCard';
import { TRACKER_TABS, countByTab, recordInTab, type TrackerTab } from './status';

const SUMMARY_ORDER: ApplicationStatus[] = ['applied', 'interviewing', 'offer', 'rejected', 'interested', 'saved', 'not_interested'];

function time(iso: string): number {
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function StatusTabs({ tab, counts, onChange }: { tab: TrackerTab; counts: Record<TrackerTab, number>; onChange: (t: TrackerTab) => void }) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TRACKER_TABS.findIndex((t) => t.id === tab);
    let next = -1;
    if (e.key === 'ArrowRight') next = (i + 1) % TRACKER_TABS.length;
    else if (e.key === 'ArrowLeft') next = (i - 1 + TRACKER_TABS.length) % TRACKER_TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TRACKER_TABS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const id = TRACKER_TABS[next].id;
    onChange(id);
    requestAnimationFrame(() => document.getElementById(`tracker-tab-${id}`)?.focus());
  };
  return (
    <div role="tablist" aria-label="Filter by status" onKeyDown={onKeyDown} className="scroll-thin -mb-px flex gap-1 overflow-x-auto">
      {TRACKER_TABS.map((t) => {
        const active = t.id === tab;
        return (
          <button
            key={t.id}
            id={`tracker-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls="tracker-list"
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(t.id)}
            className={cx(
              'inline-flex flex-none items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-semibold transition-colors',
              active ? 'border-brand text-ink' : 'border-transparent text-ink-muted hover:text-ink',
            )}
          >
            {t.label}
            <span
              className={cx(
                'rounded-full px-1.5 text-[11px] font-bold leading-[18px] tabular-nums',
                active ? (t.id === 'applied' ? 'bg-applied-soft text-applied' : 'bg-brand-soft text-brand') : 'bg-surface-3 text-ink-muted',
              )}
            >
              {counts[t.id]}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function TrackerView() {
  const hydrated = useAppStore((s) => s.hydrated);
  const tracker = useAppStore((s) => s.tracker);
  const setView = useAppStore((s) => s.setView);

  const [tab, setTab] = useState<TrackerTab>('applied');
  const [filter, setFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pane, setPane] = useState<'list' | 'details'>('list');

  const records = useMemo(() => Object.values(tracker).sort((a, b) => time(b.updatedAt) - time(a.updatedAt)), [tracker]);
  const counts = useMemo(() => countByTab(records), [records]);
  const statusCounts = useMemo(() => {
    const c: Partial<Record<ApplicationStatus, number>> = {};
    for (const r of records) c[r.status] = (c[r.status] ?? 0) + 1;
    return c;
  }, [records]);

  const q = filter.trim().toLowerCase();
  const visible = useMemo(
    () =>
      records.filter(
        (r) => recordInTab(r, tab) && (!q || r.job.title.toLowerCase().includes(q) || r.job.company.toLowerCase().includes(q)),
      ),
    [records, tab, q],
  );

  // Selection falls back to the first visible record (desktop shows it on the right).
  const selected = visible.find((r) => r.id === selectedId) ?? visible[0] ?? null;
  const showDetails = pane === 'details' && selected !== null;

  const select = (id: string) => {
    setSelectedId(id);
    setPane('details');
  };

  const onListKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const current = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-index]');
    const i = current ? Number(current.dataset.index) : -1;
    const next = e.key === 'ArrowDown' ? Math.min(visible.length - 1, i + 1) : Math.max(0, i - 1);
    if (next === i || !visible[next]) return;
    e.preventDefault();
    setSelectedId(visible[next].id);
    e.currentTarget.querySelector<HTMLElement>(`[data-index="${next}"]`)?.focus();
  };

  const summary = SUMMARY_ORDER.filter((s) => statusCounts[s]).map((s) => `${statusCounts[s]} ${STATUS_LABELS[s].toLowerCase()}`);
  const tabLabel = TRACKER_TABS.find((t) => t.id === tab)?.label ?? '';

  const list = !hydrated ? (
    <div aria-hidden className="space-y-3 p-4">
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="flex gap-3">
          <div className="skeleton h-10 w-10 flex-none" />
          <div className="flex-1 space-y-2">
            <div className="skeleton h-3.5 w-3/4" />
            <div className="skeleton h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  ) : records.length === 0 ? (
    <EmptyState
      icon={<ListChecks className="h-10 w-10" aria-hidden />}
      title="No tracked jobs yet"
      action={
        <Button variant="primary" size="sm" onClick={() => setView('search')}>
          <Search className="h-4 w-4" aria-hidden /> Search jobs
        </Button>
      }
    >
      Open a job and choose “Mark as applied” — or set a status such as Interested or Saved. Tracked jobs are kept in this browser, even after the
      posting disappears. You can also import a JSON backup above.
    </EmptyState>
  ) : (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="sticky top-0 z-10 border-b border-line bg-surface p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
          <TextInput
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter by title or company"
            aria-label="Filter tracked jobs by title or company"
            className="pl-8"
          />
        </div>
        <div className="mt-2 text-xs text-ink-muted" aria-live="polite">
          {visible.length} of {counts[tab]} in “{tabLabel}”{q ? ` matching “${filter.trim()}”` : ''}
        </div>
      </div>
      {visible.length === 0 ? (
        <EmptyState title={q ? 'No tracked jobs match your filter' : `No jobs in “${tabLabel}”`}>
          {q ? 'Try a different title or company name.' : tab === 'applied' ? 'Jobs you mark as applied appear here.' : 'Change a job’s status to see it here.'}
        </EmptyState>
      ) : (
        <ul role="list" aria-label={`${tabLabel} jobs`} onKeyDown={onListKeyDown}>
          {visible.map((r, i) => (
            <li key={r.id}>
              <TrackerCard record={r} index={i} selected={selected?.id === r.id} onSelect={select} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className={cx('flex-none border-b border-line bg-surface', showDetails && 'hidden md:block')}>
        <div className="mx-auto w-full max-w-[1400px] px-3 pt-3 sm:px-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-lg font-semibold text-ink">Application tracker</h1>
              <p className="text-sm text-ink-muted">
                {hydrated ? (records.length ? `${records.length} tracked · ${summary.join(' · ')}` : 'Nothing tracked yet') : 'Loading…'}
              </p>
            </div>
            <DataToolbar />
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-faint">
            <HardDrive className="h-3.5 w-3.5" aria-hidden />
            Stored only in this browser — export regularly (there is no cloud backup).
          </p>
          <div className="mt-2">
            <StatusTabs tab={tab} counts={counts} onChange={setTab} />
          </div>
        </div>
      </div>
      <div className="mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 md:px-4 md:py-3">
        <SplitView
          showDetails={showDetails}
          listLabel="Tracked jobs"
          list={
            <div id="tracker-list" role="tabpanel" aria-labelledby={`tracker-tab-${tab}`} className="flex min-h-0 flex-1 flex-col">
              {list}
            </div>
          }
          details={
            <JobDetails
              job={selected?.job ?? null}
              onBack={() => setPane('list')}
              backLabel="Back to tracker"
              placeholder={
                <EmptyState icon={<ListChecks className="h-10 w-10" aria-hidden />} title="No job selected">
                  {records.length ? 'Select a tracked job to see the details saved with it.' : 'Tracked jobs and their saved details appear here.'}
                </EmptyState>
              }
            />
          }
        />
      </div>
    </div>
  );
}
