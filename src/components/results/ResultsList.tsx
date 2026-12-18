'use client';
/**
 * Virtualized results list (PRD §8.3): dynamic row heights, batches of
 * `perPage` revealed by infinite scroll, keyboard navigation (↑/↓, j/k,
 * Home/End, PageUp/PageDown, Enter), and a stable viewport while results
 * stream in: once the user has scrolled, the selected card (or the first
 * visible card) keeps its on-screen position when new jobs are merged or
 * re-sorted above it; at the top, better matches may appear above but the
 * selected card is kept in view.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type UIEvent } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronDown } from 'lucide-react';
import type { Job } from '@/lib/types';
import { Button, cx } from '@/components/ui/primitives';
import { JobCard } from './JobCard';

/** Scroll position kept across unmounts (e.g. switching to the tracker view and back). */
const scrollMemory = { key: '', offset: 0 };

const LOAD_AHEAD_PX = 700;
const PAGE_JUMP = 8;

export function jobDomId(id: string): string {
  return `job-card-${encodeURIComponent(id)}`;
}

interface Anchor {
  id: string;
  /** Item start minus scrollTop at snapshot time. */
  offset: number;
}

interface Snapshot {
  jobs: Job[];
  resetKey: string;
  /** Set once the user has scrolled: keep this card at the same viewport offset. */
  anchor: Anchor | null;
  /** At the top: the selected card was visible — keep it in view (without pinning the list). */
  keepVisibleId: string | null;
}

