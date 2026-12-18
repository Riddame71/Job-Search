/**
 * Shared helpers for the remote / startup / community source adapters (S1).
 *
 * Everything here is pure (no I/O) except `mapLimit`, so the trickier parsing
 * can be unit-tested with captured fixture strings.
 */
import * as he from 'he';
import { XMLParser } from 'fast-xml-parser';
import type { RawJobInput, SalaryPeriod, SourceSearchParams } from '@/lib/types';
import type { AdapterContext, SupportResult } from '@/lib/sources/types';
import { expandTitles } from '@/lib/search/titles';
import { titleMatchScore } from '@/lib/search/title-match';

/* ------------------------------------------------------------------ */
/* Support / query planning                                            */
/* ------------------------------------------------------------------ */

/**
 * supports() for boards that only publish remote jobs: they are not applicable
 * only when the user restricted the workplace filter to non-remote types.
 */
export function remoteOnlySupport(params: SourceSearchParams, sourceName: string): SupportResult {
  if (params.workplace.length > 0 && !params.workplace.includes('remote')) {
    return {
      ok: false,
      reason: `${sourceName} only lists remote jobs, but the current search excludes remote work.`,
    };
  }
  return { ok: true };
}

/**
 * The upstream query terms for keyword-capable sources: the requested titles
 * (expanded with related titles when asked) or, without titles, the include
 * keywords. Deduplicated case-insensitively; capped with a visible warning.
 */
export function plannedQueries(
  params: SourceSearchParams,
  ctx: Pick<AdapterContext, 'warn'>,
  sourceName: string,
  max: number,
): string[] {
  const base = params.titles.length
    ? expandTitles(params.titles, params.relatedTitles)
    : params.keywords;
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const raw of base) {
    const t = raw.replace(/\s+/g, ' ').trim();
    const key = t.toLowerCase();
    if (t.length < 2 || seen.has(key)) continue;
    seen.add(key);
    terms.push(t);
  }
  if (terms.length > max) {
    ctx.warn(
      `${sourceName}: searched the first ${max} of ${terms.length} titles/keywords (per-search request cap). Skipped: ${terms
        .slice(max)
        .join(', ')}.`,
    );
    return terms.slice(0, max);
  }
  return terms;
}

/** European countries (EU, EEA, UK, CH, Balkans, Ukraine, Moldova…) for coverage checks. */
export const EUROPE = new Set([
  'AD', 'AL', 'AT', 'BA', 'BE', 'BG', 'BY', 'CH', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FO', 'FR', 'GB', 'GG', 'GI',
  'GR', 'HR', 'HU', 'IE', 'IM', 'IS', 'IT', 'JE', 'LI', 'LT', 'LU', 'LV', 'MC', 'MD', 'ME', 'MK', 'MT', 'NL', 'NO', 'PL',
  'PT', 'RO', 'RS', 'SE', 'SI', 'SK', 'SM', 'UA', 'VA', 'XK',
]);
/** Region ids (see @/lib/geo/regions) that overlap Europe. */
export const EUROPE_REGIONS = new Set(['europe', 'eu', 'eea', 'dach', 'nordics', 'benelux', 'uk_ireland', 'emea']);

/**
 * True when the search has no location restriction or at least one selected
 * location can overlap the source's coverage (country codes / region ids).
 * Selections without a known country code count as overlapping (be lenient).
 */
export function locationsOverlap(params: SourceSearchParams, countries: Set<string>, regions: Set<string>): boolean {
  if (!params.locations.length) return true;
  return params.locations.some((l) => {
    if (l.kind === 'region') {
      if (l.regionId && regions.has(l.regionId)) return true;
      return l.countryCodes.some((c) => countries.has(c));
    }
    if (!l.countryCode) return true;
    return countries.has(l.countryCode.toUpperCase());
  });
}

/** Epoch-ms lower bound for postedAt, or null when any date is accepted. */
export function cutoffMs(params: SourceSearchParams, now: Date): number | null {
  return params.maxAgeDays ? now.getTime() - params.maxAgeDays * 86_400_000 : null;
}

/**
 * Pre-filter a large feed by title before normalization (the server prefilter
 * would drop the same jobs later, this just avoids normalizing thousands of
 * irrelevant listings). No titles → everything is kept.
 */
export function filterByTitles<T extends { title: string }>(items: T[], params: SourceSearchParams): T[] {
  if (!params.titles.length) return items;
  const opts = { related: params.relatedTitles, exact: params.exactTitle };
  return items.filter((it) => titleMatchScore(it.title, params.titles, opts) > 0);
}

/** Keep the first copy of every externalId. */
export function dedupeByExternalId(jobs: RawJobInput[]): RawJobInput[] {
  const seen = new Set<string>();
  const out: RawJobInput[] = [];
  for (const j of jobs) {
    if (seen.has(j.externalId)) continue;
    seen.add(j.externalId);
    out.push(j);
  }
  return out;
}

