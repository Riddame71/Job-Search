'use client';
/**
 * Structured job-detail sections (PRD §9): application information,
 * responsibilities, requirements, benefits, company, additional information.
 * Every row renders only when the posting actually provides the information.
 */
import type { ReactNode } from 'react';
import {
  Award,
  Building2,
  CalendarClock,
  Coins,
  ExternalLink,
  FileText,
  Globe,
  GraduationCap,
  Hash,
  Languages,
  Plane,
  Shield,
  Tag,
  UserRound,
  Users,
} from 'lucide-react';
import type { Job } from '@/lib/types';
import { EDUCATION_LABELS, POSTED_BY_LABELS, VISA_LABELS, formatDate, formatDateTime, formatRelative, hostname } from '@/lib/format';
import { Chip } from '@/components/ui/primitives';
import { CompanyLogo } from '@/components/ui/company-logo';
import { CollapsibleList, DetailSection, Evidence, ExternalAnchor, InfoRow } from './DetailBits';
import { isDateOnly, parseCalendarDate, safeHttpUrl, yearsLabel } from './labels';

const ICON = 'h-4 w-4';
const DAY = 86_400_000;

function deadlineNote(iso: string, now: number | null): { text: string; past: boolean } | null {
  if (now === null) return null;
  const d = parseCalendarDate(iso);
  if (!d) return null;
  if (!isDateOnly(iso) && d.getTime() < now) return { text: 'deadline passed', past: true };
  const today = new Date(now);
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const startDeadline = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startDeadline - startToday) / DAY);
  if (days < 0) return { text: 'deadline passed', past: true };
  if (days === 0) return { text: 'today', past: false };
  return { text: days === 1 ? 'tomorrow' : `in ${days} days`, past: false };
}

function formatDeadline(iso: string): string {
  const d = parseCalendarDate(iso);
  if (!d) return formatDate(iso);
  return isDateOnly(iso)
    ? d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
    : formatDateTime(iso);
}

/* ---------------- Application information ---------------- */

export function ApplicationInfo({ job, now }: { job: Job; now: number | null }) {
  const postingUrl = safeHttpUrl(job.url);
  const applyUrl = safeHttpUrl(job.applyUrl);
  const distinctApply = applyUrl && applyUrl !== postingUrl ? applyUrl : null;
  const deadline = job.applicationDeadline ? deadlineNote(job.applicationDeadline, now) : null;
  const visaKnown = job.visa.status !== 'unknown';

  const rows: ReactNode[] = [];
  if (postingUrl) {
    rows.push(
      <InfoRow key="url" icon={<ExternalLink className={ICON} />} label="Original posting">
        <ExternalAnchor href={postingUrl} className="break-all">
          {hostname(postingUrl) ?? postingUrl}
        </ExternalAnchor>
        <span className="text-ink-muted"> · on {job.sourceName}</span>
      </InfoRow>,
    );
  }
  if (distinctApply) {
    rows.push(
      <InfoRow key="apply" icon={<FileText className={ICON} />} label="Application form">
        <ExternalAnchor href={distinctApply} className="break-all">
          {hostname(distinctApply) ?? distinctApply}
        </ExternalAnchor>
      </InfoRow>,
    );
  }
  if (job.applicationDeadline) {
    rows.push(
      <InfoRow key="deadline" icon={<CalendarClock className={ICON} />} label="Application deadline">
        <time dateTime={job.applicationDeadline} className={deadline?.past ? 'text-danger' : undefined}>
          {formatDeadline(job.applicationDeadline)}
        </time>
        {deadline && <span className={deadline.past ? 'font-semibold text-danger' : 'text-ink-muted'}> ({deadline.text})</span>}
      </InfoRow>,
    );
  }
  if (visaKnown) {
    rows.push(
      <InfoRow key="visa" icon={<Plane className={ICON} />} label="Visa sponsorship">
        <span className={job.visa.status === 'offered' ? 'font-semibold text-success' : 'font-semibold text-ink'}>{VISA_LABELS[job.visa.status]}</span>
        {job.visa.origin && (
          <span className="text-xs text-ink-faint">
            {' '}
            · {job.visa.origin === 'structured' ? 'stated by the source' : 'found in the description'}
          </span>
        )}
        <Evidence quotes={job.visa.evidence} />
      </InfoRow>,
    );
  }
  if (job.relocation.value !== null) {
    rows.push(
      <InfoRow key="reloc" icon={<Globe className={ICON} />} label="Relocation">
        {job.relocation.value ? 'Relocation assistance offered' : 'No relocation assistance'}
        <Evidence quotes={[job.relocation.evidence]} />
      </InfoRow>,
    );
  }
  if (job.securityClearance.value !== null) {
    rows.push(
      <InfoRow key="clearance" icon={<Shield className={ICON} />} label="Security clearance">
        {job.securityClearance.value ? 'Security clearance required' : 'No security clearance required'}
        <Evidence quotes={[job.securityClearance.evidence]} />
      </InfoRow>,
    );
  }
  if (job.equity.value !== null) {
    rows.push(
      <InfoRow key="equity" icon={<Coins className={ICON} />} label="Equity">
        {job.equity.value ? 'Equity / stock options offered' : 'No equity offered'}
        <Evidence quotes={[job.equity.evidence]} />
      </InfoRow>,
    );
  }
  if (!rows.length) return null;
  return (
    <DetailSection title="Application information">
      <dl className="-my-2 divide-y divide-line">{rows}</dl>
    </DetailSection>
  );
}

