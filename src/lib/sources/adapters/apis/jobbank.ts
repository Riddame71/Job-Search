/**
 * Job Bank (Government of Canada, ESDC) — official job-search Atom/RSS feed.
 *
 *  GET https://www.jobbank.gc.ca/jobsearch/feed/jobSearchRSSfeed?searchstring=<term>&sort=D[&fprov=ON]
 *
 * Verified 2026-12-18: `searchstring` and `fprov` (province) are honoured; `locationstring`
 * and `fage` are ignored by the feed, which carries only the newest postings (≈ last 2–3 days).
 * The entry <updated> timestamp equals the "Posted on" date shown on the posting page
 * (checked on live postings), so it is used as the publication date.
 *
 * Entry summary (HTML): "Job number: …<br>Location: Winnipeg (MB)<br>Employer: …<br>Salary: $30.30 hourly".
 * Salaries on Job Bank are in Canadian dollars.
 */
import { XMLParser } from 'fast-xml-parser';
import type { RawJobInput, SalaryPeriod, SourceSearchParams } from '@/lib/types';
import type { AdapterContext, AdapterSearchResult, SourceAdapter } from '@/lib/sources/types';
import {
  bareStateCode,
  cleanText,
  countrySupport,
  dedupeRaw,
  locationQueries,
  searchTerms,
  settleAll,
  toNumber,
} from './shared';

const FEED = 'https://www.jobbank.gc.ca/jobsearch/feed/jobSearchRSSfeed';
const NAME = 'Job Bank Canada';

const PROVINCES: Record<string, string> = {
  alberta: 'AB',
  'british columbia': 'BC',
  manitoba: 'MB',
  'new brunswick': 'NB',
  'newfoundland and labrador': 'NL',
  'nova scotia': 'NS',
  'northwest territories': 'NT',
  nunavut: 'NU',
  ontario: 'ON',
  'prince edward island': 'PE',
  quebec: 'QC',
  québec: 'QC',
  saskatchewan: 'SK',
  yukon: 'YT',
};
const PROVINCE_CODES = new Set(Object.values(PROVINCES));

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', trimValues: true });

interface FeedEntry {
  title?: string | { '#text'?: string };
  link?: { '@_href'?: string } | { '@_href'?: string }[];
  id?: string;
  updated?: string;
  summary?: string | { '#text'?: string };
}

function text(v: unknown): string {
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object' && '#text' in v) return String((v as { '#text'?: unknown })['#text'] ?? '');
  return v === undefined || v === null ? '' : String(v);
}

/** Pull "Label: value" pairs out of the summary HTML. */
function summaryFields(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of html.split(/<br\s*\/?>/i)) {
    const m = /<strong>\s*([^<:]+?)\s*:?\s*<\/strong>\s*:?\s*([\s\S]*)$/i.exec(part.trim());
    if (m) out[m[1].trim().toLowerCase()] = cleanText(m[2]);
  }
  return out;
}

const PERIODS: Record<string, SalaryPeriod> = {
  hourly: 'hour',
  'per hour': 'hour',
  daily: 'day',
  weekly: 'week',
  'bi-weekly': 'week', // not representable exactly — handled below (dropped)
  monthly: 'month',
  annually: 'year',
  yearly: 'year',
};

/** "$27.00 to $71.00 hourly" → structured CAD salary; null when not parseable. */
export function parseJobBankSalary(raw: string | undefined): RawJobInput['salary'] {
  if (!raw) return null;
  const m = /\$\s*([\d,]+(?:\.\d+)?)\s*(?:(?:to|-|–)\s*\$?\s*([\d,]+(?:\.\d+)?))?\s*(hourly|per hour|daily|bi-weekly|weekly|monthly|annually|yearly)/i.exec(raw);
  if (!m) return null;
  const unit = m[3].toLowerCase();
  if (unit === 'bi-weekly') return null;
  const min = toNumber(m[1]);
  const max = m[2] ? toNumber(m[2]) : min;
  if (min === null) return null;
  return { min, max, currency: 'CAD', period: PERIODS[unit] ?? null, raw };
}

/** "Winnipeg (MB)" → "Winnipeg, MB, Canada". */
function locationText(raw: string | undefined): { text: string | null; city: string | null; province: string | null } {
  if (!raw) return { text: null, city: null, province: null };
  const m = /^(.*?)\s*\(([A-Z]{2})\)\s*$/.exec(raw.trim());
  if (m && PROVINCE_CODES.has(m[2])) return { text: `${m[1]}, ${m[2]}, Canada`, city: m[1] || null, province: m[2] };
  return { text: `${raw.trim()}, Canada`, city: null, province: null };
}

