/**
 * Teamtailor public career-site feeds (no key).
 *   JSON Feed: GET https://{company}.teamtailor.com/jobs.json  (JSON Feed 1.1 + embedded schema.org JobPosting:
 *              datePosted, employmentType, hiringOrganization{name,logo}, baseSalary, jobLocation[].address)
 *   RSS:       GET https://{company}.teamtailor.com/jobs.rss   (remoteStatus, department, locations)
 * Both feeds list the same jobs (same id/guid) and are fetched in parallel; the RSS
 * only adds workplace type and department, so the board still works without it.
 * Teamtailor's REST API needs a company API key — not used.
 */
import { XMLParser } from 'fast-xml-parser';
import type { RawJobInput } from '@/lib/types';
import type { AdapterContext, SourceAdapter } from '@/lib/sources/types';
import { countryName } from '@/lib/geo/countries';
import companies from '@/data/ats/teamtailor.json';
import {
  atsDefinition,
  boardName,
  boardUnitKey,
  budgetFor,
  cleanStr,
  employmentTypesFrom,
  fanOut,
  findBoard,
  joinPlace,
  loadUnit,
  makeExternalId,
  positiveNumber,
  salaryPeriodFrom,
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
const BOARD_TIMEOUT_MS = 12_000;

interface TtAddress {
  addressLocality?: string | null;
  addressRegion?: string | null;
  addressCountry?: string | null;
  postalCode?: string | null;
}

/** Compact job: JSON Feed item + its JobPosting + RSS extras. */
export interface TeamtailorJob {
  id: string;
  title: string;
  url: string;
  datePosted?: string | null;
  contentHtml?: string | null;
  employmentType?: string[];
  company?: string | null;
  logo?: string | null;
  salary?: { currency?: string | null; unit?: string | null; min?: number | null; max?: number | null } | null;
  addresses: TtAddress[];
  /** schema.org jobLocationType ("TELECOMMUTE" = remote). */
  locationType?: string | null;
  /** RSS remoteStatus: none | hybrid | temporary | fully. */
  remoteStatus?: string | null;
  department?: string | null;
}

interface FeedItem {
  id?: string;
  title?: string;
  url?: string;
  date_published?: string;
  content_html?: string;
  _jobposting?: {
    datePosted?: string;
    employmentType?: string | string[];
    jobLocationType?: string;
    hiringOrganization?: { name?: string; logo?: string };
    baseSalary?: { currency?: string; value?: { unitText?: string; value?: string | number; minValue?: string | number; maxValue?: string | number } };
    jobLocation?: { address?: TtAddress }[] | { address?: TtAddress };
  };
}

/** Continent / world-region names Teamtailor puts in addressRegion — not a state. */
const WORLD_REGIONS = /^(europe|asia|africa|oceania|antarctica|north america|south america|latin america|americas|emea|apac|latam|middle east|nordics)$/i;

export function projectTeamtailorItem(it: FeedItem): TeamtailorJob | null {
  const id = cleanStr(it.id);
  const title = cleanStr(it.title);
  const url = cleanStr(it.url);
  if (!id || !title || !url) return null;
  const jp = it._jobposting ?? {};
  const locs = Array.isArray(jp.jobLocation) ? jp.jobLocation : jp.jobLocation ? [jp.jobLocation] : [];
  const sal = jp.baseSalary;
  const v = sal?.value;
  const single = positiveNumber(v?.value);
  const salary = sal
    ? {
        currency: cleanStr(sal.currency)?.toUpperCase() ?? null,
        unit: cleanStr(v?.unitText),
        min: positiveNumber(v?.minValue) ?? single,
        max: positiveNumber(v?.maxValue) ?? single,
      }
    : null;
  return {
    id,
    title,
    url,
    datePosted: cleanStr(jp.datePosted) ?? cleanStr(it.date_published),
    contentHtml: it.content_html ?? null,
    employmentType: (Array.isArray(jp.employmentType) ? jp.employmentType : [jp.employmentType]).map((e) => cleanStr(e)).filter((e): e is string => !!e),
    company: cleanStr(jp.hiringOrganization?.name),
    logo: cleanStr(jp.hiringOrganization?.logo),
    salary: salary && (salary.min !== null || salary.max !== null) ? salary : null,
    addresses: locs.map((l) => ({
      addressLocality: cleanStr(l.address?.addressLocality),
      addressRegion: cleanStr(l.address?.addressRegion),
      addressCountry: cleanStr(l.address?.addressCountry),
      postalCode: cleanStr(l.address?.postalCode),
    })),
    locationType: cleanStr(jp.jobLocationType),
    remoteStatus: null,
    department: null,
  };
}

const rssParser = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true, isArray: (n) => n === 'item' });

/** guid → { remoteStatus, department } from the RSS feed. Exported for tests. */
export function parseTeamtailorRss(xml: string): Map<string, { remoteStatus: string | null; department: string | null }> {
  const doc = rssParser.parse(xml) as { rss?: { channel?: { item?: Record<string, unknown>[] } } };
  const out = new Map<string, { remoteStatus: string | null; department: string | null }>();
  for (const item of doc.rss?.channel?.item ?? []) {
    const guid = typeof item.guid === 'string' ? item.guid.trim() : null;
    if (!guid) continue;
    const str = (x: unknown) => (typeof x === 'string' ? cleanStr(x) : null);
    out.set(guid, { remoteStatus: str(item.remoteStatus), department: str(item['tt:department']) });
  }
  return out;
}

