/**
 * Ashby public Job Posting API.
 *   GET https://api.ashbyhq.com/posting-api/job-board/{org}?includeCompensation=true
 * Provides publishedAt, workplaceType, employmentType, primary + secondary
 * locations with postal addresses, structured compensation and full HTML.
 * There is no single-job endpoint: details() reads the (cached) board.
 */
import type { RawJobInput } from '@/lib/types';
import type { AdapterContext, SourceAdapter } from '@/lib/sources/types';
import companies from '@/data/ats/ashby.json';
import {
  atsDefinition,
  boardName,
  boardUnitKey,
  budgetFor,
  cleanStr,
  employmentTypesFrom,
  fanOut,
  findBoard,
  loadUnit,
  makeExternalId,
  positiveNumber,
  salaryPeriodFrom,
  splitExternalId,
  toMs,
  uniqStrings,
  workplaceFromLabel,
  type AtsBoard,
  type BoardPayload,
  type CompanyEntry,
  type FanOutSpec,
  postedByFor,
} from './shared';

const DEFAULT_BOARDS = companies as CompanyEntry[];
const API = 'https://api.ashbyhq.com/posting-api/job-board';
const BOARD_TIMEOUT_MS = 12_000;

interface AshbyAddress {
  postalAddress?: { addressLocality?: string | null; addressRegion?: string | null; addressCountry?: string | null; postalCode?: string | null } | null;
}

interface AshbyCompComponent {
  compensationType?: string | null;
  interval?: string | null;
  currencyCode?: string | null;
  minValue?: number | null;
  maxValue?: number | null;
  summary?: string | null;
}

export interface AshbyJob {
  id: string;
  title: string;
  department?: string | null;
  team?: string | null;
  employmentType?: string | null;
  location?: string | null;
  secondaryLocations?: { location?: string | null; address?: AshbyAddress | null }[] | null;
  publishedAt?: string | null;
  isListed?: boolean | null;
  isRemote?: boolean | null;
  workplaceType?: string | null;
  address?: AshbyAddress | null;
  jobUrl: string;
  applyUrl?: string | null;
  descriptionHtml?: string | null;
  shouldDisplayCompensationOnJobPostings?: boolean | null;
  compensation?: {
    compensationTierSummary?: string | null;
    scrapeableCompensationSalarySummary?: string | null;
    summaryComponents?: AshbyCompComponent[] | null;
  } | null;
}

export function projectAshbyJob(j: AshbyJob): AshbyJob {
  return {
    id: j.id,
    title: j.title,
    department: j.department ?? null,
    team: j.team ?? null,
    employmentType: j.employmentType ?? null,
    location: j.location ?? null,
    secondaryLocations: (j.secondaryLocations ?? []).map((s) => ({ location: s.location ?? null, address: s.address ?? null })),
    publishedAt: j.publishedAt ?? null,
    isListed: j.isListed ?? null,
    isRemote: j.isRemote ?? null,
    workplaceType: j.workplaceType ?? null,
    address: j.address ?? null,
    jobUrl: j.jobUrl,
    applyUrl: j.applyUrl ?? null,
    descriptionHtml: j.descriptionHtml ?? null,
    shouldDisplayCompensationOnJobPostings: j.shouldDisplayCompensationOnJobPostings ?? null,
    compensation: j.compensation
      ? {
          compensationTierSummary: j.compensation.compensationTierSummary ?? null,
          scrapeableCompensationSalarySummary: j.compensation.scrapeableCompensationSalarySummary ?? null,
          summaryComponents: (j.compensation.summaryComponents ?? []).map((c) => ({
            compensationType: c.compensationType ?? null,
            interval: c.interval ?? null,
            currencyCode: c.currencyCode ?? null,
            minValue: c.minValue ?? null,
            maxValue: c.maxValue ?? null,
          })),
        }
      : null,
  };
}

function ashbySalary(j: AshbyJob): RawJobInput['salary'] {
  if (j.shouldDisplayCompensationOnJobPostings === false || !j.compensation) return null;
  const comp = (j.compensation.summaryComponents ?? []).find(
    (c) => c.compensationType === 'Salary' && (positiveNumber(c.minValue) !== null || positiveNumber(c.maxValue) !== null),
  );
  if (!comp) return null;
  return {
    min: positiveNumber(comp.minValue),
    max: positiveNumber(comp.maxValue),
    currency: cleanStr(comp.currencyCode)?.toUpperCase() ?? null,
    period: salaryPeriodFrom(comp.interval),
    raw: cleanStr(j.compensation.scrapeableCompensationSalarySummary) ?? cleanStr(j.compensation.compensationTierSummary),
  };
}

