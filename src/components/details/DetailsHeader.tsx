'use client';
/** LinkedIn-style job header: logo, title, company, location, dates, key facts, sources and actions. */
import type { Ref } from 'react';
import { Award, BriefcaseBusiness, Clock, Laptop, MapPin, RefreshCw, Wallet } from 'lucide-react';
import type { Job } from '@/lib/types';
import { EMPLOYMENT_LABELS, EXPERIENCE_LABELS, formatDate, formatDateTime, formatRelative, formatSalary, hostname } from '@/lib/format';
import { CompanyLogo } from '@/components/ui/company-logo';
import { StatusControl } from '@/components/tracker/StatusControl';
import { ApplyButton, CopyLinkButton } from './ApplyActions';
import { ExternalAnchor, MetaPill } from './DetailBits';
import { safeHttpUrl, workplaceLabel, yearsLabel } from './labels';

function RelativeAndExact({ iso, now }: { iso: string; now: number | null }) {
  return (
    <time dateTime={iso} title={formatDateTime(iso)}>
      {now !== null && <>{formatRelative(iso, new Date(now))} · </>}
      {formatDate(iso)}
    </time>
  );
}

function SourceLinks({ job }: { job: Job }) {
  const refs = job.sources.length ? job.sources : [];
  if (!refs.length) {
    const href = safeHttpUrl(job.url);
    return href ? <ExternalAnchor href={href}>{job.sourceName}</ExternalAnchor> : <span>{job.sourceName}</span>;
  }
  return (
    <>
      {refs.map((s, i) => {
        const href = safeHttpUrl(s.url);
        return (
          <span key={s.jobId}>
            {i > 0 && ', '}
            {href ? <ExternalAnchor href={href}>{s.sourceName}</ExternalAnchor> : s.sourceName}
          </span>
        );
      })}
    </>
  );
}

export function DetailsHeader({ job, now, actionsRef }: { job: Job; now: number | null; actionsRef?: Ref<HTMLDivElement> }) {
  const website = safeHttpUrl(job.companyWebsite);
  const workplace = workplaceLabel(job);
  const salary = formatSalary(job.salary);
  const years = yearsLabel(job.yearsExperienceMin, job.yearsExperienceMax);
  const employment = job.employmentTypes.map((t) => EMPLOYMENT_LABELS[t]);
  const locations = job.locations.map((l) => l.raw).filter(Boolean);

  return (
    <header className="px-5 pb-5 pt-5 sm:px-6">
      <div className="flex items-start gap-3.5">
        <CompanyLogo src={job.companyLogo} name={job.company} size={56} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="font-semibold text-ink">{job.company}</span>
            {website && (
              <ExternalAnchor href={website} className="text-xs">
                {hostname(website) ?? 'Company website'}
              </ExternalAnchor>
            )}
          </div>
          <h1 className="mt-0.5 text-xl font-semibold leading-snug text-ink sm:text-[1.4rem]">{job.title}</h1>
          {job.locationText.trim() && (
            <p className="mt-1 flex items-start gap-1.5 text-sm text-ink-muted" title={locations.length > 1 ? locations.join('\n') : undefined}>
              <MapPin className="mt-0.5 h-4 w-4 flex-none text-ink-faint" aria-hidden />
              <span className="min-w-0">
                {job.locationText}
                {locations.length > 1 && <span className="text-ink-faint"> · {locations.length} locations</span>}
              </span>
            </p>
          )}
        </div>
      </div>

      <div className="mt-3 space-y-1 text-sm text-ink-muted">
        <p className="flex flex-wrap items-center gap-x-1.5">
          <Clock className="h-4 w-4 flex-none text-ink-faint" aria-hidden />
          {job.postedAt ? (
            <span>
              Posted <RelativeAndExact iso={job.postedAt} now={now} />
            </span>
          ) : (
            <span className="italic">Posting date not provided by the source</span>
          )}
          {job.updatedAt && job.updatedAt !== job.postedAt && (
            <span className="inline-flex items-center gap-1">
              <span aria-hidden>·</span>
              <RefreshCw className="h-3.5 w-3.5 text-ink-faint" aria-hidden />
              Updated <RelativeAndExact iso={job.updatedAt} now={now} />
            </span>
          )}
        </p>
        <p className="flex flex-wrap items-center gap-x-1.5">
          <span className="text-ink-faint">Source:</span>
          <SourceLinks job={job} />
        </p>
      </div>

      {(workplace || employment.length > 0 || job.experienceLevel || years || job.noExperienceRequired || salary) && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {salary && (
            <MetaPill icon={<Wallet className="h-3.5 w-3.5" />} title={job.salary?.raw ? `Advertised: ${job.salary.raw}` : undefined}>
              {salary}
              {job.salary?.origin === 'description' && <span className="font-normal opacity-80"> · parsed from description</span>}
            </MetaPill>
          )}
          {workplace && <MetaPill icon={<Laptop className="h-3.5 w-3.5" />}>{workplace}</MetaPill>}
          {employment.length > 0 && <MetaPill icon={<BriefcaseBusiness className="h-3.5 w-3.5" />}>{employment.join(' · ')}</MetaPill>}
          {job.experienceLevel && (
            <MetaPill
              icon={<Award className="h-3.5 w-3.5" />}
              title={job.experienceLevelOrigin === 'inferred' ? 'Inferred from the job title — the posting does not state a level' : undefined}
            >
              {EXPERIENCE_LABELS[job.experienceLevel]}
              {job.experienceLevelOrigin === 'inferred' && <span className="font-normal text-ink-muted"> · inferred from title</span>}
            </MetaPill>
          )}
          {job.noExperienceRequired ? <MetaPill>No experience required</MetaPill> : years && <MetaPill>{years} of experience</MetaPill>}
        </div>
      )}

      <div ref={actionsRef} className="mt-4 flex flex-wrap items-center gap-2">
        <ApplyButton job={job} />
        <CopyLinkButton job={job} />
      </div>

      <div className="mt-4 rounded-lg border border-line bg-surface-2 p-3">
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-faint">Your application</div>
        <StatusControl job={job} />
      </div>
    </header>
  );
}
