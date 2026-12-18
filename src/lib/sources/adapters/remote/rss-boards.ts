/**
 * Smaller job boards that publish an official RSS feed of their listings.
 * One factory, one parse function per board. Every board here was live-tested
 * on 2026-12-18 and publishes real vacancy URLs.
 *
 * Feeds have no search, so each is cached for an hour and titles are matched
 * by the server prefilter.
 */
import type { RawJobInput } from '@/lib/types';
import type { SourceAdapter, SourceDefinition } from '@/lib/sources/types';
import {
  decodeEntities,
  filterByTitles,
  htmlToPlain,
  isoDate,
  parseFeedItems,
  remoteOnlySupport,
  str,
  unescapeHtml,
  xmlAttr,
  xmlText,
  type XmlNode,
} from './util';

const TTL = 3600;

interface RssBoardConfig {
  def: SourceDefinition;
  feedUrl: string;
  mapItem(item: XmlNode): RawJobInput | null;
}

function createRssBoard(cfg: RssBoardConfig): SourceAdapter {
  return {
    def: cfg.def,
    supports: cfg.def.remoteOnly ? (params) => remoteOnlySupport(params, cfg.def.name) : undefined,
    async search(params, ctx) {
      const xml = await ctx.fetchText(cfg.feedUrl, {
        ttlSeconds: TTL,
        headers: { accept: 'application/rss+xml, application/xml;q=0.9, */*;q=0.5' },
      });
      const items = parseFeedItems(xml);
      let bad = 0;
      const jobs: RawJobInput[] = [];
      for (const it of items) {
        const raw = cfg.mapItem(it);
        if (raw) jobs.push(raw);
        else bad++;
      }
      if (bad && !jobs.length) throw new Error(`${cfg.def.name}: feed items could not be parsed`);
      if (bad) ctx.warn(`${cfg.def.name}: ${bad} feed item(s) could not be parsed and were skipped.`);
      return { jobs: filterByTitles(jobs, params), total: null, hasMore: false };
    },
  };
}

/** Last path segment of a URL (used as a stable id). */
function slugOf(url: string): string | null {
  try {
    const segs = new URL(url).pathname.split('/').filter(Boolean);
    return segs.length ? segs[segs.length - 1] : null;
  } catch {
    return null;
  }
}

/** "Role at Company" → parts (splits on the LAST " at "). */
export function splitAt(title: string, company?: string | null): { title: string; company: string } | null {
  const t = decodeEntities(title).replace(/\s+/g, ' ').trim();
  if (company) {
    const suffix = ` at ${company}`.toLowerCase();
    if (t.toLowerCase().endsWith(suffix)) return { title: t.slice(0, -suffix.length).trim(), company };
  }
  const i = t.toLowerCase().lastIndexOf(' at ');
  if (i <= 0) return company ? { title: t, company } : null;
  return { title: t.slice(0, i).trim(), company: company ?? t.slice(i + 4).trim() };
}

/* ------------------------------------------------------------------ */
/* Jobspresso (remote, WordPress Job Manager feed)                     */
/* ------------------------------------------------------------------ */

/** dc:creator is "Company<br>⚲&nbsp;Location". */
export function parseJobspressoCreator(creator: string): { company: string | null; location: string | null } {
  const [company, rest] = creator.split(/<br\s*\/?>/i);
  const loc = rest ? decodeEntities(rest).replace(/⚲/g, '').replace(/\u00a0/g, ' ').trim() : '';
  return { company: str(decodeEntities(company ?? '')), location: loc || null };
}

export function mapJobspressoItem(it: XmlNode): RawJobInput | null {
  const title = str(decodeEntities(xmlText(it.title) ?? ''));
  const link = xmlText(it.link);
  const { company, location } = parseJobspressoCreator(xmlText(it['dc:creator']) ?? '');
  if (!title || !link || !company) return null;
  const html = (xmlText(it['content:encoded']) ?? xmlText(it.description) ?? '')
    // WordPress footer: "The post X appeared first on Jobspresso."
    .replace(/<p>\s*The post <a[^>]*>[\s\S]*?<\/a> appeared first on <a[^>]*>[\s\S]*?<\/a>\.?\s*<\/p>\s*$/i, '');
  return {
    externalId: xmlText(it['post-id']) ?? slugOf(link) ?? link,
    title,
    company,
    url: link,
    companyLogo: xmlAttr(it['media:content'], 'url'),
    locations: location ? [location] : [],
    remote: 'remote',
    remoteScopeText: location,
    postedAt: isoDate(xmlText(it.pubDate)),
    descriptionHtml: str(html),
  };
}

