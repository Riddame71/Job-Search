'use client';
/**
 * Application-status dropdown menu (WAI-ARIA menu pattern): arrow keys,
 * Home/End, Escape (returns focus to the trigger), Tab closes, outside click closes.
 */
import { useEffect, useRef, type KeyboardEvent, type RefObject } from 'react';
import { Check, Trash2 } from 'lucide-react';
import type { ApplicationStatus } from '@/lib/types';
import { STATUS_LABELS, STATUS_STYLES } from '@/lib/format';
import { cx } from '@/components/ui/primitives';
import { STATUS_MENU_ORDER } from './status';

export interface StatusMenuProps {
  id: string;
  current: ApplicationStatus | null;
  /** Show "Remove from tracker". */
  tracked: boolean;
  /** Element containing the trigger(s) and the menu — clicks inside it do not count as "outside". */
  containerRef: RefObject<HTMLElement | null>;
  /** Trigger to refocus when the menu closes via keyboard. */
  triggerRef: RefObject<HTMLElement | null>;
  align?: 'start' | 'end';
  /** Open upwards (e.g. near the bottom of a panel). */
  placement?: 'bottom' | 'top';
  onSelect: (status: ApplicationStatus | null) => void;
  onClose: () => void;
}

export function StatusMenu({ id, current, tracked, containerRef, triggerRef, align = 'start', placement = 'bottom', onSelect, onClose }: StatusMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  // Initial focus: the current status (or the first item).
  useEffect(() => {
    const items = menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]');
    if (!items?.length) return;
    const idx = current ? STATUS_MENU_ORDER.indexOf(current) : 0;
    items[Math.max(0, idx)]?.focus();
  }, [current]);

  // Outside click closes.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const root = containerRef.current;
      if (root && !root.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [containerRef, onClose]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    const focusAt = (n: number) => items[(n + items.length) % items.length]?.focus();
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        focusAt(i + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        focusAt(i - 1);
        break;
      case 'Home':
        e.preventDefault();
        focusAt(0);
        break;
      case 'End':
        e.preventDefault();
        focusAt(items.length - 1);
        break;
      case 'Escape':
        e.preventDefault();
        onClose();
        triggerRef.current?.focus();
        break;
      case 'Tab':
        onClose();
        break;
    }
  };

  return (
    <div
      ref={menuRef}
      id={id}
      role="menu"
      aria-label="Application status"
      onKeyDown={onKeyDown}
      className={cx(
        'absolute z-50 w-56 rounded-lg border border-line bg-surface py-1 shadow-pop',
        placement === 'top' ? 'bottom-[calc(100%+6px)]' : 'top-[calc(100%+6px)]',
        align === 'end' ? 'right-0' : 'left-0',
      )}
    >
      <div className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">Status</div>
      {STATUS_MENU_ORDER.map((s) => {
        const active = s === current;
        return (
          <button
            key={s}
            type="button"
            role="menuitemradio"
            aria-checked={active}
            tabIndex={-1}
            onClick={() => onSelect(s)}
            className={cx(
              'flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm text-ink hover:bg-surface-3 focus:bg-surface-3 focus:outline-none',
              active && 'font-semibold',
            )}
          >
            <span aria-hidden className={cx('h-2.5 w-2.5 flex-none rounded-full border border-current', STATUS_STYLES[s])} />
            <span className="flex-1">{STATUS_LABELS[s]}</span>
            {active && <Check className="h-4 w-4 text-brand" aria-hidden />}
          </button>
        );
      })}
      {tracked && (
        <>
          <div role="separator" className="my-1 border-t border-line" />
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => onSelect(null)}
            className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm text-danger hover:bg-danger-soft focus:bg-danger-soft focus:outline-none"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
            Remove from tracker
          </button>
        </>
      )}
    </div>
  );
}
