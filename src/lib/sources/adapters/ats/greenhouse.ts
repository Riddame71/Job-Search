/**
 * Greenhouse public Job Board API.
 *   List:   GET https://boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true&pay_transparency=true
 *   Single: GET https://boards-api.greenhouse.io/v1/boards/{token}/jobs/{id}?pay_transparency=true
 * `content` is entity-escaped HTML. `first_published` is the publication date;
 * `updated_at` is NOT (it changes on every edit) and only goes to updatedAt.
 */
import type { RawJobInput } from '@/lib/types';
import type { AdapterContext, SourceAdapter } from '@/lib/sources/types';
import companies from '@/data/ats/greenhouse.json';
import {
  atsDefinition,
  boardName,
  budgetFor,
  cleanStr,
  decodeEntities,
  employmentTypesFrom,
  fanOut,
  findBoard,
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
const API = 'https://boards-api.greenhouse.io/v1/boards';
/**
 * Per-board request timeout. Boards are downloaded whole with content (some are
 * several MB); with 8 parallel downloads per host a big board can need >15 s.
 * The fan-out budget still caps the total; payloads are cached for 30 minutes.
 */
const BOARD_TIMEOUT_MS = 25_000;

/** Compact projection of a Greenhouse job (fields we map; heavy unused fields dropped). */
export interface GreenhouseJob {
  id: number;
  title: string;
  absolute_url: string;
  company_name?: string | null;
  location?: { name?: string | null } | null;
  offices?: { name?: string | null; location?: string | null }[];
  departments?: { name?: string | null }[];
  metadata?: { name?: string | null; value?: unknown; value_type?: string | null }[] | null;
  updated_at?: string | null;
  first_published?: string | null;
  application_deadline?: string | null;
  requisition_id?: string | null;
  language?: string | null;
  content?: string | null;
  pay_input_ranges?: { min_cents?: number | null; max_cents?: number | null; currency_type?: string | null; title?: string | null }[];
}

export function projectGreenhouseJob(j: GreenhouseJob): GreenhouseJob {
  return {
    id: j.id,
    title: j.title,
    absolute_url: j.absolute_url,
    company_name: j.company_name ?? null,
    location: j.location?.name ? { name: j.location.name } : null,
    offices: (j.offices ?? []).map((o) => ({ name: o.name ?? null, location: o.location ?? null })),
    departments: (j.departments ?? []).map((d) => ({ name: d.name ?? null })),
    metadata: (j.metadata ?? [])
      .filter((m) => m && m.value !== null && m.value !== undefined && m.value !== '')
      .map((m) => ({ name: m.name ?? null, value: m.value, value_type: m.value_type ?? null })),
    updated_at: j.updated_at ?? null,
    first_published: j.first_published ?? null,
    application_deadline: j.application_deadline ?? null,
    requisition_id: j.requisition_id ?? null,
    language: j.language ?? null,
    content: j.content ?? null,
    pay_input_ranges: (j.pay_input_ranges ?? []).map((p) => ({
      min_cents: p.min_cents ?? null,
      max_cents: p.max_cents ?? null,
      currency_type: p.currency_type ?? null,
      title: p.title ?? null,
    })),
  };
}

/** Values of custom metadata fields whose name matches `re` (strings and string arrays only). */
function metadataValues(job: GreenhouseJob, re: RegExp): string[] {
  const out: string[] = [];
  for (const m of job.metadata ?? []) {
    if (!m.name || !re.test(m.name)) continue;
    const vals = Array.isArray(m.value) ? m.value : [m.value];
    for (const v of vals) if (typeof v === 'string' && v.trim()) out.push(v.trim());
  }
  return out;
}

const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

/**
 * Pay amount from cents. Values under one currency unit are placeholders some
 * employers enter (e.g. min_cents = max_cents = 1) — treated as unknown.
 */
function fromCents(cents: number | null | undefined): number | null {
  const n = positiveNumber(cents);
  return n !== null && n >= 100 ? n / 100 : null;
}

/** Structured pay range(s). Several ranges in one currency/period are merged to min..max. */
function greenhouseSalary(job: GreenhouseJob): RawJobInput['salary'] {
  const ranges = (job.pay_input_ranges ?? [])
    .map((p) => ({
      min: fromCents(p.min_cents),
      max: fromCents(p.max_cents),
      currency: cleanStr(p.currency_type)?.toUpperCase() ?? null,
      period: salaryPeriodFrom(p.title),
      title: cleanStr(p.title),
    }))
    .filter((r) => r.min !== null || r.max !== null);
  if (!ranges.length) return null;
  const first = ranges[0];
  const compatible = ranges.every((r) => r.currency === first.currency && r.period === first.period);
  const use = compatible ? ranges : [first];
  const mins = use.map((r) => r.min).filter((n): n is number => n !== null);
  const maxs = use.map((r) => r.max).filter((n): n is number => n !== null);
  const raw = use
    .map((r) => `${r.title ? `${r.title}: ` : ''}${[r.min, r.max].filter((n) => n !== null).map((n) => fmt(n as number)).join(' – ')} ${r.currency ?? ''}`.trim())
    .join('; ');
  return {
    min: mins.length ? Math.min(...mins) : null,
    max: maxs.length ? Math.max(...maxs) : null,
    currency: first.currency,
    period: first.period,
    raw,
  };
}

/** Map one Greenhouse job to RawJobInput (pure; unit-tested with captured fixtures). */
export function mapGreenhouseJob(job: GreenhouseJob, board: AtsBoard, reportedName?: string | null): RawJobInput | null {
  const title = cleanStr(job.title);
  if (!title || !job.id || !job.absolute_url) return null;
  const locName = cleanStr(job.location?.name);
  const officeLocs = uniqStrings((job.offices ?? []).map((o) => o.location || o.name));
  // Greenhouse `location.name` is the display location; offices are used when it is missing or generic.
  const generic = !locName || /^(multiple|various|several)\b|\blocations?$/i.test(locName);
  const locations = generic && officeLocs.length ? officeLocs : locName ? [locName] : officeLocs;
  const workplace = metadataValues(job, /workplace|remote|location type|work(ing)? (arrangement|model|type|setting|location)|office/i)
    .map(workplaceFromLabel)
    .find((w) => w !== null);
  const employment = employmentTypesFrom(metadataValues(job, /employment type|job type|time type|employee type|contract type|position type|commitment/i));
  const department = (job.departments ?? []).map((d) => cleanStr(d.name)).find(Boolean) ?? null;
  return {
    externalId: makeExternalId(board.slug, job.id),
    title,
    company: boardName(board, job.company_name ?? reportedName),
    url: job.absolute_url,
    applyUrl: null,
    department,
    locations,
    remote: workplace ?? null,
    employmentTypes: employment,
    salary: greenhouseSalary(job),
    postedAt: toMs(job.first_published) !== null ? job.first_published : null,
    updatedAt: job.updated_at ?? null,
    applicationDeadline: job.application_deadline ?? null,
    descriptionHtml: job.content ? decodeEntities(job.content) : null,
    // Light listings (very large boards) carry no content: the UI loads it via details().
    descriptionTruncated: !job.content,
    postedBy: postedByFor(board),
    metadata: {
      ats: 'greenhouse',
      board: board.slug,
      ...(job.requisition_id ? { requisitionId: job.requisition_id } : {}),
      ...(job.language ? { language: job.language } : {}),
      ...(officeLocs.length ? { offices: officeLocs } : {}),
    },
  };
}

async function loadBoard(board: AtsBoard, ctx: AdapterContext): Promise<BoardPayload<GreenhouseJob>> {
  // Very large boards (40+ MB with content) are fetched as a light listing; details() loads descriptions.
  const query = board.large ? '' : '?content=true&pay_transparency=true';
  const data = await ctx.fetchJson<{ jobs?: GreenhouseJob[] }>(`${API}/${encodeURIComponent(board.slug)}/jobs${query}`, {
    timeoutMs: BOARD_TIMEOUT_MS,
    retries: 0,
  });
  if (!data || !Array.isArray(data.jobs)) throw new Error('Unexpected response');
  const jobs = data.jobs.map(projectGreenhouseJob);
  return { jobs, companyName: jobs.find((j) => j.company_name)?.company_name ?? null };
}

const def = atsDefinition({
  id: 'greenhouse',
  name: 'Greenhouse',
  homepage: 'https://www.greenhouse.com',
  description: `Direct employer vacancies from ${DEFAULT_BOARDS.length} company job boards hosted on Greenhouse, plus your custom boards.`,
  capabilities: { keywordSearch: false, locationSearch: false, pagination: false, details: true, salary: true, postedDate: true },
  rateLimit: 'Public Job Board API (no key). Each board is fetched at most once per 30 minutes; ≤ 8 concurrent requests.',
  timeoutMs: 42_000,
  limitations: [
    `Searches the ${DEFAULT_BOARDS.length} built-in company boards plus custom boards from Settings — not every Greenhouse customer.`,
    'Greenhouse has no keyword search: whole boards are fetched and filtered by title on the server.',
    'Salary appears only when the employer publishes pay ranges (pay transparency).',
  ],
  tested: { date: '2026-12-18', ok: true, note: "202 boards: 'product manager|business analyst' → 212 jobs in 19.5s, 'software engineer' → 669 matches in 20.5s, no board failures." },
});

export const spec: FanOutSpec<GreenhouseJob> = {
  ats: 'greenhouse',
  label: 'Greenhouse',
  queryMode: 'board',
  budgetMs: budgetFor(def),
  load: (board, _term, ctx) => loadBoard(board, ctx),
  jobKey: (j) => String(j.id),
  title: (j) => j.title,
  publishedAtMs: (j) => toMs(j.first_published),
  map: (job, board, meta) => mapGreenhouseJob(job, board, meta.companyName),
};

export const greenhouse: SourceAdapter = {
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
    const job = await ctx.fetchJson<GreenhouseJob>(
      `${API}/${encodeURIComponent(board.slug)}/jobs/${parts.id}?pay_transparency=true`,
      { timeoutMs: 12_000, ttlSeconds: 900 },
    );
    return job && job.id ? mapGreenhouseJob(projectGreenhouseJob(job), board) : null;
  },
};
