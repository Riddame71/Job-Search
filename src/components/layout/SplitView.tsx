'use client';
/**
 * Responsive list/details split (PRD §3):
 *   ≥1024px  list 38% | details 62%
 *   768–1023 list 45% | details 55%
 *   <768px   list OR details (controlled by `showDetails`)
 * Each column scrolls independently.
 */
import type { ReactNode } from 'react';
import { cx } from '@/components/ui/primitives';

export function SplitView({
  list,
  details,
  showDetails,
  listLabel,
  detailsLabel,
  listScrolls = true,
  className,
}: {
  list: ReactNode;
  details: ReactNode;
  /** Mobile only: show the details pane instead of the list. */
  showDetails: boolean;
  /** Landmark label; omit when the child already is a labelled landmark. */
  listLabel?: string;
  detailsLabel?: string;
  /** false when the list content manages its own scroll container (e.g. a virtualized list). */
  listScrolls?: boolean;
  className?: string;
}) {
  const ListTag = listLabel ? 'section' : 'div';
  const DetailsTag = detailsLabel ? 'section' : 'div';
  return (
    <div className={cx('flex min-h-0 w-full flex-1 overflow-hidden bg-surface md:rounded-lg md:border md:border-line md:shadow-card', className)}>
      <ListTag
        aria-label={listLabel}
        className={cx('min-h-0 min-w-0 flex-col md:flex md:w-[45%] md:flex-none md:border-r md:border-line lg:w-[38%]', showDetails ? 'hidden' : 'flex w-full')}
      >
        <div className={cx('flex min-h-0 flex-1 flex-col', listScrolls ? 'scroll-thin overflow-y-auto' : 'overflow-hidden')}>{list}</div>
      </ListTag>
      <DetailsTag aria-label={detailsLabel} className={cx('min-h-0 min-w-0 flex-1 flex-col md:flex', showDetails ? 'flex w-full' : 'hidden')}>
        {details}
      </DetailsTag>
    </div>
  );
}
