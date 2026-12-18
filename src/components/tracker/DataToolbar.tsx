'use client';
/**
 * Data portability (PRD §10.3): export tracker JSON, import JSON, export
 * applied jobs CSV, clear all tracker data (with confirmation).
 * Used by the Tracker view and the Settings → Data section.
 */
import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Download, FileSpreadsheet, Trash2, Upload } from 'lucide-react';
import { useAppStore } from '@/store/app-store';
import type { ImportResult } from '@/store/types';
import { Button, cx } from '@/components/ui/primitives';
import { ConfirmDialog } from '@/components/ui/modal';
import { toast } from '@/components/ui/toast';
import { downloadText, localDateStamp } from '@/components/layout/browser';
import { isAppliedRecord } from './status';

const MAX_IMPORT_BYTES = 25 * 1024 * 1024;

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function importSummary(r: ImportResult): { message: string; tone: 'success' | 'error' | 'info' } {
  const parts = [`${r.added} added`, `${r.updated} updated`, `${r.skipped} skipped`];
  if (r.errors.length) {
    const first = r.errors[0];
    const more = r.errors.length > 1 ? ` (+${r.errors.length - 1} more)` : '';
    return {
      message: `Import finished with ${plural(r.errors.length, 'error')}: ${parts.join(', ')}. ${first}${more}`,
      tone: r.added + r.updated > 0 ? 'info' : 'error',
    };
  }
  if (r.added + r.updated === 0) return { message: `Nothing new to import (${parts.join(', ')}).`, tone: 'info' };
  return { message: `Import complete: ${parts.join(', ')}.`, tone: 'success' };
}

export function DataToolbar({ className, showClear = true }: { className?: string; showClear?: boolean }) {
  const tracker = useAppStore((s) => s.tracker);
  const hydrated = useAppStore((s) => s.hydrated);
  const exportTrackerJson = useAppStore((s) => s.exportTrackerJson);
  const exportAppliedCsv = useAppStore((s) => s.exportAppliedCsv);
  const importTrackerJson = useAppStore((s) => s.importTrackerJson);
  const clearTracker = useAppStore((s) => s.clearTracker);

  const { total, applied } = useMemo(() => {
    const records = Object.values(tracker);
    return { total: records.length, applied: records.filter(isAppliedRecord).length };
  }, [tracker]);

  const fileRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const onExportJson = () => {
    try {
      downloadText(`job-tracker-${localDateStamp()}.json`, exportTrackerJson(), 'application/json;charset=utf-8');
      toast(`Exported ${plural(total, 'tracked job')}`);
    } catch (e) {
      toast(`Export failed: ${e instanceof Error ? e.message : String(e)}`, { tone: 'error' });
    }
  };

  const onExportCsv = () => {
    try {
      downloadText(`applied-jobs-${localDateStamp()}.csv`, exportAppliedCsv(), 'text/csv;charset=utf-8');
      toast(`Exported ${plural(applied, 'applied job')} to CSV`);
    } catch (e) {
      toast(`Export failed: ${e instanceof Error ? e.message : String(e)}`, { tone: 'error' });
    }
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    input.value = ''; // allow re-importing the same file
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      toast('That file is too large to be a tracker export.', { tone: 'error' });
      return;
    }
    setImporting(true);
    try {
      const text = await file.text();
      const result = await importTrackerJson(text);
      const { message, tone } = importSummary(result);
      toast(message, { tone });
    } catch (err) {
      toast(`Import failed: ${err instanceof Error ? err.message : String(err)}`, { tone: 'error' });
    } finally {
      setImporting(false);
    }
  };

  const onClear = async () => {
    setConfirmClear(false);
    setClearing(true);
    try {
      await clearTracker();
      toast('All tracker data was deleted from this browser', { tone: 'info' });
    } catch (e) {
      toast(`Couldn’t clear the tracker: ${e instanceof Error ? e.message : String(e)}`, { tone: 'error' });
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className={cx('flex flex-wrap items-center gap-2', className)}>
      <Button size="sm" onClick={onExportJson} disabled={!hydrated || total === 0} title="Download all tracked jobs, statuses and notes as JSON">
        <Download className="h-4 w-4" aria-hidden /> Export JSON
      </Button>
      <Button size="sm" onClick={() => fileRef.current?.click()} loading={importing} disabled={!hydrated} title="Restore or merge a previously exported JSON file">
        {!importing && <Upload className="h-4 w-4" aria-hidden />} Import JSON
      </Button>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => void onFile(e)}
      />
      <Button size="sm" onClick={onExportCsv} disabled={!hydrated || applied === 0} title="Download applied jobs as a spreadsheet (CSV)">
        <FileSpreadsheet className="h-4 w-4" aria-hidden /> Export applied CSV
      </Button>
      {showClear && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setConfirmClear(true)}
          loading={clearing}
          disabled={!hydrated || total === 0}
          className="text-danger hover:bg-danger-soft hover:text-danger"
        >
          {!clearing && <Trash2 className="h-4 w-4" aria-hidden />} Clear all data
        </Button>
      )}
      <ConfirmDialog
        open={confirmClear}
        title="Delete all tracker data?"
        destructive
        confirmLabel="Delete everything"
        message={
          <>
            This permanently deletes {plural(total, 'tracked job')} — statuses, applied dates and notes — from this browser. There is no cloud backup, so
            this cannot be undone. Export a JSON backup first if you might need it later.
          </>
        }
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => void onClear()}
      />
    </div>
  );
}