/* ---------------- Responsibilities / Requirements / Benefits ---------------- */

export function ResponsibilitiesSection({ job }: { job: Job }) {
  if (!job.sections.responsibilities.length) return null;
  return (
    <DetailSection title="Responsibilities" aside="Extracted from the description">
      <CollapsibleList items={job.sections.responsibilities} label="responsibilities" />
    </DetailSection>
  );
}

export function RequirementsSection({ job }: { job: Job }) {
  const { requirements, preferred } = job.sections;
  const years = yearsLabel(job.yearsExperienceMin, job.yearsExperienceMax);
  const education = job.education.map((e) => EDUCATION_LABELS[e]);
  const hasAny =
    requirements.length || preferred.length || years || job.noExperienceRequired || education.length || job.skills.length || job.languages.length;
  if (!hasAny) return null;
  return (
    <DetailSection title="Requirements" aside="Extracted from the description">
      <div className="space-y-4">
        {requirements.length > 0 && (
          <div>
            <h3 className="mb-1.5 text-sm font-semibold text-ink">Required qualifications</h3>
            <CollapsibleList items={requirements} label="requirements" />
          </div>
        )}
        {preferred.length > 0 && (
          <div>
            <h3 className="mb-1.5 text-sm font-semibold text-ink">Preferred qualifications</h3>
            <CollapsibleList items={preferred} label="preferred qualifications" />
          </div>
        )}
        {(years || job.noExperienceRequired || education.length > 0 || job.languages.length > 0) && (
          <dl className="divide-y divide-line rounded-md border border-line px-3">
            {(years || job.noExperienceRequired) && (
              <InfoRow icon={<Award className={ICON} />} label="Experience">
                {job.noExperienceRequired ? 'No experience required' : `${years} of experience`}
              </InfoRow>
            )}
            {education.length > 0 && (
              <InfoRow icon={<GraduationCap className={ICON} />} label="Education">
                {education.join(' · ')}
              </InfoRow>
            )}
            {job.languages.length > 0 && (
              <InfoRow icon={<Languages className={ICON} />} label="Languages">
                {job.languages.join(', ')}
              </InfoRow>
            )}
          </dl>
        )}
        {job.skills.length > 0 && (
          <div>
            <h3 className="mb-2 text-sm font-semibold text-ink">Skills mentioned</h3>
            <div className="flex flex-wrap gap-1.5">
              {job.skills.map((s) => (
                <Chip key={s} tone="neutral">
                  {s}
                </Chip>
              ))}
            </div>
          </div>
        )}
      </div>
    </DetailSection>
  );
}

export function BenefitsSection({ job }: { job: Job }) {
  if (!job.sections.benefits.length) return null;
  return (
    <DetailSection title="Benefits" aside="Extracted from the description">
      <CollapsibleList items={job.sections.benefits} label="benefits" />
    </DetailSection>
  );
}

/* ---------------- Company ---------------- */