export const jobspresso = createRssBoard({
  feedUrl: 'https://jobspresso.co/feed/?post_type=job_listing',
  mapItem: mapJobspressoItem,
  def: {
    id: 'jobspresso',
    name: 'Jobspresso',
    homepage: 'https://jobspresso.co',
    category: 'remote',
    method: 'rss',
    description: 'Hand-picked remote jobs in tech, marketing, support and more (official job-listing RSS feed).',
    countries: 'global',
    remoteOnly: true,
    jobTypes: ['all'],
    capabilities: { keywordSearch: false, locationSearch: false, pagination: false, details: false, salary: false, postedDate: true },
    rateLimit: 'Public RSS; fetched at most once per hour (cached).',
    cacheTtlSeconds: TTL,
    timeoutMs: 15000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: ['The feed only carries the 20 newest listings.'],
    attribution: 'Jobs from Jobspresso (jobspresso.co).',
    tested: { date: '2026-12-18', ok: true, note: 'HTTP 200, 20 items (company/location in dc:creator, full content); try-source ok (1 PM/BA).' },
  },
});

/* ------------------------------------------------------------------ */
/* Real Work From Anywhere (remote, location-independent jobs)         */
/* ------------------------------------------------------------------ */

export function mapRwfaItem(it: XmlNode): RawJobInput | null {
  const author = str(decodeEntities(xmlText(it.author) ?? ''));
  const parts = splitAt(xmlText(it.title) ?? '', author);
  const link = xmlText(it.link) ?? xmlText(it.guid);
  if (!parts || !link || !parts.title || !parts.company) return null;
  return {
    externalId: slugOf(link) ?? link,
    title: parts.title,
    company: parts.company,
    url: link,
    companyLogo: xmlAttr(it.enclosure, 'url'),
    remote: 'remote',
    postedAt: isoDate(xmlText(it.pubDate)),
    descriptionHtml: str(unescapeHtml(xmlText(it.description))),
  };
}

export const realworkfromanywhere = createRssBoard({
  feedUrl: 'https://www.realworkfromanywhere.com/rss.xml',
  mapItem: mapRwfaItem,
  def: {
    id: 'realworkfromanywhere',
    name: 'Real Work From Anywhere',
    homepage: 'https://www.realworkfromanywhere.com',
    category: 'remote',
    method: 'rss',
    description: 'Remote jobs advertised as location-independent ("work from anywhere"), from the official RSS feed.',
    countries: 'global',
    remoteOnly: true,
    jobTypes: ['all'],
    capabilities: { keywordSearch: false, locationSearch: false, pagination: false, details: false, salary: false, postedDate: true },
    rateLimit: 'Public RSS; fetched at most once per hour (cached).',
    cacheTtlSeconds: TTL,
    timeoutMs: 20000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: [
      'The feed has no structured location: eligibility (if restricted) is only stated in the description.',
      'About the newest 120 listings (≈1 month) are available.',
    ],
    attribution: 'Jobs from Real Work From Anywhere (realworkfromanywhere.com).',
    tested: { date: '2026-12-18', ok: true, note: 'HTTP 200, 126 items with full HTML descriptions; try-source ok (2 PM/BA, 8 SWE).' },
  },
});

/* ------------------------------------------------------------------ */
/* NoDesk (remote)                                                     */
/* ------------------------------------------------------------------ */

export function mapNodeskItem(it: XmlNode): RawJobInput | null {
  const parts = splitAt(xmlText(it.title) ?? '');
  const link = xmlText(it.link) ?? xmlText(it.guid);
  if (!parts || !link) return null;
  const text = xmlText(it.description);
  return {
    externalId: slugOf(link) ?? link,
    title: parts.title,
    company: parts.company,
    url: link,
    remote: 'remote',
    postedAt: isoDate(xmlText(it.pubDate)),
    descriptionText: text ? htmlToPlain(text) : null,
    descriptionTruncated: true,
  };
}