/** Run `fn` over items with at most `concurrency` in flight; results keep input order. */
export async function mapLimit<T, R>(items: T[], concurrency: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Short human-readable message for an unknown error. */
export function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/* ------------------------------------------------------------------ */
/* Dates                                                               */
/* ------------------------------------------------------------------ */

/**
 * Parse ISO / RFC 2822 / epoch (s or ms, number or numeric string) into a Date.
 * ISO date-times without a zone are treated as UTC. Invalid → null.
 */
export function parseDate(v: unknown): Date | null {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === 'number' || (typeof v === 'string' && /^\d{9,13}$/.test(v.trim()))) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return null;
    const d = new Date(n < 1e12 ? n * 1000 : n);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof v !== 'string') return null;
  let s = v.trim();
  // "2026-12-17T08:53:56" (no zone) → UTC
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) s += 'Z';
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** ISO string or null. */
export function isoDate(v: unknown): string | null {
  return parseDate(v)?.toISOString() ?? null;
}

/* ------------------------------------------------------------------ */
/* Text                                                                */
/* ------------------------------------------------------------------ */

/** Trimmed non-empty string or null. */
export function str(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t : null;
}

/** Decode HTML entities (named + numeric). */
export function decodeEntities(s: string): string {
  return he.decode(s);
}

/** HTML that a source escaped twice ("&lt;div&gt;…") → HTML; anything else unchanged. */
export function unescapeHtml(s: string | null): string | null {
  if (!s) return null;
  return /^\s*&lt;[a-z!/]/i.test(s) ? decodeEntities(s) : s;
}

/** Crude HTML → text for header parsing (the normalizer does the real conversion). */
export function htmlToPlain(html: string): string {
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
      .replace(/<p[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

/** Remove flag emoji (regional-indicator pairs) and tidy whitespace. */
export function stripFlags(s: string): string {
  return s
    .replace(/[\u{1F1E6}-\u{1F1FF}]{2}/gu, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+,/g, ',')
    .trim();
}

/* Windows-1252 characters for bytes 0x80–0x9F (used when text was double-encoded via cp1252). */
const CP1252: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89,
  'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95,
  '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
};
const CP1252_CLASS = Object.keys(CP1252).join('');
const MOJIBAKE_RE = new RegExp(`[\\u00c2-\\u00f4][\\u0080-\\u00bf${CP1252_CLASS}]{1,3}`, 'g');
const utf8 = new TextDecoder('utf-8', { fatal: true });

/**
 * Repair UTF-8 text that was decoded as Latin-1/Windows-1252 and re-encoded
 * (e.g. Remote OK serves "weâ\u0080\u0099re" for "we’re"). Only sequences that form
 * valid UTF-8 are replaced, so legitimate accented text is left untouched.
 */
export function fixMojibake(s: string): string {
  if (!s || !/[\u00c2-\u00f4]/.test(s)) return s;
  return s.replace(MOJIBAKE_RE, (m) => {
    const bytes: number[] = [];
    for (const ch of m) {
      const code = ch.charCodeAt(0);
      bytes.push(code <= 0xff ? code : (CP1252[ch] ?? -1));
    }
    if (bytes.includes(-1)) return m;
    const lead = bytes[0];
    const need = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : 2;
    if (bytes.length < need) return m;
    try {
      const fixed = utf8.decode(Uint8Array.from(bytes.slice(0, need)));
      return fixed + m.slice(need);
    } catch {
      return m;
    }
  });
}

/* ------------------------------------------------------------------ */
/* Salary                                                              */
/* ------------------------------------------------------------------ */

/** Map common source period words to SalaryPeriod. Unknown → null. */
export function salaryPeriod(v: unknown): SalaryPeriod | null {
  const s = String(v ?? '').toLowerCase().trim();
  if (!s) return null;
  if (/^(year|yearly|annual|annually|per year|yr|y)$/.test(s)) return 'year';
  if (/^(month|monthly|per month|mo)$/.test(s)) return 'month';
  if (/^(week|weekly|per week|wk)$/.test(s)) return 'week';
  if (/^(day|daily|per day)$/.test(s)) return 'day';
  if (/^(hour|hourly|per hour|hr)$/.test(s)) return 'hour';
  return null;
}

/** Positive finite number or null (0 / negative / NaN mean "not advertised"). */
export function positiveNumber(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v.replace(/[, ]/g, '')) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/* ------------------------------------------------------------------ */
/* URLs                                                                */
/* ------------------------------------------------------------------ */

/** Parse an absolute http(s) URL (adds https:// to bare domains). null when invalid. */
export function toUrl(raw: string | null | undefined): URL | null {
  if (!raw) return null;
  let s = raw.trim().replace(/[).,;]+$/, '');
  if (!/^https?:\/\//i.test(s)) {
    if (!/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(s)) return null;
    s = `https://${s}`;
  }
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null;
  } catch {
    return null;
  }
}

