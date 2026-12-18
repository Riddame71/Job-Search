/**
 * We Work Remotely — official RSS feeds, one per job category.
 * https://weworkremotely.com/categories/<slug>.rss
 *
 * The combined /remote-jobs.rss only carries the 10 newest jobs per category,
 * so we read every category feed (each lists all of its active jobs), cache
 * each for an hour, de-duplicate and pre-filter by title before returning.
 *
 * Item shape: <title>Company: Job title</title>, <region> (eligibility region),
 * <country> (flag-prefixed list of eligible countries), <state> (employer HQ
 * state), <type>, <category>, <skills>, <pubDate>, <expires_at>, <guid>, <link>,
 * <media:content url=logo>, <description> (HTML).
 */
import type { RawJobInput } from '@/lib/types';
import type { SourceAdapter } from '@/lib/sources/types';
import {
  decodeEntities,
  dedupeByExternalId,
  errText,
  filterByTitles,
  isoDate,
  mapLimit,
  parseFeedItems,
  remoteOnlySupport,
  str,
  stripFlags,
  xmlAttr,
  xmlText,
  type XmlNode,
} from './util';

const BASE = 'https://weworkremotely.com/categories/';
const FEED_TTL = 3600;

/** Current category feeds (verified 2026-12-18; the legacy remote-programming-jobs feed is stale). */
export const WWR_CATEGORIES: { slug: string; name: string }[] = [
  { slug: 'remote-full-stack-programming-jobs', name: 'Full-Stack Programming' },
  { slug: 'remote-back-end-programming-jobs', name: 'Back-End Programming' },
  { slug: 'remote-front-end-programming-jobs', name: 'Front-End Programming' },
  { slug: 'remote-devops-sysadmin-jobs', name: 'DevOps and Sysadmin' },
  { slug: 'remote-design-jobs', name: 'Design' },
  { slug: 'remote-product-jobs', name: 'Product' },
  { slug: 'remote-management-and-finance-jobs', name: 'Management and Finance' },
  { slug: 'remote-sales-and-marketing-jobs', name: 'Sales and Marketing' },
  { slug: 'remote-customer-support-jobs', name: 'Customer Support' },
  { slug: 'all-other-remote-jobs', name: 'All Other Remote' },
];

/** "Company: Job title" → parts. The first ": " separates them (titles may contain more colons). */
export function splitWwrTitle(raw: string): { company: string; title: string } | null {
  const s = decodeEntities(raw).replace(/\s+/g, ' ').trim();
  const i = s.indexOf(': ');
  if (i <= 0) return null;
  const company = s.slice(0, i).trim();
  const title = s.slice(i + 2).trim();
  if (!company || !title) return null;
  return { company, title };
}

/**
 * Eligibility text: the explicit country list (flags removed) when present —
 * WWR keeps region "Anywhere in the World" even when it then lists countries —
 * otherwise the region ("USA Only", "Europe Only", "Anywhere in the World").
 */
export function wwrScope(region: string | null, country: string | null): string | null {
  const countries = country ? stripFlags(country) : '';
  if (countries) return countries;
  return region ? region.trim() || null : null;
}

/** Pull "Headquarters:" and "URL:" from the description header block. */
export function wwrCompanyInfo(html: string): { headquarters: string | null; website: string | null } {
  const hq = html.match(/<strong>\s*Headquarters:\s*<\/strong>\s*([^<]+)/i);
  const url = html.match(/<strong>\s*URL:\s*<\/strong>\s*<a[^>]*href="([^"]+)"/i);
  return { headquarters: hq ? str(decodeEntities(hq[1])) : null, website: url ? str(decodeEntities(url[1])) : null };
}

