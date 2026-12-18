/**
 * Multi-country regions used for location selection ("Europe", "GCC", "APAC")
 * and remote-eligibility parsing ("Remote - EMEA"). Client-safe (no datasets).
 * OWNER: geo agent (L1a).
 *
 * Membership follows common business/job-market usage (e.g. LATAM includes the
 * Caribbean, Asia excludes the Middle East which has its own regions). Aliases
 * are lowercase and matched with `fold()` (accent/punctuation-insensitive).
 */
import { fold } from './text';

export interface Region {
  id: string;
  name: string;
  /** Alternative spellings/abbreviations matched in text, lowercase. */
  aliases: string[];
  /** Member ISO2 country codes. */
  countries: string[];
}

const EU = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];
const EUROPE = [
  ...EU, 'AD', 'AL', 'AX', 'BA', 'BY', 'CH', 'FO', 'GB', 'GG', 'GI', 'IM', 'IS', 'JE', 'LI', 'MC', 'MD', 'ME', 'MK',
  'NO', 'RS', 'RU', 'SJ', 'SM', 'UA', 'VA', 'XK',
];
const MIDDLE_EAST = ['AE', 'BH', 'EG', 'IL', 'IQ', 'IR', 'JO', 'KW', 'LB', 'OM', 'PS', 'QA', 'SA', 'SY', 'TR', 'YE'];
const NORTH_AFRICA = ['DZ', 'EG', 'LY', 'MA', 'TN', 'EH', 'SD'];
const AFRICA = [
  'AO', 'BF', 'BI', 'BJ', 'BW', 'CD', 'CF', 'CG', 'CI', 'CM', 'CV', 'DJ', 'DZ', 'EG', 'EH', 'ER', 'ET', 'GA', 'GH',
  'GM', 'GN', 'GQ', 'GW', 'KE', 'KM', 'LR', 'LS', 'LY', 'MA', 'MG', 'ML', 'MR', 'MU', 'MW', 'MZ', 'NA', 'NE', 'NG',
  'RE', 'RW', 'SC', 'SD', 'SH', 'SL', 'SN', 'SO', 'SS', 'ST', 'SZ', 'TD', 'TG', 'TN', 'TZ', 'UG', 'YT', 'ZA', 'ZM', 'ZW',
];
const SUB_SAHARAN_AFRICA = AFRICA.filter((c) => !['DZ', 'EG', 'LY', 'MA', 'TN', 'EH'].includes(c));
const NORTH_AMERICA = ['US', 'CA', 'MX', 'BM', 'GL', 'PM'];
const CENTRAL_AMERICA = ['BZ', 'CR', 'SV', 'GT', 'HN', 'NI', 'PA'];
const CARIBBEAN = [
  'AG', 'AI', 'AW', 'BB', 'BL', 'BQ', 'BS', 'CU', 'CW', 'DM', 'DO', 'GD', 'GP', 'HT', 'JM', 'KN', 'KY', 'LC', 'MF',
  'MQ', 'MS', 'PR', 'SX', 'TC', 'TT', 'VC', 'VG', 'VI',
];
const SOUTH_AMERICA = ['AR', 'BO', 'BR', 'CL', 'CO', 'EC', 'FK', 'GF', 'GY', 'PE', 'PY', 'SR', 'UY', 'VE'];
const SOUTH_ASIA = ['AF', 'BD', 'BT', 'IN', 'LK', 'MV', 'NP', 'PK'];
const SOUTHEAST_ASIA = ['BN', 'KH', 'ID', 'LA', 'MM', 'MY', 'PH', 'SG', 'TH', 'TL', 'VN'];
const EAST_ASIA = ['CN', 'HK', 'JP', 'KP', 'KR', 'MN', 'MO', 'TW'];
const CENTRAL_ASIA = ['KZ', 'KG', 'TJ', 'TM', 'UZ'];
const OCEANIA = [
  'AU', 'NZ', 'FJ', 'PG', 'SB', 'VU', 'NC', 'PF', 'WS', 'TO', 'KI', 'TV', 'NR', 'PW', 'FM', 'MH', 'CK', 'NU', 'TK',
  'WF', 'AS', 'GU', 'MP', 'NF', 'PN',
];
const uniq = (xs: string[]) => [...new Set(xs)];

