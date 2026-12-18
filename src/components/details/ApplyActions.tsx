'use client';
/**
 * "Apply on original website" + "Copy link" (PRD §9.1).
 *
 * Opening the posting never marks a job as applied. When the user comes back
 * to this tab we ask "Did you apply?" with a one-click "Mark as applied".
 */
import { ExternalLink, Link2 } from 'lucide-react';
import type { Job } from '@/lib/types';
import { hostname } from '@/lib/format';
import { useAppStore } from '@/store/app-store';
import { findTrackerRecord } from '@/store/hooks';
import { cx } from '@/components/ui/primitives';
import { toast } from '@/components/ui/toast';
import { copyText } from '@/components/layout/browser';
import { APPLIED_STAGES } from '@/components/tracker/status';
import { applyHref, safeHttpUrl } from './labels';

/* ---------------- "Did you apply?" prompt ---------------- */

let cancelPendingPrompt: (() => void) | null = null;

function alreadyApplied(job: Job): boolean {
  const rec = findTrackerRecord(useAppStore.getState().tracker, job);
  return !!rec && APPLIED_STAGES.has(rec.status);
}

function showApplyPrompt(job: Job) {
  if (alreadyApplied(job)) return;
  toast(`Did you apply to “${job.title}”?`, {
    tone: 'info',
    action: {
      label: 'Mark as applied',
      onClick: () => {
        useAppStore
          .getState()
          .setStatus(job, 'applied')
          .then(() => toast('Marked as applied'))
          .catch((e: unknown) => toast(`Couldn’t update the status: ${e instanceof Error ? e.message : String(e)}`, { tone: 'error' }));
      },
    },
  });
}

/**
 * Show the prompt once the user returns to this tab (or after a short delay
 * when the posting opened in a background tab). Only the latest click counts.
 */
function promptWhenBack(job: Job) {
  cancelPendingPrompt?.();
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    cleanup();
    showApplyPrompt(job);
  };
  const onVisibility = () => {
    if (document.visibilityState === 'visible') finish();
  };
  const timer = setTimeout(() => {
    if (document.visibilityState === 'visible') finish();
  }, 1500);
  const cleanup = () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisibility);
    if (cancelPendingPrompt === cancel) cancelPendingPrompt = null;
  };
  const cancel = () => {
    done = true;
    cleanup();
  };
  document.addEventListener('visibilitychange', onVisibility);
  cancelPendingPrompt = cancel;
}

/* ---------------- Buttons ---------------- */

const SIZE = {
  sm: 'h-8 px-3 text-sm gap-1.5',
  md: 'h-9 px-4 text-sm gap-2',
  lg: 'h-11 px-6 text-base gap-2',
} as const;

export function ApplyButton({
  job,
  size = 'md',
  label = 'Apply on original website',
  className,
}: {
  job: Job;
  size?: keyof typeof SIZE;
  label?: string;
  className?: string;
}) {
  const href = applyHref(job);
  if (!href) return null;
  const host = hostname(href);
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => promptWhenBack(job)}
      title={host ? `Opens ${host} in a new tab` : 'Opens the original posting in a new tab'}
      className={cx(
        'inline-flex select-none items-center justify-center whitespace-nowrap rounded-full border border-transparent bg-brand font-semibold text-brand-fg transition-colors hover:bg-brand-hover',
        SIZE[size],
        className,
      )}
    >
      {label}
      <ExternalLink className={size === 'lg' ? 'h-4.5 w-4.5' : 'h-4 w-4'} aria-hidden />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

export function CopyLinkButton({ job, size = 'md', className }: { job: Job; size?: keyof typeof SIZE; className?: string }) {
  const url = safeHttpUrl(job.url) ?? safeHttpUrl(job.applyUrl);
  if (!url) return null;
  const onCopy = async () => {
    const ok = await copyText(url);
    if (ok) toast('Link copied to clipboard');
    else toast('Couldn’t access the clipboard — copy the link from the original posting instead.', { tone: 'error' });
  };
  return (
    <button
      type="button"
      onClick={() => void onCopy()}
      title="Copy the original posting link"
      className={cx(
        'inline-flex select-none items-center justify-center whitespace-nowrap rounded-full border border-line-strong bg-surface font-semibold text-ink transition-colors hover:bg-surface-2',
        SIZE[size],
        className,
      )}
    >
      <Link2 className="h-4 w-4" aria-hidden />
      Copy link
    </button>
  );
}
