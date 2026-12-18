/**
 * Workday public career sites (myworkdayjobs.com "CXS" JSON used by the sites themselves, no key).
 *   Search:  POST https://{tenant}.{wdN}.myworkdayjobs.com/wday/cxs/{tenant}/{site}/jobs
 *            {"appliedFacets":{},"limit":20,"offset":0,"searchText":"<title>"}
 *   Details: GET  https://{tenant}.{wdN}.myworkdayjobs.com/wday/cxs/{tenant}/{site}{externalPath}
 * Board slug format: "tenant|wdN|site".
 *
 * Listing dates are relative ("Posted Today", "Posted 3 Days Ago", "Posted 30+ Days Ago").
 * Exact values are converted to a day-precision date relative to fetch time;
 * "30+ Days Ago" stays null (we only know it is at least 30 days old).
 * details() returns the exact posting start date (`startDate`).
 */
import type { RawJobInput } from '@/lib/types';
import type { AdapterContext, SourceAdapter } from '@/lib/sources/types';
import { titleMatchScore } from '@/lib/search/title-match';
import companies from '@/data/ats/workday.json';
import {
  atsDefinition,
  boardName,
  budgetFor,
  cleanStr,
  employmentTypesFrom,
  fanOut,
  findBoard,
  makeExternalId,
  splitExternalId,
  toIso,
  uniqStrings,
  workplaceFromLabel,
  type AtsBoard,
  type BoardPayload,
  type CompanyEntry,
  type FanOutSpec,
  postedByFor,
} from './shared';

const DEFAULT_BOARDS = companies as CompanyEntry[];
const PAGE_SIZE = 20; // Workday rejects limit > 20
const MAX_PAGES = 3;
const BOARD_TIMEOUT_MS = 9_000;
const DAY_MS = 86_400_000;

export interface WorkdayPosting {
  title: string;
  externalPath: string;
  locationsText?: string | null;
  postedOn?: string | null;
  bulletFields?: string[] | null;
  remoteType?: string | null;
}

interface WorkdayList {
  total?: number;
  jobPostings?: WorkdayPosting[];
}

interface WorkdayDetail {
  jobPostingInfo?: {
    id?: string;
    title?: string;
    jobDescription?: string | null;
    location?: string | null;
    additionalLocations?: string[] | null;
    postedOn?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    timeType?: string | null;
    jobReqId?: string | null;
    remoteType?: string | null;
    externalUrl?: string | null;
    country?: { descriptor?: string | null } | null;
    jobRequisitionLocation?: { descriptor?: string | null; country?: { alpha2Code?: string | null } | null } | null;
  };
  hiringOrganization?: { name?: string | null } | null;
}

export interface WorkdaySlug {
  tenant: string;
  wd: string;
  site: string;
}

export function parseWorkdaySlug(slug: string): WorkdaySlug | null {
  const [tenant, wd, site] = slug.split('|');
  if (!tenant || !wd || !site || !/^wd\d{1,3}$/i.test(wd)) return null;
  return { tenant, wd: wd.toLowerCase(), site };
}

const host = (s: WorkdaySlug) => `https://${s.tenant}.${s.wd}.myworkdayjobs.com`;

/**
 * Parse Workday's relative "postedOn" text.
 * days = exact age in days (0 = today) or null; minDays = lower bound for "N+ Days Ago".
 */
export function parsePostedOn(text: string | null | undefined): { days: number | null; minDays: number | null } {
  const s = cleanStr(text)?.toLowerCase() ?? '';
  if (!s) return { days: null, minDays: null };
  if (/\btoday\b|just posted/.test(s)) return { days: 0, minDays: null };
  if (/\byesterday\b/.test(s)) return { days: 1, minDays: null };
  const plus = s.match(/(\d+)\s*\+\s*days?\s+ago/);
  if (plus) return { days: null, minDays: Number(plus[1]) };
  const exact = s.match(/(\d+)\s*days?\s+ago/);
  if (exact) return { days: Number(exact[1]), minDays: null };
  return { days: null, minDays: null };
}

