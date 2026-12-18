/**
 * Personio public job XML feed (no key).
 *   Feed: GET https://{company}.jobs.personio.de/xml?language=en   (fallback: .jobs.personio.com)
 *   Job:  https://{company}.jobs.personio.de/job/{id}
 * Provides createdAt (when the position was created in Personio — the only
 * date the feed has; used as the posting date), employmentType, seniority,
 * schedule, yearsOfExperience and HTML description sections.
 *
 * The English feed only carries descriptions that have an English version.
 * When positions come without one, the default-language feed (/xml, often
 * German) is fetched once and its descriptions fill the gaps.
 */
import { XMLParser } from 'fast-xml-parser';
import type { RawJobInput } from '@/lib/types';
import type { AdapterContext, SourceAdapter } from '@/lib/sources/types';
import { HttpError } from '@/lib/server/http';
import companies from '@/data/ats/personio.json';
import {
  atsDefinition,
  boardName,
  boardUnitKey,
  budgetFor,
  cleanStr,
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
const BOARD_TIMEOUT_MS = 12_000;

export interface PersonioPosition {
  id: string;
  name: string;
  subcompany?: string | null;
  offices: string[];
  department?: string | null;
  recruitingCategory?: string | null;
  employmentType?: string | null;
  seniority?: string | null;
  schedule?: string | null;
  yearsOfExperience?: string | null;
  occupation?: string | null;
  occupationCategory?: string | null;
  keywords?: string[];
  createdAt?: string | null;
  /** Feed-provided posting URL, when present. */
  url?: string | null;
  sections: { name: string; value: string }[];
  combinedHtml?: string | null;
  /** True when the description came from the default-language feed (no English version). */
  defaultLanguageDescription?: boolean;
}

const parser = new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false,
  trimValues: true,
  isArray: (name) => ['position', 'jobDescription', 'office'].includes(name),
});

const text = (v: unknown): string | null => (typeof v === 'string' || typeof v === 'number' ? cleanStr(String(v)) : null);

/** Parse a Personio XML feed into compact positions. Exported for tests. */
export function parsePersonioXml(xml: string): PersonioPosition[] {
  const doc = parser.parse(xml) as { 'workzag-jobs'?: { position?: Record<string, unknown>[] } };
  const positions = doc['workzag-jobs']?.position ?? [];
  return positions
    .map((p): PersonioPosition | null => {
      const id = text(p.id);
      const name = text(p.name);
      if (!id || !name) return null;
      const extra = (p.additionalOffices as { office?: unknown[] } | undefined)?.office ?? [];
      const offices = uniqStrings([...((p.office as unknown[]) ?? []), ...extra].map(text));
      const descs = ((p.jobDescriptions as { jobDescription?: { name?: unknown; value?: unknown }[] } | undefined)?.jobDescription ?? [])
        .map((d) => ({ name: text(d.name) ?? '', value: typeof d.value === 'string' ? d.value.trim() : '' }))
        .filter((d) => d.value);
      return {
        id,
        name,
        subcompany: text(p.subcompany),
        offices,
        department: text(p.department),
        recruitingCategory: text(p.recruitingCategory),
        employmentType: text(p.employmentType),
        seniority: text(p.seniority),
        schedule: text(p.schedule),
        yearsOfExperience: text(p.yearsOfExperience),
        occupation: text(p.occupation),
        occupationCategory: text(p.occupationCategory),
        keywords: (text(p.keywords) ?? '').split(',').map((k) => k.trim()).filter(Boolean),
        createdAt: text(p.createdAt),
        url: text(p.applyUrl) ?? text(p.url),
        sections: descs,
        combinedHtml: descs.length ? null : typeof p.jobDescriptionCombined === 'string' ? p.jobDescriptionCombined : null,
      };
    })
    .filter((p): p is PersonioPosition => p !== null);
}

/** Map Personio's employmentType + schedule to employment types (raw values kept when unmapped). */
function personioEmployment(p: PersonioPosition): string[] {
  const out: string[] = [];
  const schedule = p.schedule?.toLowerCase() ?? '';
  if (schedule === 'full-time' || schedule === 'full-or-part-time') out.push('full_time');
  if (schedule === 'part-time' || schedule === 'full-or-part-time') out.push('part_time');
  const type = p.employmentType?.toLowerCase() ?? '';
  if (type === 'intern') out.push('internship');
  else if (type === 'freelance') out.push('freelance');
  else if (type === 'temporary' || type === 'fixed_term') out.push('temporary');
  else if (type === 'working_student') out.push('Working student');
  else if (type === 'trainee') out.push('Trainee');
  return [...new Set(out)];
}

/** "2-5" → {min:2,max:5}; "lt-1" → {min:0,max:1}; "10+" → {min:10,max:null}. */
export function personioYears(v: string | null | undefined): { min: number | null; max: number | null } | null {
  const s = cleanStr(v)?.toLowerCase();
  if (!s) return null;
  if (s === 'lt-1') return { min: 0, max: 1 };
  const range = s.match(/^(\d+)-(\d+)$/);
  if (range) return { min: Number(range[1]), max: Number(range[2]) };
  const plus = s.match(/^(\d+)\+$|^gt-(\d+)$/);
  if (plus) return { min: Number(plus[1] ?? plus[2]), max: null };
  return null;
}

