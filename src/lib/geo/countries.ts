/**
 * All countries/territories (ISO 3166-1) with names and aliases. Safe for the
 * client bundle (≈ 11 KB JSON generated from GeoNames countryInfo.txt by
 * `scripts/build-geo.ts`, plus the curated alias table below).
 * OWNER: geo agent (L1a).
 */
import rows from '@/data/geo/countries.json';
import { fold } from './text';

export interface Country {
  /** ISO2 */
  code: string;
  /** ISO3 */
  code3: string;
  name: string;
  /** Lowercase aliases: 'usa', 'u.s.', 'united states of america', 'uk', 'great britain', ... */
  aliases: string[];
  /** GeoNames continent code: AF, AN, AS, EU, NA, OC, SA. */
  continent: string;
  currency: string | null;
  /** GeoNames population estimate (used only for ranking suggestions). */
  population: number;
}

/**
 * Curated aliases: common abbreviations, official long names, former names and
 * native-language names that appear in job postings. Lowercase; matching is
 * accent/punctuation-insensitive (see `fold`).
 */
const ALIASES: Record<string, string[]> = {
  US: ['usa', 'us', 'u.s.', 'u.s.a.', 'united states of america', 'the united states', 'america', 'the us', 'the usa', 'estados unidos', 'etats unis', 'vereinigte staaten'],
  GB: ['uk', 'u.k.', 'great britain', 'britain', 'england', 'scotland', 'wales', 'northern ireland', 'the uk', 'united kingdom of great britain and northern ireland', 'gbr'],
  AE: ['uae', 'u.a.e.', 'emirates', 'the emirates', 'the uae', 'united arab emirate'],
  SA: ['ksa', 'saudi', 'kingdom of saudi arabia', 'k.s.a.'],
  DE: ['deutschland', 'federal republic of germany', 'allemagne', 'alemania', 'germania', 'niemcy'],
  AT: ['österreich', 'oesterreich', 'autriche'],
  CH: ['schweiz', 'suisse', 'svizzera', 'svizra', 'helvetia', 'swiss confederation'],
  NL: ['the netherlands', 'nederland', 'holland', 'pays-bas', 'niederlande', 'paises bajos'],
  BE: ['belgië', 'belgique', 'belgien'],
  LU: ['lëtzebuerg', 'luxemburg'],
  FR: ['république française', 'frankreich', 'francia'],
  ES: ['españa', 'espagne', 'spanien', 'spagna'],
  IT: ['italia', 'italie', 'italien'],
  PT: ['portuguese republic'],
  PL: ['polska', 'pologne', 'polen'],
  CZ: ['czech republic', 'česko', 'česká republika', 'czech', 'tschechien'],
  SK: ['slovensko', 'slovak republic'],
  HU: ['magyarország'],
  HR: ['hrvatska'],
  RS: ['srbija', 'republic of serbia'],
  SI: ['slovenija'],
  BA: ['bosnia', 'bosnia & herzegovina', 'bosnia-herzegovina', 'bih'],
  MK: ['macedonia', 'republic of north macedonia', 'fyrom'],
  ME: ['crna gora'],
  XK: ['kosova'],
  AL: ['shqipëria'],
  GR: ['hellas', 'ellada', 'hellenic republic'],
  CY: ['kypros'],
  SE: ['sverige', 'schweden'],
  NO: ['norge', 'noreg', 'norwegen'],
  DK: ['danmark', 'dänemark'],
  FI: ['suomi', 'finnland'],
  IS: ['ísland'],
  IE: ['éire', 'republic of ireland'],
  EE: ['eesti'],
  LV: ['latvija'],
  LT: ['lietuva'],
  RO: ['românia', 'rumänien'],
  BG: ['bulgaria'],
  TR: ['türkiye', 'turkiye', 'republic of turkey'],
  RU: ['russian federation', 'rossiya'],
  UA: ['ukraina'],
  BY: ['byelorussia', 'belorussia'],
  MD: ['republic of moldova'],
  CN: ["people's republic of china", 'prc', 'mainland china', 'zhongguo', 'p.r. china', 'pr china'],
  HK: ['hong kong sar', 'hksar', 'hong kong s.a.r.'],
  MO: ['macau', 'macao sar', 'macau sar'],
  TW: ['chinese taipei', 'republic of china'],
  KR: ['korea', 'republic of korea', 's. korea', 's korea', 'korea republic'],
  KP: ['dprk', "democratic people's republic of korea", 'n. korea'],
  JP: ['nippon', 'nihon'],
  IN: ['bharat', 'republic of india'],
  PK: ['islamic republic of pakistan'],
  LK: ['ceylon'],
  MM: ['burma'],
  VN: ['viet nam'],
  LA: ['lao pdr', "lao people's democratic republic"],
  PH: ['pilipinas', 'republic of the philippines'],
  SG: ['republic of singapore'],
  BN: ['brunei darussalam'],
  TL: ['east timor', 'timor-leste'],
  IR: ['islamic republic of iran', 'persia'],
  SY: ['syrian arab republic'],
  PS: ['palestinian territories', 'palestinian territory', 'state of palestine'],
  JO: ['hashemite kingdom of jordan'],
  EG: ['arab republic of egypt', 'misr'],
  OM: ['sultanate of oman'],
  CI: ["côte d'ivoire", "cote d'ivoire"],
  CD: ['drc', 'dr congo', 'd.r. congo', 'congo-kinshasa', 'democratic republic of congo', 'zaire'],
  CG: ['republic of congo', 'congo-brazzaville', 'congo'],
  CV: ['cape verde'],
  SZ: ['swaziland'],
  ZA: ['rsa', 'republic of south africa', 'suid-afrika'],
  TZ: ['united republic of tanzania'],
  GM: ['the gambia'],
  BS: ['the bahamas'],
  MX: ['estados unidos mexicanos'],
  BR: ['brasil'],
  VE: ['bolivarian republic of venezuela'],
  BO: ['plurinational state of bolivia'],
  PR: ['puerto rico'],
  VI: ['us virgin islands', 'united states virgin islands'],
  VA: ['holy see', 'vatican'],
  FM: ['federated states of micronesia'],
  KN: ['st kitts and nevis', 'saint kitts & nevis', 'st. kitts'],
  LC: ['st lucia', 'st. lucia'],
  VC: ['st vincent and the grenadines', 'saint vincent'],
  TT: ['trinidad', 'trinidad & tobago'],
  AG: ['antigua', 'antigua & barbuda'],
  NZ: ['aotearoa'],
  BQ: ['bonaire', 'sint eustatius', 'saba', 'bonaire, sint eustatius and saba'],
  CW: ['curacao'],
  SX: ['st maarten', 'st. maarten'],
  MF: ['st martin', 'st. martin'],
  BL: ['st barthelemy', 'st. barts', 'st barts'],
  AX: ['aland'],
  GE: ['sakartvelo'],
};