export const REGIONS: Region[] = [
  { id: 'europe', name: 'Europe', aliases: ['europe', 'european', 'anywhere in europe', 'europa', 'continental europe'], countries: uniq(EUROPE) },
  { id: 'eu', name: 'European Union', aliases: ['eu', 'e.u.', 'european union', 'eu member states', 'eu countries'], countries: EU },
  { id: 'eea', name: 'European Economic Area', aliases: ['eea', 'european economic area', 'eu/eea', 'eu eea'], countries: [...EU, 'IS', 'LI', 'NO'] },
  { id: 'dach', name: 'DACH', aliases: ['dach', 'd-a-ch', 'dach region'], countries: ['DE', 'AT', 'CH'] },
  { id: 'nordics', name: 'Nordics', aliases: ['nordics', 'nordic', 'nordic countries', 'nordic region', 'scandinavia', 'scandinavian countries'], countries: ['DK', 'FI', 'IS', 'NO', 'SE', 'FO', 'GL', 'AX'] },
  { id: 'benelux', name: 'Benelux', aliases: ['benelux'], countries: ['BE', 'NL', 'LU'] },
  { id: 'uk_ireland', name: 'UK & Ireland', aliases: ['uk & ireland', 'uk and ireland', 'uk&i', 'uki', 'uk/ireland', 'uk & ie', 'ireland & uk', 'ireland and uk', 'united kingdom and ireland', 'british isles'], countries: ['GB', 'IE', 'IM', 'JE', 'GG'] },
  { id: 'baltics', name: 'Baltics', aliases: ['baltics', 'baltic states', 'baltic countries', 'baltic region'], countries: ['EE', 'LV', 'LT'] },
  { id: 'cee', name: 'Central & Eastern Europe', aliases: ['cee', 'central and eastern europe', 'central & eastern europe', 'central eastern europe', 'eastern europe', 'central europe'], countries: ['AL', 'BA', 'BG', 'BY', 'CZ', 'EE', 'HR', 'HU', 'LT', 'LV', 'MD', 'ME', 'MK', 'PL', 'RO', 'RS', 'SI', 'SK', 'UA', 'XK'] },
  { id: 'emea', name: 'EMEA', aliases: ['emea', 'europe middle east and africa', 'europe, middle east and africa', 'europe, middle east & africa', 'europe middle east africa'], countries: uniq([...EUROPE, ...MIDDLE_EAST, ...AFRICA]) },
  { id: 'middle_east', name: 'Middle East', aliases: ['middle east', 'mideast', 'the middle east'], countries: MIDDLE_EAST },
  { id: 'gcc', name: 'GCC (Gulf)', aliases: ['gcc', 'gulf cooperation council', 'gulf region', 'gulf countries', 'gulf states', 'arabian gulf', 'gulf'], countries: ['AE', 'BH', 'KW', 'OM', 'QA', 'SA'] },
  { id: 'mena', name: 'MENA', aliases: ['mena', 'middle east and north africa', 'middle east & north africa', 'mena region'], countries: uniq([...MIDDLE_EAST, ...NORTH_AFRICA]) },
  { id: 'north_africa', name: 'North Africa', aliases: ['north africa', 'northern africa'], countries: NORTH_AFRICA },
  { id: 'africa', name: 'Africa', aliases: ['africa', 'african continent', 'anywhere in africa'], countries: AFRICA },
  { id: 'sub_saharan_africa', name: 'Sub-Saharan Africa', aliases: ['sub-saharan africa', 'subsaharan africa', 'sub saharan africa', 'ssa'], countries: SUB_SAHARAN_AFRICA },
  { id: 'north_america', name: 'North America', aliases: ['north america', 'northern america', 'n. america'], countries: NORTH_AMERICA },
  { id: 'latam', name: 'Latin America', aliases: ['latam', 'latin america', 'lat am', 'latinoamerica', 'latinoamérica', 'america latina', 'américa latina', 'latin america and the caribbean', 'lac'], countries: uniq(['MX', ...CENTRAL_AMERICA, ...SOUTH_AMERICA, ...CARIBBEAN]) },
  { id: 'south_america', name: 'South America', aliases: ['south america', 'sudamerica', 'sudamérica', 'américa del sur', 'america do sul'], countries: SOUTH_AMERICA },
  { id: 'central_america', name: 'Central America', aliases: ['central america', 'centroamerica', 'centroamérica', 'américa central'], countries: CENTRAL_AMERICA },
  { id: 'caribbean', name: 'Caribbean', aliases: ['caribbean', 'the caribbean', 'caribe', 'west indies'], countries: CARIBBEAN },
  { id: 'americas', name: 'Americas', aliases: ['americas', 'the americas', 'amer', 'amers', 'north and south america', 'north & south america'], countries: uniq([...NORTH_AMERICA, ...CENTRAL_AMERICA, ...CARIBBEAN, ...SOUTH_AMERICA]) },
  { id: 'apac', name: 'Asia-Pacific (APAC)', aliases: ['apac', 'asia pacific', 'asia-pacific', 'asia/pacific', 'asiapac', 'apj', 'japac', 'asia pac'], countries: uniq([...EAST_ASIA, ...SOUTHEAST_ASIA, ...SOUTH_ASIA, ...OCEANIA]) },
  { id: 'asia', name: 'Asia', aliases: ['asia', 'anywhere in asia'], countries: uniq([...EAST_ASIA, ...SOUTHEAST_ASIA, ...SOUTH_ASIA, ...CENTRAL_ASIA]) },
  { id: 'south_asia', name: 'South Asia', aliases: ['south asia', 'indian subcontinent', 'saarc'], countries: SOUTH_ASIA },
  { id: 'southeast_asia', name: 'Southeast Asia', aliases: ['southeast asia', 'south east asia', 'south-east asia', 'asean', 'sea region'], countries: SOUTHEAST_ASIA },
  { id: 'east_asia', name: 'East Asia', aliases: ['east asia', 'far east', 'greater china'], countries: EAST_ASIA },
  { id: 'central_asia', name: 'Central Asia', aliases: ['central asia'], countries: CENTRAL_ASIA },
  { id: 'oceania', name: 'Oceania', aliases: ['oceania', 'pacific islands'], countries: OCEANIA },
  { id: 'anz', name: 'Australia & New Zealand', aliases: ['anz', 'a/nz', 'au/nz', 'aunz', 'aus/nz', 'au & nz', 'australia and new zealand', 'australia & new zealand', 'australia/new zealand', 'australasia'], countries: ['AU', 'NZ'] },
];

