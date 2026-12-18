'use client';
/** LinkedIn-style filter pill with a floating panel (Clear + "Show N results" footer). */
import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button, cx } from '@/components/ui/primitives';
import { FloatingPopover } from '@/components/search/floating';

export function FilterPopover({
  label,
  title,
  count = 0,
  active,
  onClear,
  resultCount,
  width = 320,
  children,
}: {
  /** Visible pill text. */
  label: string;
  /** Filter name (dialog + trigger accessible name). */
  title: string;
  /** Active selection count shown on the pill. */
  count?: number;
  active: boolean;
  onClear: () => void;
  resultCount: number | null;
  width?: number;
  children: ReactNode;
}) {
  return (
    <FloatingPopover
      label={`${title} filter`}
      width={width}
      renderTrigger={(t) => (
        <button
          ref={t.ref}
          {...t.props}
          aria-label={`${title}${label !== title ? `: ${label}` : ''}${count ? `, ${count} selected` : ''}`}
          className={cx(
            'inline-flex h-8 flex-none items-center gap-1 whitespace-nowrap rounded-full border px-3 text-sm font-semibold transition-colors',
            active
              ? 'border-brand bg-brand text-brand-fg hover:bg-brand-hover'
              : 'border-line-strong bg-surface text-ink-muted hover:bg-surface-2 hover:text-ink',
            t.open && !active && 'border-ink-muted text-ink',
          )}
        >
          {label}
          {count > 0 && (
            <span className={cx('rounded-full px-1.5 text-[11px] leading-4 tabular-nums', active ? 'bg-brand-fg/20' : 'bg-surface-3')}>{count}</span>
          )}
          <ChevronDown className={cx('h-3.5 w-3.5 transition-transform', t.open && 'rotate-180')} aria-hidden />
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <h3 className="text-sm font-semibold text-ink">{title}</h3>
          </div>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-3 py-2">{children}</div>
          <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2">
            <Button variant="ghost" size="sm" onClick={onClear} disabled={!active}>
              Clear
            </Button>
            <Button variant="primary" size="sm" onClick={() => close(true)}>
              {resultCount === null ? 'Done' : `Show ${resultCount.toLocaleString()} result${resultCount === 1 ? '' : 's'}`}
            </Button>
          </div>
        </>
      )}
    </FloatingPopover>
  );
}