type CountryRow = [string, string, string, string, string | null, number];

export const COUNTRIES: Country[] = (rows as CountryRow[]).map(([code, code3, name, continent, currency, population]) => ({
  code,
  code3,
  name,
  aliases: ALIASES[code] ?? [],
  continent,
  currency,
  population,
}));

const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));
const BY_CODE3 = new Map(COUNTRIES.map((c) => [c.code3, c]));

/** Folded name/alias → country. Names win over aliases (e.g. "Georgia" the country). */
const BY_NAME: Map<string, Country> = (() => {
  const m = new Map<string, Country>();
  for (const c of COUNTRIES) m.set(fold(c.name), c);
  for (const c of COUNTRIES) {
    const k = fold(c.name);
    if (k.startsWith('the ')) m.set(k.slice(4), c);
    if (!k.startsWith('the ') && !m.has(`the ${k}`)) m.set(`the ${k}`, c);
    for (const a of c.aliases) {
      const ak = fold(a);
      if (ak && !m.has(ak)) m.set(ak, c);
    }
  }
  return m;
})();

export function getCountry(code: string | null | undefined): Country | undefined {
  if (!code) return undefined;
  return BY_CODE.get(code.toUpperCase());
}

/** Display name for an ISO2 code ("DE" → "Germany"); null when unknown. */
export function countryName(code: string | null | undefined): string | null {
  return getCountry(code)?.name ?? null;
}

export interface CountryMatch {
  country: Country;
  /** 'name' = full name / alias ("Germany", "USA", "UK"); 'code' = bare ISO2/ISO3 code ("DE", "DEU"). */
  by: 'name' | 'code';
}

/**
 * Resolve free text to a country, reporting whether it matched by name/alias
 * or by bare ISO code (codes are ambiguous with state codes: "CA", "DE", "IN").
 */
export function matchCountry(text: string): CountryMatch | undefined {
  const raw = text.trim().replace(/^\(|\)$/g, '').trim();
  if (!raw) return undefined;
  const k = fold(raw);
  const named = BY_NAME.get(k);
  if (named) return { country: named, by: 'name' };
  if (/^[A-Za-z]{2}$/.test(raw)) {
    const c = BY_CODE.get(raw.toUpperCase());
    if (c) return { country: c, by: 'code' };
  }
  if (/^[A-Z]{3}$/.test(raw)) {
    const c = BY_CODE3.get(raw);
    if (c) return { country: c, by: 'code' };
  }
  return undefined;
}

/** Resolve free text ("USA", "Deutschland", "UAE", "DE", "DEU") to a country. */
export function findCountry(text: string): Country | undefined {
  return matchCountry(text)?.country;
}

/** All folded names/aliases → ISO2 (used by text scanners). */
export function countryNameEntries(): [string, string][] {
  return [...BY_NAME.entries()].map(([k, c]) => [k, c.code]);
}