export function CompanySection({ job }: { job: Job }) {
  const website = safeHttpUrl(job.companyWebsite);
  const description = job.companyDescription?.trim() || null;
  const about = job.sections.about?.trim() || null;
  const facts = [job.companyIndustry, job.companySize, job.companyHeadquarters].filter((x): x is string => !!x?.trim());
  if (!description && !about && !facts.length && !website) return null;
  return (
    <DetailSection title="About the company">
      <div className="flex items-start gap-3">
        <CompanyLogo src={job.companyLogo} name={job.company} size={44} />
        <div className="min-w-0">
          <div className="font-semibold text-ink">{job.company}</div>
          {website && (
            <ExternalAnchor href={website} className="text-sm">
              {hostname(website) ?? website}
            </ExternalAnchor>
          )}
        </div>
      </div>
      {facts.length > 0 && (
        <dl className="mt-3 divide-y divide-line rounded-md border border-line px-3">
          {job.companyIndustry?.trim() && (
            <InfoRow icon={<Building2 className={ICON} />} label="Industry">
              {job.companyIndustry}
            </InfoRow>
          )}
          {job.companySize?.trim() && (
            <InfoRow icon={<Users className={ICON} />} label="Company size">
              {job.companySize}
            </InfoRow>
          )}
          {job.companyHeadquarters?.trim() && (
            <InfoRow icon={<Globe className={ICON} />} label="Headquarters">
              {job.companyHeadquarters}
            </InfoRow>
          )}
        </dl>
      )}
      {description && <p className="mt-3 whitespace-pre-line text-sm leading-6 text-ink">{description}</p>}
      {about && about !== description && (
        <div className="mt-3">
          <h3 className="mb-1 text-sm font-semibold text-ink">From the posting</h3>
          <p className="whitespace-pre-line text-sm leading-6 text-ink">{about}</p>
        </div>
      )}
    </DetailSection>
  );
}

/* ---------------- Additional information ---------------- */

export function AdditionalInfo({ job, now }: { job: Job; now: number | null }) {
  const others = job.sources.filter((s) => !(s.sourceId === job.sourceId && s.externalId === job.externalId));
  const rows: ReactNode[] = [];

  if (job.department?.trim()) {
    rows.push(
      <InfoRow key="dept" icon={<Building2 className={ICON} />} label="Department">
        {job.department}
      </InfoRow>,
    );
  }
  if (job.postedBy !== 'unknown') {
    rows.push(
      <InfoRow key="by" icon={<UserRound className={ICON} />} label="Posted by">
        {POSTED_BY_LABELS[job.postedBy]}
      </InfoRow>,
    );
  }
  if (job.englishSpeaking !== null) {
    rows.push(
      <InfoRow key="en" icon={<Languages className={ICON} />} label="English-speaking">
        {job.englishSpeaking ? 'Yes — posting is in English' : 'No — posting is not in English'}
      </InfoRow>,
    );
  }
  if (job.easyApply) {
    rows.push(
      <InfoRow key="easy" icon={<FileText className={ICON} />} label="Quick apply">
        Supported on {job.sourceName}
      </InfoRow>,
    );
  }
  if (job.tags.length) {
    rows.push(
      <InfoRow key="tags" icon={<Tag className={ICON} />} label="Tags">
        <div className="flex flex-wrap gap-1.5">
          {job.tags.map((t) => (
            <Chip key={t} tone="neutral">
              {t}
            </Chip>
          ))}
        </div>
      </InfoRow>,
    );
  }
  if (others.length) {
    rows.push(
      <InfoRow key="also" icon={<ExternalLink className={ICON} />} label="Also listed on">
        <ul className="space-y-0.5">
          {others.map((s) => {
            const href = safeHttpUrl(s.url);
            return (
              <li key={s.jobId}>
                {href ? <ExternalAnchor href={href}>{s.sourceName}</ExternalAnchor> : <span>{s.sourceName}</span>}
                {s.postedAt && <span className="text-ink-muted"> · posted {formatDate(s.postedAt)}</span>}
              </li>
            );
          })}
        </ul>
      </InfoRow>,
    );
  }
  rows.push(
    <InfoRow key="disc" icon={<CalendarClock className={ICON} />} label="First discovered">
      <time dateTime={job.discoveredAt} title={formatDateTime(job.discoveredAt)}>
        {now !== null ? `${formatRelative(job.discoveredAt, new Date(now))} · ` : ''}
        {formatDate(job.discoveredAt)}
      </time>
      <span className="text-ink-faint"> (by this app)</span>
    </InfoRow>,
  );
  rows.push(
    <InfoRow key="ext" icon={<Hash className={ICON} />} label="Source job ID">
      <span className="break-all font-mono text-xs">{job.externalId}</span>
      <span className="text-ink-muted"> · {job.sourceName}</span>
    </InfoRow>,
  );

  return (
    <DetailSection title="Additional information">
      <dl className="-my-2 divide-y divide-line">{rows}</dl>
    </DetailSection>
  );
}