export function mapAshbyJob(j: AshbyJob, board: AtsBoard): RawJobInput | null {
  const title = cleanStr(j.title);
  if (!title || !j.id || !j.jobUrl || j.isListed === false) return null;
  const secondary = j.secondaryLocations ?? [];
  const locations = uniqStrings([j.location, ...secondary.map((s) => s.location)]);
  const workplace = workplaceFromLabel(j.workplaceType) ?? (j.isRemote === true ? 'remote' : null);
  const addr = j.address?.postalAddress;
  const single = locations.length <= 1;
  const equity = (j.compensation?.summaryComponents ?? []).some((c) => /equity/i.test(c.compensationType ?? ''));
  return {
    externalId: makeExternalId(board.slug, j.id),
    title,
    company: boardName(board),
    url: j.jobUrl,
    applyUrl: cleanStr(j.applyUrl),
    department: cleanStr(j.department) ?? cleanStr(j.team),
    locations,
    city: single ? cleanStr(addr?.addressLocality) : null,
    state: single ? cleanStr(addr?.addressRegion) : null,
    postalCode: single ? cleanStr(addr?.postalCode) : null,
    remote: workplace,
    employmentTypes: employmentTypesFrom([j.employmentType]),
    salary: ashbySalary(j),
    postedAt: toMs(j.publishedAt) !== null ? j.publishedAt : null,
    descriptionHtml: j.descriptionHtml ?? null,
    postedBy: postedByFor(board),
    tags: uniqStrings([j.team]),
    metadata: {
      ats: 'ashby',
      board: board.slug,
      ...(equity ? { compensationIncludesEquity: true } : {}),
      ...(j.compensation?.compensationTierSummary ? { compensationSummary: j.compensation.compensationTierSummary } : {}),
    },
  };
}

async function loadBoard(board: AtsBoard, ctx: AdapterContext): Promise<BoardPayload<AshbyJob>> {
  const data = await ctx.fetchJson<{ jobs?: AshbyJob[] }>(`${API}/${encodeURIComponent(board.slug)}?includeCompensation=true`, {
    timeoutMs: BOARD_TIMEOUT_MS,
    retries: 0,
  });
  if (!data || !Array.isArray(data.jobs)) throw new Error('Unexpected response');
  return { jobs: data.jobs.filter((j) => j.isListed !== false).map(projectAshbyJob) };
}

const def = atsDefinition({
  id: 'ashby',
  name: 'Ashby',
  homepage: 'https://www.ashbyhq.com',
  description: `Direct employer vacancies from ${DEFAULT_BOARDS.length} company job boards hosted on Ashby (many AI and startup companies), plus your custom boards.`,
  capabilities: { keywordSearch: false, locationSearch: false, pagination: false, details: true, salary: true, postedDate: true },
  rateLimit: 'Public Job Posting API (no key). Each board is fetched at most once per 30 minutes; ≤ 8 concurrent requests.',
  timeoutMs: 40_000,
  limitations: [
    `Searches the ${DEFAULT_BOARDS.length} built-in company boards plus custom boards from Settings — not every Ashby customer.`,
    'Ashby has no keyword search: whole boards are fetched and filtered by title on the server.',
    'Compensation is shown only when the employer publishes it on the posting.',
  ],
  tested: { date: '2026-12-18', ok: true, note: "240 boards: 'product manager|business analyst' → 79 jobs in 11.8s, 'software engineer' → 341 matches in 11.3s, no board failures." },
});

export const spec: FanOutSpec<AshbyJob> = {
  ats: 'ashby',
  label: 'Ashby',
  queryMode: 'board',
  budgetMs: budgetFor(def),
  load: (board, _term, ctx) => loadBoard(board, ctx),
  jobKey: (j) => j.id,
  title: (j) => j.title,
  publishedAtMs: (j) => toMs(j.publishedAt),
  map: (j, board) => mapAshbyJob(j, board),
};

export const ashby: SourceAdapter = {
  def,
  companyCount: DEFAULT_BOARDS.length,
  async search(params, ctx) {
    const { jobs } = await fanOut(spec, DEFAULT_BOARDS, params, ctx);
    return { jobs, total: null, hasMore: false };
  },
  async details(externalId, ctx) {
    const parts = splitExternalId(externalId);
    if (!parts) return null;
    const board = findBoard(DEFAULT_BOARDS, parts.slug);
    // Same cache key as the search fan-out, so a recent search makes this free.
    const unit = await loadUnit<AshbyJob>(boardUnitKey('ashby', board.slug), ctx, spec, () => loadBoard(board, ctx));
    const job = unit.jobs().find((j) => j.id === parts.id);
    return job ? mapAshbyJob(job, board) : null;
  },
};
