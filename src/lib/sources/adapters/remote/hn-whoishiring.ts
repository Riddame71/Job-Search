/**
 * Hacker News "Ask HN: Who is hiring?" monthly threads, via the official HN
 * Algolia search API (https://hn.algolia.com/api).
 *
 * 1. Latest threads: search_by_date?tags=story,author_whoishiring
 * 2. All comments of a thread in one request (cached 1 h, shared by every
 *    query): search_by_date?tags=comment,story_<id>&hitsPerPage=1000
 *    (instead of one Algolia `query=` per title: same coverage, far fewer
 *    requests, and titles are matched on the parsed header anyway).
 * 3. Top-level comments whose first line follows the thread convention
 *    "Company | Role | Location | REMOTE/ONSITE | Salary | URL" become jobs.
 *
 * Job URL = the HN comment; postedAt = comment created_at.
 */
import * as he from 'he';
import type { RawJobInput, RemoteType } from '@/lib/types';
import type { AdapterContext, SourceAdapter } from '@/lib/sources/types';
import { cutoffMs, errText, homepageOf, isoDate, isVacancyUrl, toUrl } from './util';

const ALGOLIA = 'https://hn.algolia.com/api/v1';
const TTL = 3600;
const MAX_THREADS = 3;
const MAX_COMMENT_PAGES = 3;

/* ------------------------------------------------------------------ */
/* Header parsing (pure, unit-tested)                                  */
/* ------------------------------------------------------------------ */

export interface HnHeader {
  company: string;
  title: string;
  /** Raw location / workplace segments, as written. */
  locations: string[];
  remote: RemoteType | null;
  remoteScopeText: string | null;
  employmentTypes: string[];
  salaryText: string | null;
  visaSponsorship: boolean | null;
  applyUrl: string | null;
  companyWebsite: string | null;
  links: string[];
  tags: string[];
}

const ROLE_RE =
  /\b(engineers?|engineering|developers?|programmers?|architects?|scientists?|researchers?|analysts?|designers?|design|managers?|management|directors?|head of|leads?|vp|vice president|cto|ceo|coo|cfo|cpo|ciso|founders?|co-?founders?|founding|interns?|internships?|specialists?|consultants?|administrators?|devops|sre|recruiters?|recruiting|marketers?|marketing|sales|account executives?|aes?|sdrs?|bdrs?|writers?|editors?|support|success|operations|ops|product|owners?|associates?|coordinators?|technicians?|officers?|advocates?|devrel|fellows?|staff|principal|executives?|representatives?|strategists?|accountants?|counsel|attorneys?|lawyers?|nurses?|physicians?|teachers?|tutors?|traders?|closers?|setters?|qa|testers?|ml|ai|data|machine learning|full[- ]?stack|front[- ]?end|back[- ]?end|backend|frontend|mobile|ios|android|embedded|firmware|hardware|platform|infrastructure|security|growth|gtm|mts|members? of technical staff|hiring|roles?|positions?|openings?|coders?|sysadmins?|admins?|hackers?|technologists?)\b/i;
/** Unambiguous job-title nouns (used where company names could contain words like "AI" or "Data"). */
const STRONG_ROLE_RE =
  /\b(engineers?|developers?|designers?|managers?|scientists?|analysts?|architects?|directors?|recruiters?|specialists?|consultants?|interns?|leads?|programmers?|researchers?|cto|vp|head of|founding)\b/i;
const BENEFITS_RE = /\b(benefits?|pto|vacation|401k|health ?care|dental|medical|insurance|holidays?|parental|perks?|wellness)\b/i;
const WORKPLACE_RE = /\b(remote|remotely|on[- ]?site|onsite|in[- ]office|in[- ]person|hybrid|wfh|distributed)\b/i;
const EMPLOYMENT_RE = /\b(full[- ]?time|part[- ]?time|contract(?:or|ors|-to-hire)?|freelance|fractional|temporary|permanent|internships?|interns?|ftes?|contract to hire)\b/gi;
const SALARY_RE =
  /([$€£¥₹]|\b(usd|eur|gbp|cad|aud|chf|sek|nok|dkk|pln|inr|jpy|sgd|brl|lpa|ctc)\b|\b\d{2,3}(?:[.,]\d+)?\s?k\b|\b\d{2,3}k?\s?[-–]\s?\d{2,3}\s?k\b|\b\d{1,3}(?:,\d{3}){1,2}\b)/i;
