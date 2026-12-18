/**
 * Shared helpers for the official-API / government / aggregator adapters (S3).
 *
 * Everything here is pure (no network) so it can be unit-tested. Adapters use:
 *  - search-term expansion with explicit caps (`searchTerms`, `capList`),
 *  - location-selection → upstream query mapping (`locationQueries`, `placeText`),
 *  - per-request error isolation for fan-out (`settleAll`),
 *  - small text/date utilities (`htmlToText`, `markdownToHtml`, `zonedToIso`, `dmyToIsoDate`).
 */
import * as he from 'he';
import type { LocationSelection, RawJobInput, SourceSearchParams } from '@/lib/types';
import type { AdapterContext, SupportResult } from '@/lib/sources/types';
import { expandTitles } from '@/lib/search/titles';
import { createLimiter, errorMessage } from '@/lib/server/http';

/* ------------------------------------------------------------------ */
/* Search terms                                                        */
/* ------------------------------------------------------------------ */

/**
 * The terms to send upstream: the user's titles (expanded with related titles
 * when requested, originals first) or — when no titles are given — the include
 * keywords. Case-insensitive de-duplication. When more terms exist than the
 * API budget allows, the list is capped and the cap is reported via ctx.warn
 * (never a silent cap). Returns [] when the user gave neither titles nor keywords.
 */
export function searchTerms(
  params: Pick<SourceSearchParams, 'titles' | 'relatedTitles' | 'keywords'>,
  max: number,
  ctx?: Pick<AdapterContext, 'warn'>,
  sourceName = 'This source',
): string[] {
  const base = params.titles.length ? expandTitles(params.titles, params.relatedTitles) : params.keywords;
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const t of base) {
    const v = (t ?? '').replace(/\s+/g, ' ').trim();
    const k = v.toLowerCase();
    if (v && !seen.has(k)) {
      seen.add(k);
      terms.push(v);
    }
  }
  if (terms.length > max) {
    ctx?.warn(`${sourceName}: searched the first ${max} of ${terms.length} titles/keywords to stay within the API's request budget.`);
    return terms.slice(0, max);
  }
  return terms;
}

/** Cap a list of upstream request combinations, reporting the cap. */
export function capList<T>(items: T[], max: number, ctx: Pick<AdapterContext, 'warn'>, message: string): T[] {
  if (items.length <= max) return items;
  ctx.warn(`${message} (searched ${max} of ${items.length} title × location combinations).`);
  return items.slice(0, max);
}

/* ------------------------------------------------------------------ */
/* Locations                                                           */
/* ------------------------------------------------------------------ */

/** ISO2 codes covered by a selection: regions → member countries, others → their country. */
export function selectionCountries(sel: LocationSelection): string[] {
  if (sel.kind === 'region') return (sel.countryCodes ?? []).map((c) => c.toUpperCase());
  if (sel.countryCode) return [sel.countryCode.toUpperCase()];
  return (sel.countryCodes ?? []).map((c) => c.toUpperCase());
}

/** Every ISO2 country code covered by the user's location selection. */
export function selectedCountryCodes(locations: LocationSelection[]): string[] {
  const out = new Set<string>();
  for (const l of locations) for (const c of selectionCountries(l)) out.add(c);
  return [...out];
}

/** True when nothing is selected (= anywhere) or the selection covers one of `countries`. */
export function selectionCovers(locations: LocationSelection[], countries: string[]): boolean {
  if (!locations.length) return true;
  const want = new Set(countries.map((c) => c.toUpperCase()));
  return selectedCountryCodes(locations).some((c) => want.has(c));
}

/** supports() helper for single-country / few-country sources. */
export function countrySupport(params: Pick<SourceSearchParams, 'locations'>, countries: string[], reason: string): SupportResult {
  return selectionCovers(params.locations, countries) ? { ok: true } : { ok: false, reason };
}

/** supports() helper: a source without remote jobs when the user asked for remote only. */
export function onlyRemoteRequested(params: Pick<SourceSearchParams, 'workplace'>): boolean {
  return params.workplace.length > 0 && params.workplace.every((w) => w === 'remote');
}

