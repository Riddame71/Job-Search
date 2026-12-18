/**
 * Workable public careers widget API (no key).
 *   Board:  GET https://apply.workable.com/api/v1/widget/accounts/{account}?details=true
 * The board payload already contains full descriptions; details() reads the cached board.
 * `published_on` (YYYY-MM-DD) is the publication date (day precision);
 * `created_at` is when the job was drafted and is NOT used as postedAt.
 * Accounts are identified by subdomain or numeric account id.
 */
import type { RawJobInput } from '@/lib/types';
import type { AdapterContext, SourceAdapter } from '@/lib/sources/types';
import companies from '@/data/ats/workable.json';
import {
  atsDefinition,
  boardName,
  boardUnitKey,
  budgetFor,
  cleanStr,
  employmentTypesFrom,
  fanOut,
  findBoard,
  htmlToPlain,
  loadUnit,
  makeExternalId,
  splitExternalId,
  toMs,
  uniqStrings,
  type AtsBoard,
  type BoardPayload,
  type CompanyEntry,
  type FanOutSpec,
  postedByFor,
  joinPlace,
} from './shared';

const DEFAULT_BOARDS = companies as CompanyEntry[];
const API = 'https://apply.workable.com/api/v1/widget/accounts';
const BOARD_TIMEOUT_MS = 10_000;

export interface WorkableJob {
  title: string;
  shortcode: string;
  employment_type?: string | null;
  telecommuting?: boolean | null;
  department?: string | null;
  url: string;
  application_url?: string | null;
  published_on?: string | null;
  country?: string | null;
  city?: string | null;
  state?: string | null;
  education?: string | null;
  experience?: string | null;
  function?: string | null;
  industry?: string | null;
  locations?: { country?: string | null; countryCode?: string | null; city?: string | null; region?: string | null; hidden?: boolean | null }[] | null;
  description?: string | null;
}

interface WorkableWidget {
  name?: string | null;
  description?: string | null;
  jobs?: WorkableJob[];
}

export function projectWorkableJob(j: WorkableJob): WorkableJob {
  return {
    title: j.title,
    shortcode: j.shortcode,
    employment_type: j.employment_type ?? null,
    telecommuting: j.telecommuting ?? null,
    department: j.department ?? null,
    url: j.url,
    application_url: j.application_url ?? null,
    published_on: j.published_on ?? null,
    country: j.country ?? null,
    city: j.city ?? null,
    state: j.state ?? null,
    education: j.education ?? null,
    experience: j.experience ?? null,
    function: j.function ?? null,
    industry: j.industry ?? null,
    locations: (j.locations ?? []).map((l) => ({
      country: l.country ?? null,
      countryCode: l.countryCode ?? null,
      city: l.city ?? null,
      region: l.region ?? null,
      hidden: l.hidden ?? null,
    })),
    description: j.description ?? null,
  };
}

/**
 * The widget lists a multi-location job once per location (same shortcode).
 * Merge those entries into one job carrying every location. Exported for tests.
 */
