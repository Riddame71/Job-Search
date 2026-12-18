'use client';
/** Listbox for combobox-style inputs (options keep input focus via mousedown.preventDefault). */
import type { ReactNode } from 'react';
import { cx } from '@/components/ui/primitives';

export function SuggestionList<T>({
  id,
  items,
  activeIndex,
  getKey,
  render,
  onPick,
  onHover,
  footer,
}: {
  id: string;
  items: T[];
  activeIndex: number;
  getKey: (item: T) => string;
  render: (item: T) => ReactNode;
  onPick: (item: T) => void;
  onHover?: (index: number) => void;
  footer?: ReactNode;
}) {
  return (
    <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-40 overflow-hidden rounded-lg border border-line bg-surface shadow-pop">
      {items.length > 0 && (
        <ul id={id} role="listbox" className="scroll-thin max-h-72 overflow-y-auto py-1">
          {items.map((item, i) => (
            <li
              key={getKey(item)}
              id={`${id}-opt-${i}`}
              role="option"
              aria-selected={i === activeIndex}
              onMouseDown={(e) => {
                e.preventDefault();
                onPick(item);
              }}
              onMouseEnter={() => onHover?.(i)}
              className={cx('cursor-pointer px-3 py-1.5 text-sm text-ink', i === activeIndex ? 'bg-surface-3' : 'hover:bg-surface-2')}
            >
              {render(item)}
            </li>
          ))}
        </ul>
      )}
      {footer && <div className="border-t border-line px-3 py-1.5 text-xs text-ink-faint first:border-t-0">{footer}</div>}
    </div>
  );
}