export interface LocationQuery {
  /** ISO2 country the query targets. */
  countryCode: string;
  /** A finer place inside the country (city/state/county/postal), or null for the whole country. */
  place: LocationSelection | null;
}

/**
 * Expand the user's selection into per-country upstream queries.
 * - region  → each member country (∩ supported) as a whole-country query
 * - country → whole-country query
 * - state/city/county/postal → a place query inside its country
 * A whole-country query makes place queries for the same country redundant.
 * `supported` = null means every country is accepted.
 */
export function locationQueries(locations: LocationSelection[], supported: string[] | null): LocationQuery[] {
  const ok = supported ? new Set(supported.map((c) => c.toUpperCase())) : null;
  const whole = new Set<string>();
  const places: LocationQuery[] = [];
  for (const sel of locations) {
    if (sel.kind === 'region' || sel.kind === 'country') {
      for (const cc of selectionCountries(sel)) if (!ok || ok.has(cc)) whole.add(cc);
      continue;
    }
    const cc = sel.countryCode?.toUpperCase();
    if (cc && (!ok || ok.has(cc))) places.push({ countryCode: cc, place: sel });
  }
  const out: LocationQuery[] = [...whole].map((countryCode) => ({ countryCode, place: null }));
  const seen = new Set<string>();
  for (const q of places) {
    if (whole.has(q.countryCode)) continue;
    const key = `${q.countryCode}|${q.place?.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(q);
  }
  return out;
}

/** Subdivision code without a country prefix ('US-CA' → 'CA'). */
export function bareStateCode(code: string | null | undefined): string | null {
  if (!code) return null;
  const c = code.trim().toUpperCase();
  const m = /^[A-Z]{2}-([A-Z0-9]{1,3})$/.exec(c);
  return m ? m[1] : c || null;
}

/** Plain place text for upstream "where"/"location" parameters. */
export function placeText(sel: LocationSelection): string {
  switch (sel.kind) {
    case 'city':
      return sel.city ?? sel.name;
    case 'postal':
      return sel.postalCode ?? sel.name;
    case 'county':
      return sel.county ?? sel.name;
    case 'state':
      return sel.stateName ?? sel.name;
    default:
      return sel.name;
  }
}

/* ------------------------------------------------------------------ */
/* Fan-out with per-request error isolation                            */
/* ------------------------------------------------------------------ */

/**
 * Run upstream requests with modest concurrency (polite to the API). A failed
 * request becomes a warning; only when every request fails is the first error
 * re-thrown (so the source reports `error` instead of an empty success).
 */
export async function settleAll<T>(
  ctx: Pick<AdapterContext, 'warn'>,
  tasks: Array<() => Promise<T>>,
  sourceName: string,
  concurrency = 3,
): Promise<T[]> {
  if (!tasks.length) return [];
  const limit = createLimiter(concurrency);
  const settled = await Promise.allSettled(tasks.map((t) => limit(t)));
  const ok: T[] = [];
  const errors: unknown[] = [];
  for (const s of settled) {
    if (s.status === 'fulfilled') ok.push(s.value);
    else errors.push(s.reason);
  }
  if (errors.length && !ok.length) throw errors[0];
  if (errors.length) {
    ctx.warn(`${sourceName}: ${errors.length} of ${tasks.length} requests failed (${errorMessage(errors[0])}); showing results from the rest.`);
  }
  return ok;
}

/** Keep the first copy of each externalId. */
export function dedupeRaw(jobs: RawJobInput[]): RawJobInput[] {
  const seen = new Set<string>();
  const out: RawJobInput[] = [];
  for (const j of jobs) {
    if (!j || seen.has(j.externalId)) continue;
    seen.add(j.externalId);
    out.push(j);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Text                                                                */
/* ------------------------------------------------------------------ */

/** Decode HTML entities, strip tags and collapse whitespace to a single line (titles, names). */
export function cleanText(s: string | null | undefined): string {
  if (!s) return '';
  return he.decode(String(s).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** HTML → readable plain text keeping paragraph/line breaks. */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return '';
  const withBreaks = String(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|ul|ol|h[1-6]|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]*>/g, ' ');
  return he
    .decode(withBreaks)
    .replace(/[ \t\f\v\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function inlineMarkdown(s: string): string {
  let t = escapeHtml(s);
  // [text](https://…) — only http(s) links survive; the normalizer sanitizes again.
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, text: string, url: string) => `<a href="${url}" rel="nofollow noopener">${text}</a>`);
  // **bold** / __bold__ (italics are deliberately not converted: German gender stars like "Manager*in").
  t = t.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>').replace(/__([^_]+?)__/g, '<strong>$1</strong>');
  return t;
}

/**
 * Minimal, safe Markdown → HTML (headings, bullet/numbered lists, bold, links,
 * paragraphs). Input is HTML-escaped first, so no markup from the source survives.
 */
export function markdownToHtml(md: string | null | undefined): string {
  if (!md) return '';
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) out.push(`<p>${para.join('<br>')}</p>`);
    para = [];
  };
  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (const raw of String(md).replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flushPara();
      closeList();
      continue;
    }
    let m: RegExpExecArray | null;
    if ((m = /^\s{0,3}(#{1,6})\s+(.+)$/.exec(line))) {
      flushPara();
      closeList();
      const level = Math.min(6, Math.max(3, m[1].length + 1));
      out.push(`<h${level}>${inlineMarkdown(m[2].replace(/\s#+\s*$/, ''))}</h${level}>`);
    } else if ((m = /^\s*[*\-+•]\s+(.+)$/.exec(line))) {
      flushPara();
      if (list !== 'ul') {
        closeList();
        out.push('<ul>');
        list = 'ul';
      }
      out.push(`<li>${inlineMarkdown(m[1])}</li>`);
    } else if ((m = /^\s*\d{1,3}[.)]\s+(.+)$/.exec(line))) {
      flushPara();
      if (list !== 'ol') {
        closeList();
        out.push('<ol>');
        list = 'ol';
      }
      out.push(`<li>${inlineMarkdown(m[1])}</li>`);
    } else {
      closeList();
      para.push(inlineMarkdown(line.trim()));
    }
  }
  flushPara();
  closeList();
  return out.join('');
}

/** Plain text (paragraphs separated by blank lines, line breaks kept) → simple HTML. */
export function textToSimpleHtml(text: string | null | undefined): string {
  if (!text) return '';
  return String(text)
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/* ------------------------------------------------------------------ */
/* Numbers & dates                                                     */
/* ------------------------------------------------------------------ */

/** Finite number from number/numeric string, else null. */
export function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim()) {
    const n = Number(v.replace(/[\s,]/g, ''));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Positive finite number, else null (0 means "not given" in most job APIs). */
export function positive(v: unknown): number | null {
  const n = toNumber(v);
  return n !== null && n > 0 ? n : null;
}

/** "15/12/2026" (dd/mm/yyyy) → "2026-12-15"; null when malformed. */
export function dmyToIsoDate(s: string | null | undefined): string | null {
  if (!s) return null;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim());
  if (!m) return null;
  const [, d, mo, y] = m;
  const dd = Number(d);
  const mm = Number(mo);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  return `${y}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

/** Calendar date (yyyy-mm-dd, UTC) `days` days before `now`. */
export function isoDateDaysAgo(now: Date, days: number): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
}

function tzOffsetMs(utcMs: number, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const p: Record<string, string> = {};
  for (const part of dtf.formatToParts(new Date(utcMs))) p[part.type] = part.value;
  const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return wall - Math.floor(utcMs / 1000) * 1000;
}

/**
 * A wall-clock timestamp without offset ("2026-12-18T11:38:09", local time of
 * `timeZone`) → ISO UTC. Values that already carry an offset/Z are parsed as-is.
 * Date-only values are returned unchanged (a publication *date*, not an instant).
 */
export function zonedToIso(local: string | null | undefined, timeZone: string): string | null {
  if (!local) return null;
  const s = String(local).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/.exec(s);
  if (!m) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
  let t = wall - tzOffsetMs(wall, timeZone);
  const second = tzOffsetMs(t, timeZone); // re-check across DST boundaries
  t = wall - second;
  return new Date(t).toISOString();
}

/** Basic auth header value. */
export function basicAuth(user: string, password = ''): string {
  return `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
}