export function mergeWorkableJobs(jobs: WorkableJob[]): WorkableJob[] {
  const byCode = new Map<string, WorkableJob>();
  const out: WorkableJob[] = [];
  for (const j of jobs) {
    const prev = j.shortcode ? byCode.get(j.shortcode) : undefined;
    if (!prev) {
      if (j.shortcode) byCode.set(j.shortcode, j);
      out.push(j);
      continue;
    }
    const locs = [...(prev.locations ?? []), ...(j.locations ?? [])];
    const seen = new Set<string>();
    prev.locations = locs.filter((l) => {
      const k = [l.city, l.region, l.countryCode ?? l.country].map((x) => (x ?? '').toLowerCase()).join('|');
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }
  return out;
}

/** Workable uses placeholder values for unset fields. */
const unset = (v: string | null | undefined) => {
  const s = cleanStr(v);
  return s && !/^(unspecified|not applicable|n\/a|none)$/i.test(s) ? s : null;
};

export function mapWorkableJob(j: WorkableJob, board: AtsBoard, meta: Omit<BoardPayload<WorkableJob>, 'jobs'>): RawJobInput | null {
  const title = cleanStr(j.title);
  if (!title || !j.shortcode || !j.url) return null;
  const locs = (j.locations ?? []).filter((l) => !l.hidden);
  const locations = uniqStrings(
    locs.length
      ? locs.map((l) => joinPlace([l.city, l.region, l.country]))
      : [joinPlace([j.city, j.state, j.country])],
  );
  const cc = locs.length === 1 ? cleanStr(locs[0].countryCode)?.toUpperCase() : null;
  return {
    externalId: makeExternalId(board.slug, j.shortcode),
    title,
    company: boardName(board, meta.companyName),
    url: j.url,
    applyUrl: cleanStr(j.application_url),
    companyDescription: meta.companyDescription ?? null,
    companyIndustry: unset(j.industry),
    department: unset(j.department) ?? unset(j.function),
    locations,
    countryCode: cc && /^[A-Z]{2}$/.test(cc) ? cc : null,
    // `telecommuting: true` is an explicit remote flag; false does not imply on-site (could be hybrid).
    remote: j.telecommuting === true ? 'remote' : null,
    employmentTypes: employmentTypesFrom([j.employment_type]),
    experienceLevel: unset(j.experience),
    postedAt: toMs(j.published_on) !== null ? j.published_on : null,
    descriptionHtml: j.description ?? null,
    postedBy: postedByFor(board),
    metadata: {
      ats: 'workable',
      board: board.slug,
      postedAtPrecision: 'day',
      ...(unset(j.education) ? { education: unset(j.education) } : {}),
      ...(unset(j.function) ? { function: unset(j.function) } : {}),
    },
  };
}

async function loadBoard(board: AtsBoard, ctx: AdapterContext): Promise<BoardPayload<WorkableJob>> {
  const data = await ctx.fetchJson<WorkableWidget>(`${API}/${encodeURIComponent(board.slug)}?details=true`, {
    timeoutMs: BOARD_TIMEOUT_MS,
    retries: 0,
  });
  if (!data || !Array.isArray(data.jobs)) throw new Error('Unexpected response');
  const companyDescription = htmlToPlain(data.description);
  return {
    jobs: mergeWorkableJobs(data.jobs.map(projectWorkableJob)),
    companyName: cleanStr(data.name),
    companyDescription: companyDescription && companyDescription.length > 2000 ? `${companyDescription.slice(0, 1997)}…` : companyDescription,
  };
}

const def = atsDefinition({
  id: 'workable',
  name: 'Workable',
  homepage: 'https://www.workable.com',
  description: `Direct employer vacancies from ${DEFAULT_BOARDS.length} company career pages hosted on Workable, plus your custom boards.`,
  capabilities: { keywordSearch: false, locationSearch: false, pagination: false, details: true, salary: false, postedDate: true },
  rateLimit:
    'Public careers widget API (no key). Each board is fetched at most once per hour, ≤ 3 requests in parallel. Workable throttles heavy use (HTTP 429); the search then stops requesting and reports the skipped boards.',
  timeoutMs: 45_000,
  limitations: [
    `Searches the ${DEFAULT_BOARDS.length} built-in company boards plus custom boards from Settings — not every Workable customer.`,
    'Publication dates have day precision; salary is not provided as structured data (only when written in the description).',
    'Workplace type is only known when the job is flagged as remote (telecommuting).',
    'When Workable rate-limits (HTTP 429), some boards are skipped for that search (reported in a warning); a later search fills the gaps.',
  ],
  tested: { date: '2026-12-18', ok: true, note: "193 boards: 'product manager|business analyst' → 43 jobs in 24.6s (17 boards got HTTP 429). Back-to-back test bursts got the IP throttled; the 429 breaker then stopped after 7–23 requests and reported the skipped boards." },
});

export const spec: FanOutSpec<WorkableJob> = {
  ats: 'workable',
  label: 'Workable',
  queryMode: 'board',
  budgetMs: budgetFor(def),
  // Workable throttles bursts (HTTP 429 from ~6 parallel requests after heavy use;
  // 3 in parallel stayed clean for 190+ boards): stay gentle and keep boards
  // cached for an hour instead of 30 minutes.
  concurrency: 3,
  ttlSeconds: 3600,
  load: (board, _term, ctx) => loadBoard(board, ctx),
  jobKey: (j) => j.shortcode,
  title: (j) => j.title,
  publishedAtMs: (j) => toMs(j.published_on),
  map: (j, board, meta) => mapWorkableJob(j, board, meta),
};

export const workable: SourceAdapter = {
  def,
  companyCount: DEFAULT_BOARDS.length,
  async search(params, ctx) {
    const { jobs } = await fanOut(spec, DEFAULT_BOARDS, params, ctx);
    return { jobs, total: null, hasMore: false };
  },
  async details(externalId, ctx) {
    const parts = splitExternalId(externalId);
    if (!parts || !/^[A-Za-z0-9]+$/.test(parts.id)) return null;
    const board = findBoard(DEFAULT_BOARDS, parts.slug);
    const unit = await loadUnit<WorkableJob>(boardUnitKey('workable', board.slug), ctx, spec, () => loadBoard(board, ctx), spec.ttlSeconds);
    const job = unit.jobs().find((j) => j.shortcode === parts.id);
    return job ? mapWorkableJob(job, board, unit.meta) : null;
  },
};
