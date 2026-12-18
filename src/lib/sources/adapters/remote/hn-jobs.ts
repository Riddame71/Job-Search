/**
 * Hacker News job posts (mostly Y Combinator companies), via the official HN
 * Algolia API: search_by_date?tags=job (newest first, 100 per page).
 *
 * Titles follow "Acme (YC S21) Is Hiring a Product Manager in London"; some
 * are "Role – Company". The linked URL is exposed as applyUrl only when it is
 * vacancy-specific (YC job page, ATS posting, /careers/<role>), never when it
 * is a generic careers or company homepage.
 */
import type { RawJobInput, RemoteType } from '@/lib/types';
import type { SourceAdapter } from '@/lib/sources/types';
import { cutoffMs, decodeEntities, errText, homepageOf, isoDate, isVacancyUrl, str } from './util';

const ALGOLIA = 'https://hn.algolia.com/api/v1/search_by_date?tags=job&hitsPerPage=100';
const TTL = 3600;
const MAX_PAGES = 3;

export interface HnJobTitle {
  company: string;
  /** Role text; null when the title only says "X Is Hiring". */
  role: string | null;
  location: string | null;
  batch: string | null;
  remote: RemoteType | null;
}

const ROLE_WORD_RE =
  /\b(engineers?|developers?|designers?|managers?|scientists?|researchers?|analysts?|leads?|head of|director|vp|cto|founding|interns?|specialists?|architects?|executives?|aes|sdrs?|recruiters?|marketers?|writers?|operations|ops|success|sales|gtm|product|data|security|ml|ai|mts|experts?|graduates?|contractors?|staff|principal)\b/i;