/** "3 Locations" style summaries are not locations. */
const isLocationCount = (s: string) => /^\d+\s+locations?$/i.test(s.trim());

export function mapWorkdayPosting(p: WorkdayPosting, board: AtsBoard, fetchedAtMs: number): RawJobInput | null {
  const title = cleanStr(p.title);
  const slug = parseWorkdaySlug(board.slug);
  if (!title || !p.externalPath || !slug) return null;
  const posted = parsePostedOn(p.postedOn);
  const locText = cleanStr(p.locationsText);
  const locations = locText && !isLocationCount(locText) ? [locText] : [];
  return {
    externalId: makeExternalId(board.slug, p.externalPath),
    title,
    company: boardName(board),
    url: `${host(slug)}/${slug.site}${p.externalPath}`,
    applyUrl: null,
    locations,
    remote: workplaceFromLabel(p.remoteType),
    postedAt: posted.days !== null ? new Date(fetchedAtMs - posted.days * DAY_MS).toISOString() : null,
    descriptionTruncated: true,
    postedBy: postedByFor(board),
    metadata: {
      ats: 'workday',
      board: board.slug,
      ...(p.postedOn ? { postedOnText: p.postedOn } : {}),
      ...(posted.days !== null ? { postedAtPrecision: 'day' } : {}),
      ...(posted.minDays !== null ? { postedAtNote: `Posted at least ${posted.minDays} days ago (exact date not published in the listing)` } : {}),
      ...(locText && isLocationCount(locText) ? { locationsSummary: locText } : {}),
      ...(p.bulletFields?.length ? { reqId: p.bulletFields[0] } : {}),
    },
  };
}

export function mapWorkdayDetail(d: WorkdayDetail, board: AtsBoard, externalPath: string): RawJobInput | null {
  const info = d.jobPostingInfo;
  const slug = parseWorkdaySlug(board.slug);
  const title = cleanStr(info?.title);
  if (!info || !title || !slug) return null;
  const locations = uniqStrings([info.location, ...(info.additionalLocations ?? [])].filter((l) => l && !isLocationCount(l)));
  const cc = cleanStr(info.jobRequisitionLocation?.country?.alpha2Code)?.toUpperCase();
  return {
    externalId: makeExternalId(board.slug, externalPath),
    title,
    company: boardName(board, d.hiringOrganization?.name),
    url: cleanStr(info.externalUrl) ?? `${host(slug)}/${slug.site}${externalPath}`,
    applyUrl: null,
    locations,
    countryCode: cc && /^[A-Z]{2}$/.test(cc) && locations.length <= 1 ? cc : null,
    remote: workplaceFromLabel(info.remoteType),
    employmentTypes: employmentTypesFrom([info.timeType]),
    // startDate is the posting start (publication) date.
    postedAt: toIso(info.startDate),
    applicationDeadline: toIso(info.endDate),
    descriptionHtml: info.jobDescription ?? null,
    postedBy: postedByFor(board),
    metadata: {
      ats: 'workday',
      board: board.slug,
      postedAtPrecision: 'day',
      ...(info.jobReqId ? { reqId: info.jobReqId } : {}),
      ...(info.postedOn ? { postedOnText: info.postedOn } : {}),
    },
  };
}

