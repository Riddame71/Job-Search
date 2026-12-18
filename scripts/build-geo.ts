/**
 * Build the compact geo datasets used by `src/lib/geo/*` from GeoNames.
 * OWNER: geo agent (L1a).
 *
 *   npx tsx scripts/build-geo.ts [--cities=15000|5000] [--cache=<dir>] [--refresh] [--no-alt]
 *
 * Downloads (cached in <cache>, default: <os tmp>/gjs-geonames-cache):
 *   - countryInfo.txt, admin1CodesASCII.txt, admin2Codes.txt, cities15000.zip
 *   - alternatenames/<CC>.zip for countries whose place names are commonly written
 *     in a non-English Latin-script form (München, Köln, Bayern, Warszawa, São Paulo…)
 *     or that have well-known English/historic names (Bangalore, Bombay, Saigon…).
 *
 * Writes (commit these):
 *   - src/data/geo/countries.json  CLIENT-SAFE, small: [iso2, iso3, name, continent, currency, population][]
 *   - src/data/geo/geo-data.json   SERVER-ONLY: postal regexes + admin1/admin2/cities as TSV strings
 *     (TSV inside JSON keeps the file small, makes `import` cheap for TypeScript and fast to parse).
 *
 * Zip files are read with a tiny built-in ZIP reader (zlib.inflateRaw) — no extra dependencies.
 * Data © GeoNames (https://www.geonames.org), licensed CC BY 4.0.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fold, isLatinScript } from '../src/lib/geo/text';

const BASE = 'https://download.geonames.org/export/dump/';
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'src', 'data', 'geo');

/* ------------------------------------------------------------------ */
/* CLI                                                                 */
/* ------------------------------------------------------------------ */

const args = process.argv.slice(2);
const arg = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const CITIES = arg('cities') === '5000' ? 'cities5000' : 'cities15000';
const CACHE = path.resolve(arg('cache') ?? process.env.GEO_CACHE_DIR ?? path.join(os.tmpdir(), 'gjs-geonames-cache'));
const REFRESH = args.includes('--refresh');
const NO_ALT = args.includes('--no-alt');

/**
 * Countries whose per-country alternate-name file is downloaded. Chosen because
 * job postings there often use local spellings (or English exonyms differ from
 * the GeoNames main name). Very large files (US, CN, RU) are intentionally skipped.
 */
const ALT_COUNTRIES = [
  'DE', 'AT', 'CH', 'LI', 'LU', 'BE', 'NL', 'FR', 'IT', 'ES', 'PT', 'PL', 'CZ', 'SK', 'HU', 'RO', 'HR', 'SI',
  'RS', 'BA', 'ME', 'MK', 'AL', 'XK', 'DK', 'SE', 'NO', 'FI', 'IS', 'EE', 'LV', 'LT', 'TR', 'UA', 'BR', 'MX',
  'AR', 'CL', 'CO', 'PE', 'VE', 'EC', 'UY', 'PY', 'BO', 'CR', 'GT', 'HN', 'NI', 'PA', 'SV', 'DO', 'CU', 'PR',
  'CA', 'IN', 'ID', 'MY', 'PH', 'VN', 'MA', 'DZ', 'TN',
];

/** Deprecated codes still present in countryInfo.txt. */
const DEPRECATED_COUNTRIES = new Set(['AN', 'CS']);

/** Display-name overrides (GeoNames names that read oddly or contain commas). */
const COUNTRY_NAME_OVERRIDES: Record<string, string> = {
  NL: 'Netherlands',
  PS: 'Palestine',
  AX: 'Åland Islands',
  BL: 'Saint Barthélemy',
  CW: 'Curaçao',
  RE: 'Réunion',
  BQ: 'Caribbean Netherlands',
  MO: 'Macao',
  VA: 'Vatican City',
};