/** RSS remoteStatus / schema.org jobLocationType → workplace type ('temporary' = temporarily remote → unknown). */
function teamtailorRemote(j: TeamtailorJob): RawJobInput['remote'] {
  const s = j.remoteStatus?.toLowerCase();
  if (s === 'fully') return 'remote';
  if (s === 'hybrid') return 'hybrid';
  if (s === 'none') return 'onsite';
  if (j.locationType?.toUpperCase() === 'TELECOMMUTE') return 'remote';
  return null;
}

export function mapTeamtailorJob(j: TeamtailorJob, board: AtsBoard): RawJobInput | null {
  if (!j.id || !j.title || !j.url) return null;
  // addressCountry is an ISO code; show the country name ("Stockholm, Sweden").
  const places = j.addresses.map((a) =>
    joinPlace([
      a.addressLocality,
      a.addressRegion && !WORLD_REGIONS.test(a.addressRegion) ? a.addressRegion : null,
      countryName(a.addressCountry) ?? a.addressCountry,
    ]),
  );
  const one = j.addresses.length === 1 ? j.addresses[0] : null;
  const cc = one?.addressCountry?.toUpperCase() ?? null;
  const period = salaryPeriodFrom(j.salary?.unit);
  return {
    externalId: makeExternalId(board.slug, j.id),
    title: j.title,
    company: boardName(board, j.company),
    companyLogo: j.logo ?? null,
    url: j.url,
    applyUrl: null,
    department: j.department ?? null,
    locations: uniqStrings(places),
    countryCode: cc && /^[A-Z]{2}$/.test(cc) ? cc : null,
    city: one?.addressLocality ?? null,
    postalCode: one?.postalCode ?? null,
    remote: teamtailorRemote(j),
    employmentTypes: employmentTypesFrom(j.employmentType ?? []),
    salary: j.salary ? { min: j.salary.min ?? null, max: j.salary.max ?? null, currency: j.salary.currency ?? null, period, raw: null } : null,
    postedAt: toMs(j.datePosted) !== null ? j.datePosted : null,
    descriptionHtml: j.contentHtml ?? null,
    descriptionTruncated: !j.contentHtml,
    postedBy: postedByFor(board),
    metadata: { ats: 'teamtailor', board: board.slug, ...(j.remoteStatus ? { remoteStatus: j.remoteStatus } : {}) },
  };
}

async function loadBoard(board: AtsBoard, ctx: AdapterContext): Promise<BoardPayload<TeamtailorJob>> {
  const base = `https://${encodeURIComponent(board.slug)}.teamtailor.com`;
  const [feed, rss] = await Promise.all([
    ctx.fetchJson<{ items?: FeedItem[] }>(`${base}/jobs.json`, { timeoutMs: BOARD_TIMEOUT_MS, retries: 0 }),
    // Optional extras: the board works without them.
    ctx
      .fetchText(`${base}/jobs.rss`, { timeoutMs: BOARD_TIMEOUT_MS, retries: 0, headers: { accept: 'application/rss+xml, application/xml' } })
      .then(parseTeamtailorRss)
      .catch(() => null),
  ]);
  if (!feed || !Array.isArray(feed.items)) throw new Error('Unexpected response');
  const jobs = feed.items.map(projectTeamtailorItem).filter((j): j is TeamtailorJob => j !== null);
  if (rss) {
    for (const j of jobs) {
      const extra = rss.get(j.id);
      if (extra) Object.assign(j, extra);
    }
  }
  const withCompany = jobs.find((j) => j.company);
  return { jobs, companyName: withCompany?.company ?? null, companyLogo: withCompany?.logo ?? null };
}

const def = atsDefinition({
  id: 'teamtailor',
  name: 'Teamtailor',
  homepage: 'https://www.teamtailor.com',
  description: `Direct employer vacancies from ${DEFAULT_BOARDS.length} company career sites hosted on Teamtailor (mostly Nordic/European employers), plus your custom boards.`,
  capabilities: { keywordSearch: false, locationSearch: false, pagination: false, details: true, salary: true, postedDate: true },
  rateLimit: 'Public career-site feeds (JSON Feed + RSS, no key). Each board is fetched at most once per 30 minutes.',
  timeoutMs: 30_000,
  limitations: [
    `Searches the ${DEFAULT_BOARDS.length} built-in company career sites plus custom boards from Settings — not every Teamtailor customer.`,
    'Workplace type and department come from the RSS feed; when it is unavailable they stay unknown.',
  ],
  tested: { date: '2026-12-18', ok: true, note: "30 boards: 'product manager|business analyst' → 3 jobs in 8.8s, 'software engineer' → 2 jobs in 2.0s (JSON Feed + RSS)." },
});

export const spec: FanOutSpec<TeamtailorJob> = {
  ats: 'teamtailor',
  label: 'Teamtailor',
  queryMode: 'board',
  budgetMs: budgetFor(def),
  load: (board, _term, ctx) => loadBoard(board, ctx),
  jobKey: (j) => j.id,
  title: (j) => j.title,
  publishedAtMs: (j) => toMs(j.datePosted),
  map: (j, board) => mapTeamtailorJob(j, board),
};

export const teamtailor: SourceAdapter = {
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
    const unit = await loadUnit<TeamtailorJob>(boardUnitKey('teamtailor', board.slug), ctx, spec, () => loadBoard(board, ctx));
    const j = unit.jobs().find((x) => x.id === parts.id);
    return j ? mapTeamtailorJob(j, board) : null;
  },
};
