'use client';
/**
 * Job details view (PRD §9). Renders every piece of information the source
 * provides and nothing it does not. Loads the full description on demand when
 * the source supports details and the listing only carried a snippet.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, ArrowLeft, BriefcaseBusiness, Info, RotateCcw } from 'lucide-react';
import type { Job } from '@/lib/types';
import { hostname } from '@/lib/format';
import { useAppStore } from '@/store/app-store';
import { Button, EmptyState, Kbd, Spinner } from '@/components/ui/primitives';
import { CompanyLogo } from '@/components/ui/company-logo';
import { useNow } from '@/components/layout/hooks';
import { StatusControl } from '@/components/tracker/StatusControl';
import { ApplyButton, CopyLinkButton } from './ApplyActions';
import { DetailsHeader } from './DetailsHeader';
import { JobDescription } from './JobDescription';
import { DetailSection, ExternalAnchor } from './DetailBits';
import { AdditionalInfo, ApplicationInfo, BenefitsSection, CompanySection, RequirementsSection, ResponsibilitiesSection } from './DetailSections';
import { applyHref, needsFullDescription, safeHttpUrl } from './labels';

export interface JobDetailsProps {
  job: Job | null;
  /** Mobile back navigation (the button is only shown below the md breakpoint). */
  onBack?: () => void;
  backLabel?: string;
  /** Shown instead of the default placeholder when no job is selected. */
  placeholder?: ReactNode;
}

export function JobDetails({ job, onBack, backLabel = 'Back to results', placeholder }: JobDetailsProps) {
  if (!job) {
    return (
      <div className="scroll-thin flex h-full min-h-0 flex-col overflow-y-auto bg-surface">
        {onBack && <BackBar onBack={onBack} label={backLabel} />}
        <div className="flex flex-1 items-center justify-center">{placeholder ?? <DefaultPlaceholder />}</div>
      </div>
    );
  }
  // Keyed by job id: switching jobs resets scroll position, notes editor and detail requests.
  return <JobDetailsView key={job.id} job={job} onBack={onBack} backLabel={backLabel} />;
}

function BackBar({ onBack, label }: { onBack: () => void; label: string }) {
  return (
    <div className="sticky top-0 z-30 flex h-11 items-center border-b border-line bg-surface/95 px-2 backdrop-blur md:hidden">
      <Button variant="ghost" size="sm" onClick={onBack}>
        <ArrowLeft className="h-4 w-4" aria-hidden />
        {label}
      </Button>
    </div>
  );
}

function DefaultPlaceholder() {
  const hasSearched = useAppStore((s) => s.hasSearched);
  const searching = useAppStore((s) => s.searching);
  const count = useAppStore((s) => s.jobs.length);
  if (!hasSearched) {
    return (
      <EmptyState icon={<BriefcaseBusiness className="h-10 w-10" aria-hidden />} title="Job details appear here">
        Search by one or more job titles and locations, then select a job from the list to read the full posting, track your application and
        apply on the original website.
        <span className="mt-3 block text-xs text-ink-faint">
          Press <Kbd>/</Kbd> to jump to the job title field.
        </span>
      </EmptyState>
    );
  }
  if (searching && count === 0) {
    return (
      <EmptyState icon={<Spinner className="h-6 w-6" label="Searching" />} title="Searching sources…">
        Jobs appear in the list as each source responds.
      </EmptyState>
    );
  }
  return (
    <EmptyState icon={<BriefcaseBusiness className="h-10 w-10" aria-hidden />} title="Select a job to see its details">
      {count > 0 ? 'Pick any job from the list on the left.' : 'No job is selected.'}
    </EmptyState>
  );
}

function DescriptionStatus({ job, sourceName }: { job: Job; sourceName: string }) {
  const state = useAppStore((s) => s.details[job.id]);
  const loadDetails = useAppStore((s) => s.loadDetails);
  if (state?.status === 'loading') {
    return (
      <div role="status" className="mb-4 rounded-md border border-line bg-surface-2 p-3">
        <div className="flex items-center gap-2 text-sm text-ink-muted">
          <Spinner /> Loading the full description from {sourceName}…
        </div>
        <div className="mt-3 space-y-2" aria-hidden>
          <div className="skeleton h-3 w-11/12" />
          <div className="skeleton h-3 w-10/12" />
          <div className="skeleton h-3 w-8/12" />
        </div>
      </div>
    );
  }
  if (state?.status === 'error') {
    return (
      <div role="alert" className="mb-4 flex flex-wrap items-start gap-2 rounded-md border border-line bg-danger-soft p-3 text-sm text-danger">
        <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" aria-hidden />
        <span className="min-w-0 flex-1">
          Couldn’t load the full description from {sourceName}
          {state.error ? `: ${state.error}` : '.'} Showing what the search results provided.
        </span>
        <Button size="xs" variant="secondary" onClick={() => void loadDetails(job)}>
          <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Retry
        </Button>
      </div>
    );
  }
  return null;
}

