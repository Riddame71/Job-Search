'use client';
/** One tracked job in the tracker list (snapshot data saved with the record). */
import type { TrackerRecord } from '@/lib/types';
import { STATUS_LABELS, STATUS_STYLES, formatDate, formatSalary } from '@/lib/format';
import { cx } from '@/components/ui/primitives';
import { CompanyLogo } from '@/components/ui/company-logo';
import { isAppliedRecord } from './status';

export function TrackerCard({
  record,
  selected,
  index,
  onSelect,
}: {
  record: TrackerRecord;
  selected: boolean;
  index: number;
  onSelect: (id: string) => void;
}) {
  const { job } = record;
  const applied = isAppliedRecord(record);
  const salary = formatSalary(job.salary);
  const meta: string[] = [];
  if (salary) meta.push(salary);
  if (job.postedAt) meta.push(`Posted ${formatDate(job.postedAt)}`);
  if (record.appliedAt) meta.push(`Applied ${formatDate(record.appliedAt)}`);
  meta.push(`via ${job.sourceName}`);
  const notes = record.notes.trim();

  return (
    <button
      type="button"
      data-index={index}
      onClick={() => onSelect(record.id)}
      aria-current={selected ? 'true' : undefined}
      className={cx(
        'flex w-full gap-3 border-b border-l-[3px] border-b-line px-4 py-3 text-left transition-colors focus-visible:outline-offset-[-2px]',
        selected ? 'border-l-selected-line bg-selected' : applied ? 'border-l-applied-line hover:bg-surface-2' : 'border-l-transparent hover:bg-surface-2',
      )}
    >
      <CompanyLogo src={job.companyLogo} name={job.company} size={40} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <span className={cx('line-clamp-2 text-sm font-semibold leading-5', selected ? 'text-ink' : 'text-brand')}>{job.title}</span>
          <span className={cx('flex-none rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-4', STATUS_STYLES[record.status])}>
            {record.status === 'applied' ? 'Applied ✓' : STATUS_LABELS[record.status]}
          </span>
        </div>
        <div className="truncate text-sm text-ink">{job.company}</div>
        {job.locationText.trim() && <div className="truncate text-sm text-ink-muted">{job.locationText}</div>}
        <div className="mt-1 flex flex-wrap gap-x-1.5 text-xs text-ink-muted">
          {meta.map((m, i) => (
            <span key={i}>
              {i > 0 && <span aria-hidden className="mr-1.5 text-ink-faint">·</span>}
              {m}
            </span>
          ))}
        </div>
        {notes && <p className="mt-1.5 line-clamp-2 text-xs italic text-ink-muted">“{notes}”</p>}
      </div>
    </button>
  );
}
