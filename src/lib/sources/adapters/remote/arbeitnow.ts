/**
 * Arbeitnow — free public Job Board API (Germany/Europe) and its UK twin.
 * https://www.arbeitnow.com/api/job-board-api?page=N
 * https://www.arbeitnow.co.uk/api/job-board-api?page=N
 * Docs: https://www.arbeitnow.com/blog/job-board-api
 *
 * - Jobs come mostly straight from employer ATSs, newest first (`created_at`),
 *   300 (DE) / 100 (UK) per page; no keyword search, so pages are read until
 *   the date window is covered (with a page cap + warning) and pre-filtered by
 *   title on our side.
 * - `?visa_sponsorship=true` lists jobs flagged as offering visa sponsorship;
 *   membership in that list is used as the structured `visaSponsorship: true`
 *   (absence means "not flagged", never "not offered").
 * - `remote: true` is a structured remote flag; `false` is left unknown
 *   (it does not distinguish on-site from hybrid).
 */
import type { RawJobInput } from '@/lib/types';
import type { AdapterContext, SourceAdapter, SourceDefinition } from '@/lib/sources/types';
import {
  cutoffMs,
  decodeEntities,
  dedupeByExternalId as dedupeRaw,
  errText,
  EUROPE,
  EUROPE_REGIONS,
  filterByTitles,
  isoDate,
  locationsOverlap,
  parseDate,
  str,
  unescapeHtml,
} from './util';

const TTL = 3600;

interface ArbeitnowJob {
  slug?: string;
  company_name?: string;
  title?: string;
  description?: string;
  remote?: boolean;
  url?: string;
  tags?: string[];
  job_types?: string[];
  location?: string;
  created_at?: number;
}

interface ArbeitnowResponse {
  data?: ArbeitnowJob[];
  links?: { next?: string | null };
}

/** Literal English equivalents of Arbeitnow's German job-type labels (unknown labels are kept as-is). */
const JOB_TYPE_EN: Record<string, string> = {
  vollzeit: 'Full-time',
  teilzeit: 'Part-time',
  praktikum: 'Internship',
  ausbildung: 'Apprenticeship',
  'unbefristeter arbeitsvertrag': 'Permanent',
  'befristeter arbeitsvertrag': 'Fixed-term contract',
  werkstudent: 'Working student',
  'working student (werkstudent)': 'Working student',
  freiberuflich: 'Freelance',
  minijob: 'Mini-job (part-time)',
};

/** Experience-level labels Arbeitnow mixes into job_types. */
const LEVEL_EN: Record<string, string> = {
  berufseinstieg: 'Entry level',
  berufserfahren: 'Experienced',
  teamleitung: 'Team lead',
  'no experience required / student': 'No experience required',
  'hilfstätigkeit / student': 'Student',
};

/** Split Arbeitnow job_types into employment types and an experience level. */
export function splitArbeitnowTypes(types: string[]): { employmentTypes: string[]; experienceLevel: string | null } {
  const employment: string[] = [];
  let level: string | null = null;
  for (const raw of types) {
    const t = raw.trim();
    const key = t.toLowerCase();
    if (!t) continue;
    if (LEVEL_EN[key]) {
      level ??= LEVEL_EN[key];
      continue;
    }
    const en = JOB_TYPE_EN[key] ?? t;
    if (!employment.some((e) => e.toLowerCase() === en.toLowerCase())) employment.push(en);
  }
  return { employmentTypes: employment, experienceLevel: level };
}

/** Arbeitnow job → RawJobInput. `countryCode` is set only for single-country endpoints (UK). */
export function mapArbeitnowJob(j: ArbeitnowJob, visaSlugs: Set<string>, countryCode: string | null = null): RawJobInput | null {
  const slug = str(j.slug);
  const title = str(decodeEntities(j.title ?? ''));
  const company = str(decodeEntities(j.company_name ?? ''));
  const url = str(j.url);
  if (!slug || !title || !company || !url) return null;
  const location = str(j.location);
  const { employmentTypes, experienceLevel } = splitArbeitnowTypes(j.job_types ?? []);
  return {
    externalId: slug,
    title,
    company,
    url,
    locations: location ? [location] : [],
    countryCode,
    remote: j.remote === true ? 'remote' : null,
    employmentTypes,
    experienceLevel,
    postedAt: isoDate(j.created_at),
    // The UK feed escapes its HTML twice ("&lt;p&gt;…").
    descriptionHtml: str(unescapeHtml(j.description ?? null)),
    tags: (j.tags ?? []).filter((t) => !!str(t) && t.toLowerCase() !== 'remote'),
    visaSponsorship: visaSlugs.has(slug) ? true : null,
    metadata: { jobTypesRaw: j.job_types ?? [] },
  };
}