function JobDetailsView({ job: baseJob, onBack, backLabel }: { job: Job; onBack?: () => void; backLabel: string }) {
  const now = useNow();
  const detailsState = useAppStore((s) => s.details[baseJob.id]);
  const loadDetails = useAppStore((s) => s.loadDetails);
  const supportsDetails = useAppStore((s) => s.sources.find((x) => x.id === baseJob.sourceId)?.capabilities.details ?? false);

  const job = detailsState?.status === 'loaded' && detailsState.job ? detailsState.job : baseJob;
  const wantsDetails = supportsDetails && needsFullDescription(baseJob);

  // Request full details once per job (StrictMode-safe: the ref survives the effect re-run).
  const requested = useRef(false);
  useEffect(() => {
    if (!wantsDetails || detailsState || requested.current) return;
    requested.current = true;
    void loadDetails(baseJob);
  }, [wantsDetails, detailsState, loadDetails, baseJob]);

  // Sticky condensed header once the main action row scrolls out of view.
  const scrollRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const [condensed, setCondensed] = useState(false);
  useEffect(() => {
    const root = scrollRef.current;
    const target = actionsRef.current;
    if (!root || !target || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setCondensed(!entry.isIntersecting), { root, threshold: 0 });
    io.observe(target);
    return () => io.disconnect();
  }, []);

  const hasDescription = !!(job.descriptionHtml?.trim() || job.descriptionText.trim());
  const postingUrl = safeHttpUrl(job.url);
  const applyHost = hostname(applyHref(job));

  return (
    <article ref={scrollRef} aria-label={`${job.title} at ${job.company}`} className="scroll-thin relative h-full min-h-0 overflow-y-auto bg-surface">
      {onBack && <BackBar onBack={onBack} label={backLabel} />}

      {/* Condensed header (zero-height sticky wrapper → no layout shift) */}
      <div className={onBack ? 'sticky top-11 z-20 h-0 md:top-0' : 'sticky top-0 z-20 h-0'}>
        <div
          aria-hidden={!condensed}
          className={
            condensed
              ? 'flex items-center gap-3 border-b border-line bg-surface/95 px-5 py-2 shadow-card backdrop-blur sm:px-6'
              : 'hidden'
          }
        >
          <CompanyLogo src={job.companyLogo} name={job.company} size={28} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold text-ink">{job.title}</div>
            <div className="truncate text-xs text-ink-muted">{job.company}</div>
          </div>
          <div className="hidden sm:block">
            <StatusControl job={job} compact />
          </div>
          <ApplyButton job={job} size="sm" label="Apply" />
        </div>
      </div>

      <div className="mx-auto max-w-[880px]">
        {job.jobStatus === 'closed' && (
          <div role="note" className="mx-5 mt-4 flex items-start gap-2 rounded-md bg-warning-soft p-3 text-sm text-warning sm:mx-6">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" aria-hidden />
            The source reports this posting as closed — it may no longer accept applications.
          </div>
        )}

        <DetailsHeader job={job} now={now} actionsRef={actionsRef} />

        <ApplicationInfo job={job} now={now} />

        <DetailSection title="About the job">
          <DescriptionStatus job={baseJob} sourceName={job.sourceName} />
          {job.descriptionTruncated && (
            <div role="note" className="mb-4 flex items-start gap-2 rounded-md border border-line bg-brand-soft p-3 text-sm text-ink">
              <Info className="mt-0.5 h-4 w-4 flex-none text-brand" aria-hidden />
              <span>
                This source only provides a summary — read the full description on the{' '}
                {postingUrl ? <ExternalAnchor href={postingUrl}>original posting</ExternalAnchor> : 'original posting'}.
              </span>
            </div>
          )}
          {hasDescription ? (
            <JobDescription html={job.descriptionHtml} text={job.descriptionText} />
          ) : (
            detailsState?.status !== 'loading' && (
              <p className="text-sm text-ink-muted">
                {job.sourceName} did not provide a description for this job.{' '}
                {postingUrl && (
                  <>
                    Read it on the <ExternalAnchor href={postingUrl}>original posting</ExternalAnchor>.
                  </>
                )}
              </p>
            )
          )}
        </DetailSection>

        <ResponsibilitiesSection job={job} />
        <RequirementsSection job={job} />
        <BenefitsSection job={job} />
        <CompanySection job={job} />
        <AdditionalInfo job={job} now={now} />

        {/* PRD §9.1 — prominent apply at the end of the description */}
        <section aria-label="Apply" className="border-t border-line px-5 py-6 sm:px-6">
          <div className="flex flex-col items-start gap-3 rounded-lg border border-line bg-surface-2 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="font-semibold text-ink">Interested in this role?</div>
              <p className="text-sm text-ink-muted">
                Applications are submitted on {applyHost ?? 'the original website'}. Opening it does not mark the job as applied — use “Mark as applied”
                when you have.
              </p>
            </div>
            <div className="flex flex-none flex-wrap items-center gap-2">
              <ApplyButton job={job} size="lg" label="Apply on Original Website" />
              <CopyLinkButton job={job} />
            </div>
          </div>
          <div className="mt-3">
            <StatusControl job={job} compact menuPlacement="top" />
          </div>
        </section>
      </div>
    </article>
  );
}
