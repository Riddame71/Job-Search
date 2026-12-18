/**
 * SmartRecruiters public Posting API (no key).
 *   Search: GET https://api.smartrecruiters.com/v1/companies/{companyId}/postings?q="<title>"&limit=100&offset=N
 *   Single: GET https://api.smartrecruiters.com/v1/companies/{companyId}/postings/{postingId}
 * Large employers have thousands of postings, so this adapter uses the
 * upstream keyword search per title (quoted phrase; results are sorted by
 * `releasedDate`, newest first) and pages until the maxAgeDays cut-off.
 * The list has no description: details() loads the job ad sections.
 */
import type { RawJobInput } from '@/lib/types';
import type { AdapterContext, SourceAdapter } from '@/lib/sources/types';
import companies from '@/data/ats/smartrecruiters.json';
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
  toMs,
  uniqStrings,
  type AtsBoard,
  type BoardPayload,
  type CompanyEntry,
  type FanOutSpec,
  type QueryPlan,
  postedByFor,
  joinPlace,
} from './shared';

const DEFAULT_BOARDS = companies as CompanyEntry[];
const API = 'https://api.smartrecruiters.com/v1/companies';
const PAGE_SIZE = 100;
const MAX_PAGES = 3;
const BOARD_TIMEOUT_MS = 9_000;

interface Labeled {
  id?: string | null;
  label?: string | null;
}

export interface SmartRecruitersPosting {
  id: string;
  name: string;
  refNumber?: string | null;
  company?: { identifier?: string | null; name?: string | null } | null;
  releasedDate?: string | null;
  location?: {
    city?: string | null;
    region?: string | null;
    country?: string | null;
    postalCode?: string | null;
    remote?: boolean | null;
    hybrid?: boolean | null;
    fullLocation?: string | null;
  } | null;
  industry?: Labeled | null;
  department?: Labeled | null;
  function?: Labeled | null;
  typeOfEmployment?: Labeled | null;
  experienceLevel?: Labeled | null;
  language?: { code?: string | null } | null;
  /** Details only. */
  postingUrl?: string | null;
  applyUrl?: string | null;
  jobAd?: { sections?: Record<string, { title?: string | null; text?: string | null } | null> | null } | null;
}

interface SrList {
  totalFound?: number;
  content?: SmartRecruitersPosting[];
}

const label = (l?: Labeled | null) => cleanStr(l?.label);

export function projectSrPosting(p: SmartRecruitersPosting): SmartRecruitersPosting {
  return {
    id: p.id,
    name: p.name,
    refNumber: p.refNumber ?? null,
    company: p.company ? { identifier: p.company.identifier ?? null, name: p.company.name ?? null } : null,
    releasedDate: p.releasedDate ?? null,
    location: p.location
      ? {
          city: p.location.city ?? null,
          region: p.location.region ?? null,
          country: p.location.country ?? null,
          postalCode: p.location.postalCode ?? null,
          remote: p.location.remote ?? null,
          hybrid: p.location.hybrid ?? null,
          fullLocation: p.location.fullLocation ?? null,
        }
      : null,
    industry: p.industry ? { label: p.industry.label ?? null } : null,
    department: p.department ? { label: p.department.label ?? null } : null,
    function: p.function ? { label: p.function.label ?? null } : null,
    typeOfEmployment: p.typeOfEmployment ? { label: p.typeOfEmployment.label ?? null } : null,
    experienceLevel: p.experienceLevel ? { id: p.experienceLevel.id ?? null, label: p.experienceLevel.label ?? null } : null,
    language: p.language?.code ? { code: p.language.code } : null,
  };
}

/** Job ad sections in reading order. */
const SECTION_ORDER = ['companyDescription', 'jobDescription', 'qualifications', 'additionalInformation'];

function sectionsHtml(p: SmartRecruitersPosting): string | null {
  const sections = p.jobAd?.sections ?? {};
  const keys = [...SECTION_ORDER, ...Object.keys(sections).filter((k) => !SECTION_ORDER.includes(k))];
  const html = keys
    .map((k) => sections[k])
    .filter((s): s is { title?: string | null; text?: string | null } => !!s?.text)
    .map((s) => `${s.title ? `<h3>${s.title}</h3>` : ''}${s.text}`)
    .join('\n');
  return html || null;
}