interface ArbeitnowConfig {
  def: SourceDefinition;
  base: string;
  /** Max feed pages per search (each page = perPage jobs). */
  maxPages: number;
  /** Pages fetched concurrently (pages are independent: ?page=N). */
  pageConcurrency: number;
  /** ISO2 country the endpoint is dedicated to (UK feed), else null. */
  countryCode: string | null;
  /** Pages of the visa-sponsorship list to read (0 = skip). */
  visaPages: number;
  /** Country codes the feed covers (used by supports()). */
  coverage: Set<string>;
  /** Region ids (from @/lib/geo/regions) that overlap the coverage. */
  coverageRegions: Set<string>;
  /** Human label of the coverage for the "not applicable" reason. */
  coverageLabel: string;
}

async function readVisaSlugs(cfg: ArbeitnowConfig, ctx: AdapterContext): Promise<Set<string>> {
  const slugs = new Set<string>();
  for (let page = 1; page <= cfg.visaPages; page++) {
    try {
      const data = await ctx.fetchJson<ArbeitnowResponse>(`${cfg.base}?visa_sponsorship=true&page=${page}`, { ttlSeconds: TTL });
      for (const j of data?.data ?? []) if (j.slug) slugs.add(j.slug);
      if (!data?.links?.next) break;
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      ctx.warn(`${cfg.def.name}: visa-sponsorship list unavailable (${errText(err)}); sponsorship is inferred from descriptions only.`);
      break;
    }
  }
  return slugs;
}

function createArbeitnow(cfg: ArbeitnowConfig): SourceAdapter {
  return {
    def: cfg.def,
    supports(params) {
      return locationsOverlap(params, cfg.coverage, cfg.coverageRegions)
        ? { ok: true }
        : { ok: false, reason: `${cfg.def.name} only lists jobs in ${cfg.coverageLabel}.` };
    },
    async search(params, ctx) {
      const cutoff = cutoffMs(params, ctx.now);
      const visaP = cfg.visaPages > 0 ? readVisaSlugs(cfg, ctx) : Promise.resolve(new Set<string>());
      const raw: ArbeitnowJob[] = [];
      let reachedEnd = false;
      let pagesRead = 0;
      // Newest first: read pages in small parallel batches until a page reaches
      // jobs older than the window, the feed ends, or the page cap is hit.
      for (let start = 1; start <= cfg.maxPages && !reachedEnd; start += cfg.pageConcurrency) {
        const pages = Array.from({ length: Math.min(cfg.pageConcurrency, cfg.maxPages - start + 1) }, (_, i) => start + i);
        const results = await Promise.all(
          pages.map((page) =>
            ctx
              .fetchJson<ArbeitnowResponse>(`${cfg.base}?page=${page}`, { ttlSeconds: TTL, timeoutMs: 20000 })
              .then((data) => ({ page, data, err: null as unknown }))
              .catch((err: unknown) => ({ page, data: null, err })),
          ),
        );
        for (const r of results) {
          if (!r.data) {
            if (r.page === 1 || ctx.signal.aborted) throw r.err;
            ctx.warn(`${cfg.def.name}: page ${r.page} failed (${errText(r.err)}); showing jobs from the first ${r.page - 1} page(s).`);
            reachedEnd = true;
            break;
          }
          pagesRead = r.page;
          const batch = Array.isArray(r.data.data) ? r.data.data : [];
          let old = false;
          for (const j of batch) {
            const t = parseDate(j.created_at)?.getTime() ?? null;
            if (cutoff !== null && t !== null && t < cutoff) {
              old = true;
              continue;
            }
            raw.push(j);
          }
          if (old || !r.data.links?.next || batch.length === 0) {
            reachedEnd = true;
            break;
          }
        }
      }
      if (!reachedEnd) {
        const oldest = raw.reduce<number | null>((m, j) => {
          const t = parseDate(j.created_at)?.getTime() ?? null;
          return t !== null && (m === null || t < m) ? t : m;
        }, null);
        ctx.warn(
          `${cfg.def.name}: read the newest ${pagesRead} pages (${raw.length} jobs${
            oldest ? `, back to ${new Date(oldest).toISOString().slice(0, 10)}` : ''
          }); older listings in the selected window were not fetched.`,
        );
      }
      const visa = await visaP;
      const jobs = filterByTitles(
        dedupeRaw(raw.map((j) => mapArbeitnowJob(j, visa, cfg.countryCode)).filter((j): j is RawJobInput => !!j)),
        params,
      );
      return { jobs, total: null, hasMore: !reachedEnd };
    },
  };
}

