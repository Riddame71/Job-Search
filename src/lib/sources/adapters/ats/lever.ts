/**
 * Lever public Postings API.
 *   List:   GET https://api.lever.co/v0/postings/{site}?mode=json   (EU instance: api.eu.lever.co)
 *   Single: GET https://api.lever.co/v0/postings/{site}/{id}?mode=json
 * `createdAt` (epoch ms) is the posting's creation/publication time. Salary
 * comes from `salaryRange` when the employer publishes it.
 */
import type { RawJobInput } from '@/lib/types';
import type { AdapterContext, SourceAdapter } from '@/lib/sources/types';
import { HttpError } from '@/lib/server/http';
import companies from '@/data/ats/lever.json';
import {
  atsDefinition,
  boardName,
  budgetFor,
  cleanStr,
  employmentTypesFrom,
  fanOut,
  findBoard,
  makeExternalId,
  positiveNumber,
  salaryPeriodFrom,
  splitExternalId,
  uniqStrings,
  workplaceFromLabel,
  type AtsBoard,
  type BoardPayload,
  type CompanyEntry,
  type FanOutSpec,
  postedByFor,
} from './shared';

const DEFAULT_BOARDS = companies as CompanyEntry[];
/**
 * Per-board request timeout. Lever has no keyword search, so every board is
 * downloaded whole (some are 1–3 MB); with 8 parallel downloads per host a big
 * board can need >15 s on an ordinary connection. The fan-out budget still caps
 * the total, and payloads are cached for 30 minutes.
 */
const BOARD_TIMEOUT_MS = 25_000;

export interface LeverPosting {
  id: string;
  text: string;
  hostedUrl: string;
  applyUrl?: string | null;
  createdAt?: number | null;
  country?: string | null;
  workplaceType?: string | null;
  categories?: {
    location?: string | null;
    allLocations?: string[] | null;
    team?: string | null;
    department?: string | null;
    commitment?: string | null;
    level?: string | null;
  } | null;
  description?: string | null;
  lists?: { text?: string | null; content?: string | null }[] | null;
  additional?: string | null;
  salaryRange?: { min?: number | null; max?: number | null; currency?: string | null; interval?: string | null } | null;
  salaryDescriptionPlain?: string | null;
}

/** Keep only mapped fields (Lever duplicates every HTML field as *Plain text). */
export function projectLeverPosting(p: LeverPosting): LeverPosting {
  return {
    id: p.id,
    text: p.text,
    hostedUrl: p.hostedUrl,
    applyUrl: p.applyUrl ?? null,
    createdAt: p.createdAt ?? null,
    country: p.country ?? null,
    workplaceType: p.workplaceType ?? null,
    categories: p.categories
      ? {
          location: p.categories.location ?? null,
          allLocations: p.categories.allLocations ?? null,
          team: p.categories.team ?? null,
          department: p.categories.department ?? null,
          commitment: p.categories.commitment ?? null,
          level: p.categories.level ?? null,
        }
      : null,
    description: p.description ?? null,
    lists: (p.lists ?? []).map((l) => ({ text: l.text ?? null, content: l.content ?? null })),
    additional: p.additional ?? null,
    salaryRange: p.salaryRange ?? null,
    salaryDescriptionPlain: p.salaryDescriptionPlain ?? null,
  };
}

/** Lever splits the posting into description + titled lists + closing text. */
function leverHtml(p: LeverPosting): string | null {
  const parts: string[] = [];
  if (p.description) parts.push(p.description);
  for (const l of p.lists ?? []) {
    if (!l.content) continue;
    if (l.text) parts.push(`<h3>${l.text}</h3>`);
    parts.push(/<li[\s>]/i.test(l.content) ? `<ul>${l.content}</ul>` : l.content);
  }
  if (p.additional) parts.push(p.additional);
  return parts.length ? parts.join('\n') : null;
}

