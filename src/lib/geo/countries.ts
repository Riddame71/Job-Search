/**
 * All countries/territories (ISO 3166-1) with names and aliases. Safe for the
 * client bundle (small).  OWNER: geo agent (L1a).  TEMPORARY STUB.
 */
export interface Country {
  /** ISO2 */
  code: string;
  /** ISO3 */
  code3: string;
  name: string;
  /** Lowercase aliases: 'usa', 'u.s.', 'united states of america', 'uk', 'great britain', ... */
  aliases: string[];
  continent: string;
  currency: string | null;
}

export const COUNTRIES: Country[] = [];

export function getCountry(code: string | null | undefined): Country | undefined {
  if (!code) return undefined;
  const c = code.toUpperCase();
  return COUNTRIES.find((x) => x.code === c);
}

/** Resolve free text ("USA", "Deutschland", "UAE") to a country. */
export function findCountry(text: string): Country | undefined {
  void text;
  return undefined;
}