/** Job slug from the guid / link (stable across category feeds). */
export function wwrJobId(link: string): string | null {
  const m = link.match(/weworkremotely\.com\/remote-jobs\/([^/?#]+)/i);
  return m ? m[1] : null;
}

/** One RSS <item> → RawJobInput (null when the item is malformed). */
export function mapWwrItem(item: XmlNode, categoryName: string | null): RawJobInput | null {
  const parts = splitWwrTitle(xmlText(item.title) ?? '');
  const guid = xmlText(item.guid) ?? xmlText(item.link);
  if (!parts || !guid) return null;
  const id = wwrJobId(guid);
  if (!id) return null;

  const region = xmlText(item.region);
  const country = xmlText(item.country);
  const scope = wwrScope(region, country);
  const rawHtml = xmlText(item.description) ?? '';
  // Drop the leading logo image (exposed as companyLogo instead).
  const html = rawHtml.replace(/^\s*<img[^>]*>\s*/i, '');
  const info = wwrCompanyInfo(html);
  const type = xmlText(item.type);
  const skills = (xmlText(item.skills) ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const category = xmlText(item.category) ?? categoryName;

  return {
    externalId: id,
    title: parts.title,
    company: parts.company,
    url: `https://weworkremotely.com/remote-jobs/${id}`,
    companyLogo: xmlAttr(item['media:content'], 'url'),
    companyWebsite: info.website,
    companyHeadquarters: info.headquarters,
    locations: scope ? [scope] : [],
    remote: 'remote',
    remoteScopeText: scope,
    employmentTypes: type ? [type] : [],
    postedAt: isoDate(xmlText(item.pubDate)),
    descriptionHtml: str(html),
    tags: [...(category ? [category] : []), ...skills],
    metadata: {
      category,
      region,
      expiresAt: isoDate(xmlText(item.expires_at)),
      headquartersState: xmlText(item.state),
    },
  };
}

export const weworkremotely: SourceAdapter = {
  def: {
    id: 'weworkremotely',
    name: 'We Work Remotely',
    homepage: 'https://weworkremotely.com',
    category: 'remote',
    method: 'rss',
    description: 'All active We Work Remotely listings, read from the official per-category RSS feeds.',
    countries: 'global',
    remoteOnly: true,
    jobTypes: ['programming', 'devops', 'design', 'product', 'management', 'finance', 'sales', 'marketing', 'customer support', 'other'],
    capabilities: { keywordSearch: false, locationSearch: false, pagination: false, details: false, salary: false, postedDate: true },
    rateLimit: 'Public RSS (ttl 60 min declared by the feed); each of the 10 category feeds is fetched at most once per hour, 3 at a time.',
    cacheTtlSeconds: FEED_TTL,
    timeoutMs: 30000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: [
      'RSS has no search: all ~10 category feeds (several MB) are downloaded and filtered on our side; the first search after a cache expiry is slower.',
      'Salary is only available when written in the description.',
      'Apply links lead to the We Work Remotely listing page.',
    ],
    attribution: 'Jobs from We Work Remotely (weworkremotely.com); listings link to their We Work Remotely page.',
    tested: { date: '2026-12-18', ok: true, note: 'All 10 category feeds HTTP 200 (2,146 active jobs); try-source ok (71 PM/BA, 130 software-engineer matches, 30 days).' },
  },
  supports: (params) => remoteOnlySupport(params, 'We Work Remotely'),
  async search(params, ctx) {
    let failed = 0;
    const perFeed = await mapLimit(WWR_CATEGORIES, 3, async (cat) => {
      try {
        const xml = await ctx.fetchText(`${BASE}${cat.slug}.rss`, {
          ttlSeconds: FEED_TTL,
          timeoutMs: 20000,
          headers: { accept: 'application/rss+xml, application/xml;q=0.9, */*;q=0.5' },
        });
        return parseFeedItems(xml)
          .map((it) => mapWwrItem(it, cat.name))
          .filter((j): j is RawJobInput => !!j);
      } catch (err) {
        if (ctx.signal.aborted) throw err;
        failed++;
        ctx.warn(`We Work Remotely: the ${cat.name} feed could not be read (${errText(err)}).`);
        return [];
      }
    });
    if (failed === WWR_CATEGORIES.length) throw new Error('All We Work Remotely feeds failed');
    const jobs = filterByTitles(dedupeByExternalId(perFeed.flat()), params);
    return { jobs, total: null, hasMore: false };
  },
};
