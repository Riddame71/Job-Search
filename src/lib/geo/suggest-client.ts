/**
 * Instant, offline location suggestions for the browser (countries + regions)
 * shown while the network autocomplete loads. No network, no large datasets.
 * OWNER: geo agent (L1a).
 *
 * Matching is accent-insensitive with prefix and word-prefix matching over names
 * and aliases: "ger" → Germany, "uk" → United Kingdom, "emirates" → UAE,
 * "latam" → Latin America, "zealand" → New Zealand.
 */
import type { LocationSelection } from '@/lib/types';
import { COUNTRIES } from './countries';
import { REGIONS } from './regions';
import { countrySelection, regionSelection } from './selection';
import { fold } from './text';

/** Match quality of a folded key against a folded query: 4 exact, 2.5 prefix, 1.5 word prefix, 0 none. */
export function matchQuality(key: string, fq: string): number {
  if (!key || !fq) return 0;
  if (key === fq) return 4;
  if (key.startsWith(fq)) return 2.5;
  if (key.includes(` ${fq}`)) return 1.5;
  return 0;
}

/** Best quality over a primary key and aliases (aliases rank slightly lower unless exact). */
export function bestQuality(primary: string, aliases: string[], fq: string): number {
  let best = matchQuality(primary, fq);
  if (best === 4) return 4;
  for (const a of aliases) {
    const q = matchQuality(a, fq);
    const adj = q === 4 ? 3.8 : q > 0 ? q - 0.3 : 0;
    if (adj > best) best = adj;
  }
  return best;
}

interface Scored {
  sel: LocationSelection;
  score: number;
}

let COUNTRY_KEYS: { primary: string; aliases: string[] }[] | null = null;
let REGION_KEYS: { primary: string; aliases: string[] }[] | null = null;

/** Countries and regions scored against a query (shared with the server-side suggester). */
export function scoreCountriesAndRegions(q: string): Scored[] {
  const fq = fold(q);
  if (!fq) return [];
  COUNTRY_KEYS ??= COUNTRIES.map((c) => ({ primary: fold(c.name), aliases: c.aliases.map(fold) }));
  REGION_KEYS ??= REGIONS.map((r) => ({ primary: fold(r.name), aliases: [...r.aliases.map(fold), fold(r.id.replace(/_/g, ' '))] }));
  const out: Scored[] = [];
  const upper = q.trim().toUpperCase();
  COUNTRIES.forEach((c, i) => {
    let mq = bestQuality(COUNTRY_KEYS![i].primary, COUNTRY_KEYS![i].aliases, fq);
    if (upper === c.code || upper === c.code3) mq = Math.max(mq, 3.5);
    if (mq > 0) out.push({ sel: countrySelection(c), score: mq + 1.2 + Math.log10(c.population + 10) * 0.25 });
  });
  REGIONS.forEach((r, i) => {
    const mq = bestQuality(REGION_KEYS![i].primary, REGION_KEYS![i].aliases, fq);
    if (mq > 0) out.push({ sel: regionSelection(r), score: mq + 2.6 });
  });
  return out;
}

export function suggestLocal(q: string, limit = 8): LocationSelection[] {
  return scoreCountriesAndRegions(q)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(0, limit))
    .map((s) => s.sel);
}
