/**
 * In-text place scanner (client-safe, no datasets): finds countries and regions
 * mentioned in short texts such as remote-eligibility strings ("Remote - US or
 * Canada", "Anywhere in Europe", "EMEA", "USA Only") or a sentence window
 * from a job description ("must be based in the United States").
 *
 * Longest match wins ("New Jersey" → US, never the island of Jersey;
 * "South Africa" → ZA, never the region Africa). Very short aliases ("US",
 * "UK", "EU") only count when written in capitals, so the pronoun "us" in
 * "join us" is never read as the United States.
 * OWNER: geo agent (L1a).
 */
import { COUNTRIES, countryNameEntries } from './countries';
import { regionAliasEntries, WHOLE_STRING_ONLY_REGION_ALIASES } from './regions';
import { fold } from './text';

type Target = { kind: 'country'; code: string } | { kind: 'region'; id: string };

/** US / Canadian / Australian subdivisions → their country (so "California only" → US). */
const SUBDIVISIONS: Record<string, string[]> = {
  US: [
    'Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware',
    'District of Columbia', 'Florida', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky',
    'Louisiana', 'Maine', 'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana',
    'Nebraska', 'Nevada', 'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota',
    'Ohio', 'Oklahoma', 'Oregon', 'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee',
    'Texas', 'Utah', 'Vermont', 'Virginia', 'Washington', 'West Virginia', 'Wisconsin', 'Wyoming', 'Washington DC',
    'Washington D.C.', 'Continental US', 'Contiguous US', 'Lower 48',
  ],
  CA: [
    'Alberta', 'British Columbia', 'Manitoba', 'New Brunswick', 'Newfoundland and Labrador', 'Newfoundland',
    'Nova Scotia', 'Ontario', 'Prince Edward Island', 'Quebec', 'Québec', 'Saskatchewan', 'Yukon',
    'Northwest Territories', 'Nunavut',
  ],
  AU: [
    'New South Wales', 'Queensland', 'South Australia', 'Tasmania', 'Western Australia', 'Northern Territory',
    'Australian Capital Territory',
  ],
};

/** 2–3 letter subdivision codes accepted in "codes" mode (location/scope strings only). */
const SUBDIVISION_CODES: Record<string, string> = (() => {
  const m: Record<string, string> = {};
  for (const c of 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ')) m[c] = 'US';
  for (const c of 'AB BC MB NB NL NS NT NU ON PE QC SK YT'.split(' ')) m[c] = 'CA';
  for (const c of 'NSW QLD VIC TAS ACT WA SA NT'.split(' ')) m[c] ??= 'AU';
  return m;
})();

/**
 * Two-letter codes that are both an ISO country and a US state. In job data the
 * US-state reading is far more common for these (GA = Georgia, not Gabon), so a
 * bare code resolves to the US. Codes of major job markets (CA, DE, IN, IL, AR, CO)
 * keep the country reading.
 */
export const US_STATE_FIRST_CODES = new Set(['AL', 'AZ', 'GA', 'KY', 'LA', 'MA', 'MD', 'ME', 'MN', 'MO', 'MS', 'MT', 'NC', 'NE', 'PA', 'SC', 'SD', 'TN', 'VA']);

/** Uppercase tokens that are never read as codes (times, conjunctions). */
const NEVER_CODES = new Set(['AM', 'PM', 'OR', 'TO', 'AN', 'AS', 'OF', 'IF', 'BY', 'UP', 'GO', 'SO', 'WE', 'HI', 'OK', 'ID', 'IT']);

let INDEX: { map: Map<string, Target>; maxWords: number } | null = null;

function index() {
  if (INDEX) return INDEX;
  const map = new Map<string, Target>();
  // Regions first, then subdivisions, then countries (countries win on equal keys, e.g. "georgia").
  for (const [k, id] of regionAliasEntries()) if (!WHOLE_STRING_ONLY_REGION_ALIASES.has(k)) map.set(k, { kind: 'region', id });
  for (const [cc, names] of Object.entries(SUBDIVISIONS)) for (const n of names) map.set(fold(n), { kind: 'country', code: cc });
  for (const [k, code] of countryNameEntries()) map.set(k, { kind: 'country', code });
  let maxWords = 1;
  for (const k of map.keys()) maxWords = Math.max(maxWords, k.split(' ').length);
  INDEX = { map, maxWords };
  return INDEX;
}

const CODE3 = new Map(COUNTRIES.map((c) => [c.code3, c.code]));
const CODE2 = new Set(COUNTRIES.map((c) => c.code));
const TOKEN_RE = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;

export interface ScanOptions {
  /** Also read bare ISO2/ISO3 codes and US/CA/AU subdivision codes ("DE", "USA", "TX"). Use for location/scope strings. */
  codes?: boolean;
}

export interface ScanResult {
  countries: string[];
  regions: string[];
  /** The matched phrases in order, e.g. ["US", "Canada"]. */
  matched: string[];
}

/** Find countries and regions mentioned in a short text. */
export function scanPlaces(text: string, opts: ScanOptions = {}): ScanResult {
  const countries: string[] = [];
  const regions: string[] = [];
  const matched: string[] = [];
  if (!text) return { countries, regions, matched };
  const { map, maxWords } = index();
  const tokens = text.match(TOKEN_RE) ?? [];
  const folded = tokens.map(fold);
  const add = (t: Target, phrase: string) => {
    if (t.kind === 'country') {
      if (!countries.includes(t.code)) countries.push(t.code);
    } else if (!regions.includes(t.id)) regions.push(t.id);
    matched.push(phrase);
  };
  for (let i = 0; i < tokens.length; ) {
    let advanced = false;
    for (let n = Math.min(maxWords, tokens.length - i); n >= 1; n--) {
      const key = folded.slice(i, i + n).join(' ');
      const hit = map.get(key);
      if (!hit) continue;
      const orig = tokens.slice(i, i + n);
      // Short aliases ("us", "uk", "eu", "u s") must be written in capitals.
      const short = key.replace(/ /g, '').length <= 3;
      if (short && !orig.every((t) => t === t.toUpperCase())) continue;
      add(hit, orig.join(' '));
      i += n;
      advanced = true;
      break;
    }
    if (advanced) continue;
    const tok = tokens[i];
    if (opts.codes && /^[A-Z]{2,3}$/.test(tok) && !NEVER_CODES.has(tok)) {
      if (US_STATE_FIRST_CODES.has(tok)) add({ kind: 'country', code: 'US' }, tok);
      else if (tok.length === 2 && CODE2.has(tok)) add({ kind: 'country', code: tok }, tok);
      else if (tok.length === 3 && CODE3.has(tok)) add({ kind: 'country', code: CODE3.get(tok)! }, tok);
      else if (SUBDIVISION_CODES[tok]) add({ kind: 'country', code: SUBDIVISION_CODES[tok] }, tok);
    }
    i++;
  }
  return { countries, regions, matched };
}
