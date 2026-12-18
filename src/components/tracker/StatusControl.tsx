'use client';
/**
 * Application tracking control (PRD §10): primary "Mark as applied" toggle,
 * status menu and (non-compact) personal notes with autosave.
 *
 * Clicking the toggle when the job is already applied opens the status menu —
 * it never silently un-applies. Removing a job that has notes or an applied
 * date asks for confirmation.
 *
 * Safe to embed in clickable cards: clicks and key presses do not propagate.
 */
import { useCallback, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { Check, ChevronDown, CircleCheck } from 'lucide-react';
import type { ApplicationStatus, Job } from '@/lib/types';
import { STATUS_LABELS, STATUS_STYLES } from '@/lib/format';
import { useAppStore } from '@/store/app-store';
import { useTrackerRecord } from '@/store/hooks';
import { cx } from '@/components/ui/primitives';
import { ConfirmDialog } from '@/components/ui/modal';
import { toast } from '@/components/ui/toast';
import { useNow } from '@/components/layout/hooks';
import { APPLIED_STAGES } from './status';
import { StatusMenu } from './StatusMenu';
import { NotesEditor } from './NotesEditor';

/** "Dec 3" (same year) or "Dec 3, 2025". */
function shortDate(iso: string | null, now: number | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const sameYear = now !== null && new Date(now).getFullYear() === d.getFullYear();
  return d.toLocaleDateString(undefined, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function StatusControl({ job, compact = false, menuPlacement = 'bottom' }: { job: Job; compact?: boolean; menuPlacement?: 'bottom' | 'top' }) {
  const record = useTrackerRecord(job);
  const setStatus = useAppStore((s) => s.setStatus);
  const hydrated = useAppStore((s) => s.hydrated);
  const now = useNow();

  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  const status: ApplicationStatus | null = record?.status ?? null;
  const applied = status !== null && APPLIED_STAGES.has(status);
  const appliedDate = shortDate(record?.appliedAt ?? null, now);

  const close = useCallback(() => setOpen(false), []);

  const apply = async (next: ApplicationStatus | null) => {
    setBusy(true);
    try {
      await setStatus(job, next);
      if (next === null) toast('Removed from tracker', { tone: 'info' });
      else if (next === 'applied') toast('Marked as applied');
      else toast(`Status set to “${STATUS_LABELS[next]}”`);
    } catch (e) {
      toast(`Couldn’t update the status: ${errorMessage(e)}`, { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const choose = (next: ApplicationStatus | null) => {
    setOpen(false);
    triggerRef.current?.focus();
    if (next === status) return;
    if (next === null && record && (record.notes.trim() || record.appliedAt)) {
      setConfirmRemove(true);
      return;
    }
    void apply(next);
  };

  const onPrimary = () => {
    if (applied) setOpen((o) => !o);
    else void apply('applied');
  };

  // Do not let clicks (or Enter/Space activation) reach a surrounding clickable card.
  // Escape/Tab must keep propagating: dialogs listen for them on the document.
  const stopClick = (e: MouseEvent) => e.stopPropagation();
  const stopActivation = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
  };

  const size = compact ? 'h-7 text-xs' : 'h-9 text-sm';
  // Applied has its own treatment; later stages (interviewing / offer / rejected) wear their status colours.
  const tone =
    status === 'applied'
      ? 'border-applied-line bg-applied-soft text-applied hover:brightness-95'
      : applied && status
        ? cx('border-line-strong hover:brightness-95', STATUS_STYLES[status])
        : null;
  const appliedLabel = status ? (status === 'applied' ? 'Applied' : STATUS_LABELS[status]) : '';

  return (
    <div className={cx(compact ? 'inline-block' : 'w-full')} onClick={stopClick} onKeyDown={stopActivation}>
      <div ref={containerRef} className="relative inline-flex max-w-full items-stretch">
        <button
          type="button"
          onClick={onPrimary}
          disabled={!hydrated || busy}
          aria-pressed={applied ? undefined : false}
          aria-haspopup={applied ? 'menu' : undefined}
          aria-expanded={applied ? open : undefined}
          aria-controls={applied && open ? menuId : undefined}
          title={applied ? 'Change application status' : 'Mark this job as applied'}
          className={cx(
            'inline-flex min-w-0 items-center gap-1.5 rounded-l-full border font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60',
            compact ? 'px-2.5' : 'px-4',
            size,
            tone ?? 'border-line-strong bg-surface text-ink hover:bg-surface-2',
          )}
        >
          {applied ? (
            <>
              <Check className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} aria-hidden strokeWidth={2.5} />
              <span className="truncate">
                {status === 'applied' ? 'Applied ✓' : appliedLabel}
                {appliedDate && <span className="font-normal"> · {status === 'applied' ? appliedDate : `applied ${appliedDate}`}</span>}
              </span>
            </>
          ) : (
            <>
              <CircleCheck className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} aria-hidden />
              <span className="truncate">{compact ? 'Mark applied' : 'Mark as applied'}</span>
            </>
          )}
        </button>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((o) => !o)}
          disabled={!hydrated || busy}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          aria-label={status ? `Application status: ${STATUS_LABELS[status]}. Change status` : 'Set application status'}
          title="Application status"
          className={cx(
            '-ml-px inline-flex flex-none items-center gap-1 rounded-r-full border font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60',
            compact ? 'px-1.5' : 'px-2.5',
            size,
            tone ?? 'border-line-strong bg-surface text-ink-muted hover:bg-surface-2 hover:text-ink',
          )}
        >
          {status && !applied && !compact && (
            <span className={cx('rounded px-1.5 py-0.5 text-[11px] leading-4', STATUS_STYLES[status])}>{STATUS_LABELS[status]}</span>
          )}
          {status && !applied && compact && (
            <span aria-hidden className={cx('h-2 w-2 rounded-full border border-current', STATUS_STYLES[status])} />
          )}
          <ChevronDown className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} aria-hidden />
        </button>
        {open && (
          <StatusMenu
            id={menuId}
            current={status}
            tracked={!!record}
            containerRef={containerRef}
            triggerRef={triggerRef}
            align={compact ? 'end' : 'start'}
            placement={menuPlacement}
            onSelect={choose}
            onClose={close}
          />
        )}
      </div>

      {!compact && <NotesEditor key={job.id} job={job} className="mt-3" />}

      <ConfirmDialog
        open={confirmRemove}
        title="Remove from tracker?"
        destructive
        confirmLabel="Remove"
        message={
          <>
            <span className="font-semibold text-ink">{job.title}</span> will be removed from your tracker
            {record?.appliedAt ? ', including the date you applied' : ''}
            {record?.notes.trim() ? ' and your notes' : ''}. This cannot be undone.
          </>
        }
        onCancel={() => setConfirmRemove(false)}
        onConfirm={() => {
          setConfirmRemove(false);
          void apply(null);
        }}
      />
    </div>
  );
}