export const arbeitnow = createArbeitnow({
  base: 'https://www.arbeitnow.com/api/job-board-api',
  maxPages: 12,
  pageConcurrency: 3,
  countryCode: null,
  visaPages: 2,
  coverage: EUROPE,
  coverageRegions: EUROPE_REGIONS,
  coverageLabel: 'Germany and other European countries',
  def: {
    id: 'arbeitnow',
    name: 'Arbeitnow',
    homepage: 'https://www.arbeitnow.com',
    category: 'regional',
    method: 'official_api',
    description: 'Jobs in Germany & Europe sourced directly from employer ATSs (Greenhouse, SmartRecruiters, Join, Personio…), with visa-sponsorship flags.',
    countries: ['DE', 'AT', 'CH', 'NL'],
    remoteOnly: false,
    jobTypes: ['all'],
    capabilities: { keywordSearch: false, locationSearch: false, pagination: true, details: false, salary: false, postedDate: true },
    rateLimit: 'Free public API ("please do not abuse"); 300 jobs per page, each page cached for 1 h, at most 12 pages (3 in parallel) + 2 visa pages per search.',
    cacheTtlSeconds: TTL,
    timeoutMs: 30000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: [
      'No keyword search upstream: recent pages (≈1 day per page) are downloaded and filtered on our side; at most 12 pages (about a week) per search.',
      'Many listings are in German; job types are translated literally (e.g. "Unbefristeter Arbeitsvertrag" → Permanent).',
      'Visa sponsorship is marked only for jobs the employer flagged; others are inferred from the description.',
    ],
    attribution: 'Jobs from Arbeitnow (arbeitnow.com) — listings link back to Arbeitnow as requested by the API terms.',
    tested: { date: '2026-12-18', ok: true, note: 'HTTP 200, 300 jobs/page; 7-day window = 12 pages ≈ 3,000 jobs (432 visa-flagged); try-source ok (83 PM/BA, 101 SWE).' },
  },
});

export const arbeitnowUk = createArbeitnow({
  base: 'https://www.arbeitnow.co.uk/api/job-board-api',
  maxPages: 15,
  pageConcurrency: 3,
  countryCode: 'GB',
  visaPages: 0,
  coverage: new Set(['GB']),
  coverageRegions: new Set(['europe', 'uk_ireland', 'emea']),
  coverageLabel: 'the United Kingdom',
  def: {
    id: 'arbeitnow-uk',
    name: 'Arbeitnow UK',
    homepage: 'https://www.arbeitnow.co.uk',
    category: 'regional',
    method: 'official_api',
    description: 'UK jobs sourced directly from employer ATSs via the free Arbeitnow UK Job Board API.',
    countries: ['GB'],
    remoteOnly: false,
    jobTypes: ['all'],
    capabilities: { keywordSearch: false, locationSearch: false, pagination: true, details: false, salary: false, postedDate: true },
    rateLimit: 'Free public API ("please do not abuse"); 100 jobs per page, each page cached for 1 h, at most 15 pages (3 in parallel) per search.',
    cacheTtlSeconds: TTL,
    timeoutMs: 30000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: [
      'No keyword search upstream: the whole feed (about 1,300 jobs covering roughly the last week at test time; up to 15 pages are read) is downloaded and filtered on our side, so the first search after a cache expiry can take ~15 s.',
      'The feed is newest-first except for a few re-dated jobs on its last page; short date windows stop paging early and can miss those.',
      'Job types are often missing in the UK feed.',
    ],
    attribution: 'Jobs from Arbeitnow UK (arbeitnow.co.uk) — listings link back to Arbeitnow.',
    tested: { date: '2026-12-18', ok: true, note: 'HTTP 200, 100 jobs/page; whole feed = 13 pages / 1,292 jobs back to 2026-12-11; try-source ok (51 PM/BA, 47 SWE); supports() rejects non-UK searches.' },
  },
});
