/**
 * Job details helpers: when to fetch full details, from which source copy,
 * how to merge them into the listed job, and how to resolve a selected id.
 * OWNER: search-engine agent (L2).  Pure, client-safe.
 */
import type { DetailsState } from '@/store/types';
import type { Job, SourceRef, TrackerRecord } from '@/lib/types';
import type { SourceInfo } from '@/lib/sources/types';
import { lookupTrackerRecord } from '@/lib/storage/tracker';

/** The listed description is missing or only a snippet. */
export function needsDetails(job: Job): boolean {
  return !(job.descriptionText ?? '').trim() || job.descriptionTruncated === true;
}

/** First source copy of the job whose adapter implements details(). */
export function pickDetailsSource(job: Job, sources: SourceInfo[]): Pick<SourceRef, 'sourceId' | 'externalId'> | null {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const refs: Pick<SourceRef, 'sourceId' | 'externalId'>[] = job.sources?.length ? job.sources : [{ sourceId: job.sourceId, externalId: job.externalId }];
  // Prefer the primary copy, then the others in order.
  const ordered = [...refs].sort((a, b) => (a.sourceId === job.sourceId ? -1 : b.sourceId === job.sourceId ? 1 : 0));
  for (const r of ordered) {
    if (r.externalId && byId.get(r.sourceId)?.capabilities?.details) return { sourceId: r.sourceId, externalId: r.externalId };
  }
  return null;
}

function nonEmpty<T>(base: T[] | undefined, extra: T[] | undefined): T[] {
  return base?.length ? base : (extra ?? []);
}

function unionStrings(a: string[] | undefined, b: string[] | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of [...(a ?? []), ...(b ?? [])]) {
    const k = v.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out;
}

/**
 * Merge the source's full details into the listed job. Identity (id, allIds,
 * sources, discoveredAt, url) stays the listed job's so tracker matching and
 * selection keep working; facts only fill gaps or replace snippets.
 */
export function enrichJob(base: Job, detailed: Job): Job {
  const baseDesc = base.descriptionText ?? '';
  const detDesc = detailed.descriptionText ?? '';
  const useDetailedDescription = !!detDesc.trim() && (base.descriptionTruncated || !baseDesc.trim() || detDesc.length >= baseDesc.length);
  const hasSections = (j: Job) =>
    !!j.sections && (j.sections.responsibilities.length > 0 || j.sections.requirements.length > 0 || j.sections.benefits.length > 0 || j.sections.preferred.length > 0 || !!j.sections.about);
  return {
    ...base,
    companyLogo: base.companyLogo ?? detailed.companyLogo,
    companyWebsite: base.companyWebsite ?? detailed.companyWebsite,
    companyDescription: base.companyDescription ?? detailed.companyDescription,
    companyIndustry: base.companyIndustry ?? detailed.companyIndustry,
    companySize: base.companySize ?? detailed.companySize,
    companyHeadquarters: base.companyHeadquarters ?? detailed.companyHeadquarters,
    department: base.department ?? detailed.department,
    locationText: base.locationText || detailed.locationText,
    locations: nonEmpty(base.locations, detailed.locations),
    remoteType: base.remoteType !== 'unknown' ? base.remoteType : detailed.remoteType,
    remoteScope: base.remoteScope?.type !== 'unknown' ? base.remoteScope : detailed.remoteScope,
    employmentTypes: nonEmpty(base.employmentTypes, detailed.employmentTypes),
    experienceLevel: base.experienceLevel ?? detailed.experienceLevel,
    experienceLevelOrigin: base.experienceLevel ? base.experienceLevelOrigin : detailed.experienceLevelOrigin,
    yearsExperienceMin: base.yearsExperienceMin ?? detailed.yearsExperienceMin,
    yearsExperienceMax: base.yearsExperienceMax ?? detailed.yearsExperienceMax,
    noExperienceRequired: base.noExperienceRequired || detailed.noExperienceRequired,
    salary: base.salary ?? detailed.salary,
    postedAt: base.postedAt ?? detailed.postedAt,
    updatedAt: base.updatedAt ?? detailed.updatedAt,
    applicationDeadline: base.applicationDeadline ?? detailed.applicationDeadline,
    visa: base.visa?.status !== 'unknown' ? base.visa : detailed.visa,
    relocation: base.relocation?.value !== null ? base.relocation : detailed.relocation,
    securityClearance: base.securityClearance?.value !== null ? base.securityClearance : detailed.securityClearance,
    equity: base.equity?.value !== null ? base.equity : detailed.equity,
    education: nonEmpty(base.education, detailed.education),
    languages: nonEmpty(base.languages, detailed.languages),
    englishSpeaking: base.englishSpeaking ?? detailed.englishSpeaking,
    descriptionHtml: useDetailedDescription ? (detailed.descriptionHtml ?? null) : base.descriptionHtml,
    descriptionText: useDetailedDescription ? detDesc : baseDesc,
    descriptionTruncated: useDetailedDescription ? !!detailed.descriptionTruncated : base.descriptionTruncated,
    sections: hasSections(detailed) && (useDetailedDescription || !hasSections(base)) ? detailed.sections : base.sections,
    skills: unionStrings(base.skills, detailed.skills),
    tags: unionStrings(base.tags, detailed.tags),
    postedBy: base.postedBy !== 'unknown' ? base.postedBy : detailed.postedBy,
    easyApply: base.easyApply ?? detailed.easyApply,
    jobStatus: detailed.jobStatus !== 'unknown' ? detailed.jobStatus : base.jobStatus,
    applyUrl: base.applyUrl ?? detailed.applyUrl,
    metadata: { ...(detailed.metadata ?? {}), ...(base.metadata ?? {}) },
  };
}

/**
 * Resolve a selected id: details-enriched copy, else the listed job (matching
 * merged ids), else the tracker snapshot, else the last known snapshot.
 */
export function resolveJobById(
  id: string | null,
  jobs: Job[],
  details: Record<string, DetailsState>,
  tracker: Record<string, TrackerRecord>,
  snapshot: Job | null,
): Job | null {
  if (!id) return null;
  const listed = jobs.find((x) => x.id === id) ?? jobs.find((x) => x.allIds?.includes(id));
  const enriched = details[id]?.job ?? (listed ? details[listed.id]?.job : undefined);
  if (enriched) return enriched;
  if (listed) return listed;
  const rec = tracker[id] ?? lookupTrackerRecord(tracker, { id, allIds: [id], url: '' });
  if (rec) return rec.job;
  if (snapshot && (snapshot.id === id || snapshot.allIds?.includes(id))) return snapshot;
  return null;
}