/** Hosts whose URLs are (almost) always one specific vacancy / application. */
const ATS_HOST_RE =
  /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|recruitee\.com|teamtailor\.com|smartrecruiters\.com|breezy\.hr|bamboohr\.com|personio\.(de|com)|jobvite\.com|myworkdayjobs\.com|icims\.com|workatastartup\.com|dover\.com|rippling\.com|pinpointhq\.com|join\.com|homerun\.co|polymer\.co|gem\.com|welcometothejungle\.com|wellfound\.com|notion\.site)$/i;

/**
 * Heuristic: does this URL point at one vacancy or its application form (not a
 * generic careers/company homepage)? Used to decide whether a link may be
 * exposed as `applyUrl` (golden rule 4).
 */
export function isVacancyUrl(raw: string | null | undefined): boolean {
  const u = toUrl(raw);
  if (!u) return false;
  const path = u.pathname.replace(/\/+$/, '');
  const segs = path.split('/').filter(Boolean);
  const host = u.hostname.toLowerCase();
  // Explicit posting ids in the query (Greenhouse/Ashby/Lever embeds) identify one vacancy.
  if (/[?&](gh_jid|ashby_jid|lever-origin|jobid|job_id|jid)=/i.test(u.search)) return true;
  if (host.endsWith('ycombinator.com')) return /^\/companies\/[^/]+\/jobs\/[^/]+/.test(path);
  if (ATS_HOST_RE.test(host)) {
    if (host.endsWith('notion.site')) return segs.length >= 1;
    // board root (e.g. jobs.ashbyhq.com/acme) is a list, a deeper path is a posting
    if (/(^|\.)(jobs\.ashbyhq\.com|jobs\.lever\.co|boards\.greenhouse\.io|job-boards\.greenhouse\.io|apply\.workable\.com)$/.test(host)) {
      return segs.length >= 2;
    }
    return segs.length >= 1 && !/^(careers?|jobs)$/i.test(segs[segs.length - 1]);
  }
  if (segs.some((s) => /^apply$/i.test(s))) return true;
  // /careers/<role-slug>, /jobs/<id>, /job/<slug>, /positions/<slug>, /openings/<slug>
  const i = segs.findIndex((s) => /^(careers?|jobs?|positions?|openings?|vacanc(y|ies)|roles?|join-us|work-with-us)$/i.test(s));
  if (i >= 0 && i < segs.length - 1) {
    const rest = segs.slice(i + 1).join('/');
    return /[a-z0-9]-[a-z0-9]|\d{3,}/i.test(rest);
  }
  return false;
}

/** URL with an empty path (company homepage), else null. */
export function homepageOf(raw: string | null | undefined): string | null {
  const u = toUrl(raw);
  if (!u) return null;
  return u.pathname.replace(/\/+$/, '') === '' && !u.search ? `${u.protocol}//${u.host}` : null;
}

/* ------------------------------------------------------------------ */
/* XML / RSS                                                           */
/* ------------------------------------------------------------------ */

const rssParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  cdataPropName: '__cdata',
  htmlEntities: true,
  // Large job feeds contain many escaped-HTML entities; the defaults are tuned for small documents.
  processEntities: { enabled: true, maxEntityCount: 1e7, maxExpandedLength: 1e9, maxTotalExpansions: 1e9 },
  isArray: (name) => name === 'item' || name === 'entry' || name === 'category',
});

export type XmlNode = Record<string, unknown>;

/** Parse an RSS 2.0 (or Atom) document and return its items. Throws on non-XML input. */
export function parseFeedItems(xml: string): XmlNode[] {
  const head = xml.slice(0, 500).trimStart();
  if (!head.startsWith('<')) throw new Error('Feed is not XML');
  if (/^<!doctype html|^<html/i.test(head)) throw new Error('Feed returned an HTML page instead of XML');
  const doc = rssParser.parse(xml) as XmlNode;
  const rss = doc.rss as XmlNode | undefined;
  const channel = (rss?.channel ?? doc.channel) as XmlNode | undefined;
  if (channel) return (channel.item as XmlNode[] | undefined) ?? [];
  const feed = doc.feed as XmlNode | undefined;
  if (feed) return (feed.entry as XmlNode[] | undefined) ?? [];
  throw new Error('Unrecognized feed format');
}

/**
 * Text of an XML node value: plain strings (entities already decoded by the
 * parser), CDATA sections (raw), `#text` nodes, or the first array element.
 */
export function xmlText(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') return str(v);
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) {
    for (const x of v) {
      const t = xmlText(x);
      if (t) return t;
    }
    return null;
  }
  if (typeof v === 'object') {
    const o = v as XmlNode;
    if (o.__cdata !== undefined) {
      const c = Array.isArray(o.__cdata) ? o.__cdata.join('') : String(o.__cdata);
      return str(c);
    }
    if (o['#text'] !== undefined) return str(String(o['#text']));
  }
  return null;
}

/** Attribute value of a node (e.g. media:content @_url). */
export function xmlAttr(v: unknown, attr: string): string | null {
  if (!v || typeof v !== 'object') return null;
  const node = (Array.isArray(v) ? v[0] : v) as XmlNode | undefined;
  return node ? str(node[`@_${attr}`]) : null;
}
