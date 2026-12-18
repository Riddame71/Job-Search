/**
 * Arbetsförmedlingen (Swedish Public Employment Service) — JobTech "JobSearch" API.
 * Open data, no API key required any more (verified 2026-12-18).
 * Docs: https://jobsearch.api.jobtechdev.se/ (Swagger) · https://jobtechdev.se/
 *
 *  GET https://jobsearch.api.jobtechdev.se/search?q=&limit=100&offset=&published-after=<minutes>&remote=true
 *  GET https://jobsearch.api.jobtechdev.se/ad/{id}   (details; search hits already carry the full text)
 *
 * Field provenance: headline → title, employer.name → company, publication_date
 * (Swedish local time, no offset) → postedAt, application_deadline → applicationDeadline,
 * description.text_formatted (HTML) → descriptionHtml, salary_description → salaryText,
 * workplace_model.label (Distans/Hybrid/På plats) → remote, working_hours_type/employment_type/duration → types.
 */
import type { RawJobInput, SourceSearchParams } from '@/lib/types';
import type { AdapterContext, AdapterSearchResult, SourceAdapter } from '@/lib/sources/types';
import { countrySupport, dedupeRaw, onlyRemoteRequested, searchTerms, settleAll, zonedToIso } from './shared';

const BASE = 'https://jobsearch.api.jobtechdev.se';
const PAGE_SIZE = 100;
const NAME = 'Arbetsförmedlingen (JobTech)';
const TZ = 'Europe/Stockholm';

interface JtLabel {
  concept_id?: string | null;
  label?: string | null;
}
interface JtAddress {
  municipality?: string | null;
  region?: string | null;
  country?: string | null;
  country_code?: string | null;
  city?: string | null;
  postcode?: string | null;
  street_address?: string | null;
}
export interface JtHit {
  id: string;
  headline?: string | null;
  webpage_url?: string | null;
  logo_url?: string | null;
  application_deadline?: string | null;
  number_of_vacancies?: number | null;
  description?: { text?: string | null; text_formatted?: string | null } | null;
  employment_type?: JtLabel | null;
  salary_type?: JtLabel | null;
  salary_description?: string | null;
  duration?: JtLabel | null;
  working_hours_type?: JtLabel | null;
  employer?: { name?: string | null; workplace?: string | null; url?: string | null; organization_number?: string | null } | null;
  application_details?: { url?: string | null; via_af?: boolean | null; email?: string | null } | null;
  experience_required?: boolean | null;
  driving_license_required?: boolean | null;
  occupation?: JtLabel | null;
  occupation_group?: JtLabel | null;
  occupation_field?: JtLabel | null;
  workplace_model?: JtLabel | null;
  workplace_address?: JtAddress | null;
  workplace_addresses?: JtAddress[] | null;
  must_have?: { languages?: JtLabel[] } | null;
  publication_date?: string | null;
  last_publication_date?: string | null;
  removed?: boolean | null;
  source_type?: string | null;
}
interface JtSearchResponse {
  total?: { value?: number };
  hits?: JtHit[];
}

/** AF country code 199 / "Sverige" = Sweden. */
function isSweden(a: JtAddress): boolean {
  return a.country_code === '199' || /^sverige$/i.test(a.country ?? '');
}

function addressText(a: JtAddress): string {
  const place = a.city || a.municipality;
  return [place, a.region, a.country].filter((x, i, arr) => !!x && arr.indexOf(x) === i).join(', ');
}

function mapRemote(label?: string | null): RawJobInput['remote'] {
  if (!label) return null;
  if (/distans|remote/i.test(label)) return 'remote';
  if (/hybrid/i.test(label)) return 'hybrid';
  if (/på plats|on.?site/i.test(label)) return 'onsite';
  return null;
}

function mapTypes(h: JtHit): string[] {
  const out = new Set<string>();
  const hours = h.working_hours_type?.label ?? '';
  const emp = h.employment_type?.label ?? '';
  const dur = h.duration?.label ?? '';
  if (/heltid/i.test(hours)) out.add('full_time');
  if (/deltid/i.test(hours)) out.add('part_time');
  if (/sommarjobb|feriejobb|behovsanst|vikariat|säsong/i.test(emp)) out.add('temporary');
  if (/frilans|egenföretag|uppdrag/i.test(emp)) out.add('freelance');
  if (/praktik/i.test(emp)) out.add('internship');
  if (/lärling/i.test(emp)) out.add('apprenticeship');
  if (/månad|vecka|dag|kortare än/i.test(dur) && !/tills vidare/i.test(dur)) out.add('temporary');
  return [...out];
}

