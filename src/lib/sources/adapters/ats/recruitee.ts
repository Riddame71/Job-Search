/**
 * Recruitee public careers-site API (no key).
 *   Board: GET https://{company}.recruitee.com/api/offers/
 * Explicit remote / hybrid / on_site flags, structured salary, published_at
 * (publication date; created_at/updated_at are not), apply URL and HTML.
 */
import type { RawJobInput } from '@/lib/types';
import type { AdapterContext, SourceAdapter } from '@/lib/sources/types';
import companies from '@/data/ats/recruitee.json';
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
  toIso,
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
const BOARD_TIMEOUT_MS = 10_000;

export interface RecruiteeOffer {
  id: number;
  slug?: string | null;
  title: string;
  company_name?: string | null;
  status?: string | null;
  location?: string | null;
  locations?: { city?: string | null; state?: string | null; country?: string | null; country_code?: string | null; postal_code?: string | null }[] | null;
  country_code?: string | null;
  city?: string | null;
  state_name?: string | null;
  postal_code?: string | null;
  remote?: boolean | null;
  hybrid?: boolean | null;
  on_site?: boolean | null;
  employment_type_code?: string | null;
  experience_code?: string | null;
  education_code?: string | null;
  category_code?: string | null;
  min_hours?: number | null;
  max_hours?: number | null;
  salary?: { min?: number | string | null; max?: number | string | null; period?: string | null; currency?: string | null } | null;
  published_at?: string | null;
  updated_at?: string | null;
  close_at?: string | null;
  careers_url?: string | null;
  careers_apply_url?: string | null;
  description?: string | null;
  requirements?: string | null;
  department?: string | null;
  tags?: string[] | null;
  /** Informational boxes shown on the application form (e.g. visa or language notes). */
  infoboxes?: string[];
  open_questions?: { kind?: string | null; body?: string | null }[] | null;
}

export function projectRecruiteeOffer(o: RecruiteeOffer): RecruiteeOffer {
  return {
    id: o.id,
    slug: o.slug ?? null,
    title: o.title,
    company_name: o.company_name ?? null,
    status: o.status ?? null,
    location: o.location ?? null,
    locations: (o.locations ?? []).map((l) => ({
      city: l.city ?? null,
      state: l.state ?? null,
      country: l.country ?? null,
      country_code: l.country_code ?? null,
      postal_code: l.postal_code ?? null,
    })),
    country_code: o.country_code ?? null,
    city: o.city ?? null,
    state_name: o.state_name ?? null,
    postal_code: o.postal_code ?? null,
    remote: o.remote ?? null,
    hybrid: o.hybrid ?? null,
    on_site: o.on_site ?? null,
    employment_type_code: o.employment_type_code ?? null,
    experience_code: o.experience_code ?? null,
    education_code: o.education_code ?? null,
    category_code: o.category_code ?? null,
    min_hours: o.min_hours ?? null,
    max_hours: o.max_hours ?? null,
    salary: o.salary ?? null,
    published_at: o.published_at ?? null,
    updated_at: o.updated_at ?? null,
    close_at: o.close_at ?? null,
    careers_url: o.careers_url ?? null,
    careers_apply_url: o.careers_apply_url ?? null,
    description: o.description ?? null,
    requirements: o.requirements ?? null,
    department: o.department ?? null,
    tags: o.tags ?? null,
    // Keep statements shown to applicants (not the questions themselves).
    infoboxes: (o.open_questions ?? []).filter((q) => q.kind === 'infobox' && q.body?.trim()).map((q) => q.body as string),
  };
}

/** Recruitee codes like "fulltime_permanent", "parttime", "internship". */
function recruiteeEmployment(code: string | null | undefined): string[] {
  const c = cleanStr(code)?.toLowerCase();
  if (!c) return [];
  const out: string[] = [];
  if (c.startsWith('fulltime')) out.push('full_time');
  if (c.startsWith('parttime')) out.push('part_time');
  if (c.includes('fixed_term') || c.includes('temporary')) out.push('temporary');
  if (c.includes('contract')) out.push('contract');
  if (c.includes('freelance')) out.push('freelance');
  if (c.includes('intern') || c.includes('traineeship')) out.push('internship');
  if (c.includes('apprentice')) out.push('apprenticeship');
  return out.length ? out : employmentTypesFrom([c.replace(/_/g, ' ')]);
}

