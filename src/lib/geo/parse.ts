/**
 * SERVER-ONLY (imports the large GeoNames-derived dataset).  OWNER: geo agent (L1a).
 * Parses free-text job locations into structured JobLocation entries.
 * TEMPORARY STUB.
 */
import type { JobLocation } from '@/lib/types';

export interface ParseLocationHints {
  /** ISO2 the source guarantees (per-country endpoint). */
  countryCode?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
}

export function parseLocations(texts: string[], hints: ParseLocationHints = {}): JobLocation[] {
  return texts.map((raw) => ({
    raw, city: null, county: null, state: null, stateCode: null, country: null,
    countryCode: hints.countryCode ?? null, postalCode: hints.postalCode ?? null, isRemote: /remote/i.test(raw),
  }));
}
