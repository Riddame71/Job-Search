'use client';
/** Small layout pieces used by the job details sections. */
import { useId, useState, type ReactNode } from 'react';
import { cx } from '@/components/ui/primitives';

export function DetailSection({
  title,
  aside,
  children,
  className,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={cx('border-t border-line px-5 py-5 sm:px-6', className)}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={headingId} className="text-base font-semibold text-ink">
          {title}
        </h2>
        {aside && <div className="text-xs text-ink-faint">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

/** Definition-list row: label on the left (top on mobile), value on the right. */
export function InfoRow({ icon, label, children }: { icon?: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-0.5 py-2 sm:grid-cols-[11rem_1fr]">
      <dt className="flex items-center gap-2 text-sm text-ink-muted">
        {icon && (
          <span aria-hidden className="text-ink-faint">
            {icon}
          </span>
        )}
        {label}
      </dt>
      <dd className="min-w-0 text-sm text-ink">{children}</dd>
    </div>
  );
}

/** Quoted evidence from the posting (why we say "offered", "required", …). */
export function Evidence({ quotes }: { quotes: (string | null | undefined)[] }) {
  const list = quotes.map((q) => q?.trim()).filter((q): q is string => !!q);
  if (!list.length) return null;
  return (
    <div className="mt-1 space-y-1">
      {list.slice(0, 3).map((q, i) => (
        <blockquote key={i} className="border-l-2 border-line-strong pl-2.5 text-xs italic leading-5 text-ink-muted">
          “{q}”
        </blockquote>
      ))}
    </div>
  );
}

/** Bullet list that shows the first `initial` items with a "Show all" toggle. */
export function CollapsibleList({ items, initial = 8, label }: { items: string[]; initial?: number; label: string }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? items : items.slice(0, initial);
  const hidden = items.length - visible.length;
  return (
    <div>
      <ul className="list-disc space-y-1 pl-5 text-sm leading-6 text-ink marker:text-ink-faint">
        {visible.map((it, i) => (
          <li key={i}>{it}</li>
        ))}
      </ul>
      {(hidden > 0 || expanded) && items.length > initial && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="mt-1.5 text-sm font-semibold text-brand hover:underline"
        >
          {expanded ? 'Show less' : `Show all ${items.length} ${label}`}
        </button>
      )}
    </div>
  );
}

/** Small neutral pill used in the header meta row. */
export function MetaPill({ icon, children, title, tone = 'neutral' }: { icon?: ReactNode; children: ReactNode; title?: string; tone?: 'neutral' | 'success' }) {
  return (
    <span
      title={title}
      className={cx(
        'inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium',
        tone === 'success' ? 'border-transparent bg-success-soft text-success' : 'border-line bg-surface-2 text-ink',
      )}
    >
      {icon && (
        <span aria-hidden className="flex-none opacity-80">
          {icon}
        </span>
      )}
      <span className="min-w-0">{children}</span>
    </span>
  );
}

export function ExternalAnchor({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cx('font-medium text-brand hover:underline', className)}>
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