export function mapRecruiteeOffer(o: RecruiteeOffer, board: AtsBoard): RawJobInput | null {
  const title = cleanStr(o.title);
  const url = cleanStr(o.careers_url);
  if (!title || !o.id || !url || (o.status && o.status !== 'published')) return null;
  const locs = o.locations ?? [];
  const locations = uniqStrings(
    locs.length
      ? locs.map((l) => joinPlace([l.city, l.state, l.country]))
      : [cleanStr(o.location)],
  );
  const single = locs.length <= 1;
  const cc = cleanStr(single ? (locs[0]?.country_code ?? o.country_code) : null)?.toUpperCase();
  const remote = o.remote === true ? 'remote' : o.hybrid === true ? 'hybrid' : o.on_site === true ? 'onsite' : null;
  const s = o.salary;
  const min = positiveNumber(s?.min);
  const max = positiveNumber(s?.max);
  const salary =
    min !== null || max !== null
      ? { min, max, currency: cleanStr(s?.currency)?.toUpperCase() ?? null, period: salaryPeriodFrom(s?.period), raw: null }
      : null;
  const parts = [o.description, o.requirements ? (/^\s*<h\d/i.test(o.requirements) ? o.requirements : `<h3>Requirements</h3>${o.requirements}`) : null];
  if (o.infoboxes?.length) parts.push(`<h3>Application notes</h3>${o.infoboxes.join('\n')}`);
  const html = parts.filter(Boolean).join('\n');
  return {
    externalId: makeExternalId(board.slug, o.id),
    title,
    company: boardName(board, o.company_name),
    url,
    applyUrl: cleanStr(o.careers_apply_url),
    department: cleanStr(o.department),
    locations,
    countryCode: cc && /^[A-Z]{2}$/.test(cc) ? cc : null,
    city: single ? cleanStr(locs[0]?.city ?? o.city) : null,
    state: single ? cleanStr(locs[0]?.state ?? o.state_name) : null,
    postalCode: single ? cleanStr(locs[0]?.postal_code ?? o.postal_code) : null,
    remote,
    employmentTypes: recruiteeEmployment(o.employment_type_code),
    experienceLevel: cleanStr(o.experience_code)?.replace(/_/g, ' ') ?? null,
    salary,
    postedAt: toIso(o.published_at),
    updatedAt: toIso(o.updated_at),
    applicationDeadline: toIso(o.close_at),
    descriptionHtml: html || null,
    postedBy: postedByFor(board),
    tags: uniqStrings(o.tags ?? []),
    metadata: {
      ats: 'recruitee',
      board: board.slug,
      ...(o.education_code ? { educationCode: o.education_code } : {}),
      ...(o.min_hours || o.max_hours ? { hoursPerWeek: { min: o.min_hours ?? null, max: o.max_hours ?? null } } : {}),
    },
  };
}

async function loadBoard(board: AtsBoard, ctx: AdapterContext): Promise<BoardPayload<RecruiteeOffer>> {
  const data = await ctx.fetchJson<{ offers?: RecruiteeOffer[] }>(`https://${encodeURIComponent(board.slug)}.recruitee.com/api/offers/`, {
    timeoutMs: BOARD_TIMEOUT_MS,
    retries: 0,
  });
  if (!data || !Array.isArray(data.offers)) throw new Error('Unexpected response');
  const jobs = data.offers.filter((o) => !o.status || o.status === 'published').map(projectRecruiteeOffer);
  return { jobs, companyName: jobs.find((j) => j.company_name)?.company_name ?? null };
}

const def = atsDefinition({
  id: 'recruitee',
  name: 'Recruitee',
  homepage: 'https://recruitee.com',
  description: `Direct employer vacancies from ${DEFAULT_BOARDS.length} company career sites hosted on Recruitee (mostly European employers), plus your custom boards.`,
  capabilities: { keywordSearch: false, locationSearch: false, pagination: false, details: true, salary: true, postedDate: true },
  rateLimit: 'Public careers-site API (no key). Each board is fetched at most once per 30 minutes.',
  timeoutMs: 30_000,
  limitations: [
    `Searches the ${DEFAULT_BOARDS.length} built-in company boards plus custom boards from Settings — not every Recruitee customer.`,
    'Salary appears only when the employer publishes it.',
  ],
  tested: { date: '2026-12-18', ok: true, note: "10 boards: 'product manager|business analyst' → 18 jobs in 5.3s; 'software engineer' → 0 matches (no such roles on these boards)." },
});

export const spec: FanOutSpec<RecruiteeOffer> = {
  ats: 'recruitee',
  label: 'Recruitee',
  queryMode: 'board',
  budgetMs: budgetFor(def),
  load: (board, _term, ctx) => loadBoard(board, ctx),
  jobKey: (o) => String(o.id),
  title: (o) => o.title,
  publishedAtMs: (o) => toMs(o.published_at),
  map: (o, board) => mapRecruiteeOffer(o, board),
};

export const recruitee: SourceAdapter = {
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
    const unit = await loadUnit<RecruiteeOffer>(boardUnitKey('recruitee', board.slug), ctx, spec, () => loadBoard(board, ctx));
    const offer = unit.jobs().find((o) => String(o.id) === parts.id);
    return offer ? mapRecruiteeOffer(offer, board) : null;
  },
};