const COMP_NOTE_RE = /\b(equity|stock options?|bonus|commission|stipend|salary|compensation|comp|ote)\b/i;
const VISA_RE = /\b(visas?|sponsor(?:ship|s)?|h-?1b)\b/i;
const VISA_NEG_RE = /\b(no|not|without|unable|cannot|can't|can not|don't|do not|won't|will not)\b/i;
const VISA_POS_RE = /^(visa|visas)$|\bvisa sponsorship( is)? (available|offered|provided)\b|\b(we )?sponsors? visas?\b|\bvisa support\b|\bvisa sponsorship\b$/i;
const NOT_A_POST_RE =
  /^(location|remote|willing to relocate|technologies|résumé|resume|email|seeking work|seeking freelancer|hi\b|hello\b|update\b|edit\b|applications? closed)/i;

/**
 * Split the header into segments: on "|" (the thread convention) or, when a
 * post uses dashes instead (at least two " – ", " — " or " -- "), on those.
 */
export function headerSegments(line: string): string[] {
  const pipes = (line.match(/\|/g) ?? []).length;
  const dashes = (line.match(/\s(?:–|—|--)\s/g) ?? []).length;
  const parts = pipes >= 2 ? line.split('|') : dashes >= 2 ? line.split(/\s(?:–|—|--)\s/) : [];
  return parts.map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => s.length > 0);
}