export function mapJobTechHit(h: JtHit): RawJobInput | null {
  if (!h?.id || !h.headline || h.removed) return null;
  const addrs = (h.workplace_addresses?.length ? h.workplace_addresses : h.workplace_address ? [h.workplace_address] : []).filter(
    (a) => a && (a.city || a.municipality || a.region || a.country),
  );
  const single = addrs.length === 1 ? addrs[0] : null;
  const allSweden = addrs.length > 0 && addrs.every(isSweden);
  const apply = h.application_details?.url;
  const languages = (h.must_have?.languages ?? []).map((l) => l.label).filter(Boolean);
  return {
    externalId: String(h.id),
    title: h.headline.trim(),
    company: (h.employer?.name ?? h.employer?.workplace ?? '').trim(),
    url: h.webpage_url || `https://arbetsformedlingen.se/platsbanken/annonser/${encodeURIComponent(h.id)}`,
    applyUrl: apply && /^https?:\/\//i.test(apply) ? apply : null,
    companyLogo: h.logo_url ?? null,
    companyWebsite: h.employer?.url ?? null,
    locations: addrs.map(addressText).filter(Boolean),
    countryCode: allSweden ? 'SE' : null,
    city: single ? (single.city || single.municipality || null) : null,
    state: single?.region ?? null,
    postalCode: single?.postcode ?? null,
    remote: mapRemote(h.workplace_model?.label),
    employmentTypes: mapTypes(h),
    salaryText: h.salary_description?.trim() || null,
    postedAt: zonedToIso(h.publication_date, TZ),
    applicationDeadline: zonedToIso(h.application_deadline, TZ),
    descriptionHtml: h.description?.text_formatted || null,
    descriptionText: h.description?.text || null,
    tags: [h.occupation?.label, h.occupation_field?.label].filter((x): x is string => !!x),
    metadata: {
      occupation: h.occupation?.label ?? null,
      occupationGroup: h.occupation_group?.label ?? null,
      numberOfVacancies: h.number_of_vacancies ?? null,
      experienceRequired: h.experience_required ?? null,
      drivingLicenseRequired: h.driving_license_required ?? null,
      salaryType: h.salary_type?.label ?? null,
      requiredLanguages: languages,
      applyViaPlatsbanken: h.application_details?.via_af ?? null,
      sourceType: h.source_type ?? null,
    },
  };
}

export const jobtech: SourceAdapter = {
  def: {
    id: 'jobtech',
    name: NAME,
    homepage: 'https://arbetsformedlingen.se/platsbanken/',
    category: 'government',
    method: 'official_api',
    description: "Sweden's Public Employment Service (Platsbanken) via the open JobTech JobSearch API — full descriptions included.",
    countries: ['SE'],
    remoteOnly: false,
    jobTypes: ['all'],
    capabilities: { keywordSearch: true, locationSearch: false, pagination: true, details: true, salary: false, postedDate: true },
    rateLimit: 'Open data API, no key; fair use. Up to 8 requests per search, 3 in parallel, cached 30 min.',
    cacheTtlSeconds: 1800,
    timeoutMs: 20000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: [
      'Sweden only; most ads are written in Swedish (search Swedish titles too, e.g. "projektledare").',
      'Salary is usually a free-text note ("Fast månadslön"), rarely an amount.',
      'Location filtering below country level happens in the app.',
    ],
    attribution: 'Data: Arbetsförmedlingen / JobTech Development (open data).',
    tested: { date: '2026-12-18', ok: true, note: 'Live: /search with q, limit, published-after, remote verified without an API key.' },
  },

  supports(params) {
    return countrySupport(params, ['SE'], 'Arbetsförmedlingen only lists jobs in Sweden.');
  },

  async search(params: SourceSearchParams, ctx: AdapterContext): Promise<AdapterSearchResult> {
    const terms = searchTerms(params, 8, ctx, NAME);
    const offset = (params.page - 1) * PAGE_SIZE;
    const build = (q: string) => {
      const u = new URL(`${BASE}/search`);
      if (q) u.searchParams.set('q', q);
      u.searchParams.set('limit', String(PAGE_SIZE));
      if (offset) u.searchParams.set('offset', String(Math.min(offset, 2000)));
      if (params.maxAgeDays) u.searchParams.set('published-after', String(Math.ceil(params.maxAgeDays * 1440)));
      if (onlyRemoteRequested(params)) u.searchParams.set('remote', 'true');
      return u.toString();
    };
    const list = terms.length ? terms : [''];
    const pages = await settleAll(
      ctx,
      list.map((q) => () => ctx.fetchJson<JtSearchResponse>(build(q), { headers: { accept: 'application/json' }, ttlSeconds: 900 })),
      NAME,
    );
    const jobs: RawJobInput[] = [];
    let hasMore = false;
    for (const p of pages) {
      for (const h of p.hits ?? []) {
        const j = mapJobTechHit(h);
        if (j) jobs.push(j);
      }
      if ((p.total?.value ?? 0) > offset + PAGE_SIZE && offset + PAGE_SIZE <= 2000) hasMore = true;
    }
    const total = pages.length === 1 && list.length === 1 ? pages[0].total?.value : undefined;
    return { jobs: dedupeRaw(jobs), total: typeof total === 'number' ? total : null, hasMore, nextPage: hasMore ? params.page + 1 : null };
  },

  async details(externalId: string, ctx: AdapterContext): Promise<RawJobInput | null> {
    const hit = await ctx.fetchJson<JtHit>(`${BASE}/ad/${encodeURIComponent(externalId)}`, { ttlSeconds: 3600 });
    return mapJobTechHit(hit);
  },
};
