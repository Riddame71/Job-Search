'use client';
/**
 * Personal notes for a job with debounced autosave and a "Saved" indicator.
 * Key this component by job id so switching jobs starts fresh (pending edits
 * of the previous job are flushed on unmount).
 */
import { useEffect, useId, useRef, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import type { Job } from '@/lib/types';
import { useAppStore } from '@/store/app-store';
import { findTrackerRecord, useTrackerRecord } from '@/store/hooks';
import { cx } from '@/components/ui/primitives';

type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

const AUTOSAVE_MS = 700;
/** Matches the storage layer's notes limit. */
const MAX_LENGTH = 20_000;

/** An empty note for an untracked job must not create a tracker record. */
function isNoop(job: Job, value: string): boolean {
  return value.trim() === '' && !findTrackerRecord(useAppStore.getState().tracker, job);
}

interface Pending {
  job: Job;
  text: string;
  timer: ReturnType<typeof setTimeout> | null;
}

export function NotesEditor({ job, className }: { job: Job; className?: string }) {
  const record = useTrackerRecord(job);
  const setNotes = useAppStore((s) => s.setNotes);
  const hydrated = useAppStore((s) => s.hydrated);
  const persisted = record?.notes ?? '';

  const [text, setText] = useState(persisted);
  /** Last value known to be persisted (lets us adopt external changes, e.g. an import). */
  const [baseline, setBaseline] = useState(persisted);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const pendingRef = useRef<Pending | null>(null);
  const id = useId();

  // Adopt changes made elsewhere while there are no local edits.
  if (persisted !== baseline && text === baseline) {
    setBaseline(persisted);
    setText(persisted);
  }

  const save = async (target: Job, value: string) => {
    const p = pendingRef.current;
    if (p?.timer) clearTimeout(p.timer);
    pendingRef.current = null;
    if (isNoop(target, value)) {
      setBaseline(value);
      setSaveState('idle');
      return;
    }
    setSaveState('saving');
    try {
      await setNotes(target, value);
      setBaseline(value);
      setSaveState('saved');
    } catch {
      setSaveState('error');
    }
  };

  const onChange = (value: string) => {
    setText(value);
    setSaveState('pending');
    const prev = pendingRef.current;
    if (prev?.timer) clearTimeout(prev.timer);
    const next: Pending = { job, text: value, timer: null };
    next.timer = setTimeout(() => void save(next.job, next.text), AUTOSAVE_MS);
    pendingRef.current = next;
  };

  const flush = () => {
    const p = pendingRef.current;
    if (p) void save(p.job, p.text);
  };

  // Flush a pending edit when the editor unmounts (job switched / panel closed).
  useEffect(() => {
    const ref = pendingRef;
    return () => {
      const p = ref.current;
      if (!p) return;
      if (p.timer) clearTimeout(p.timer);
      ref.current = null;
      if (!isNoop(p.job, p.text)) void setNotes(p.job, p.text);
    };
  }, [setNotes]);

  return (
    <div className={className}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-semibold text-ink-muted">
          My notes <span className="font-normal text-ink-faint">(private, stored in this browser)</span>
        </label>
        <span aria-live="polite" className="flex items-center gap-1 text-xs text-ink-faint">
          {(saveState === 'pending' || saveState === 'saving') && (
            <>
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Saving…
            </>
          )}
          {saveState === 'saved' && (
            <>
              <Check className="h-3 w-3 text-success" aria-hidden /> Saved
            </>
          )}
          {saveState === 'error' && (
            <button type="button" onClick={() => void save(job, text)} className="font-semibold text-danger hover:underline">
              Couldn&apos;t save — retry
            </button>
          )}
        </span>
      </div>
      <textarea
        id={id}
        value={text}
        disabled={!hydrated}
        maxLength={MAX_LENGTH}
        onChange={(e) => onChange(e.target.value)}
        onBlur={flush}
        rows={2}
        placeholder="e.g. Followed up with the recruiter on Monday"
        className={cx(
          'block max-h-60 min-h-[3.75rem] w-full resize-y rounded-md border border-line-strong bg-surface px-3 py-2 text-sm text-ink [field-sizing:content]',
          'placeholder:text-ink-faint focus:border-brand focus:outline-none disabled:opacity-60',
        )}
      />
      {!record && (
        <p className="mt-1 text-xs text-ink-faint">Adding a note saves this job to your tracker with the status “Saved”.</p>
      )}
    </div>
  );
}