async function searchBoard(board: AtsBoard, term: string, ctx: AdapterContext): Promise<BoardPayload<WorkdayPosting>> {
  const slug = parseWorkdaySlug(board.slug);
  if (!slug) throw new Error('Invalid Workday board');
  const url = `${host(slug)}/wday/cxs/${slug.tenant}/${slug.site}/jobs`;
  const jobs: WorkdayPosting[] = [];
  let total = 0;
  let offset = 0;
  let lowRelevance = false;
  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await ctx.fetchJson<WorkdayList>(url, {
      method: 'POST',
      json: { appliedFacets: {}, limit: PAGE_SIZE, offset, searchText: term },
      timeoutMs: BOARD_TIMEOUT_MS,
      retries: 0,
    });
    if (!data || !Array.isArray(data.jobPostings)) throw new Error('Unexpected response');
    if (page === 0) total = data.total ?? 0; // later pages may report 0
    const items = data.jobPostings.filter((p) => p && p.title && p.externalPath);
    jobs.push(
      ...items.map((p) => ({
        title: p.title,
        externalPath: p.externalPath,
        locationsText: p.locationsText ?? null,
        postedOn: p.postedOn ?? null,
        bulletFields: p.bulletFields ?? null,
        remoteType: p.remoteType ?? null,
      })),
    );
    offset += data.jobPostings.length;
    if (data.jobPostings.length < PAGE_SIZE || offset >= total) break;
    // Results are relevance-ranked: stop paging once a page is mostly unrelated titles.
    if (term) {
      const related = items.filter((p) => titleMatchScore(p.title, [term], { related: false, exact: false }) > 0).length;
      if (related < items.length / 4) {
        lowRelevance = true;
        break;
      }
    }
  }
  return { jobs, total, truncated: offset < total && !lowRelevance };
}

const def = atsDefinition({
  id: 'workday',
  name: 'Workday',
  homepage: 'https://www.workday.com',
  description: `Direct employer vacancies from ${DEFAULT_BOARDS.length} large employers' Workday career sites (myworkdayjobs.com), plus your custom boards.`,
  capabilities: { keywordSearch: true, locationSearch: false, pagination: false, details: true, salary: false, postedDate: true },
  rateLimit: 'Public career-site JSON (no key). Keyword results cached 30 minutes per company and title; ≤ 8 concurrent requests per host.',
  timeoutMs: 42_000,
  limitations: [
    `Searches the ${DEFAULT_BOARDS.length} built-in employers plus custom boards from Settings — not every Workday customer.`,
    'Up to 60 most relevant keyword matches per employer and title are checked.',
    'Listing dates are relative (day precision); "30+ days ago" postings have no exact date until opened.',
    'Descriptions, all locations and the exact posting date load when a job is opened.',
  ],
  tested: { date: '2026-12-18', ok: true, note: "67 tenants: 'product manager|business analyst' → 550 matches in 29.7s, 'software engineer' → 796 matches in 20.5s; details() (startDate) verified." },
});

export const spec: FanOutSpec<WorkdayPosting> = {
  ats: 'workday',
  label: 'Workday',
  queryMode: 'term',
  maxTerms: 5,
  budgetMs: budgetFor(def),
  load: (board, term, ctx) => searchBoard(board, term ?? '', ctx),
  jobKey: (p) => p.externalPath,
  title: (p) => p.title,
  publishedAtMs: (p, fetchedAtMs) => {
    const { days } = parsePostedOn(p.postedOn);
    return days === null ? null : fetchedAtMs - days * DAY_MS;
  },
  minAgeDays: (p) => parsePostedOn(p.postedOn).minDays,
  map: (p, board, _meta, fetchedAtMs) => mapWorkdayPosting(p, board, fetchedAtMs),
};

export const workday: SourceAdapter = {
  def,
  companyCount: DEFAULT_BOARDS.length,
  async search(params, ctx) {
    const { jobs } = await fanOut(spec, DEFAULT_BOARDS, params, ctx);
    return { jobs, total: null, hasMore: false };
  },
  async details(externalId, ctx) {
    const parts = splitExternalId(externalId);
    if (!parts || !parts.id.startsWith('/')) return null;
    const board = findBoard(DEFAULT_BOARDS, parts.slug);
    const slug = parseWorkdaySlug(board.slug);
    if (!slug) return null;
    // externalPath is used as a URL path: reject traversal or query injection.
    if (/\.\.|[?#\s]/.test(parts.id)) return null;
    const d = await ctx.fetchJson<WorkdayDetail>(`${host(slug)}/wday/cxs/${slug.tenant}/${slug.site}${parts.id}`, {
      timeoutMs: 12_000,
      ttlSeconds: 900,
    });
    return mapWorkdayDetail(d, board, parts.id);
  },
};