/** Manual city aliases (geonameid → names) for very common abbreviations not covered above. */
const MANUAL_CITY_ALIASES: Record<number, string[]> = {
  5128581: ['New York', 'NYC', 'New York NY'], // New York City
  5391959: ['SF', 'San Fran'], // San Francisco
  4140963: ['Washington DC', 'Washington D.C.'], // Washington, D.C.
  3530597: ['CDMX', 'Mexico DF', 'Ciudad de Mexico'], // Mexico City
  1566083: ['Saigon', 'HCMC'], // Ho Chi Minh City
};

/* ------------------------------------------------------------------ */
/* ISO 3166-2 subdivision codes for countries where GeoNames uses       */
/* numeric/FIPS admin1 codes. Keyed by GeoNames admin1 name (folded).   */
/* ------------------------------------------------------------------ */

const ISO_SUBDIVISIONS: Record<string, Record<string, string>> = {
  CA: {
    alberta: 'AB', 'british columbia': 'BC', manitoba: 'MB', 'new brunswick': 'NB', 'newfoundland and labrador': 'NL',
    'nova scotia': 'NS', ontario: 'ON', 'prince edward island': 'PE', quebec: 'QC', saskatchewan: 'SK', yukon: 'YT',
    'northwest territories': 'NT', nunavut: 'NU',
  },
  AU: {
    'australian capital territory': 'ACT', 'new south wales': 'NSW', 'northern territory': 'NT', queensland: 'QLD',
    'south australia': 'SA', tasmania: 'TAS', victoria: 'VIC', 'western australia': 'WA',
  },
  IN: {
    'andhra pradesh': 'AP', 'arunachal pradesh': 'AR', assam: 'AS', bihar: 'BR', chhattisgarh: 'CG', goa: 'GA',
    gujarat: 'GJ', haryana: 'HR', 'himachal pradesh': 'HP', jharkhand: 'JH', karnataka: 'KA', kerala: 'KL',
    'madhya pradesh': 'MP', maharashtra: 'MH', manipur: 'MN', meghalaya: 'ML', mizoram: 'MZ', nagaland: 'NL',
    odisha: 'OD', punjab: 'PB', rajasthan: 'RJ', sikkim: 'SK', 'tamil nadu': 'TN', telangana: 'TG', tripura: 'TR',
    'uttar pradesh': 'UP', uttarakhand: 'UK', 'west bengal': 'WB', 'andaman and nicobar': 'AN', chandigarh: 'CH',
    'dadra and nagar haveli and daman and diu': 'DH', delhi: 'DL', 'jammu and kashmir': 'JK', ladakh: 'LA',
    lakshadweep: 'LD', puducherry: 'PY',
  },
  BR: {
    acre: 'AC', alagoas: 'AL', amapa: 'AP', amazonas: 'AM', bahia: 'BA', ceara: 'CE', 'federal district': 'DF',
    'espirito santo': 'ES', goias: 'GO', maranhao: 'MA', 'mato grosso': 'MT', 'mato grosso do sul': 'MS',
    'minas gerais': 'MG', para: 'PA', paraiba: 'PB', parana: 'PR', pernambuco: 'PE', piaui: 'PI',
    'rio de janeiro': 'RJ', 'rio grande do norte': 'RN', 'rio grande do sul': 'RS', rondonia: 'RO', roraima: 'RR',
    'santa catarina': 'SC', 'sao paulo': 'SP', sergipe: 'SE', tocantins: 'TO',
  },
  MX: {
    aguascalientes: 'AGU', 'baja california': 'BCN', 'baja california sur': 'BCS', campeche: 'CAM', chiapas: 'CHP',
    chihuahua: 'CHH', coahuila: 'COA', colima: 'COL', 'mexico city': 'CMX', durango: 'DUR', guanajuato: 'GUA',
    guerrero: 'GRO', hidalgo: 'HID', jalisco: 'JAL', mexico: 'MEX', michoacan: 'MIC', morelos: 'MOR', nayarit: 'NAY',
    'nuevo leon': 'NLE', oaxaca: 'OAX', puebla: 'PUE', queretaro: 'QUE', 'quintana roo': 'ROO',
    'san luis potosi': 'SLP', sinaloa: 'SIN', sonora: 'SON', tabasco: 'TAB', tamaulipas: 'TAM', tlaxcala: 'TLA',
    veracruz: 'VER', yucatan: 'YUC', zacatecas: 'ZAC',
  },
  DE: {
    'baden wurttemberg': 'BW', bavaria: 'BY', brandenburg: 'BB', bremen: 'HB', hamburg: 'HH',
    hesse: 'HE', 'mecklenburg vorpommern': 'MV', 'lower saxony': 'NI', 'north rhine westphalia': 'NW',
    'rhineland palatinate': 'RP', 'rheinland pfalz': 'RP', 'state of berlin': 'BE', saarland: 'SL', saxony: 'SN', 'saxony anhalt': 'ST', 'schleswig holstein': 'SH',
    thuringia: 'TH',
  },
  AE: {
    'abu dhabi': 'AZ', ajman: 'AJ', dubai: 'DU', fujairah: 'FU', 'ras al khaimah': 'RK', sharjah: 'SH',
    'umm al quwain': 'UQ',
  },
  NL: {
    drenthe: 'DR', flevoland: 'FL', friesland: 'FR', gelderland: 'GE', groningen: 'GR', limburg: 'LI',
    'north brabant': 'NB', 'north holland': 'NH', overijssel: 'OV', 'south holland': 'ZH', utrecht: 'UT', zeeland: 'ZE',
  },
  ES: {
    andalusia: 'AN', aragon: 'AR', asturias: 'AS', 'balearic islands': 'IB', 'basque country': 'PV',
    'canary islands': 'CN', cantabria: 'CB', 'castille and leon': 'CL', 'castille la mancha': 'CM', catalonia: 'CT',
    extremadura: 'EX', galicia: 'GA', 'la rioja': 'RI', madrid: 'MD', murcia: 'MC', navarre: 'NC', valencia: 'VC',
    ceuta: 'CE', melilla: 'ML',
  },
  FR: {
    'auvergne rhone alpes': 'ARA', 'bourgogne franche comte': 'BFC', brittany: 'BRE', 'centre val de loire': 'CVL',
    corsica: 'COR', 'grand est': 'GES', 'hauts de france': 'HDF', 'ile de france': 'IDF', normandy: 'NOR',
    'new aquitaine': 'NAQ', occitanie: 'OCC', 'pays de la loire': 'PDL', 'provence alpes cote dazur': 'PAC',
  },
  PK: {
    islamabad: 'IS', sindh: 'SD', punjab: 'PB', 'khyber pakhtunkhwa': 'KP', 'gilgit baltistan': 'GB',
    balochistan: 'BA', 'azad kashmir': 'JK',
  },
  ZA: {
    'free state': 'FS', 'kwazulu natal': 'KZN', 'eastern cape': 'EC', gauteng: 'GP', mpumalanga: 'MP',
    'northern cape': 'NC', limpopo: 'LP', 'north west': 'NW', 'western cape': 'WC',
  },
};