export function ResultsList({
  jobs,
  selectedId,
  compact,
  perPage,
  resetKey,
  now,
  busy,
  label,
  footer,
  onActivate,
  onMove,
}: {
  jobs: Job[];
  selectedId: string | null;
  compact: boolean;
  perPage: number;
  /** Changes when the result set is replaced (new search, sort, filters): resets batches and scrolls to top. */
  resetKey: string;
  now: number;
  busy: boolean;
  label: string;
  /** Rendered after the last batch (source-level "load more", end-of-list note). */
  footer: ReactNode;
  /** Click / Enter: select and open details. */
  onActivate: (id: string) => void;
  /** Keyboard movement: select only. */
  onMove: (id: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pendingScrollRef = useRef<string | null>(null);
  const snapRef = useRef<Snapshot | null>(null);
  const pageSize = Math.max(10, Math.floor(perPage) || 50);

  const [batch, setBatch] = useState({ key: resetKey, count: pageSize });
  const baseCount = batch.key === resetKey ? Math.max(batch.count, pageSize) : pageSize;
  const selectedIndex = useMemo(
    () => (selectedId ? jobs.findIndex((j) => j.id === selectedId || j.allIds.includes(selectedId)) : -1),
    [jobs, selectedId],
  );
  // Always render far enough to include the selected job.
  const needed = selectedIndex >= 0 ? Math.ceil((selectedIndex + 1) / pageSize) * pageSize : 0;
  const count = Math.min(jobs.length, Math.max(baseCount, needed));
  const remaining = jobs.length - count;

  const getItemKey = useCallback((i: number) => jobs[i]?.id ?? `__missing_${i}`, [jobs]);
  const estimate = compact ? 84 : 118;
  // TanStack Virtual is the project's virtualizer; React Compiler is not enabled, so its memoization caveat does not apply.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimate,
    getItemKey,
    overscan: 8,
    initialOffset: () => (scrollMemory.key === resetKey ? scrollMemory.offset : 0),
  });
  const items = virtualizer.getVirtualItems();

  const growBatch = () => {
    if (remaining > 0) setBatch({ key: resetKey, count: count + pageSize });
  };

  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    scrollMemory.key = resetKey;
    scrollMemory.offset = el.scrollTop;
    if (remaining > 0 && el.scrollHeight - el.scrollTop - el.clientHeight < LOAD_AHEAD_PX) growBatch();
  };

  // After every commit: (1) reset to top when the result set was replaced,
  // (2) keep the anchor card in place when jobs streamed in / re-sorted,
  // (3) bring a keyboard-selected card into view, (4) snapshot the anchor.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const snap = snapRef.current;
    let top = el.scrollTop;
    if (snap && snap.resetKey !== resetKey) {
      if (top !== 0) virtualizer.scrollToOffset(0);
      top = 0;
    } else if (snap && snap.jobs !== jobs) {
      if (snap.anchor) {
        const anchorId = snap.anchor.id;
        const idx = jobs.findIndex((j) => j.id === anchorId);
        const m = idx >= 0 && idx < count ? virtualizer.measurementsCache[idx] : undefined;
        if (m) {
          const target = Math.max(0, m.start - snap.anchor.offset);
          if (Math.abs(target - top) > 1) {
            virtualizer.scrollToOffset(target);
            top = target;
          }
        }
      } else if (snap.keepVisibleId) {
        // Still at the top: let better matches stream in above, but don't push the selected card out of view.
        const keepId = snap.keepVisibleId;
        const idx = jobs.findIndex((j) => j.id === keepId);
        const m = idx >= 0 && idx < count ? virtualizer.measurementsCache[idx] : undefined;
        if (m && (m.start < top || m.end > top + el.clientHeight)) {
          virtualizer.scrollToIndex(idx, { align: 'auto' });
          top = el.scrollTop;
        }
      }
    }
    const pending = pendingScrollRef.current;
    if (pending) {
      pendingScrollRef.current = null;
      const idx = jobs.findIndex((j) => j.id === pending);
      if (idx >= 0 && idx < count) {
        virtualizer.scrollToIndex(idx, { align: 'auto' });
        top = el.scrollTop;
      }
    }

    let anchor: Anchor | null = null;
    const cache = virtualizer.measurementsCache;
    const sel = selectedIndex >= 0 && selectedIndex < count ? cache[selectedIndex] : undefined;
    const selVisible = !!sel && sel.end > top && sel.start < top + el.clientHeight;
    if (top > 0) {
      if (sel && selVisible) {
        anchor = { id: jobs[selectedIndex].id, offset: sel.start - top };
      } else {
        const first = virtualizer.getVirtualItemForOffset(top);
        const job = first ? jobs[first.index] : undefined;
        if (first && job) anchor = { id: job.id, offset: first.start - top };
      }
    }
    snapRef.current = { jobs, resetKey, anchor, keepVisibleId: !anchor && selVisible ? jobs[selectedIndex].id : null };
  });

  const move = (to: number) => {
    if (!jobs.length) return;
    const i = Math.max(0, Math.min(jobs.length - 1, to));
    pendingScrollRef.current = jobs[i].id;
    onMove(jobs[i].id);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.target !== e.currentTarget) return;
    const cur = selectedIndex;
    switch (e.key) {
      case 'ArrowDown':
      case 'j':
      case 'J':
        e.preventDefault();
        move(cur < 0 ? 0 : cur + 1);
        break;
      case 'ArrowUp':
      case 'k':
      case 'K':
        e.preventDefault();
        move(cur < 0 ? 0 : cur - 1);
        break;
      case 'PageDown':
        e.preventDefault();
        move(Math.max(cur, 0) + PAGE_JUMP);
        break;
      case 'PageUp':
        e.preventDefault();
        move(Math.max(cur, 0) - PAGE_JUMP);
        break;
      case 'Home':
        e.preventDefault();
        move(0);
        break;
      case 'End':
        e.preventDefault();
        move(jobs.length - 1);
        break;
      case 'Enter':
      case ' ':
        if (cur >= 0) {
          e.preventDefault();
          onActivate(jobs[cur].id);
        }
        break;
    }
  };

  const selectedRendered = selectedIndex >= 0 && items.some((it) => it.index === selectedIndex);

  return (
    <div ref={scrollRef} onScroll={onScroll} className="scroll-thin h-full overflow-y-auto overscroll-contain">
      <div
        role="listbox"
        aria-label={label}
        aria-busy={busy || undefined}
        aria-activedescendant={selectedRendered ? jobDomId(jobs[selectedIndex].id) : undefined}
        tabIndex={0}
        onKeyDown={onKeyDown}
        className={cx(
          // Focus is shown on the selected card (or this ring when nothing is selected), not the global outline.
          'group/list relative w-full outline-none!',
          selectedIndex < 0 && 'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand',
        )}
        style={{ height: virtualizer.getTotalSize() }}
      >
        {items.map((vi) => {
          const job = jobs[vi.index];
          if (!job) return null;
          return (
            <div
              key={vi.key}
              data-index={vi.index}
              ref={virtualizer.measureElement}
              role="presentation"
              className="absolute left-0 top-0 w-full"
              style={{ transform: `translateY(${vi.start}px)` }}
            >
              <JobCard
                job={job}
                selected={vi.index === selectedIndex}
                compact={compact}
                now={now}
                index={vi.index}
                setSize={jobs.length}
                domId={jobDomId(job.id)}
                onSelect={onActivate}
              />
            </div>
          );
        })}
      </div>
      <div className="px-4 py-4">
        {remaining > 0 ? (
          <Button variant="secondary" size="sm" className="w-full" onClick={growBatch}>
            <ChevronDown className="h-4 w-4" aria-hidden />
            Show {Math.min(pageSize, remaining).toLocaleString()} more · {remaining.toLocaleString()} not shown yet
          </Button>
        ) : (
          footer
        )}
      </div>
    </div>
  );
}