export const nodesk = createRssBoard({
  feedUrl: 'https://nodesk.co/remote-jobs/index.xml',
  mapItem: mapNodeskItem,
  def: {
    id: 'nodesk',
    name: 'NoDesk',
    homepage: 'https://nodesk.co/remote-jobs/',
    category: 'remote',
    method: 'rss',
    description: 'Curated remote jobs from the NoDesk job board RSS feed.',
    countries: 'global',
    remoteOnly: true,
    jobTypes: ['all'],
    capabilities: { keywordSearch: false, locationSearch: false, pagination: false, details: false, salary: false, postedDate: true },
    rateLimit: 'Public RSS; fetched at most once per hour (cached).',
    cacheTtlSeconds: TTL,
    timeoutMs: 15000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: ['The feed only carries the 10 newest listings with a short excerpt; open the listing for the full description.'],
    attribution: 'Jobs from NoDesk (nodesk.co).',
    tested: { date: '2026-12-18', ok: true, note: 'HTTP 200, 10 items ("Role at Company"); try-source status ok.' },
  },
});

/* ------------------------------------------------------------------ */
/* Dribbble Jobs (design)                                              */
/* ------------------------------------------------------------------ */

/** "Codeway is hiring for a position of Product Designer (Mobile Apps) in Barcelona, Spain". */
export function parseDribbbleTitle(title: string): { title: string; location: string | null } | null {
  const t = decodeEntities(title).replace(/\s+/g, ' ').trim();
  const m = t.match(/is hiring for a position of (.+)$/i);
  if (!m) return null;
  const rest = m[1];
  const i = rest.lastIndexOf(' in ');
  if (i <= 0) return { title: rest.trim(), location: null };
  return { title: rest.slice(0, i).trim(), location: rest.slice(i + 4).trim() || null };
}

export function mapDribbbleItem(it: XmlNode): RawJobInput | null {
  const company = str(decodeEntities(xmlText(it['dc:creator']) ?? ''));
  const parsed = parseDribbbleTitle(xmlText(it.title) ?? '');
  const link = xmlText(it.link);
  if (!company || !parsed || !link) return null;
  const id = link.match(/dribbble\.com\/jobs\/(\d+)/)?.[1] ?? slugOf(link) ?? link;
  const isRemote = !!parsed.location && /^remote\b/i.test(parsed.location);
  const html = xmlText(it.description);
  return {
    externalId: id,
    title: parsed.title,
    company,
    url: link.replace(/\?source=feed$/, ''),
    locations: parsed.location ? [parsed.location] : [],
    remote: isRemote ? 'remote' : null,
    remoteScopeText: isRemote ? parsed.location : null,
    postedAt: isoDate(xmlText(it.pubDate)),
    descriptionHtml: str(html),
    descriptionTruncated: !str(html),
  };
}

export const dribbble = createRssBoard({
  feedUrl: 'https://dribbble.com/jobs.rss',
  mapItem: mapDribbbleItem,
  def: {
    id: 'dribbble',
    name: 'Dribbble Jobs',
    homepage: 'https://dribbble.com/jobs',
    category: 'tech',
    method: 'rss',
    description: 'Design jobs (product, UX/UI, brand, illustration) from the Dribbble job board RSS feed.',
    countries: 'global',
    remoteOnly: false,
    jobTypes: ['design'],
    capabilities: { keywordSearch: false, locationSearch: false, pagination: false, details: false, salary: false, postedDate: true },
    rateLimit: 'Public RSS; fetched at most once per hour (cached).',
    cacheTtlSeconds: TTL,
    timeoutMs: 15000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: ['The feed lists ~36 current jobs without descriptions; open the listing for details.'],
    attribution: 'Jobs from Dribbble (dribbble.com/jobs).',
    tested: { date: '2026-12-18', ok: true, note: 'HTTP 200, 36 items ("X is hiring for a position of Y in Z"); try-source status ok (design roles only).' },
  },
});