/** True for a bare URL / domain segment such as "https://acme.com/jobs" or "acme.io". */
function isUrlSegment(s: string): boolean {
  return /^(https?:\/\/\S+|www\.\S+|[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?)$/i.test(s);
}

/** Remaining words after removing employment/workplace words and fillers. */
function leftoverWords(s: string): string[] {
  return s
    .replace(EMPLOYMENT_RE, ' ')
    .replace(new RegExp(WORKPLACE_RE.source, 'gi'), ' ')
    .replace(/\b(and|or|only|first|friendly|ok|possible|available|preferred|optional|with|w\/|\+|&|either)\b/gi, ' ')
    .replace(/[(),/&+\-–—:;.!*]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/** Strip a trailing "(YC W21)" batch from a company segment. */
export function splitYcBatch(company: string): { company: string; batch: string | null } {
  const m = company.match(/^(.*?)\s*\((YC\s*[A-Z]{1,2}\s?\d{2}|YC)\)\s*$/i);
  if (!m || !m[1].trim()) return { company: company.trim(), batch: null };
  return { company: m[1].trim(), batch: m[2].replace(/\s+/g, ' ').toUpperCase().replace(/^YC(?=[A-Z])/, 'YC ') };
}

function workplaceOf(segments: string[]): RemoteType | null {
  const text = segments.join(' ').toLowerCase();
  const remote = /\bremote(ly)?\b|\bwfh\b|\bdistributed\b/.test(text);
  const hybrid = /\bhybrid\b/.test(text);
  const onsite = /\bon[- ]?site\b|\bin[- ]office\b|\bin[- ]person\b/.test(text);
  if (remote && !hybrid && !onsite) return 'remote';
  if (!remote && hybrid) return 'hybrid';
  if (!remote && onsite) return 'onsite';
  return null; // mixed ("HYBRID or REMOTE") or nothing stated → let the normalizer decide from the texts
}

/**
 * Parse the first line of a "Who is hiring?" comment. Returns null when the
 * comment does not follow the "Company | … | …" convention or no role can be
 * identified (e.g. "seeking work" posts, notices, replies).
 *
 * @param headerHtml first paragraph of the comment (HN HTML, entity-escaped)
 */
export function parseHnHeader(headerHtml: string): HnHeader | null {
  const hrefs = [...headerHtml.matchAll(/href="([^"]+)"/gi)].map((m) => he.decode(m[1]));
  // Links become their full href (HN truncates long link texts with "...").
  const text = he
    .decode(
      headerHtml
        .replace(/<a\s[^>]*href="([^"]+)"[^>]*>[\s\S]*?<\/a>/gi, ' $1 ')
        .replace(/<[^>]+>/g, ' '),
    )
    .replace(/\u00a0/g, ' ');
  const line = text.split('\n')[0].trim().replace(/^\*+|\*+$/g, '');
  const segs = headerSegments(line);
  if (segs.length < 3) return null;
  if (/\bseeking work\b|\bseeking freelancer\b/i.test(line)) return null;

  // Usually "Company | Role | …"; some posts lead with the role ("Full Stack Engineer | Ajax | …").
  let companyIdx = 0;
  if (STRONG_ROLE_RE.test(segs[0])) {
    const second = segs[1];
    const plain =
      !ROLE_RE.test(second) && !WORKPLACE_RE.test(second) && !isUrlSegment(second) && !SALARY_RE.test(second) && second.length <= 40;
    if (!plain) return null; // a role with no recognizable company
    companyIdx = 1;
  }
  let first = segs[companyIdx];
  if (NOT_A_POST_RE.test(first) || first.length > 80 || /@/.test(first)) return null;
  const urls: string[] = [...hrefs];
  // "Evenstamp (https://evenstamp.com)" → company + website
  first = first.replace(/\s*\(\s*(https?:\/\/[^)\s]+)\s*\)\s*/i, (_m, u: string) => {
    urls.push(u);
    return ' ';
  }).trim();
  const { company, batch } = splitYcBatch(first);
  if (!company) return null;

  const roles: string[] = [];
  const workplaceSegs: string[] = [];
  const locations: string[] = [];
  const employment: string[] = [];
  const tags: string[] = batch ? [batch] : [];
  let salaryText: string | null = null;
  let visa: boolean | null = null;

  for (let i = 0; i < segs.length; i++) {
    if (i === companyIdx) continue;
    let seg = segs[i];
    if (/^\[.*\]$/.test(seg)) {
      // "[Systems / Security Engineer]" is a bracketed role; "[Location / Remote Policy]" an unfilled template.
      if (!STRONG_ROLE_RE.test(seg)) continue;
      seg = seg.slice(1, -1).trim();
    }
    if (isUrlSegment(seg)) {
      urls.push(seg);
      continue;
    }
    if (/\S+@\S+\.\S+/.test(seg) && seg.split(/\s+/).length <= 3) continue; // contact e-mail
    if (VISA_RE.test(seg) && seg.length <= 120) {
      if (VISA_NEG_RE.test(seg)) visa = false;
      else if (VISA_POS_RE.test(seg.trim())) visa ??= true;
      continue;
    }
    if (SALARY_RE.test(seg) && /\d/.test(seg)) {
      salaryText ??= seg;
      if (/\bequity\b/i.test(seg)) tags.push('Equity');
      continue;
    }
    const emp = [...seg.matchAll(EMPLOYMENT_RE)].map((m) => m[0]);
    const rest = leftoverWords(seg);
    if (emp.length && rest.length <= 2 && !STRONG_ROLE_RE.test(rest.join(' '))) {
      for (const e of emp) if (!employment.some((x) => x.toLowerCase() === e.toLowerCase())) employment.push(e);
      if (WORKPLACE_RE.test(seg)) workplaceSegs.push(seg);
      continue;
    }
    const outsideParens = seg.replace(/\([^)]*\)/g, ' ');
    if (WORKPLACE_RE.test(seg) && !ROLE_RE.test(outsideParens.replace(new RegExp(WORKPLACE_RE.source, 'gi'), ' '))) {
      workplaceSegs.push(seg);
      locations.push(seg);
      continue;
    }
    if (ROLE_RE.test(outsideParens)) {
      roles.push(seg);
      if (WORKPLACE_RE.test(seg)) workplaceSegs.push(seg);
      continue;
    }
    if (COMP_NOTE_RE.test(seg)) {
      if (/\bequity\b/i.test(seg)) tags.push('Equity');
      continue;
    }
    if (BENEFITS_RE.test(seg)) continue; // "Unlimited PTO", "fully paid health care benefits"
    if (/\b(citizenship|clearance|authori[sz]ation)\b/i.test(seg)) continue; // eligibility notes (kept in the description)
    // Remaining short segment: most likely the location ("Toronto, ON", "Berlin Mitte").
    if (seg.length <= 80 && locations.length < 3) locations.push(seg);
  }

  if (!roles.length) return null;
  const title = roles[0].slice(0, 200);

  const remoteSeg = workplaceSegs.find((s) => /\bremote(ly)?\b/i.test(s)) ?? null;
  let applyUrl: string | null = null;
  let companyWebsite: string | null = null;
  const links: string[] = [];
  for (const raw of urls) {
    const u = toUrl(raw);
    if (!u) continue;
    const href = u.toString();
    if (links.includes(href)) continue;
    links.push(href);
    if (!applyUrl && isVacancyUrl(href)) applyUrl = href;
    else if (!companyWebsite) companyWebsite = homepageOf(href);
  }

  return {
    company,
    title,
    locations,
    remote: workplaceOf(workplaceSegs),
    remoteScopeText: remoteSeg,
    employmentTypes: employment,
    salaryText,
    visaSponsorship: visa,
    applyUrl,
    companyWebsite,
    links,
    tags: [...new Set(tags)],
  };
}