export function mapSrPosting(p: SmartRecruitersPosting, board: AtsBoard): RawJobInput | null {
  const title = cleanStr(p.name);
  if (!title || !p.id) return null;
  const companyId = cleanStr(p.company?.identifier) ?? board.slug;
  const loc = p.location ?? {};
  // fullLocation can contain empty parts ("Manchester, , United Kingdom").
  const full = joinPlace((loc.fullLocation ?? '').split(',')) || joinPlace([loc.city, loc.region, loc.country?.toUpperCase()]);
  const country = cleanStr(loc.country)?.toUpperCase();
  const html = sectionsHtml(p);
  const remote = loc.remote === true ? 'remote' : loc.hybrid === true ? 'hybrid' : null;
  const exp = p.experienceLevel?.id === 'not_applicable' ? null : label(p.experienceLevel);
  return {
    externalId: makeExternalId(board.slug, p.id),
    title,
    company: boardName(board, p.company?.name),
    url: cleanStr(p.postingUrl) ?? `https://jobs.smartrecruiters.com/${encodeURIComponent(companyId)}/${p.id}`,
    applyUrl: cleanStr(p.applyUrl),
    companyIndustry: label(p.industry),
    department: label(p.department) ?? label(p.function),
    locations: uniqStrings([full]),
    countryCode: country && /^[A-Z]{2}$/.test(country) ? country : null,
    city: cleanStr(loc.city),
    state: cleanStr(loc.region),
    postalCode: cleanStr(loc.postalCode),
    remote,
    employmentTypes: employmentTypesFrom([label(p.typeOfEmployment)]),
    experienceLevel: exp,
    postedAt: toMs(p.releasedDate) !== null ? p.releasedDate : null,
    descriptionHtml: html,
    // The search listing carries no description; the UI loads it via details().
    descriptionTruncated: !html,
    postedBy: postedByFor(board),
    tags: uniqStrings([label(p.function)]),
    metadata: {
      ats: 'smartrecruiters',
      board: board.slug,
      ...(p.refNumber ? { refNumber: p.refNumber } : {}),
      ...(p.language?.code ? { language: p.language.code } : {}),
    },
  };
}

async function searchBoard(board: AtsBoard, term: string, ctx: AdapterContext, plan: QueryPlan): Promise<BoardPayload<SmartRecruitersPosting>> {
  const jobs: SmartRecruitersPosting[] = [];
  let total = 0;
  let offset = 0;
  let reachedCutoff = false;
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = term ? `&q=${encodeURIComponent(`"${term}"`)}` : '';
    const data = await ctx.fetchJson<SrList>(
      `${API}/${encodeURIComponent(board.slug)}/postings?limit=${PAGE_SIZE}&offset=${offset}${q}`,
      { timeoutMs: BOARD_TIMEOUT_MS, retries: 0 },
    );
    if (!data || !Array.isArray(data.content)) throw new Error('Unexpected response');
    total = data.totalFound ?? 0;
    jobs.push(...data.content.map(projectSrPosting));
    offset += data.content.length;
    if (!data.content.length || offset >= total) break;
    // Results are newest first: stop once the oldest posting on this page is outside the window.
    const oldest = toMs(data.content[data.content.length - 1]?.releasedDate);
    if (plan.cutoffMs !== null && oldest !== null && oldest < plan.cutoffMs) {
      reachedCutoff = true;
      break;
    }
  }
  const truncated = offset < total && !reachedCutoff;
  return { jobs, total, truncated, companyName: jobs.find((j) => j.company?.name)?.company?.name ?? null };
}

const def = atsDefinition({
  id: 'smartrecruiters',
  name: 'SmartRecruiters',
  homepage: 'https://www.smartrecruiters.com',
  description: `Direct employer vacancies from ${DEFAULT_BOARDS.length} large employers hiring through SmartRecruiters, plus your custom boards.`,
  capabilities: { keywordSearch: true, locationSearch: false, pagination: false, details: true, salary: false, postedDate: true },
  rateLimit: 'Public Posting API (no key). Keyword results cached 30 minutes per company and title; ≤ 8 concurrent requests.',
  timeoutMs: 40_000,
  limitations: [
    `Searches the ${DEFAULT_BOARDS.length} built-in companies plus custom boards from Settings — not every SmartRecruiters customer.`,
    'Up to 300 newest keyword matches per company and title are checked; descriptions load when a job is opened.',
    'Salary is not provided as structured data.',
  ],
  tested: { date: '2026-12-18', ok: true, note: "61 companies: 'product manager|business analyst' → 119 jobs in 5.1s, 'software engineer' → 169 jobs in 2.7s; details() verified." },
});

export const spec: FanOutSpec<SmartRecruitersPosting> = {
  ats: 'smartrecruiters',
  label: 'SmartRecruiters',
  queryMode: 'term',
  maxTerms: 6,
  budgetMs: budgetFor(def),
  load: (board, term, ctx, plan) => searchBoard(board, term ?? '', ctx, plan),
  termCacheKey: (plan) => `d:${plan.maxAgeDays ?? 'any'}`,
  jobKey: (p) => p.id,
  title: (p) => p.name,
  publishedAtMs: (p) => toMs(p.releasedDate),
  map: (p, board) => mapSrPosting(p, board),
};

export const smartrecruiters: SourceAdapter = {
  def,
  companyCount: DEFAULT_BOARDS.length,
  async search(params, ctx) {
    const { jobs } = await fanOut(spec, DEFAULT_BOARDS, params, ctx);
    return { jobs, total: null, hasMore: false };
  },
  async details(externalId, ctx) {
    const parts = splitExternalId(externalId);
    if (!parts || !/^\d+$/.test(parts.id)) return null;
    const board = findBoard(DEFAULT_BOARDS, parts.slug);
    const p = await ctx.fetchJson<SmartRecruitersPosting>(`${API}/${encodeURIComponent(board.slug)}/postings/${parts.id}`, {
      timeoutMs: 12_000,
      ttlSeconds: 900,
    });
    if (!p || !p.id) return null;
    return mapSrPosting({ ...projectSrPosting(p), postingUrl: p.postingUrl ?? null, applyUrl: p.applyUrl ?? null, jobAd: p.jobAd ?? null }, board);
  },
};
