'use client';
/** Compact LinkedIn-style job card (PRD §8). Memoized: re-renders only when its own data changes. */
import { memo } from 'react';
import { Check } from 'lucide-react';
import type { Job } from '@/lib/types';
import { Badge, cx } from '@/components/ui/primitives';
import { CompanyLogo } from '@/components/ui/company-logo';
import { EMPLOYMENT_LABELS, STATUS_LABELS, STATUS_STYLES, formatDateTime, formatRelative, formatSalary } from '@/lib/format';
import { useAppStore } from '@/store/app-store';
import { useTrackerRecord } from '@/store/hooks';
import { isNewJob, shortDate, workplaceBadge } from './card-utils';

export interface JobCardProps {
  job: Job;
  selected: boolean;
  compact: boolean;
  /** Shared clock (ms) — keeps relative dates consistent and render pure. */
  now: number;
  /** 0-based position and list size (aria-posinset / aria-setsize). */
  index: number;
  setSize: number;
  domId: string;
  onSelect: (id: string) => void;
}

function Dot() {
  return (
    <span aria-hidden className="text-ink-faint">
      ·
    </span>
  );
}

export const JobCard = memo(function JobCard({ job, selected, compact, now, index, setSize, domId, onSelect }: JobCardProps) {
  const record = useTrackerRecord(job);
  const firstSeen = useAppStore((s) => s.seen[job.id]);
  const status = record?.status ?? null;
  const applied = status === 'applied';
  const isNew = isNewJob(firstSeen ?? job.discoveredAt, now);

  const salary = formatSalary(job.salary);
  const salaryFromText = job.salary?.origin === 'description';
  const workplace = workplaceBadge(job);
  const types = job.employmentTypes.map((t) => EMPLOYMENT_LABELS[t]).join(', ');
  const posted = formatRelative(job.postedAt, new Date(now));
  const postedTitle = job.postedAt ? `Posted ${formatDateTime(job.postedAt)}` : 'The source does not publish a posting date';
  const extraSources = Math.max(0, job.sources.length - 1);
  const sourceTitle = job.sources.length > 1 ? `Listed on: ${[...new Set(job.sources.map((s) => s.sourceName))].join(', ')}` : `Source: ${job.sourceName}`;
  const location = job.locationText.trim();
  const appliedOn = applied ? shortDate(record?.appliedAt, now) : null;

  const workplaceEl = workplace && (
    <span title={workplace.title} className="inline-flex flex-none items-center rounded bg-surface-3 px-1.5 text-[11px] font-semibold leading-[18px] text-ink-muted">
      {workplace.label}
    </span>
  );

  const badges = (
    <>
      {job.visa.status === 'offered' && (
        <Badge tone="success" title={job.visa.evidence[0] ?? 'The posting explicitly offers visa sponsorship'}>
          Visa sponsorship
        </Badge>
      )}
      {job.visa.status === 'not_offered' && (
        <span className="text-[11px] text-ink-faint" title={job.visa.evidence[0] ?? 'The posting explicitly says sponsorship is not available'}>
          No sponsorship
        </span>
      )}
      {applied && (
        <Badge tone="applied" title={record?.appliedAt ? `Applied ${formatDateTime(record.appliedAt)}` : 'Marked as applied'}>
          <Check className="h-3 w-3" aria-hidden />
          {appliedOn ? `Applied · ${appliedOn}` : 'Applied'}
        </Badge>
      )}
      {status && !applied && (
        <span className={cx('inline-flex items-center whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-4', STATUS_STYLES[status])}>
          {STATUS_LABELS[status]}
        </span>
      )}
    </>
  );
  const hasBadges = job.visa.status !== 'unknown' || status !== null;

  const meta = (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <time dateTime={job.postedAt ?? undefined} title={postedTitle} className={cx(!job.postedAt && 'italic')}>
        {posted}
      </time>
      <Dot />
      <span className="truncate" title={sourceTitle}>
        {job.sourceName}
        {extraSources > 0 && <span className="ml-0.5 font-semibold">+{extraSources}</span>}
      </span>
    </span>
  );

  return (
    <div
      id={domId}
      role="option"
      aria-selected={selected}
      aria-posinset={index + 1}
      aria-setsize={setSize}
      onClick={() => onSelect(job.id)}
      className={cx(
        'group relative flex cursor-pointer border-b border-l-[3px] border-b-line',
        compact ? 'gap-2.5 py-2 pl-2.5 pr-3' : 'gap-3 py-3 pl-3.5 pr-4',
        selected
          ? 'border-l-selected-line bg-selected group-focus-visible/list:ring-2 group-focus-visible/list:ring-inset group-focus-visible/list:ring-brand'
          : applied
            ? 'border-l-applied-line bg-applied-soft'
            : 'border-l-transparent hover:bg-surface-2',
      )}
    >
      <CompanyLogo src={job.companyLogo} name={job.company} size={compact ? 36 : 48} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <h3
            className={cx(
              'line-clamp-2 min-w-0 flex-1 font-semibold leading-snug text-ink group-hover:text-brand group-hover:underline',
              compact ? 'text-[13.5px]' : 'text-[15px]',
              selected && 'text-brand',
            )}
          >
            {job.title}
          </h3>
          {isNew && (
            <Badge tone="brand" className="mt-0.5 flex-none" title="First seen in the last 24 hours">
              New
            </Badge>
          )}
        </div>

        {compact ? (
          <>
            <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-ink">
              <span className="truncate">{job.company}</span>
              {location && (
                <>
                  <Dot />
                  <span className="truncate text-ink-muted" title={location}>
                    {location}
                  </span>
                </>
              )}
              {workplaceEl}
            </p>
            <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-ink-muted">
              {salary && (
                <span className="font-semibold text-ink" title={salaryFromText ? 'Parsed from the job description' : (job.salary?.raw ?? undefined)}>
                  {salary}
                  {salaryFromText && <span className="ml-1 font-normal text-ink-faint">(from description)</span>}
                </span>
              )}
              {salary && types && <Dot />}
              {types && <span>{types}</span>}
              {(salary || types) && <Dot />}
              {meta}
              {hasBadges && <span className="inline-flex flex-wrap items-center gap-1.5">{badges}</span>}
            </p>
          </>
        ) : (
          <>
            <p className="mt-0.5 truncate text-sm text-ink">{job.company}</p>
            <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm text-ink-muted">
              {location ? (
                <span className="truncate" title={location}>
                  {location}
                </span>
              ) : (
                !workplace && <span className="italic text-ink-faint">Location not specified</span>
              )}
              {workplaceEl}
            </p>
            {(salary || types) && (
              <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 text-[13px] text-ink-muted">
                {salary && (
                  <span className="font-semibold text-ink" title={salaryFromText ? 'Parsed from the job description' : (job.salary?.raw ?? undefined)}>
                    {salary}
                    {salaryFromText && <span className="ml-1 text-[11px] font-normal text-ink-faint">from description</span>}
                  </span>
                )}
                {salary && types && <Dot />}
                {types && <span>{types}</span>}
              </p>
            )}
            {hasBadges && <div className="mt-1.5 flex flex-wrap items-center gap-1.5">{badges}</div>}
            <p className="mt-1.5 flex min-w-0 items-center text-xs text-ink-faint">{meta}</p>
          </>
        )}
      </div>
    </div>
  );
});
