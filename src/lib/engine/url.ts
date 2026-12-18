/**
 * URL canonicalization for duplicate detection and tracker matching.
 * OWNER: search-engine agent (L2).  Client-safe.
 *
 * Canonical form: https scheme, lowercase host without "www.", default ports
 * removed, no fragment, no trailing slash, tracking params (utm_*, gclid, …)
 * removed and remaining params sorted.
 */

const TRACKING_PARAMS = new Set([
  'gclid',
  'fbclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  '_hsenc',
  '_hsmi',
  'igshid',
  'gh_src',
  'lever-source',
  'lever-origin',
  'trk',
  'trackingid',
  'refid',
]);

function isTrackingParam(key: string): boolean {
  const k = key.toLowerCase();
  return k.startsWith('utm_') || TRACKING_PARAMS.has(k);
}

const cache = new Map<string, string | null>();

/** Canonical URL string, or null when the input is not an http(s) URL. Memoized. */
export function canonicalUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const hit = cache.get(raw);
  if (hit !== undefined) return hit;
  const result = canonicalize(raw.trim());
  if (cache.size > 20_000) cache.clear();
  cache.set(raw, result);
  return result;
}

function canonicalize(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (!host) return null;
  const defaultPort = u.port === '' || u.port === '80' || u.port === '443';
  const port = defaultPort ? '' : `:${u.port}`;
  const path = u.pathname.replace(/\/+$/, '');
  const params = [...u.searchParams.entries()]
    .filter(([k]) => !isTrackingParam(k))
    .sort(([a, av], [b, bv]) => (a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0));
  const qs = params.length ? `?${params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}` : '';
  return `https://${host}${port}${path}${qs}`;
}

/**
 * True when a canonical URL points at something specific (a path or query),
 * not just a homepage — homepage URLs are useless as vacancy identities.
 */
export function isSpecificUrl(canonical: string | null): canonical is string {
  if (!canonical) return false;
  const rest = canonical.replace(/^https:\/\/[^/?]+/, '');
  return rest.length > 1;
}

/** Only http(s) URLs are safe to render as links; anything else → null. */
export function safeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || s.length > 4096) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}
