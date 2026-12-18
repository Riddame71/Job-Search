/**
 * Multi-country regions used for location selection ("Europe", "GCC", "APAC")
 * and remote-eligibility parsing ("Remote - EMEA").  OWNER: geo agent (L1a).
 * TEMPORARY STUB — L1a completes membership lists.
 */
export interface Region {
  id: string;
  name: string;
  /** Alternative spellings/abbreviations matched in text, lowercase. */
  aliases: string[];
  /** Member ISO2 country codes. */
  countries: string[];
}

export const REGIONS: Region[] = [];

export function getRegion(id: string): Region | undefined {
  return REGIONS.find((r) => r.id === id);
}