/** Admin1 display-name overrides (GeoNames name kept as an alias). */
const ADMIN1_NAME_OVERRIDES: Record<string, string> = {
  'DE.16': 'Berlin', // GeoNames: "State of Berlin"
};

/** Codes where an alphabetic GeoNames admin1 code IS the ISO 3166-2 suffix. */
const ALPHA_CODE_COUNTRIES = new Set(['US', 'CH', 'GB', 'BE']);

/** Display subtype per country for admin1 entries. */
const ADMIN1_SUBTYPE: Record<string, string> = {
  US: 'State', CA: 'Province', AU: 'State', IN: 'State', DE: 'State', AT: 'State', CH: 'Canton', AE: 'Emirate',
  GB: 'Nation', FR: 'Region', IT: 'Region', ES: 'Autonomous community', NL: 'Province', BE: 'Region',
  PL: 'Voivodeship', BR: 'State', MX: 'State', JP: 'Prefecture', CN: 'Province', PK: 'Province', SA: 'Province',
  ZA: 'Province', AR: 'Province', IE: 'Province', NZ: 'Region', SE: 'County', NO: 'County', DK: 'Region',
  FI: 'Region', KR: 'Province', TR: 'Province', RU: 'Federal subject', ID: 'Province', MY: 'State', NG: 'State',
  EG: 'Governorate', PH: 'Region', CO: 'Department', PE: 'Region', CL: 'Region', PT: 'District', RO: 'County',
  HU: 'County', CZ: 'Region', SK: 'Region', IL: 'District', VN: 'Province', TH: 'Province', KE: 'County',
  LK: 'Province', BD: 'Division', NP: 'Province', QA: 'Municipality', KW: 'Governorate', BH: 'Governorate',
  OM: 'Governorate', JO: 'Governorate', LB: 'Governorate', UA: 'Oblast', BY: 'Region', KZ: 'Region',
  VE: 'State', EC: 'Province', BO: 'Department', UY: 'Department', PY: 'Department', GT: 'Department',
  CR: 'Province', PA: 'Province', DO: 'Province', CU: 'Province', MA: 'Region', DZ: 'Province', TN: 'Governorate',
  GH: 'Region', ET: 'Region', TZ: 'Region', UG: 'Region', HR: 'County', RS: 'District',
  BG: 'Province', GR: 'Region', SI: 'Municipality', LT: 'County', LV: 'Municipality', EE: 'County', IS: 'Region',
  IR: 'Province', IQ: 'Governorate', AF: 'Province', MM: 'Region', KH: 'Province', LA: 'Province', MN: 'Province',
  TW: 'County', HK: 'District', SG: 'Region',
};
const TERRITORY_CODES: Record<string, Set<string>> = {
  CA: new Set(['YT', 'NT', 'NU']),
  AU: new Set(['ACT', 'NT']),
  IN: new Set(['AN', 'CH', 'DH', 'DL', 'JK', 'LA', 'LD', 'PY']),
};