/** "London", "San Francisco", "Austin, TX", "NYC", "SF Bay Area", "Europe" — short, capitalized. */
function looksLikePlace(s: string): boolean {
  const t = s.trim();
  if (!t || t.length > 40 || /\//.test(t)) return false;
  const words = t.split(/[\s,]+/).filter(Boolean);
  if (words.length > 4) return false;
  return words.every((w) => /^[A-Z][A-Za-z.'-]*$|^[A-Z]{2,4}$/.test(w));
}

/** Remove a trailing " in <Place>" or "(<Place>)" from a role; returns the place separately. */
function splitPlace(role: string): { role: string; location: string | null; remote: boolean } {
  let r = role.trim();
  let location: string | null = null;
  let remote = false;
  let keptParen = ''; // a non-place parenthetical ("(Engineering/CS Focus)") stays in the role
  const paren = r.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (paren) {
    const inner = paren[2].trim();
    if (/^remote\b/i.test(inner)) {
      remote = true;
      location = inner;
    } else if (looksLikePlace(inner)) {
      location = inner;
    } else {
      keptParen = ` (${inner})`;
    }
    r = paren[1];
  }
  // "… in Austin, TX" — or the whole remainder is the place ("Is Hiring in Austin, TX").
  const inMatch = r.match(/^(?:(.*\S)\s+)?in\s+(.+)$/i);
  if (inMatch && looksLikePlace(inMatch[2])) {
    location = location ? `${inMatch[2].trim()} (${location})` : inMatch[2].trim();
    r = inMatch[1] ?? '';
  }
  if (/\bremote\b/i.test(r)) remote = true;
  return { role: `${r.trim()}${r.trim() ? keptParen : ''}`.trim(), location, remote };
}

/** Parse an HN job-post title. null when it is not a job advertisement. */
export function parseHnJobTitle(rawTitle: string): HnJobTitle | null {
  const title = decodeEntities(rawTitle).replace(/\s+/g, ' ').trim();
  if (!title) return null;

  const hiring = title.match(/^(.+?)\s+(?:is|are)\s+hiring\b[\s:–—-]*(.*)$/i);
  if (hiring) {
    const companyPart = hiring[1].trim();
    const batchM = companyPart.match(/^(.*?)\s*\((YC\s*[A-Z]{1,2}\s?\d{2}|YC)\)\s*$/i);
    const company = (batchM ? batchM[1] : companyPart).trim();
    const batch = batchM ? batchM[2].toUpperCase().replace(/^YC(?=[A-Z])/, 'YC ') : null;
    let role = hiring[2]
      .replace(/^(a|an|the|for|our|its|their)\s+/i, '')
      .replace(/\s+to\s+(?!the\b)[a-z]+\b.*$/i, '') // purpose clause: "PM to Make Manufacturing Great Again"
      .replace(/[.!]+$/, '')
      .trim();
    const placed = splitPlace(role);
    role = placed.role.replace(/^(a|an)\s+/i, '').trim();
    if (!company) return null;
    return {
      company,
      role: role || null,
      location: placed.location,
      batch,
      remote: placed.remote ? 'remote' : null,
    };
  }

  // "Head of Software Engineering – NOX Metals"
  const dash = title.match(/^(.+?)\s+[–—|]\s+(.+)$/);
  if (dash) {
    const [left, right] = [dash[1].trim(), dash[2].trim()];
    const short = (s: string) => s.split(/\s+/).length <= 6;
    if (ROLE_WORD_RE.test(left) && short(left) && !ROLE_WORD_RE.test(right)) {
      const placed = splitPlace(left);
      return { company: right, role: placed.role, location: placed.location, batch: null, remote: placed.remote ? 'remote' : null };
    }
  }
  return null;
}

interface HnJobHit {
  objectID: string;
  title?: string;
  url?: string | null;
  job_text?: string | null;
  story_text?: string | null;
  created_at?: string;
  created_at_i?: number;
  author?: string;
}

/** HN job hit → RawJobInput. */
export function mapHnJob(h: HnJobHit): RawJobInput | null {
  if (!h.objectID || !h.title) return null;
  const parsed = parseHnJobTitle(h.title);
  if (!parsed) return null;
  const link = str(h.url);
  const text = str(h.job_text) ?? str(h.story_text);
  return {
    externalId: h.objectID,
    // No role in the title ("Acme (YC S21) Is Hiring"): keep the original title rather than inventing one.
    title: parsed.role ?? decodeEntities(h.title).trim(),
    company: parsed.company,
    url: `https://news.ycombinator.com/item?id=${h.objectID}`,
    applyUrl: link && isVacancyUrl(link) ? link : null,
    companyWebsite: homepageOf(link),
    locations: parsed.location ? [parsed.location] : [],
    remote: parsed.remote,
    remoteScopeText: parsed.remote === 'remote' ? parsed.location : null,
    postedAt: isoDate(h.created_at ?? h.created_at_i),
    descriptionHtml: text,
    // Link-only posts have no text here; the full description lives behind the link.
    descriptionTruncated: !text,
    tags: parsed.batch ? [parsed.batch] : [],
    metadata: { link, author: h.author ?? null, hnTitle: h.title },
  };
}

export const hnJobs: SourceAdapter = {
  def: {
    id: 'hn-jobs',
    name: 'Hacker News Jobs (YC)',
    homepage: 'https://news.ycombinator.com/jobs',
    category: 'tech',
    method: 'official_api',
    description: 'Job posts on the Hacker News /jobs page — mostly Y Combinator startups — via the HN Algolia API.',
    countries: 'global',
    remoteOnly: false,
    jobTypes: ['tech', 'startup'],
    capabilities: { keywordSearch: false, locationSearch: false, pagination: true, details: false, salary: false, postedDate: true },
    rateLimit: 'HN Algolia API (~10k requests/hour per IP); newest 100–300 posts, cached for 1 h.',
    cacheTtlSeconds: TTL,
    timeoutMs: 20000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: [
      'Low volume (a few posts per week); role and location are parsed from the post title.',
      'Most posts only link to the company\'s job page, so descriptions are often missing.',
    ],
    attribution: 'Job posts from Hacker News (news.ycombinator.com/jobs) via the HN Algolia API.',
    tested: { date: '2026-12-18', ok: true, note: 'Algolia tags=job HTTP 200 (36 posts in the last 60 days, 19 in 30 days); try-source ok (1 PM/BA); title parser unit-tested.' },
  },
  async search(params, ctx) {
    const cutoff = cutoffMs(params, ctx.now);
    const jobs: RawJobInput[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      let hits: HnJobHit[];
      try {
        const data = await ctx.fetchJson<{ hits?: HnJobHit[]; nbPages?: number }>(`${ALGOLIA}&page=${page}`, { ttlSeconds: TTL });
        hits = data?.hits ?? [];
      } catch (err) {
        if (page === 0 || ctx.signal.aborted) throw err;
        ctx.warn(`Hacker News Jobs: older posts unavailable (${errText(err)}).`);
        break;
      }
      let reachedOld = false;
      for (const h of hits) {
        const t = (h.created_at_i ?? 0) * 1000;
        if (cutoff !== null && t && t < cutoff) {
          reachedOld = true;
          continue;
        }
        const raw = mapHnJob(h);
        if (raw) jobs.push(raw);
      }
      // With no date window, the newest 100 posts (about 4–5 months at test time) are enough.
      if (reachedOld || hits.length < 100 || cutoff === null) break;
    }
    return { jobs, total: null, hasMore: false };
  },
};
