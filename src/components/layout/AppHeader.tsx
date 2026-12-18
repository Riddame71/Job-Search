'use client';
/** App header: product mark, view navigation (Search / Tracker / Sources / Settings) and a quick theme toggle. */
import { useMemo, type ReactNode } from 'react';
import { Database, ListChecks, Moon, Search, Settings as SettingsIcon, Sun } from 'lucide-react';
import type { AppView } from '@/store/types';
import { useAppStore } from '@/store/app-store';
import { cx } from '@/components/ui/primitives';
import { isAppliedRecord } from '@/components/tracker/status';
import { summarizeRun, type RunHealth } from '@/components/sources/summary';
import { useHtmlDark } from './hooks';
import { LogoMark, PRODUCT_NAME } from './Logo';

const DOT: Record<Exclude<RunHealth, 'none'>, { cls: string; text: string }> = {
  ok: { cls: 'bg-success', text: 'all searched sources responded' },
  partial: { cls: 'bg-warning', text: 'some sources failed in the last search' },
  failed: { cls: 'bg-danger', text: 'all searched sources failed in the last search' },
  running: { cls: 'bg-ink-faint', text: 'search in progress' },
};

function NavItem({
  view,
  active,
  icon,
  label,
  onSelect,
  extra,
  status,
}: {
  view: AppView;
  active: boolean;
  icon: ReactNode;
  label: string;
  onSelect: (v: AppView) => void;
  /** Visual badge/dot (decorative — its meaning is passed as `status`). */
  extra?: ReactNode;
  /** Spoken + tooltip status, e.g. "3 applied". */
  status?: string;
}) {
  const name = status ? `${label} — ${status}` : label;
  return (
    <button
      type="button"
      onClick={() => onSelect(view)}
      aria-current={active ? 'page' : undefined}
      aria-label={name}
      title={name}
      className={cx(
        'relative inline-flex h-14 items-center gap-1.5 px-2.5 text-sm font-semibold transition-colors sm:px-3',
        active ? 'text-ink' : 'text-ink-muted hover:text-ink',
      )}
    >
      <span className="relative inline-flex" aria-hidden>
        {icon}
        {extra}
      </span>
      <span className="hidden sm:inline" aria-hidden>
        {label}
      </span>
      <span aria-hidden className={cx('absolute inset-x-1.5 bottom-0 h-0.5 rounded-full', active ? 'bg-brand' : 'bg-transparent')} />
    </button>
  );
}

export function AppHeader() {
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);
  const tracker = useAppStore((s) => s.tracker);
  const sourceStatus = useAppStore((s) => s.sourceStatus);
  const hydrated = useAppStore((s) => s.hydrated);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const dark = useHtmlDark();

  const appliedCount = useMemo(() => Object.values(tracker).filter(isAppliedRecord).length, [tracker]);
  const run = useMemo(() => summarizeRun(sourceStatus), [sourceStatus]);
  const dot = run.health === 'none' ? null : DOT[run.health];

  const icon = 'h-5 w-5';

  return (
    <header className="flex-none border-b border-line bg-surface">
      <div className="mx-auto flex h-14 w-full max-w-[1400px] items-center gap-2 px-3 sm:px-4">
        <button
          type="button"
          onClick={() => setView('search')}
          className="mr-1 flex flex-none items-center gap-2 rounded-md text-ink"
          aria-label={`${PRODUCT_NAME} — go to search`}
        >
          <LogoMark size={30} />
          <span className="hidden text-[15px] font-bold tracking-tight lg:inline">{PRODUCT_NAME}</span>
        </button>

        <nav aria-label="Main" className="flex min-w-0 flex-1 items-stretch justify-center sm:justify-start">
          <NavItem view="search" active={view === 'search'} onSelect={setView} label="Search" icon={<Search className={icon} aria-hidden />} />
          <NavItem
            view="tracker"
            active={view === 'tracker'}
            onSelect={setView}
            label="Tracker"
            status={appliedCount > 0 ? `${appliedCount} applied` : undefined}
            icon={<ListChecks className={icon} aria-hidden />}
            extra={
              appliedCount > 0 ? (
                <span className="absolute -right-2.5 -top-1.5 min-w-[18px] rounded-full bg-applied px-1 text-center text-[10px] font-bold leading-[18px] text-white dark:text-[#06210f]">
                  {appliedCount > 999 ? '999+' : appliedCount}
                </span>
              ) : null
            }
          />
          <NavItem
            view="sources"
            active={view === 'sources'}
            onSelect={setView}
            label="Sources"
            status={dot?.text}
            icon={<Database className={icon} aria-hidden />}
            extra={dot ? <span className={cx('absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-surface', dot.cls)} /> : null}
          />
          <NavItem view="settings" active={view === 'settings'} onSelect={setView} label="Settings" icon={<SettingsIcon className={icon} aria-hidden />} />
        </nav>

        <button
          type="button"
          onClick={() => updateSettings({ theme: dark ? 'light' : 'dark' })}
          disabled={!hydrated}
          aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
          title={dark ? 'Switch to light theme' : 'Switch to dark theme'}
          className="inline-flex h-9 w-9 flex-none items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink disabled:opacity-50"
        >
          {dark ? <Sun className="h-[18px] w-[18px]" aria-hidden /> : <Moon className="h-[18px] w-[18px]" aria-hidden />}
        </button>
      </div>
    </header>
  );
}