/* ------------------------------------------------------------------ */
/* Comment → RawJobInput                                               */
/* ------------------------------------------------------------------ */

export interface HnComment {
  objectID: string;
  comment_text?: string | null;
  created_at?: string;
  created_at_i?: number;
  parent_id?: number;
  story_id?: number;
  author?: string;
}

/** First paragraph of HN comment HTML (paragraphs are separated by <p>). */
export function firstParagraph(html: string): string {
  return html.split(/<p>/i)[0] ?? '';
}

export function mapHnHiringComment(c: HnComment, thread: { id: number; title: string }): RawJobInput | null {
  const html = c.comment_text ?? '';
  if (!html || !c.objectID) return null;
  const header = parseHnHeader(firstParagraph(html));
  if (!header) return null;
  return {
    externalId: c.objectID,
    title: header.title,
    company: header.company,
    url: `https://news.ycombinator.com/item?id=${c.objectID}`,
    applyUrl: header.applyUrl,
    companyWebsite: header.companyWebsite,
    locations: header.locations,
    remote: header.remote,
    remoteScopeText: header.remoteScopeText,
    employmentTypes: header.employmentTypes,
    salaryText: header.salaryText,
    visaSponsorship: header.visaSponsorship,
    postedAt: isoDate(c.created_at ?? c.created_at_i),
    descriptionHtml: html,
    tags: header.tags,
    metadata: { threadId: thread.id, threadTitle: thread.title, author: c.author ?? null, links: header.links },
  };
}

/* ------------------------------------------------------------------ */
/* Adapter                                                             */
/* ------------------------------------------------------------------ */

interface AlgoliaHits<T> {
  hits?: T[];
  nbPages?: number;
}

interface HnStory {
  objectID: string;
  title?: string;
  created_at_i?: number;
}

/**
 * Which threads can contain posts inside the window: always the newest; an
 * older thread only while the window starts before the next-newer thread was
 * opened (most posts arrive in a thread's first days). No window → 2 threads.
 */
export function pickThreads<T extends { created_at_i?: number }>(threads: T[], cutoff: number | null): T[] {
  const out: T[] = [];
  for (let i = 0; i < threads.length && i < MAX_THREADS; i++) {
    if (i === 0) out.push(threads[i]);
    else if (cutoff === null) {
      if (i < 2) out.push(threads[i]);
    } else if (cutoff < (threads[i - 1].created_at_i ?? 0) * 1000) out.push(threads[i]);
    else break;
  }
  return out;
}