const BY_ID = new Map(REGIONS.map((r) => [r.id, r]));

/** Folded alias → region. Ambiguous single words that are only safe as a whole string are flagged. */
const BY_ALIAS: Map<string, Region> = (() => {
  const m = new Map<string, Region>();
  for (const r of REGIONS) {
    m.set(fold(r.name), r);
    m.set(fold(r.id.replace(/_/g, ' ')), r);
    for (const a of r.aliases) if (!m.has(fold(a))) m.set(fold(a), r);
  }
  return m;
})();

/**
 * Aliases too ambiguous for in-text scanning ("Gulf Shores, AL", "LAC" …):
 * they only count when they are the whole location/scope string.
 */
export const WHOLE_STRING_ONLY_REGION_ALIASES = new Set(['gulf', 'lac', 'ssa', 'amer', 'amers', 'european', 'sea region', 'saarc', 'far east', 'greater china', 'pacific islands', 'west indies']);

export function getRegion(id: string): Region | undefined {
  return BY_ID.get(id);
}

/** Resolve a whole string ("EMEA", "Latin America", "Asia-Pacific") to a region. */
export function findRegion(text: string): Region | undefined {
  return BY_ALIAS.get(fold(text));
}

/** All folded aliases → region id (used by text scanners). */
export function regionAliasEntries(): [string, string][] {
  return [...BY_ALIAS.entries()].map(([k, r]) => [k, r.id]);
}

/** Member countries of several regions (deduplicated). */
export function regionCountries(ids: string[]): string[] {
  const out = new Set<string>();
  for (const id of ids) for (const c of BY_ID.get(id)?.countries ?? []) out.add(c);
  return [...out];
}