/** Countries whose full admin2 (county) list is kept even without a city referencing it. */
const FULL_ADMIN2 = new Set(['US', 'GB', 'IE']);

/* ------------------------------------------------------------------ */
/* Download + unzip                                                    */
/* ------------------------------------------------------------------ */

async function download(rel: string): Promise<Buffer> {
  const file = path.join(CACHE, rel.replace(/\//g, '_'));
  if (!REFRESH && fs.existsSync(file) && fs.statSync(file).size > 0) return fs.readFileSync(file);
  const url = BASE + rel;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'gjs-build-geo/1.0' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(file, buf);
      console.log(`  downloaded ${rel} (${(buf.length / 1e6).toFixed(1)} MB)`);
      return buf;
    } catch (e) {
      if (attempt >= 3) throw new Error(`download failed: ${url}: ${(e as Error).message}`);
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}

/** Minimal ZIP reader: returns one entry's bytes (stored or deflated). */
function unzipEntry(buf: Buffer, entry: string): Buffer {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('zip: end of central directory not found');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('zip: bad central directory entry');
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    if (name === entry) {
      const start = localOff + 30 + buf.readUInt16LE(localOff + 26) + buf.readUInt16LE(localOff + 28);
      const data = buf.subarray(start, start + compSize);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return zlib.inflateRawSync(data);
      throw new Error(`zip: unsupported compression method ${method}`);
    }
    off += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error(`zip: entry ${entry} not found`);
}

const lines = (text: string) => text.split('\n').filter((l) => l && !l.startsWith('#'));

/* ------------------------------------------------------------------ */
/* Alternate-name selection                                            */
/* ------------------------------------------------------------------ */

interface AltCandidate {
  name: string;
  rank: number;
}

const BOT_PREFIX_RE =
  /^(lungsod|dakbayan|bandar raya|kota|mji wa|cathair|siyudad|bayan|lalawigan|munisipyo|distrito ng|thanh pho|gemeente|comune di|ville de|city of|municipality of|town of)\b/i;

/** Generic filter for any alternate name we might keep. */
function acceptableAlt(name: string): boolean {
  if (name.length < 2 || name.length > 40) return false;
  if (/[0-9,;()/\\|"]/.test(name)) return false;
  if (!isLatinScript(name)) return false;
  if (!/^[A-ZÀ-ÞĀ-ſ']/.test(name)) return false; // must start uppercase (lowercase = romanisation noise)
  if (BOT_PREFIX_RE.test(name)) return false;
  return true;
}

function capFor(pop: number): number {
  if (pop >= 1_000_000) return 8;
  if (pop >= 200_000) return 5;
  return 3;
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

async function main() {
  fs.mkdirSync(CACHE, { recursive: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log(`geo build: ${CITIES}, cache ${CACHE}`);

  const [countryInfoBuf, admin1Buf, admin2Buf, citiesZip] = await Promise.all([
    download('countryInfo.txt'),
    download('admin1CodesASCII.txt'),
    download('admin2Codes.txt'),
    download(`${CITIES}.zip`),
  ]);

  /* ---------- countries ---------- */
  interface CountryRow {
    code: string;
    code3: string;
    name: string;
    continent: string;
    currency: string | null;
    population: number;
    postalRegex: string | null;
    languages: string[];
  }
  const countries: CountryRow[] = [];
  for (const l of lines(countryInfoBuf.toString('utf8'))) {
    const c = l.split('\t');
    const code = c[0];
    if (!code || DEPRECATED_COUNTRIES.has(code)) continue;
    const name = (COUNTRY_NAME_OVERRIDES[code] ?? c[4]).trim();
    if (name.includes(',')) throw new Error(`country name contains a comma: ${code} ${name}`);
    countries.push({
      code,
      code3: c[1],
      name,
      continent: c[8],
      currency: c[10] || null,
      population: Number(c[7]) || 0,
      postalRegex: c[14] || null,
      languages: (c[15] || '')
        .split(',')
        .map((x) => x.trim().split('-')[0].toLowerCase())
        .filter(Boolean),
    });
  }
  countries.sort((a, b) => a.name.localeCompare(b.name));
  const countryByCode = new Map(countries.map((c) => [c.code, c]));

  /* ---------- admin1 ---------- */
  interface Admin1Row {
    key: string;
    cc: string;
    code: string;
    iso: string;
    name: string;
    subtype: string;
    geonameId: number;
    alts: AltCandidate[];
  }
  const admin1: Admin1Row[] = [];
  const admin1ByGeonameId = new Map<number, Admin1Row>();
  const isoUnmatched: string[] = [];
  const isoTables = new Map(Object.entries(ISO_SUBDIVISIONS).map(([cc, t]) => [cc, new Map(Object.entries(t))]));
  const isoUsed = new Map<string, Set<string>>();
  for (const l of lines(admin1Buf.toString('utf8'))) {
    const [key, name, ascii, gid] = l.split('\t');
    const [cc, code] = key.split('.');
    if (!countryByCode.has(cc)) continue;
    let iso = '';
    const table = isoTables.get(cc);
    if (table) {
      iso = table.get(fold(name)) ?? table.get(fold(ascii)) ?? '';
      if (!iso) isoUnmatched.push(`${key} ${name}`);
      else (isoUsed.get(cc) ?? isoUsed.set(cc, new Set()).get(cc)!).add(iso);
    } else if (ALPHA_CODE_COUNTRIES.has(cc) && /^[A-Z]{2,3}$/.test(code)) {
      iso = code;
    }
    let subtype = ADMIN1_SUBTYPE[cc] ?? 'Region';
    if (iso && TERRITORY_CODES[cc]?.has(iso)) subtype = cc === 'IN' ? 'Union territory' : 'Territory';
    if (cc === 'US' && code === 'DC') subtype = 'Federal district';
    const display = ADMIN1_NAME_OVERRIDES[key] ?? (name.replace(/\s*\([^)]*\)\s*$/, '') || name); // "Ho Chi Minh City (HCMC)" → "Ho Chi Minh City"
    const row: Admin1Row = { key, cc, code, iso, name: display, subtype, geonameId: Number(gid), alts: [] };
    if (display !== name) row.alts.push({ name, rank: 0 });
    if (fold(ascii) !== fold(display)) row.alts.push({ name: ascii, rank: 0 });
    admin1.push(row);
    admin1ByGeonameId.set(row.geonameId, row);
  }
  for (const [cc, table] of isoTables) {
    for (const [k, iso] of table) {
      if (!isoUsed.get(cc)?.has(iso)) isoUnmatched.push(`ISO table entry unused: ${cc} ${k} (${iso})`);
    }
  }

  /* ---------- cities ---------- */
  interface CityRow {
    id: number;
    name: string;
    ascii: string;
    pop: number;
    cc: string;
    a1: string;
    a2key: string | null;
    lat: number;
    lon: number;
    alts: AltCandidate[];
  }
  const citiesTxt = unzipEntry(citiesZip, `${CITIES}.txt`).toString('utf8');
  const cities: CityRow[] = [];
  const cityById = new Map<number, CityRow>();
  for (const l of lines(citiesTxt)) {
    const c = l.split('\t');
    const cc = c[8];
    if (!countryByCode.has(cc)) continue;
    const fcode = c[7];
    if (fcode === 'PPLH' || fcode === 'PPLQ' || fcode === 'PPLW') continue; // historical/abandoned/destroyed
    const id = Number(c[0]);
    const row: CityRow = {
      id,
      name: c[1].replace(/,/g, '').trim(),
      ascii: c[2].replace(/,/g, '').trim(),
      pop: Number(c[14]) || 0,
      cc,
      a1: c[10] || '',
      a2key: c[11] ? `${cc}.${c[10]}.${c[11]}` : null,
      lat: Number(c[4]),
      lon: Number(c[5]),
      alts: [],
    };
    cities.push(row);
    cityById.set(id, row);
  }
  cities.sort((a, b) => b.pop - a.pop || a.id - b.id);

  /* ---------- language-aware alternates from per-country files ---------- */
  const altCountries = NO_ALT ? [] : ALT_COUNTRIES.filter((cc) => countryByCode.has(cc));
  console.log(`  alternate names for ${altCountries.length} countries…`);
  const altFiles = new Map<string, Buffer>();
  for (let i = 0; i < altCountries.length; i += 8) {
    const batch = altCountries.slice(i, i + 8);
    const bufs = await Promise.all(batch.map((cc) => download(`alternatenames/${cc}.zip`)));
    batch.forEach((cc, j) => altFiles.set(cc, bufs[j]));
  }
  const altCountrySet = new Set(altCountries);
  for (const cc of altCountries) {
    const text = unzipEntry(altFiles.get(cc)!, `${cc}.txt`).toString('utf8');
    const local = new Set(countryByCode.get(cc)!.languages);
    for (const l of text.split('\n')) {
      if (!l) continue;
      const c = l.split('\t');
      const gid = Number(c[1]);
      const target = cityById.get(gid) ?? admin1ByGeonameId.get(gid);
      if (!target) continue;
      const lang = c[2];
      const name = c[3];
      if (c[6] === '1') continue; // colloquial ("Big Apple")
      const preferred = c[4] === '1';
      const historic = c[7] === '1';
      let rank: number;
      if (lang === 'abbr') {
        if (!/^[A-Z]{3,6}$/.test(name)) continue;
        rank = 5;
      } else if (lang === 'en') rank = preferred ? 0 : 1;
      else if (local.has(lang)) rank = preferred ? 2 : 3;
      else if (lang === '') rank = 4;
      else continue;
      if (historic) rank = Math.max(rank, 6);
      if (lang !== 'abbr' && !acceptableAlt(name)) continue;
      target.alts.push({ name, rank });
    }
  }

  /* ---------- manual aliases (abbreviations such as NYC / SF / CDMX) ---------- */
  // Countries without a per-country alternate-name file keep only their GeoNames
  // name + ASCII form: the raw multilingual alternates column is too noisy
  // ("Lonn", "Londe"… for London) to be useful for matching job locations.
  for (const city of cities) {
    for (const a of MANUAL_CITY_ALIASES[city.id] ?? []) city.alts.push({ name: a, rank: -1 });
  }

  function pickAlts(primary: string[], alts: AltCandidate[], cap: number): string[] {
    const seen = new Set(primary.map(fold));
    const out: string[] = [];
    for (const a of [...alts].sort((x, y) => x.rank - y.rank || x.name.length - y.name.length)) {
      const k = fold(a.name);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(a.name);
      if (out.length >= cap) break;
    }
    return out;
  }

  /* ---------- admin2 (counties / districts) ---------- */
  const usedA2 = new Set(cities.map((c) => c.a2key).filter((k): k is string => !!k));
  const admin2Rows: { key: string; name: string }[] = [];
  for (const l of lines(admin2Buf.toString('utf8'))) {
    const [key, name] = l.split('\t');
    const cc = key.split('.')[0];
    if (!countryByCode.has(cc)) continue;
    if (usedA2.has(key) || FULL_ADMIN2.has(cc)) admin2Rows.push({ key, name: name.replace(/[\t\n]/g, ' ').trim() });
  }
  admin2Rows.sort((a, b) => a.key.localeCompare(b.key));
  const a2Index = new Map(admin2Rows.map((r, i) => [r.key, i]));

  /* ---------- serialise ---------- */
  const clean = (s: string) => s.replace(/[\t\n|]/g, ' ').trim();
  // Admin1 aliases skip historic names ("Municipio Federal" for Brazil's Federal District);
  // cities keep them because job posts still say Bombay, Madras, Saigon…
  const admin1Tsv = admin1
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((a) => [a.key, a.iso, clean(a.name), a.subtype, pickAlts([a.name], a.alts.filter((x) => x.rank < 6), 6).map(clean).join('|')].join('\t'))
    .join('\n');
  const admin2Tsv = admin2Rows.map((r) => `${r.key}\t${clean(r.name)}`).join('\n');
  let altCount = 0;
  const citiesTsv = cities
    .map((c) => {
      const primary = [c.name];
      const alts = pickAlts(primary, [{ name: c.ascii, rank: -2 }, ...c.alts], capFor(c.pop) + 1);
      altCount += alts.length;
      const a2 = c.a2key && a2Index.has(c.a2key) ? String(a2Index.get(c.a2key)) : '';
      return [c.id, clean(c.name), alts.map(clean).join('|'), c.pop, c.cc, c.a1, a2, c.lat.toFixed(3), c.lon.toFixed(3)]
        .join('\t');
    })
    .join('\n');

  const postal: Record<string, string> = {};
  for (const c of countries) if (c.postalRegex) postal[c.code] = c.postalRegex;

  const generated = new Date().toISOString();
  const geoData = {
    version: 1,
    generated,
    attribution: 'Geographic data © GeoNames (https://www.geonames.org), CC BY 4.0',
    citiesSource: CITIES,
    postal,
    /** key \t iso \t name \t subtype \t aliases(|) */
    admin1: admin1Tsv,
    /** key \t name */
    admin2: admin2Tsv,
    /** geonameid \t name \t aliases(|) \t population \t cc \t admin1 \t admin2-index \t lat \t lon (sorted by population desc) */
    cities: citiesTsv,
  };
  const countriesJson = countries.map((c) => [c.code, c.code3, c.name, c.continent, c.currency, c.population]);

  fs.writeFileSync(path.join(OUT_DIR, 'geo-data.json'), JSON.stringify(geoData));
  fs.writeFileSync(path.join(OUT_DIR, 'countries.json'), JSON.stringify(countriesJson));

  const size = (f: string) => (fs.statSync(path.join(OUT_DIR, f)).size / 1024).toFixed(0) + ' KB';
  console.log(`countries: ${countries.length}  admin1: ${admin1.length}  admin2: ${admin2Rows.length}  cities: ${cities.length}  city aliases: ${altCount}`);
  console.log(`geo-data.json: ${size('geo-data.json')}  countries.json: ${size('countries.json')}`);
  if (isoUnmatched.length) console.warn(`ISO mapping warnings:\n  ${isoUnmatched.join('\n  ')}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