async function threadComments(id: number, ctx: AdapterContext): Promise<HnComment[]> {
  const all: HnComment[] = [];
  for (let page = 0; page < MAX_COMMENT_PAGES; page++) {
    const data = await ctx.fetchJson<AlgoliaHits<HnComment>>(
      `${ALGOLIA}/search_by_date?tags=comment,story_${id}&hitsPerPage=1000&page=${page}`,
      { ttlSeconds: TTL, timeoutMs: 20000 },
    );
    all.push(...(data?.hits ?? []));
    if ((data?.nbPages ?? 1) <= page + 1) break;
  }
  return all;
}

export const hnWhoIsHiring: SourceAdapter = {
  def: {
    id: 'hn-whoishiring',
    name: 'HN: Who is hiring?',
    homepage: 'https://news.ycombinator.com/submitted?id=whoishiring',
    category: 'community',
    method: 'official_api',
    description: 'Job posts from the monthly Hacker News "Ask HN: Who is hiring?" threads (startups and tech companies, worldwide).',
    countries: 'global',
    remoteOnly: false,
    jobTypes: ['tech', 'startup'],
    capabilities: { keywordSearch: false, locationSearch: false, pagination: false, details: false, salary: true, postedDate: true },
    rateLimit: 'HN Algolia API (~10k requests/hour per IP); each thread is fetched in one request and cached for 1 h.',
    cacheTtlSeconds: TTL,
    timeoutMs: 25000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: [
      'Posts are free text: company, role, location, salary and remote policy are parsed from the conventional first line and may be imperfect.',
      'A post advertising several roles is shown as one listing; posts without a recognizable role are skipped.',
      'Older threads are searched only when the date window reaches back before the current month\'s thread.',
    ],
    attribution: 'Posts from Hacker News (news.ycombinator.com) via the HN Algolia API; every listing links to the original comment.',
    tested: { date: '2026-12-18', ok: true, note: 'Algolia HTTP 200; Dec 2026 thread: 233 top-level posts, 168 parsed; try-source ok (36 SWE over 30 days); parser unit-tested.' },
  },
  async search(params, ctx) {
    const stories = await ctx.fetchJson<AlgoliaHits<HnStory>>(
      `${ALGOLIA}/search_by_date?tags=story,author_whoishiring&hitsPerPage=12`,
      { ttlSeconds: TTL },
    );
    const threads = (stories?.hits ?? [])
      .filter((s) => /^ask hn: who is hiring\?/i.test(s.title ?? ''))
      .sort((a, b) => (b.created_at_i ?? 0) - (a.created_at_i ?? 0));
    if (!threads.length) throw new Error('No "Who is hiring?" thread found');

    const cutoff = cutoffMs(params, ctx.now);
    const picked = pickThreads(threads, cutoff);
    const jobs: RawJobInput[] = [];
    let skipped = 0;
    let failed = 0;
    for (const t of picked) {
      const thread = { id: Number(t.objectID), title: t.title ?? '' };
      let comments: HnComment[];
      try {
        comments = await threadComments(thread.id, ctx);
      } catch (err) {
        if (ctx.signal.aborted) throw err;
        failed++;
        ctx.warn(`HN Who is hiring: "${thread.title}" could not be loaded (${errText(err)}).`);
        continue;
      }
      for (const c of comments) {
        if (c.parent_id !== thread.id || !c.comment_text) continue; // top-level posts only
        const posted = (c.created_at_i ?? 0) * 1000;
        if (cutoff !== null && posted && posted < cutoff) continue;
        const raw = mapHnHiringComment(c, thread);
        if (raw) jobs.push(raw);
        else skipped++;
      }
    }
    if (failed === picked.length) throw new Error('No "Who is hiring?" thread could be loaded');
    if (skipped) ctx.warn(`HN Who is hiring: ${skipped} post(s) without the usual "Company | Role | …" first line were skipped.`);
    return { jobs, total: null, hasMore: false };
  },
};
