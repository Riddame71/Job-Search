/**
 * Breezy HR public careers portal (no key).
 *   Board: GET https://{company}.breezy.hr/json
 *   Job:   https://{company}.breezy.hr/p/{friendly_id}  (server-rendered HTML; details() extracts the description)
 * The board JSON has title, location(s) with remote flag, employment type,
 * salary text, published_date and company name/logo — but no description.
 */
import type { RawJobInput } from '@/lib/types';
import type { AdapterContext, SourceAdapter } from '@/lib/sources/types';
import companies from '@/data/ats/breezy.json';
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
  splitExternalId,
  toMs,
  uniqStrings,
  type AtsBoard,
  type BoardPayload,
  type CompanyEntry,
  type FanOutSpec,
  postedByFor,
} from './shared';

const DEFAULT_BOARDS = companies as CompanyEntry[];
const BOARD_TIMEOUT_MS = 10_000;

interface BreezyLocation {
  country?: { name?: string | null; id?: string | null } | null;
  state?: { id?: string | null; name?: string | null } | null;
  city?: string | null;
  is_remote?: boolean | null;
  name?: string | null;
}

export interface BreezyPosition {
  id: string;
  friendly_id: string;
  name: string;
  url: string;
  published_date?: string | null;
  type?: { id?: string | null; name?: string | null } | null;
  location?: BreezyLocation | null;
  locations?: BreezyLocation[] | null;
  department?: string | null;
  salary?: string | null;
  company?: { name?: string | null; logo_url?: string | null } | null;
}

export function projectBreezyPosition(p: BreezyPosition): BreezyPosition {
  const loc = (l: BreezyLocation): BreezyLocation => ({
    country: l.country ? { name: l.country.name ?? null, id: l.country.id ?? null } : null,
    state: l.state ? { id: l.state.id ?? null, name: l.state.name ?? null } : null,
    city: l.city ?? null,
    is_remote: l.is_remote ?? null,
    name: l.name ?? null,
  });
  return {
    id: p.id,
    friendly_id: p.friendly_id,
    name: p.name,
    url: p.url,
    published_date: p.published_date ?? null,
    type: p.type ? { id: p.type.id ?? null, name: p.type.name ?? null } : null,
    location: p.location ? loc(p.location) : null,
    locations: (p.locations ?? []).map(loc),
    department: p.department ?? null,
    salary: p.salary ?? null,
    company: p.company ? { name: p.company.name ?? null, logo_url: p.company.logo_url ?? null } : null,
  };
}

function locationLabel(l: BreezyLocation): string | null {
  const parts = [cleanStr(l.city), cleanStr(l.state?.name), cleanStr(l.country?.name)].filter(Boolean);
  return parts.length ? parts.join(', ') : cleanStr(l.name);
}

export function mapBreezyPosition(p: BreezyPosition, board: AtsBoard, descriptionHtml?: string | null): RawJobInput | null {
  const title = cleanStr(p.name);
  if (!title || !p.friendly_id || !p.url) return null;
  const all = (p.locations?.length ? p.locations : p.location ? [p.location] : []) as BreezyLocation[];
  const locations = uniqStrings(all.map(locationLabel));
  const remote = all.length > 0 && all.every((l) => l.is_remote === true) ? 'remote' : null;
  const cc = all.length === 1 ? cleanStr(all[0].country?.id)?.toUpperCase() : null;
  const typeName = p.type?.id === 'other' ? null : cleanStr(p.type?.name);
  return {
    externalId: makeExternalId(board.slug, p.friendly_id),
    title,
    company: boardName(board, p.company?.name),
    companyLogo: cleanStr(p.company?.logo_url),
    url: p.url,
    applyUrl: null,
    department: cleanStr(p.department),
    locations,
    countryCode: cc && /^[A-Z]{2}$/.test(cc) ? cc : null,
    city: all.length === 1 ? cleanStr(all[0].city) : null,
    state: all.length === 1 ? cleanStr(all[0].state?.name) : null,
    remote,
    employmentTypes: employmentTypesFrom([typeName]),
    salaryText: cleanStr(p.salary),
    postedAt: toMs(p.published_date) !== null ? p.published_date : null,
    descriptionHtml: descriptionHtml ?? null,
    descriptionTruncated: !descriptionHtml,
    postedBy: postedByFor(board),
    metadata: { ats: 'breezy', board: board.slug },
  };
}