export function mapLeverPosting(p: LeverPosting, board: AtsBoard): RawJobInput | null {
  const title = cleanStr(p.text);
  if (!title || !p.id || !p.hostedUrl) return null;
  const c = p.categories ?? {};
  const locations = uniqStrings([...(c.allLocations ?? []), c.location]);
  const workplace = p.workplaceType && p.workplaceType !== 'unspecified' ? workplaceFromLabel(p.workplaceType) : null;
  const sr = p.salaryRange;
  const salary =
    sr && (positiveNumber(sr.min) !== null || positiveNumber(sr.max) !== null)
      ? {
          min: positiveNumber(sr.min),
          max: positiveNumber(sr.max),
          currency: cleanStr(sr.currency)?.toUpperCase() ?? null,
          period: salaryPeriodFrom(sr.interval),
          raw: cleanStr(p.salaryDescriptionPlain),
        }
      : null;
  const country = cleanStr(p.country)?.toUpperCase();
  return {
    externalId: makeExternalId(board.slug, p.id),
    title,
    company: boardName(board),
    url: p.hostedUrl,
    applyUrl: cleanStr(p.applyUrl) ?? null,
    department: cleanStr(c.department) ?? cleanStr(c.team),
    locations,
    // Lever's `country` describes the primary location; only trust it for single-location postings.
    countryCode: country && /^[A-Z]{2}$/.test(country) && locations.length <= 1 ? country : null,
    remote: workplace,
    employmentTypes: employmentTypesFrom([c.commitment]),
    experienceLevel: cleanStr(c.level),
    salary,
    salaryText: salary ? null : cleanStr(p.salaryDescriptionPlain),
    postedAt: typeof p.createdAt === 'number' && p.createdAt > 0 ? p.createdAt : null,
    descriptionHtml: leverHtml(p),
    postedBy: postedByFor(board),
    tags: uniqStrings([c.team]),
    metadata: { ats: 'lever', board: board.slug, ...(board.region ? { instance: board.region } : {}) },
  };
}

function apiBase(region?: string): string {
  return region === 'eu' ? 'https://api.eu.lever.co/v0/postings' : 'https://api.lever.co/v0/postings';
}

async function loadBoard(board: AtsBoard, ctx: AdapterContext): Promise<BoardPayload<LeverPosting>> {
  const get = (region?: string) =>
    ctx.fetchJson<LeverPosting[]>(`${apiBase(region)}/${encodeURIComponent(board.slug)}?mode=json`, {
      timeoutMs: BOARD_TIMEOUT_MS,
      retries: 0,
    });
  let data: LeverPosting[];
  try {
    data = await get(board.region);
  } catch (err) {
    // Custom boards may live on the EU instance; try it once on 404.
    if (!(err instanceof HttpError && err.status === 404) || board.region === 'eu') throw err;
    data = await get('eu');
    board.region = 'eu';
  }
  if (!Array.isArray(data)) throw new Error('Unexpected response');
  return { jobs: data.map(projectLeverPosting) };
}

const def = atsDefinition({
  id: 'lever',
  name: 'Lever',
  homepage: 'https://www.lever.co',
  description: `Direct employer vacancies from ${DEFAULT_BOARDS.length} company job boards hosted on Lever (global + EU instances), plus your custom boards.`,
  capabilities: { keywordSearch: false, locationSearch: false, pagination: false, details: true, salary: true, postedDate: true },
  rateLimit: 'Public Postings API (no key). Each board is fetched at most once per 30 minutes; ≤ 8 concurrent requests.',
  timeoutMs: 42_000,
  limitations: [
    `Searches the ${DEFAULT_BOARDS.length} built-in company boards plus custom boards from Settings — not every Lever customer.`,
    'Lever has no keyword search: whole boards are fetched and filtered by title on the server.',
    'Salary appears only when the employer publishes a salary range.',
  ],
  tested: { date: '2026-12-18', ok: true, note: "80 boards: 'product manager|business analyst' → 20 jobs in 13.6s, 'software engineer' → 32 jobs in 16.3s, no board failures." },
});

export const spec: FanOutSpec<LeverPosting> = {
  ats: 'lever',
  label: 'Lever',
  queryMode: 'board',
  budgetMs: budgetFor(def),
  load: (board, _term, ctx) => loadBoard(board, ctx),
  jobKey: (p) => p.id,
  title: (p) => p.text,
  publishedAtMs: (p) => (typeof p.createdAt === 'number' && p.createdAt > 0 ? p.createdAt : null),
  map: (p, board) => mapLeverPosting(p, board),
};

export const lever: SourceAdapter = {
  def,
  companyCount: DEFAULT_BOARDS.length,
  async search(params, ctx) {
    const { jobs } = await fanOut(spec, DEFAULT_BOARDS, params, ctx);
    return { jobs, total: null, hasMore: false };
  },
  async details(externalId, ctx) {
    const parts = splitExternalId(externalId);
    if (!parts || !/^[0-9a-f-]{8,}$/i.test(parts.id)) return null;
    const board = findBoard(DEFAULT_BOARDS, parts.slug);
    const url = (region?: string) => `${apiBase(region)}/${encodeURIComponent(board.slug)}/${parts.id}?mode=json`;
    let p: LeverPosting;
    try {
      p = await ctx.fetchJson<LeverPosting>(url(board.region), { timeoutMs: 12_000, ttlSeconds: 900 });
    } catch (err) {
      if (!(err instanceof HttpError && err.status === 404) || board.region === 'eu') throw err;
      p = await ctx.fetchJson<LeverPosting>(url('eu'), { timeoutMs: 12_000, ttlSeconds: 900 });
    }
    return p && p.id ? mapLeverPosting(projectLeverPosting(p), board) : null;
  },
};
