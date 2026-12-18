/**
 * USAJOBS — official job site of the US federal government (Search API).
 * Key: https://developer.usajobs.gov/apirequest/  Docs: https://developer.usajobs.gov/api-reference/get-api-search
 *
 *  GET https://data.usajobs.gov/api/search?Keyword=&LocationName=&DatePosted=&ResultsPerPage=&Page=&RemoteIndicator=
 *      headers: Host: data.usajobs.gov, User-Agent: <registered email>, Authorization-Key: <key>
 *
 * Provenance: PositionTitle, OrganizationName (+DepartmentName), PositionLocation[],
 * PublicationStartDate → postedAt, ApplicationCloseDate → applicationDeadline,
 * PositionRemuneration (USD, RateIntervalCode) → salary, ApplyURI → applyUrl,
 * UserArea.Details: JobSummary/MajorDuties/Requirements/Education/… → description,
 * RemoteIndicator → remote, TeleworkEligible → hybrid (eligible for regular telework
 * while keeping an official duty station), SecurityClearance → metadata + description.
 */
import type { RawJobInput, SalaryPeriod, SourceSearchParams } from '@/lib/types';
import type { AdapterContext, AdapterSearchResult, SourceAdapter } from '@/lib/sources/types';
import {
  bareStateCode,
  cleanText,
  countrySupport,
  dedupeRaw,
  escapeHtml,
  locationQueries,
  onlyRemoteRequested,
  placeText,
  positive,
  searchTerms,
  settleAll,
} from './shared';

const NAME = 'USAJOBS';
const PAGE_SIZE = 250;

interface UsaLocation {
  LocationName?: string;
  CountryCode?: string;
  CountrySubDivisionCode?: string;
  CityName?: string;
  Latitude?: number;
  Longitude?: number;
}
interface UsaRemuneration {
  MinimumRange?: string | number;
  MaximumRange?: string | number;
  RateIntervalCode?: string;
  Description?: string;
}
interface UsaDetails {
  JobSummary?: string;
  WhoMayApply?: { Name?: string; Code?: string };
  LowGrade?: string;
  HighGrade?: string;
  PromotionPotential?: string;
  HiringPath?: string[];
  TotalOpenings?: string;
  AgencyMarketingStatement?: string;
  TravelCode?: string;
  MajorDuties?: string[] | string;
  Education?: string;
  Requirements?: string;
  Evaluations?: string;
  HowToApply?: string;
  WhatToExpectNext?: string;
  RequiredDocuments?: string;
  Benefits?: string;
  OtherInformation?: string;
  KeyRequirements?: string[];
  SecurityClearance?: string;
  DrugTestRequired?: string;
  TeleworkEligible?: boolean | string;
  RemoteIndicator?: boolean | string;
  ServiceType?: string;
}
export interface UsaDescriptor {
  PositionID?: string;
  PositionTitle?: string;
  PositionURI?: string;
  ApplyURI?: string[];
  PositionLocationDisplay?: string;
  PositionLocation?: UsaLocation[];
  OrganizationName?: string;
  DepartmentName?: string;
  JobCategory?: { Name?: string; Code?: string }[];
  JobGrade?: { Code?: string }[];
  PositionSchedule?: { Name?: string; Code?: string }[];
  PositionOfferingType?: { Name?: string; Code?: string }[];
  QualificationSummary?: string;
  PositionRemuneration?: UsaRemuneration[];
  PublicationStartDate?: string;
  ApplicationCloseDate?: string;
  PositionStartDate?: string;
  PositionEndDate?: string;
  UserArea?: { Details?: UsaDetails; IsRadialSearch?: boolean };
}
export interface UsaItem {
  MatchedObjectId?: string;
  MatchedObjectDescriptor?: UsaDescriptor;
}
interface UsaResponse {
  SearchResult?: {
    SearchResultCount?: number;
    SearchResultCountAll?: number;
    SearchResultItems?: UsaItem[];
  };
}

const RATE: Record<string, SalaryPeriod> = {
  PA: 'year',
  'PER YEAR': 'year',
  PM: 'month',
  'PER MONTH': 'month',
  PW: 'week',
  'PER WEEK': 'week',
  PD: 'day',
  'PER DAY': 'day',
  PH: 'hour',
  'PER HOUR': 'hour',
};

function truthy(v: boolean | string | undefined): boolean {
  return v === true || (typeof v === 'string' && /^(true|yes)$/i.test(v.trim()));
}