export function mapJobBankEntry(e: FeedEntry): RawJobInput | null {
  const links = Array.isArray(e.link) ? e.link : e.link ? [e.link] : [];
  const url = links.map((l) => l['@_href']).find((h): h is string => !!h && /jobposting\/\d+/.test(h));
  const title = cleanText(text(e.title));
  if (!url || !title) return null;
  const postingId = /jobposting\/(\d+)/.exec(url)![1];
  const fields = summaryFields(text(e.summary));
  const loc = locationText(fields.location);
  const salaryRaw = fields.salary;
  const salary = parseJobBankSalary(salaryRaw);
  return {
    externalId: postingId,
    title,
    company: fields.employer ?? '',
    url,
    locations: loc.text ? [loc.text] : [],
    countryCode: 'CA',
    city: loc.city,
    state: loc.province,
    salary,
    // Unparsed amounts are still Canadian dollars: make the currency explicit for the normalizer.
    salaryText: !salary && salaryRaw ? salaryRaw.replace(/(^|[^A-Z])\$/g, '$1C$') : null,
    postedAt: e.updated ?? null,
    metadata: { jobNumber: fields['job number'] ?? null },
  };
}

export function parseJobBankFeed(xml: string): RawJobInput[] {
  const doc = parser.parse(xml) as { feed?: { entry?: FeedEntry | FeedEntry[] } };
  const entries = doc.feed?.entry ? (Array.isArray(doc.feed.entry) ? doc.feed.entry : [doc.feed.entry]) : [];
  return entries.map(mapJobBankEntry).filter((j): j is RawJobInput => !!j);
}

function provinceOf(code: string | null | undefined, name: string | null | undefined): string | null {
  const c = bareStateCode(code);
  if (c && PROVINCE_CODES.has(c)) return c;
  return name ? (PROVINCES[name.trim().toLowerCase()] ?? null) : null;
}

export const jobbank: SourceAdapter = {
  def: {
    id: 'jobbank',
    name: NAME,
    homepage: 'https://www.jobbank.gc.ca',
    category: 'government',
    method: 'rss',
    description: "Government of Canada's national job board (ESDC Job Bank) via its official search feed.",
    countries: ['CA'],
    remoteOnly: false,
    jobTypes: ['all'],
    capabilities: { keywordSearch: true, locationSearch: true, pagination: false, details: false, salary: true, postedDate: true },
    rateLimit: 'Public feed; one request per title (max 6), 3 in parallel, cached 30 min.',
    cacheTtlSeconds: 1800,
    timeoutMs: 25000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: [
      'Canada only. The feed carries only the newest postings (roughly the last 2–3 days).',
      'Matching is occupation-based, so loosely related titles are returned and then filtered by title.',
      'No description in the feed — open the posting on Job Bank for the full text.',
    ],
    attribution: 'Source: Job Bank, Employment and Social Development Canada.',
    tested: { date: '2026-12-18', ok: true, note: 'Live: feed with searchstring/sort/fprov verified; <updated> matches "Posted on".' },
  },

  supports(params) {
    return countrySupport(params, ['CA'], 'Job Bank only lists jobs in Canada.');
  },

  async search(params: SourceSearchParams, ctx: AdapterContext): Promise<AdapterSearchResult> {
    const terms = searchTerms(params, 6, ctx, NAME);
    const queries = locationQueries(params.locations, ['CA']);
    // Province filter only when every selection inside Canada is a province or a place in one.
    const wholeCountry = !queries.length || queries.some((q) => !q.place);
    const provinces = wholeCountry
      ? []
      : [...new Set(queries.map((q) => provinceOf(q.place?.stateCode, q.place?.stateName)).filter((p): p is string => !!p))];
    const provinceList: (string | null)[] = provinces.length && provinces.length <= 3 ? provinces : [null];
    const combos = (terms.length ? terms : ['']).flatMap((t) => provinceList.map((p) => ({ t, p }))).slice(0, 10);
    if (combos.length < (terms.length || 1) * provinceList.length) ctx.warn(`${NAME}: searched the first 10 title × province combinations.`);

    const feeds = await settleAll(
      ctx,
      combos.map(({ t, p }) => () => {
        const u = new URL(FEED);
        if (t) u.searchParams.set('searchstring', t);
        u.searchParams.set('sort', 'D');
        if (p) u.searchParams.set('fprov', p);
        return ctx.fetchText(u.toString(), { ttlSeconds: 900, headers: { accept: 'application/atom+xml, application/xml;q=0.9, */*;q=0.5' } });
      }),
      NAME,
    );
    const jobs = feeds.flatMap(parseJobBankFeed);
    return { jobs: dedupeRaw(jobs), total: null, hasMore: false, nextPage: null };
  },
};
