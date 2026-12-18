/**
 * normalizeJob(): RawJobInput → Job.  OWNER: normalization agent (L1b).
 * TEMPORARY STUB — minimal mapping so the pipeline runs end-to-end.
 * Must never fabricate values: unknown → null / [] / 'unknown'.
 */
import type { Job, RawJobInput } from '@/lib/types';
import type { SourceDefinition } from '@/lib/sources/types';

function toIso(v: string | number | Date | null | undefined): string | null {
  if (v === null || v === undefined || v === '') return null;
  const d = typeof v === 'number' ? new Date(v < 1e12 ? v * 1000 : v) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function normalizeJob(raw: RawJobInput, def: SourceDefinition, now: Date): Job {
  const id = `${def.id}:${raw.externalId}`;
  const text = raw.descriptionText ?? (raw.descriptionHtml ?? '').replace(/<[^>]+>/g, ' ');
  const locs = raw.locations ?? [];
  return {
    id,
    sourceId: def.id,
    sourceName: def.name,
    externalId: raw.externalId,
    title: raw.title.trim(),
    company: raw.company.trim(),
    companyLogo: raw.companyLogo ?? null,
    companyWebsite: raw.companyWebsite ?? null,
    companyDescription: raw.companyDescription ?? null,
    companyIndustry: raw.companyIndustry ?? null,
    companySize: raw.companySize ?? null,
    companyHeadquarters: raw.companyHeadquarters ?? null,
    department: raw.department ?? null,
    locationText: locs.join(' · ') || (raw.remote === 'remote' ? 'Remote' : ''),
    locations: locs.map((l) => ({
      raw: l, city: null, county: null, state: null, stateCode: null, country: null,
      countryCode: raw.countryCode ?? null, postalCode: null, isRemote: /remote/i.test(l),
    })),
    remoteType: raw.remote ?? 'unknown',
    remoteScope: { type: 'unknown', countries: [], regions: [], raw: raw.remoteScopeText ?? null },
    employmentTypes: [],
    experienceLevel: null,
    experienceLevelOrigin: null,
    yearsExperienceMin: null,
    yearsExperienceMax: null,
    noExperienceRequired: false,
    salary: null,
    postedAt: toIso(raw.postedAt),
    updatedAt: toIso(raw.updatedAt),
    discoveredAt: now.toISOString(),
    applicationDeadline: toIso(raw.applicationDeadline),
    visa: { status: 'unknown', evidence: [], origin: null },
    relocation: { value: null, evidence: null },
    securityClearance: { value: null, evidence: null },
    equity: { value: null, evidence: null },
    education: [],
    languages: [],
    englishSpeaking: null,
    descriptionHtml: raw.descriptionHtml ?? null,
    descriptionText: text,
    descriptionTruncated: !!raw.descriptionTruncated,
    sections: { responsibilities: [], requirements: [], preferred: [], benefits: [], about: null },
    skills: [],
    tags: raw.tags ?? [],
    postedBy: raw.postedBy ?? 'unknown',
    easyApply: raw.easyApply ?? null,
    jobStatus: 'open',
    url: raw.url,
    applyUrl: raw.applyUrl ?? null,
    sources: [{ sourceId: def.id, sourceName: def.name, jobId: id, externalId: raw.externalId, url: raw.url, applyUrl: raw.applyUrl ?? null, postedAt: toIso(raw.postedAt) }],
    allIds: [id],
    metadata: raw.metadata ?? {},
  };
}