/** Federal dates come as "2026-12-15T00:00:00.0000" (agency-local, no offset) → keep the calendar date. */
function dateOnly(s?: string): string | null {
  const m = s ? /^(\d{4}-\d{2}-\d{2})/.exec(s) : null;
  return m ? m[1] : null;
}

function section(label: string, body?: string | string[] | null): string {
  if (!body || (Array.isArray(body) && !body.length)) return '';
  const content = Array.isArray(body)
    ? `<ul>${body.map((b) => `<li>${escapeHtml(cleanText(b))}</li>`).join('')}</ul>`
    : `<p>${escapeHtml(body.trim()).replace(/\r?\n/g, '<br>')}</p>`;
  return `<h3>${escapeHtml(label)}</h3>${content}`;
}

export function mapUsaJobsItem(item: UsaItem): RawJobInput | null {
  const d = item.MatchedObjectDescriptor;
  const id = item.MatchedObjectId ?? d?.PositionID;
  const title = cleanText(d?.PositionTitle);
  if (!d || !id || !title || !d.PositionURI) return null;
  const det = d.UserArea?.Details ?? {};

  const rem = (d.PositionRemuneration ?? [])[0];
  const period = rem?.RateIntervalCode ? (RATE[rem.RateIntervalCode.toUpperCase()] ?? null) : null;
  const min = positive(rem?.MinimumRange);
  const max = positive(rem?.MaximumRange);

  const locs = d.PositionLocation ?? [];
  const allUs = locs.length > 0 && locs.every((l) => /^(united states|us|usa)$/i.test((l.CountryCode ?? '').trim()));
  const single = locs.length === 1 ? locs[0] : null;
  const clearance = det.SecurityClearance?.trim() || null;
  const remote = truthy(det.RemoteIndicator) ? 'remote' : truthy(det.TeleworkEligible) ? 'hybrid' : null;

  const html = [
    section('Summary', det.JobSummary),
    section('Duties', det.MajorDuties ?? null),
    section('Qualifications', d.QualificationSummary),
    section('Requirements', det.Requirements),
    section('Key requirements', det.KeyRequirements ?? null),
    section('Education', det.Education),
    section('How you will be evaluated', det.Evaluations),
    section('Benefits', det.Benefits),
    section('How to apply', det.HowToApply),
    section(
      'Other information',
      [
        det.OtherInformation,
        clearance ? `Security clearance: ${clearance}` : null,
        det.DrugTestRequired ? `Drug test required: ${det.DrugTestRequired}` : null,
        det.WhoMayApply?.Name ? `Who may apply: ${det.WhoMayApply.Name}` : null,
      ]
        .filter(Boolean)
        .join('\n') || null,
    ),
  ].join('');

  return {
    externalId: String(id),
    title,
    company: cleanText(d.OrganizationName) || cleanText(d.DepartmentName),
    department: d.DepartmentName && d.DepartmentName !== d.OrganizationName ? cleanText(d.DepartmentName) : null,
    url: d.PositionURI,
    applyUrl: d.ApplyURI?.find((u) => /^https?:\/\//i.test(u)) ?? null,
    companyIndustry: 'Government',
    locations: locs.length ? locs.map((l) => cleanText(l.LocationName)).filter(Boolean) : d.PositionLocationDisplay ? [cleanText(d.PositionLocationDisplay)] : [],
    countryCode: allUs ? 'US' : null,
    city: single?.CityName ? cleanText(single.CityName).split(',')[0] : null,
    state: single?.CountrySubDivisionCode ?? null,
    remote,
    employmentTypes: [...(d.PositionSchedule ?? []).map((s) => s.Name ?? ''), ...(d.PositionOfferingType ?? []).map((s) => s.Name ?? '')].filter(Boolean),
    salary: min !== null || max !== null ? { min, max, currency: 'USD', period, raw: rem?.Description ? cleanText(rem.Description) : null } : null,
    postedAt: dateOnly(d.PublicationStartDate),
    applicationDeadline: dateOnly(d.ApplicationCloseDate),
    descriptionHtml: html || null,
    postedBy: 'employer',
    tags: (d.JobCategory ?? []).map((c) => c.Name ?? '').filter(Boolean),
    metadata: {
      positionId: d.PositionID ?? null,
      grade: [d.JobGrade?.[0]?.Code, det.LowGrade, det.HighGrade].some(Boolean)
        ? `${d.JobGrade?.[0]?.Code ?? ''} ${det.LowGrade ?? ''}${det.HighGrade && det.HighGrade !== det.LowGrade ? `–${det.HighGrade}` : ''}`.trim()
        : null,
      securityClearance: clearance,
      teleworkEligible: det.TeleworkEligible === undefined ? null : truthy(det.TeleworkEligible),
      remoteIndicator: det.RemoteIndicator === undefined ? null : truthy(det.RemoteIndicator),
      whoMayApply: det.WhoMayApply?.Name ?? null,
      hiringPath: det.HiringPath ?? [],
      totalOpenings: det.TotalOpenings ?? null,
      serviceType: det.ServiceType ?? null,
      travel: det.TravelCode ?? null,
    },
  };
}

/** LocationName values: "City, ST" for cities, state names for states, postal codes as-is. */
export function usaLocationNames(params: Pick<SourceSearchParams, 'locations'>): string[] | null {
  const queries = locationQueries(params.locations, ['US']);
  if (!queries.length || queries.some((q) => !q.place)) return null; // whole US (or nothing) → no filter
  return queries.map((q) => {
    const p = q.place!;
    if (p.kind === 'city' && p.stateCode) return `${placeText(p)}, ${bareStateCode(p.stateCode)}`;
    return placeText(p);
  });
}

export const usajobs: SourceAdapter = {
  def: {
    id: 'usajobs',
    name: NAME,
    homepage: 'https://www.usajobs.gov',
    category: 'government',
    method: 'official_api',
    description: 'Official job site of the US federal government — every federal civilian vacancy, with pay, grade and closing date.',
    countries: ['US'],
    remoteOnly: false,
    jobTypes: ['all'],
    capabilities: { keywordSearch: true, locationSearch: true, pagination: true, details: false, salary: true, postedDate: true },
    rateLimit: 'Per-key fair use. One request per title (max 8, 250 results each), cached 1 h.',
    cacheTtlSeconds: 3600,
    timeoutMs: 20000,
    requiresConfig: {
      env: ['USAJOBS_API_KEY', 'USAJOBS_EMAIL'],
      signupUrl: 'https://developer.usajobs.gov/apirequest/',
      note: 'Free key; USAJOBS_EMAIL must be the email address the key was issued to.',
    },
    enabledByDefault: true,
    limitations: [
      'US federal government positions only (including some overseas duty stations).',
      'Many vacancies are restricted to current federal employees or other groups — see "Who may apply".',
    ],
    attribution: 'Data from USAJOBS (US Office of Personnel Management).',
    tested: null,
  },

  isConfigured: (env) => !!env.USAJOBS_API_KEY && !!env.USAJOBS_EMAIL,

  supports(params) {
    return countrySupport(params, ['US'], 'USAJOBS lists US federal government jobs; the selected locations are outside the United States.');
  },

  async search(params: SourceSearchParams, ctx: AdapterContext): Promise<AdapterSearchResult> {
    // Lower-case keys: they replace the HTTP helper's defaults instead of being merged with them
    // (USAJOBS requires the User-Agent to be exactly the registered email address).
    const headers = {
      'user-agent': ctx.env.USAJOBS_EMAIL ?? '',
      'authorization-key': ctx.env.USAJOBS_API_KEY ?? '',
      accept: 'application/json',
    };
    const terms = searchTerms(params, 8, ctx, NAME);
    const locationNames = usaLocationNames(params);
    const pages = await settleAll(
      ctx,
      (terms.length ? terms : ['']).map((t) => () => {
        const u = new URL('https://data.usajobs.gov/api/search');
        if (t) u.searchParams.set('Keyword', t);
        if (locationNames) u.searchParams.set('LocationName', locationNames.join(';'));
        if (params.maxAgeDays) u.searchParams.set('DatePosted', String(Math.min(60, Math.ceil(params.maxAgeDays))));
        if (onlyRemoteRequested(params)) u.searchParams.set('RemoteIndicator', 'True');
        u.searchParams.set('ResultsPerPage', String(PAGE_SIZE));
        u.searchParams.set('Page', String(params.page));
        return ctx.fetchJson<UsaResponse>(u.toString(), { headers, ttlSeconds: 1800 });
      }),
      NAME,
    );
    const jobs: RawJobInput[] = [];
    let hasMore = false;
    for (const p of pages) {
      for (const it of p.SearchResult?.SearchResultItems ?? []) {
        const j = mapUsaJobsItem(it);
        if (j) jobs.push(j);
      }
      if ((p.SearchResult?.SearchResultCountAll ?? 0) > params.page * PAGE_SIZE) hasMore = true;
    }
    const total = pages.length === 1 && terms.length <= 1 ? (pages[0].SearchResult?.SearchResultCountAll ?? null) : null;
    return { jobs: dedupeRaw(jobs), total, hasMore, nextPage: hasMore ? params.page + 1 : null };
  },
};