/**
 * Extract the job description from a Breezy position page
 * (`<div class="description">…</div>` before the apply buttons).
 */
export function extractBreezyDescription(html: string): string | null {
  const start = html.search(/<div class="description"[^>]*>/i);
  if (start < 0) return null;
  const open = html.indexOf('>', start) + 1;
  // Walk nested <div> tags to find the matching close.
  const re = /<\/?div\b[^>]*>/gi;
  re.lastIndex = open;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    depth += m[0][1] === '/' ? -1 : 1;
    if (depth === 0) {
      const inner = html.slice(open, m.index).trim();
      return inner || null;
    }
  }
  return null;
}

async function loadBoard(board: AtsBoard, ctx: AdapterContext): Promise<BoardPayload<BreezyPosition>> {
  const data = await ctx.fetchJson<BreezyPosition[]>(`https://${encodeURIComponent(board.slug)}.breezy.hr/json`, {
    timeoutMs: BOARD_TIMEOUT_MS,
    retries: 0,
  });
  if (!Array.isArray(data)) throw new Error('Unexpected response');
  const jobs = data.map(projectBreezyPosition);
  const company = jobs.find((j) => j.company?.name)?.company;
  return { jobs, companyName: company?.name ?? null, companyLogo: company?.logo_url ?? null };
}

const def = atsDefinition({
  id: 'breezy',
  name: 'Breezy HR',
  homepage: 'https://breezy.hr',
  description: `Direct employer vacancies from ${DEFAULT_BOARDS.length} company career portals hosted on Breezy HR, plus your custom boards.`,
  capabilities: { keywordSearch: false, locationSearch: false, pagination: false, details: true, salary: true, postedDate: true },
  rateLimit: 'Public careers portal JSON (no key). Each board is fetched at most once per 30 minutes.',
  timeoutMs: 25_000,
  limitations: [
    `Searches the ${DEFAULT_BOARDS.length} built-in company boards plus custom boards from Settings — not every Breezy customer.`,
    'The listing has no description; it is loaded from the public job page when a job is opened.',
  ],
  tested: { date: '2026-12-18', ok: true, note: "12 boards: 'product manager|business analyst' → 2 jobs in 0.9s, 'software engineer' → 4 jobs in 0.8s; details() page description verified." },
});

export const spec: FanOutSpec<BreezyPosition> = {
  ats: 'breezy',
  label: 'Breezy HR',
  queryMode: 'board',
  budgetMs: budgetFor(def),
  load: (board, _term, ctx) => loadBoard(board, ctx),
  jobKey: (p) => p.id,
  title: (p) => p.name,
  publishedAtMs: (p) => toMs(p.published_date),
  map: (p, board) => mapBreezyPosition(p, board),
};

export const breezy: SourceAdapter = {
  def,
  companyCount: DEFAULT_BOARDS.length,
  async search(params, ctx) {
    const { jobs } = await fanOut(spec, DEFAULT_BOARDS, params, ctx);
    return { jobs, total: null, hasMore: false };
  },
  async details(externalId, ctx) {
    const parts = splitExternalId(externalId);
    if (!parts || !/^[A-Za-z0-9-]+$/.test(parts.id)) return null;
    const board = findBoard(DEFAULT_BOARDS, parts.slug);
    const unit = await loadUnit<BreezyPosition>(boardUnitKey('breezy', board.slug), ctx, spec, () => loadBoard(board, ctx));
    const p = unit.jobs().find((x) => x.friendly_id === parts.id);
    if (!p) return null;
    let description: string | null = null;
    try {
      const page = await ctx.fetchText(p.url, { timeoutMs: 12_000, ttlSeconds: 900, headers: { accept: 'text/html' } });
      description = extractBreezyDescription(page);
    } catch {
      description = null; // keep listing data; description stays unavailable
    }
    return mapBreezyPosition(p, board, description);
  },
};
