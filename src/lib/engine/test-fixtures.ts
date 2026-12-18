/**
 * Test helpers: builds complete, valid Job / LocationSelection objects.
 * Used by unit tests only (never imported by app code).  OWNER: L2.
 */
import type { Job, JobLocation, LocationSelection, SourceSearchResponse } from '@/lib/types';
import type { SourceInfo } from '@/lib/sources/types';

export function makeLocation(p: Partial<JobLocation> = {}): JobLocation {
  return {
    raw: p.raw ?? [p.city, p.state, p.country].filter(Boolean).join(', '),
    city: null,
    county: null,
    state: null,
    stateCode: null,
    country: null,
    countryCode: null,
    postalCode: null,
    isRemote: false,
    ...p,
  };
}

export function makeJob(p: Partial<Job> & { externalId?: string; sourceId?: string } = {}): Job {
  const sourceId = p.sourceId ?? 'test-source';
  const externalId = p.externalId ?? Math.random().toString(36).slice(2, 10);
  const id = p.id ?? `${sourceId}:${externalId}`;
  const url = p.url ?? `https://jobs.example.com/${sourceId}/${externalId}`;
  const sourceName = p.sourceName ?? sourceId;
  const postedAt = p.postedAt === undefined ? null : p.postedAt;
  const base: Job = {
    id,
    sourceId,
    sourceName,
    externalId,
    title: 'Product Manager',
    company: 'Acme',
    companyLogo: null,
    companyWebsite: null,
    companyDescription: null,
    companyIndustry: null,
    companySize: null,
    companyHeadquarters: null,
    department: null,
    locationText: '',
    locations: [],
    remoteType: 'unknown',
    remoteScope: { type: 'unknown', countries: [], regions: [], raw: null },
    employmentTypes: [],
    experienceLevel: null,
    experienceLevelOrigin: null,
    yearsExperienceMin: null,
    yearsExperienceMax: null,
    noExperienceRequired: false,
    salary: null,
    postedAt,
    updatedAt: null,
    discoveredAt: '2026-12-18T00:00:00.000Z',
    applicationDeadline: null,
    visa: { status: 'unknown', evidence: [], origin: null },
    relocation: { value: null, evidence: null },
    securityClearance: { value: null, evidence: null },
    equity: { value: null, evidence: null },
    education: [],
    languages: [],
    englishSpeaking: null,
    descriptionHtml: null,
    descriptionText: '',
    descriptionTruncated: false,
    sections: { responsibilities: [], requirements: [], preferred: [], benefits: [], about: null },
    skills: [],
    tags: [],
    postedBy: 'unknown',
    easyApply: null,
    jobStatus: 'open',
    url,
    applyUrl: null,
    sources: [],
    allIds: [],
    metadata: {},
  };
  const job: Job = { ...base, ...p, id, sourceId, sourceName, externalId, url, postedAt };
  if (!p.sources) {
    job.sources = [{ sourceId, sourceName, jobId: id, externalId, url, applyUrl: job.applyUrl, postedAt: job.postedAt }];
  }
  if (!p.allIds) job.allIds = [id];
  if (!p.locationText && job.locations.length) job.locationText = job.locations.map((l) => l.raw).join(' · ');
  return job;
}

export function makeSelection(p: Partial<LocationSelection> & Pick<LocationSelection, 'id' | 'kind'>): LocationSelection {
  return {
    label: p.name ?? p.id,
    name: p.name ?? p.id,
    subtype: null,
    countryCode: null,
    countryName: null,
    stateCode: null,
    stateName: null,
    county: null,
    city: null,
    postalCode: null,
    regionId: null,
    countryCodes: p.countryCode ? [p.countryCode] : [],
    lat: null,
    lon: null,
    ...p,
  };
}

export function makeSource(p: Partial<SourceInfo> & Pick<SourceInfo, 'id'>): SourceInfo {
  return {
    name: p.id,
    homepage: `https://${p.id}.example`,
    category: 'international',
    method: 'official_api',
    description: `${p.id} test source`,
    countries: 'global',
    remoteOnly: false,
    jobTypes: ['all'],
    capabilities: { keywordSearch: true, locationSearch: true, pagination: true, details: false, salary: false, postedDate: true },
    rateLimit: 'n/a',
    cacheTtlSeconds: 600,
    timeoutMs: 10_000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: [],
    configured: true,
    ...p,
    tested: p.tested ?? null,
  };
}

/** A successful source response with the given jobs. */
export function okResponse(sourceId: string, jobs: Job[], p: Partial<SourceSearchResponse> = {}): SourceSearchResponse {
  return {
    sourceId,
    status: 'ok',
    jobs,
    total: null,
    hasMore: false,
    nextPage: null,
    fetchedAt: '2026-12-18T12:00:00.000Z',
    cached: false,
    durationMs: 5,
    error: null,
    warnings: [],
    requests: 1,
    ...p,
  };
}