export function personioJobUrl(slug: string, id: string): string {
  return `https://${slug}.jobs.personio.de/job/${encodeURIComponent(id)}`;
}

export function mapPersonioPosition(p: PersonioPosition, board: AtsBoard): RawJobInput | null {
  if (!p.id || !p.name) return null;
  const html = p.sections.length
    ? p.sections.map((s) => `${s.name ? `<h3>${s.name}</h3>` : ''}${s.value}`).join('\n')
    : (p.combinedHtml ?? null);
  const years = personioYears(p.yearsOfExperience);
  const url = p.url && /^https?:\/\//i.test(p.url) ? p.url : personioJobUrl(board.slug, p.id);
  return {
    externalId: makeExternalId(board.slug, p.id),
    title: p.name,
    company: boardName(board, p.subcompany),
    url,
    applyUrl: null,
    department: p.department ?? null,
    locations: p.offices,
    employmentTypes: personioEmployment(p),
    experienceLevel: p.seniority ?? null,
    postedAt: toMs(p.createdAt) !== null ? p.createdAt : null,
    descriptionHtml: html,
    // No description in either feed: the posting page is the only full source.
    descriptionTruncated: !html,
    postedBy: postedByFor(board),
    tags: uniqStrings(p.keywords ?? []),
    metadata: {
      ats: 'personio',
      board: board.slug,
      ...(p.subcompany ? { legalEntity: p.subcompany } : {}),
      ...(years ? { yearsOfExperience: years } : {}),
      ...(p.occupationCategory ? { occupationCategory: p.occupationCategory } : {}),
      ...(p.recruitingCategory ? { recruitingCategory: p.recruitingCategory } : {}),
      ...(p.defaultLanguageDescription ? { descriptionLanguage: 'company default (no English version)' } : {}),
    },
  };
}

async function loadBoard(board: AtsBoard, ctx: AdapterContext): Promise<BoardPayload<PersonioPosition>> {
  const get = (tld: 'de' | 'com', query: string) =>
    ctx.fetchText(`https://${encodeURIComponent(board.slug)}.jobs.personio.${tld}/xml${query}`, {
      timeoutMs: BOARD_TIMEOUT_MS,
      retries: 0,
      headers: { accept: 'application/xml, text/xml' },
    });
  let tld: 'de' | 'com' = 'de';
  let xml: string;
  try {
    xml = await get(tld, '?language=en');
  } catch (err) {
    if (!(err instanceof HttpError && err.status === 404)) throw err;
    tld = 'com';
    xml = await get(tld, '?language=en');
  }
  if (!/<workzag-jobs/i.test(xml)) throw new Error('Unexpected response');
  const jobs = parsePersonioXml(xml);
  const missing = jobs.filter((p) => !p.sections.length && !p.combinedHtml);
  if (missing.length) {
    // Fill gaps from the default-language feed; on failure keep the English data.
    try {
      const fallback = await get(tld, '');
      const byId = new Map(parsePersonioXml(fallback).map((p) => [p.id, p]));
      for (const p of missing) {
        const d = byId.get(p.id);
        if (!d || (!d.sections.length && !d.combinedHtml)) continue;
        p.sections = d.sections;
        p.combinedHtml = d.combinedHtml;
        p.defaultLanguageDescription = true;
      }
    } catch {
      /* descriptions stay empty → descriptionTruncated */
    }
  }
  return { jobs };
}

const def = atsDefinition({
  id: 'personio',
  name: 'Personio',
  homepage: 'https://www.personio.com',
  description: `Direct employer vacancies from ${DEFAULT_BOARDS.length} company career pages hosted on Personio (mostly DACH/European employers), plus your custom boards.`,
  capabilities: { keywordSearch: false, locationSearch: false, pagination: false, details: true, salary: false, postedDate: true },
  rateLimit: 'Public XML job feed (no key). Each board is fetched at most once per 30 minutes.',
  timeoutMs: 30_000,
  limitations: [
    `Searches the ${DEFAULT_BOARDS.length} built-in company boards plus custom boards from Settings — not every Personio customer.`,
    'Offices are city names only; the country is inferred from the city.',
    'The feed has no salary or workplace-type fields.',
    'The posting date is the position\'s creation date in Personio (the only date the feed provides).',
    'Descriptions without an English version are shown in the company\'s default language (often German).',
  ],
  tested: { date: '2026-12-18', ok: true, note: "17 boards: 'product manager|business analyst' → 5 jobs in 7.2s, 'software engineer' → 9 jobs in 4.2s; default-language description fill verified." },
});

export const spec: FanOutSpec<PersonioPosition> = {
  ats: 'personio',
  label: 'Personio',
  queryMode: 'board',
  budgetMs: budgetFor(def),
  load: (board, _term, ctx) => loadBoard(board, ctx),
  jobKey: (p) => p.id,
  title: (p) => p.name,
  publishedAtMs: (p) => toMs(p.createdAt),
  map: (p, board) => mapPersonioPosition(p, board),
};

export const personio: SourceAdapter = {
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
    const unit = await loadUnit<PersonioPosition>(boardUnitKey('personio', board.slug), ctx, spec, () => loadBoard(board, ctx));
    const p = unit.jobs().find((x) => x.id === parts.id);
    return p ? mapPersonioPosition(p, board) : null;
  },
};
