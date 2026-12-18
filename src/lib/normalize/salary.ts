/**
 * Salary parsing + comparison.  OWNER: normalization agent (L1b).
 *
 * CLIENT-SAFE: imported by the results engine (salaryToComparable). Keep this
 * module free of server-only imports (no sanitize-html, no geo/parse).
 *
 * Never invents a salary:
 *  - structured values are normalized (currency/period codes, numeric strings);
 *  - free-text salary fields are parsed with currency symbols/codes, k/m/lakh
 *    suffixes, ranges, EU/Indian/Swiss digit grouping and period phrases;
 *  - description text is only used when the amount carries a currency marker
 *    AND sits next to pay vocabulary ("salary", "base", "per hour", …), with
 *    funding/budget/bonus contexts rejected ("raised $40M", "$5M ARR").
 * Conversions are for filtering/sorting only; the advertised values stay as-is.
 */
import type { ExchangeRates, Salary, SalaryPeriod } from '@/lib/types';

export interface SalaryParseOptions {
  /** ISO2 of the job's country — disambiguates '$', '¥', 'kr', 'Rs', 'R'. */
  countryCode?: string | null;
}

export interface StructuredSalaryInput {
  min?: number | string | null;
  max?: number | string | null;
  currency?: string | null;
  period?: SalaryPeriod | string | null;
  raw?: string | null;
}

/* ------------------------------------------------------------------ */
/* Currencies                                                          */
/* ------------------------------------------------------------------ */

/** Countries whose local currency is written with a bare '$'. Everything else → USD. */
const DOLLAR_COUNTRIES: Record<string, string> = {
  US: 'USD', CA: 'CAD', AU: 'AUD', NZ: 'NZD', SG: 'SGD', HK: 'HKD', TW: 'TWD', MX: 'MXN',
  CL: 'CLP', CO: 'COP', AR: 'ARS', UY: 'UYU', DO: 'DOP', JM: 'JMD', TT: 'TTD', BS: 'BSD',
  BB: 'BBD', BZ: 'BZD', FJ: 'FJD', BN: 'BND', NA: 'NAD', GY: 'GYD', LR: 'LRD', KY: 'KYD',
};

/** Local currency per country (used only for a source-guaranteed country). */
const COUNTRY_CURRENCY: Record<string, string> = {
  ...DOLLAR_COUNTRIES,
  GB: 'GBP', IE: 'EUR', DE: 'EUR', AT: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', PT: 'EUR', NL: 'EUR',
  BE: 'EUR', LU: 'EUR', FI: 'EUR', EE: 'EUR', LV: 'EUR', LT: 'EUR', SK: 'EUR', SI: 'EUR', GR: 'EUR',
  CY: 'EUR', MT: 'EUR', HR: 'EUR', CH: 'CHF', LI: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', IS: 'ISK',
  PL: 'PLN', CZ: 'CZK', HU: 'HUF', RO: 'RON', BG: 'BGN', RS: 'RSD', UA: 'UAH', TR: 'TRY', RU: 'RUB',
  IL: 'ILS', AE: 'AED', SA: 'SAR', QA: 'QAR', KW: 'KWD', BH: 'BHD', OM: 'OMR', EG: 'EGP', MA: 'MAD',
  ZA: 'ZAR', NG: 'NGN', KE: 'KES', GH: 'GHS', IN: 'INR', PK: 'PKR', LK: 'LKR', BD: 'BDT', NP: 'NPR',
  JP: 'JPY', CN: 'CNY', KR: 'KRW', TH: 'THB', MY: 'MYR', ID: 'IDR', PH: 'PHP', VN: 'VND', BR: 'BRL',
  PE: 'PEN', CR: 'CRC', GT: 'GTQ', PA: 'USD', EC: 'USD', SV: 'USD', PR: 'USD',
};

/**
 * Rough units-per-USD magnitudes, used ONLY for sanity bounds and to decide
 * whether an amount without a period looks annual. Never used for conversion.
 */
const MAGNITUDE: Record<string, number> = {
  USD: 1, EUR: 0.9, GBP: 0.8, CHF: 0.9, CAD: 1.4, AUD: 1.5, NZD: 1.7, SGD: 1.35, HKD: 7.8, TWD: 32,
  JPY: 150, CNY: 7.2, KRW: 1350, INR: 85, PKR: 280, LKR: 300, BDT: 120, NPR: 135, THB: 35, MYR: 4.5,
  IDR: 16000, PHP: 57, VND: 25000, AED: 3.7, SAR: 3.75, QAR: 3.65, KWD: 0.31, BHD: 0.38, OMR: 0.38,
  ILS: 3.7, TRY: 34, EGP: 49, ZAR: 18, NGN: 1500, KES: 130, GHS: 15, MAD: 10, BRL: 5.5, MXN: 18,
  ARS: 1000, CLP: 950, COP: 4000, PEN: 3.7, UYU: 40, SEK: 10.5, NOK: 10.8, DKK: 6.9, ISK: 138,
  PLN: 4, CZK: 23, HUF: 370, RON: 4.6, BGN: 1.8, RSD: 108, RUB: 95, UAH: 41, DOP: 60, JMD: 155,
  TTD: 6.8, BSD: 1, BBD: 2, BZD: 2, FJD: 2.25, BND: 1.35, NAD: 18, GYD: 210, LRD: 190, KYD: 0.83,
  CRC: 510, GTQ: 7.8,
};

/** ISO 4217 codes recognized inside free text (uppercase, word-bounded). */
const ISO_CODES = Object.keys(MAGNITUDE);

/** Active ISO 4217 codes accepted from structured currency fields ("XYZ", "N/A" are rejected). */
const ISO_CURRENCIES = new Set([
  ...ISO_CODES,
  ...(
    'AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY ' +
    'COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR ' +
    'IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR ' +
    'MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD ' +
    'SHP SLE SLL SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD ' +
    'XOF XPF YER ZAR ZMW ZWG ZWL'
  ).split(' '),
]);

const NAME_TO_CODE: Record<string, string> = {
  'us dollar': 'USD', 'us dollars': 'USD', 'u.s. dollar': 'USD', 'american dollar': 'USD',
  'canadian dollar': 'CAD', 'australian dollar': 'AUD', 'new zealand dollar': 'NZD', 'singapore dollar': 'SGD',
  'hong kong dollar': 'HKD', euro: 'EUR', euros: 'EUR', 'pound sterling': 'GBP', 'british pound': 'GBP',
  pound: 'GBP', pounds: 'GBP', sterling: 'GBP', 'swiss franc': 'CHF', yen: 'JPY', 'japanese yen': 'JPY',
  yuan: 'CNY', renminbi: 'CNY', rupee: 'INR', rupees: 'INR', 'indian rupee': 'INR', 'pakistani rupee': 'PKR',
  won: 'KRW', real: 'BRL', reais: 'BRL', 'mexican peso': 'MXN', rand: 'ZAR', dirham: 'AED', riyal: 'SAR',
  zloty: 'PLN', 'złoty': 'PLN', krona: 'SEK', kronor: 'SEK', krone: 'NOK', forint: 'HUF', shekel: 'ILS', lira: 'TRY',
};

/** Resolve a currency marker found in text to ISO 4217 (null when ambiguous). */
function resolveMarker(marker: string, cc: string | null): string | null {
  const m = marker.replace(/\s+/g, '');
  switch (m) {
    case '$':
      return (cc && DOLLAR_COUNTRIES[cc]) || 'USD';
    case 'US$': case 'U.S.$': return 'USD';
    case 'C$': case 'CA$': return 'CAD';
    case 'A$': case 'AU$': return 'AUD';
    case 'NZ$': return 'NZD';
    case 'S$': return 'SGD';
    case 'HK$': return 'HKD';
    case 'NT$': return 'TWD';
    case 'R$': return 'BRL';
    case 'MX$': return 'MXN';
    case '£': return 'GBP';
    case '€': case 'Euro': case 'Euros': case 'euro': case 'euros': return 'EUR';
    case '¥': return cc === 'CN' ? 'CNY' : 'JPY';
    case 'CN¥': case 'RMB': case '元': return 'CNY';
    case '円': return 'JPY';
    case '₹': return 'INR';
    case 'Rs': case 'Rs.': return cc === 'PK' ? 'PKR' : cc === 'LK' ? 'LKR' : cc === 'NP' ? 'NPR' : 'INR';
    case '₩': return 'KRW';
    case '₱': return 'PHP';
    case '₦': return 'NGN';
    case '₺': return 'TRY';
    case '₪': return 'ILS';
    case '฿': return 'THB';
    case '₫': return 'VND';
    case '₴': return 'UAH';
    case '₽': return 'RUB';
    case '৳': return 'BDT';
    case 'Fr.': case 'SFr.': return 'CHF';
    case 'kr': case 'kr.':
      return cc === 'SE' ? 'SEK' : cc === 'NO' ? 'NOK' : cc === 'DK' || cc === 'FO' || cc === 'GL' ? 'DKK' : cc === 'IS' ? 'ISK' : null;
    case 'zł': return 'PLN';
    case 'Kč': return 'CZK';
    case 'Ft': return 'HUF';
    case 'lei': return 'RON';
    case 'лв': return 'BGN';
    case 'R': return cc === 'ZA' ? 'ZAR' : null;
    case 'RM': return 'MYR';
    case 'Rp': case 'Rp.': return 'IDR';
    case 'KSh': return 'KES';
    case 'E£': return 'EGP';
    case 'GH₵': return 'GHS';
    default:
      return ISO_CODES.includes(m) ? m : null;
  }
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Markers written before the amount. */
const PREFIX_MARKERS = [
  'U.S.$', 'US$', 'CA$', 'C$', 'AU$', 'A$', 'NZ$', 'S$', 'HK$', 'NT$', 'R$', 'MX$', 'CN¥', 'GH₵', 'E£', 'SFr.',
  'Fr.', 'KSh', 'Rs.', 'Rs', 'Rp.', 'Rp', 'RM', 'kr.', 'kr', '$', '£', '€', '¥', '₹', '₩', '₱', '₦', '₺', '₪', '฿', '₫', '₴', '₽', '৳', 'R',
  ...ISO_CODES, 'RMB',
];
/** Markers written after the amount. */
const SUFFIX_MARKERS = ['€', '£', '$', 'kr.', 'kr', 'zł', 'Kč', 'Ft', 'lei', 'лв', '₽', '₺', '₴', '₫', '円', '元', '₹', '₩', '₪', 'Euros', 'Euro', 'euros', 'euro', ...ISO_CODES, 'RMB'];

const byLen = (a: string, b: string) => b.length - a.length;
const PREFIX_ALT = [...new Set(PREFIX_MARKERS)].sort(byLen).map(esc).join('|');
const SUFFIX_ALT = [...new Set(SUFFIX_MARKERS)].sort(byLen).map(esc).join('|');
/** Currency immediately before a number (tested on the few chars preceding it). */
const PREFIX_RE = new RegExp('(?:^|[^A-Za-z])(' + PREFIX_ALT + ')\\s?$');
/** Currency marker exactly at a position (sticky). */
const PREFIX_AT = new RegExp('(?:' + PREFIX_ALT + ')\\s?', 'y');
/** Currency immediately after a number/suffix. */
const SUFFIX_RE = new RegExp('^\\s?(' + SUFFIX_ALT + ')(?![A-Za-z])');
/** Fast pre-check: does a text contain any currency marker at all? */
const ANY_CURRENCY_RE = new RegExp(
  '[$£€¥₹₩₱₦₺₪฿₫₴₽৳円元]|\\b(?:' + ISO_CODES.join('|') + '|RMB|Rs\\.?|kr|zł|Kč|lei|RM|Rp|KSh)\\b|\\d\\s?(?:Ft|R)\\b|\\bR\\s?\\d',
);

/* ------------------------------------------------------------------ */
/* Numbers                                                             */
/* ------------------------------------------------------------------ */

/**
 * One number: Indian lakh grouping (12,00,000), thousands groups with
 * , . ' ’ or (narrow/no-break) spaces, optional 1–2 decimals, or a plain number.
 */
const NUM_SRC =
  "(?<![\\d.,'’])(\\d{1,2}(?:,\\d{2})+,\\d{3}(?!\\d)|\\d{1,3}(?:[,.'’ \\u00a0\\u202f]\\d{3}(?!\\d))+(?:[.,]\\d{1,2}(?!\\d))?|\\d+(?:[.,]\\d{1,2}(?!\\d))?)";
const NUM_G = new RegExp(NUM_SRC, 'g');
const NUM_STICKY = new RegExp(NUM_SRC, 'y');

/** Parse "120,000" / "60.000" / "12,50" / "1,20,000" / "45 000" / "120'000" / "120k" / "1.5m". */
export function parseAmount(raw: string): number | null {
  if (typeof raw !== 'string') return null;
  const suffix = /^(.*?\d)\s*(k|thousand|mm|mn|m|million|mil|lakhs?|lacs?|crores?|cr)\.?$/i.exec(raw.trim());
  if (suffix) {
    const base = parseAmount(suffix[1]);
    return base === null ? null : Math.round(base * multiplier(suffix[2]) * 100) / 100;
  }
  let s = raw.replace(/[\s'’\u00a0\u202f]/g, '');
  if (!s || !/^[\d.,]+$/.test(s)) return null;
  if (/^\d{1,2}(?:,\d{2})+,\d{3}$/.test(s)) return Number(s.replace(/,/g, ''));
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot !== -1 && lastComma !== -1) {
    const dec = lastDot > lastComma ? '.' : ',';
    const thou = dec === '.' ? ',' : '.';
    s = s.split(thou).join('').replace(dec, '.');
  } else if (lastDot !== -1 || lastComma !== -1) {
    const sep = lastDot !== -1 ? '.' : ',';
    const parts = s.split(sep);
    // "60.000" / "1,200,000" are thousands groups; "12.50" / "12,5" are decimals.
    if (parts.length > 2 || (parts[1]?.length === 3 && parts[0].length <= 3)) s = parts.join('');
    else s = parts.join('.');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const MULT_RE = /^\s?(k|K|thousand|Thousand|MM|mn|Mn|m|M|million|Million|mil|lakhs?|Lakhs?|lacs?|Lacs?|crores?|Crores?|cr|Cr)(?![A-Za-z])/;
const LPA_RE = /^\s?LPA\b/;

function multiplier(tok: string): number {
  const t = tok.toLowerCase();
  if (t === 'k' || t === 'thousand') return 1e3;
  if (t.startsWith('lakh') || t.startsWith('lac')) return 1e5;
  if (t.startsWith('crore') || t === 'cr') return 1e7;
  return 1e6; // m, mm, mn, million, mil
}

/* ------------------------------------------------------------------ */
/* Periods                                                             */
/* ------------------------------------------------------------------ */

const PERIOD_WORDS: [SalaryPeriod, string][] = [
  ['year', 'years?|yr|yrs|annum|anum|annually|annual|yearly|p\\.\\s?a\\.?|pa|p\\/a|jahr|jährlich|jaehrlich|année|annuel(?:le)?|año|anual|jaar|årlig'],
  ['month', 'months?|monthly|pcm|p\\.\\s?m\\.|mth|monat|monatlich|mois|mensuel(?:le)?|mes|mensual|maand|månad'],
  ['week', 'weeks?|weekly|pw|p\\.\\s?w\\.|woche|wöchentlich|semaine|semana'],
  ['day', 'days?|daily|pd|p\\.\\s?d\\.|day rate|tag|täglich|jour|journalier|d[ií]a|dag'],
  ['hour', 'hours?|hourly|hr|hrs|ph|p\\.\\s?h\\.|stunde|stündlich|std\\.?|heure|hora|uur'],
];
const PERIOD_WORD_TESTS: [SalaryPeriod, RegExp][] = PERIOD_WORDS.map(([p, alts]) => [p, new RegExp('^(?:' + alts + ')$', 'iu')]);

/** "/yr", "/h", "/mo" … right after an amount. */
const SLASH_PERIOD_RE =
  /^\s*\/\s*(years?|yr|y|annum|an|año|jahr|jaar|months?|mo|mth|m|monat|mois|mes|maand|weeks?|wk|w|woche|semaine|days?|d|tag|jour|d[ií]a|dag|hours?|hr|h|std\.?|stunde|heure|hora|uur)(?![\p{L}])/iu;
/** "per year", "a year", "p.a.", "annually", "brutto pro Monat" … right after an amount. */
const WORD_PERIOD_RE = new RegExp(
  '^\\s*(?:(?:gross|brutto|brut|net|base|basic|total)\\s*\\/?\\s*)?(?:(?:per|a|an|each|every|pro|par|por|al|im|in the)\\s*)?(?:(?:gross|brutto|brut)\\s+)?(' +
    PERIOD_WORDS.map(([, w]) => w).join('|') +
    '|an)(?![\\p{L}])',
  'iu',
);
/** Period adjectives before the amount: "Hourly rate: $25", "Annual base salary: $120k". */
const PERIOD_BEFORE_RE =
  /\b(annual(?:ly)?|yearly|per annum|per year|hourly|per hour|monthly|per month|weekly|per week|daily|day rate|daily rate|jahresgehalt|jahresbrutto|monatsgehalt|monatsbrutto|stundenlohn|stundensatz|tagessatz|salaire annuel|salaire mensuel|tjm|taux journalier|salario anual|salario mensual)\b[^\n|•·;\d]{0,45}$/i;

function periodFromWord(word: string): SalaryPeriod | null {
  const w = word.toLowerCase().replace(/\s+/g, ' ');
  if (w === 'an') return 'year';
  for (const [p, re] of PERIOD_WORD_TESTS) if (re.test(w)) return p;
  return null;
}

function slashPeriod(word: string): SalaryPeriod {
  const w = word.toLowerCase();
  if (/^(?:years?|yr|y|annum|an|año|jahr|jaar)$/.test(w)) return 'year';
  if (/^(?:months?|mo|mth|m|monat|mois|mes|maand)$/.test(w)) return 'month';
  if (/^(?:weeks?|wk|w|woche|semaine)$/.test(w)) return 'week';
  if (/^(?:days?|d|tag|jour|d[ií]a|dag)$/.test(w)) return 'day';
  return 'hour';
}

/** Normalize a structured period value ('YEAR', 'hourly', 'per annum', 'H'…). */
export function normalizePeriod(p: unknown): SalaryPeriod | null {
  if (typeof p !== 'string') return null;
  const v = p
    .trim()
    .toLowerCase()
    .replace(/[_-]/g, ' ')
    .replace(/^\/\s*/, '')
    .replace(/^(?:per|a|an|every)\s+/, '');
  if (!v) return null;
  if (/^(?:y|yr|years?|yearly|annual|annually|annum|pa|p\.a\.?)$/.test(v)) return 'year';
  if (/^(?:m|mo|months?|monthly|pcm)$/.test(v)) return 'month';
  if (/^(?:w|wk|weeks?|weekly|pw)$/.test(v)) return 'week';
  if (/^(?:d|days?|daily|day rate|pd)$/.test(v)) return 'day';
  if (/^(?:h|hr|hours?|hourly|ph)$/.test(v)) return 'hour';
  return periodFromWord(v);
}

/** Normalize a structured currency value ('usd', '$', 'US Dollar', '€', 'GBP'…). */
export function normalizeCurrency(c: unknown, countryCode?: string | null): string | null {
  if (typeof c !== 'string') return null;
  const v = c.trim();
  if (!v) return null;
  const cc = countryCode ? countryCode.toUpperCase() : null;
  if (/^[A-Za-z]{3}$/.test(v)) {
    const code = v.toUpperCase();
    if (ISO_CURRENCIES.has(code)) return code;
  }
  const viaMarker = resolveMarker(v, cc);
  if (viaMarker) return viaMarker;
  return NAME_TO_CODE[v.toLowerCase()] ?? null;
}

/** Local currency for a country (ISO2) or null. */
export function currencyForCountry(countryCode: string | null | undefined): string | null {
  return countryCode ? (COUNTRY_CURRENCY[countryCode.toUpperCase()] ?? null) : null;
}

/* ------------------------------------------------------------------ */
/* Sanity bounds                                                       */
/* ------------------------------------------------------------------ */

/** Plausible USD-equivalent ranges per period. */
const BOUNDS: Record<SalaryPeriod, [number, number]> = {
  year: [1_000, 2_000_000],
  month: [80, 200_000],
  week: [20, 50_000],
  day: [5, 10_000],
  hour: [1, 1_000],
};
/** An amount without a stated period is treated as annual only from this USD-equivalent size. */
const ANNUAL_THRESHOLD = 10_000;

function usdEq(v: number, currency: string | null): number {
  return v / (currency ? (MAGNITUDE[currency] ?? 1) : 1);
}

function inBounds(v: number | null, currency: string | null, period: SalaryPeriod): boolean {
  if (v === null) return true;
  const [lo, hi] = BOUNDS[period];
  const u = usdEq(v, currency);
  return u >= lo && u <= hi;
}

/** Infer 'year' for clearly annual-sized amounts; otherwise unknown. */
function inferPeriod(min: number | null, max: number | null, currency: string | null): SalaryPeriod | null {
  const v = max ?? min;
  if (v === null) return null;
  const u = usdEq(v, currency);
  return u >= ANNUAL_THRESHOLD && u <= BOUNDS.year[1] ? 'year' : null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/* ------------------------------------------------------------------ */
/* Expression scanner                                                  */
/* ------------------------------------------------------------------ */

interface Amount {
  value: number;
  /** Number as written, before multiplier. */
  base: number;
  hasMult: boolean;
  mult: number;
  marker: string | null;
  start: number;
  end: number;
  lpa: boolean;
}

interface Candidate {
  min: number | null;
  max: number | null;
  currency: string | null;
  hasMarker: boolean;
  period: SalaryPeriod | null;
  explicitPeriod: boolean;
  start: number;
  end: number;
}

/** Read the amount whose number token starts at `idx` (with adjacent currency/multiplier). */
function readAmountAt(text: string, idx: number, numToken: string): Amount | null {
  const base = parseAmount(numToken);
  if (base === null || base <= 0) return null;
  let start = idx;
  let marker: string | null = null;
  const sliceStart = Math.max(0, idx - 8);
  const before = PREFIX_RE.exec(text.slice(sliceStart, idx));
  if (before) {
    marker = before[1];
    start = sliceStart + before.index + before[0].lastIndexOf(before[1]);
  }
  let end = idx + numToken.length;
  let mult = 1;
  let hasMult = false;
  let lpa = false;
  const after = text.slice(end, end + 14);
  const l = LPA_RE.exec(after);
  if (l) {
    mult = 1e5;
    hasMult = true;
    lpa = true;
    end += l[0].length;
  } else {
    const mm = MULT_RE.exec(after);
    if (mm) {
      mult = multiplier(mm[1]);
      hasMult = true;
      end += mm[0].length;
    }
  }
  const s = SUFFIX_RE.exec(text.slice(end, end + 8));
  if (s) {
    if (!marker) {
      marker = s[1];
      end += s[0].length;
    } else if (/^[A-Z]{3}$/.test(s[1])) {
      end += s[0].length; // "$146,000 USD" – redundant code
    }
  }
  return { value: round2(base * mult), base, hasMult, mult, marker, start, end, lpa };
}

const RANGE_SEP_RE = /^\s*(-|–|—|‒|~|to|and|bis|à|au|a|y|tot|till|until|through)\s*/i;
const MAX_ONLY_RE = /(?:up to|upto|max(?:imum)?\.?|bis zu|jusqu['’]?à|hasta|no more than|not exceeding|capped at)\s*:?\s*$/i;
const MIN_ONLY_RE = /(?:from|starting (?:at|from)|starts at|min(?:imum)?\.?|at least|ab|à partir de|desde|in excess of|upwards of|over|more than)\s*:?\s*$/i;

function periodFromBefore(word: string): SalaryPeriod {
  const w = word.toLowerCase();
  if (/annual|year|annum|jahres|anual|annuel/.test(w)) return 'year';
  if (/hour|stunde/.test(w)) return 'hour';
  if (/month|monat|mensuel|mensual/.test(w)) return 'month';
  if (/week/.test(w)) return 'week';
  return 'day';
}

/** Find money expressions (single amounts and ranges) in a piece of text. */
function scan(text: string, cc: string | null, limit = 12): Candidate[] {
  const out: Candidate[] = [];
  NUM_G.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = NUM_G.exec(text)) && out.length < limit) {
    const a = readAmountAt(text, m.index, m[1]);
    if (!a) continue;
    let end = a.end;
    let period: SalaryPeriod | null = a.lpa ? 'year' : null;
    let explicit = a.lpa;
    const sp1 = SLASH_PERIOD_RE.exec(text.slice(end, end + 16));
    if (sp1) {
      period = slashPeriod(sp1[1]);
      explicit = true;
      end += sp1[0].length;
    }
    const pre = text.slice(Math.max(0, a.start - 28), a.start);
    const between = /\bbetween\s*$/i.test(pre);

    // Range continuation: "- $150k", "to 120,000", "bis 75.000 €"
    let b: Amount | null = null;
    const sep = RANGE_SEP_RE.exec(text.slice(end, end + 12));
    if (sep && (sep[1].toLowerCase() !== 'and' || between)) {
      const pos = end + sep[0].length;
      // Optional currency before the second number ("– $150k"); readAmountAt picks it up by looking back.
      PREFIX_AT.lastIndex = pos;
      const pm = PREFIX_AT.exec(text);
      const numPos = pm ? pos + pm[0].length : pos;
      NUM_STICKY.lastIndex = numPos;
      const n2 = NUM_STICKY.exec(text);
      if (n2) b = readAmountAt(text, numPos, n2[1]);
    }
    if (b) {
      end = b.end;
      if (b.lpa) {
        period = 'year';
        explicit = true;
      }
    }
    if (!explicit || b) {
      const sp2 = SLASH_PERIOD_RE.exec(text.slice(end, end + 16));
      if (sp2) {
        period = slashPeriod(sp2[1]);
        explicit = true;
        end += sp2[0].length;
      } else {
        const wp = WORD_PERIOD_RE.exec(text.slice(end, end + 32));
        if (wp) {
          const p = periodFromWord(wp[1]);
          // Bare "an" (French "year") only after "par" / "/".
          if (p && (wp[1].toLowerCase() !== 'an' || /(?:par|\/)\s*an$/i.test(wp[0]))) {
            period = p;
            explicit = true;
            end += wp[0].length;
          }
        }
      }
    }
    if (!explicit) {
      const pb = PERIOD_BEFORE_RE.exec(text.slice(Math.max(0, a.start - 60), a.start));
      if (pb) {
        period = periodFromBefore(pb[1]);
        explicit = true;
      }
    }

    const marker = a.marker ?? b?.marker ?? null;
    const currency = marker ? resolveMarker(marker, cc) : null;
    let min: number | null = a.value;
    let max: number | null = b ? b.value : a.value;
    if (b) {
      // "120-150k" / "$80 – 120K": the suffix applies to both ends.
      if (!a.hasMult && b.hasMult && a.base < b.base && a.base < 1000) min = round2(a.base * b.mult);
      if (min !== null && max !== null && min > max) [min, max] = [max, min];
    } else if (MAX_ONLY_RE.test(pre)) {
      min = null;
    } else if (MIN_ONLY_RE.test(pre)) {
      max = null;
    } else if (/^\s*\+(?!\s*\d)/.test(text.slice(end, end + 3))) {
      max = null;
      end = text.indexOf('+', end) + 1;
    }
    out.push({
      min,
      max,
      currency,
      hasMarker: !!marker && (currency !== null || marker === 'kr' || marker === 'kr.'),
      period,
      explicitPeriod: explicit,
      start: a.start,
      end,
    });
    NUM_G.lastIndex = Math.max(end, m.index + m[0].length);
  }
  return out;
}

/** Apply period inference + sanity bounds. Returns null when implausible. */
function validate(c: Candidate, strict: boolean): Candidate | null {
  const vals = [c.min, c.max].filter((v): v is number => v !== null);
  if (!vals.length) return null;
  let period = c.period;
  if (!period) {
    period = inferPeriod(c.min, c.max, c.currency);
    if (!period && strict) return null;
  }
  if (period && (!inBounds(c.min, c.currency, period) || !inBounds(c.max, c.currency, period))) return null;
  if (!period && vals.some((v) => usdEq(v, c.currency) > BOUNDS.year[1] || v < 1)) return null;
  if (c.min !== null && c.max !== null && c.min > 0 && c.max / c.min > (strict ? 5 : 10)) return null;
  return { ...c, period };
}

function toSalary(c: Candidate, raw: string | null, origin: Salary['origin']): Salary {
  return { min: c.min, max: c.max, currency: c.currency, period: c.period, raw, origin };
}

/* ------------------------------------------------------------------ */
/* Public parsing API                                                  */
/* ------------------------------------------------------------------ */

/** Text after an amount that shows it is not money ("5+ years", "25 days holiday", "10%"). */
const NOT_MONEY_AFTER_RE = /^\s*(?:\+\s*)?(?:years?|yrs?|months? (?:contract|fixed)|days? (?:holiday|vacation|pto|annual leave)|%|percent)/i;

/**
 * Parse a salary from a free-text salary FIELD ("$120k–$150k/yr",
 * "£45,000 - £55,000 per annum", "€30/hour", "120-150k"). The field itself is
 * the pay context, so a currency marker is optional. Returns null for
 * "Competitive", "DOE", "Negotiable" and other non-figures.
 */
export function parseSalaryText(
  text: string,
  opts: SalaryParseOptions & { origin?: Salary['origin'] } = {},
): Salary | null {
  if (typeof text !== 'string') return null;
  const t = normalizeSpaces(text).slice(0, 300);
  if (!t || !/\d/.test(t)) return null;
  const cc = opts.countryCode ? opts.countryCode.toUpperCase() : null;
  for (const c of scan(t, cc, 6)) {
    if (!c.explicitPeriod && NOT_MONEY_AFTER_RE.test(t.slice(c.end, c.end + 24))) continue;
    if (/401\s*\(?k\)?/i.test(t.slice(Math.max(0, c.start - 1), c.end + 3))) continue;
    const v = validate(c, false);
    if (v) return toSalary(v, clipRaw(text), opts.origin ?? 'structured');
  }
  return null;
}

/** Strong pay vocabulary: accept even when other money words are around. */
const STRONG_CONTEXT_RE =
  /\b(?:salary|salaries|compensation|remuneration|wages?|pay(?:\s|-)?(?:range|rate|band|scale|grade)|base pay|base salary|hourly rate|day rate|daily rate|ote|on[- ]target earnings|total comp(?:ensation)?|gehalt|vergütung|bruttojahresgehalt|salaire|rémunération|salario|sueldo|retribución)\b/i;
/** Pay vocabulary (spec: salary/compensation/pay/base/range/OTE/per year/hour/annum). */
const PAY_CONTEXT_RE =
  /\b(?:salary|salaries|compensation|remuneration|wages?|pay|paid|paying|base|range|ote|earn(?:ings|ing)?|stipend|rate|annum|annual(?:ly)?|yearly|hourly|monthly|per (?:year|hour|month|week|day|annum)|package|gehalt|vergütung|lohn|salaire|rémunération|salario|sueldo)\b/i;
/** Money that is not pay: funding, revenue, budgets, bonuses, benefits, prices. */
const NON_PAY_RE =
  /\b(?:raised|raise|raising|funding|funded|fundraise|revenue|revenues|arr|mrr|gmv|aum|valuation|valued|invest(?:ed|ment|ments|ors?)?|series [a-f]|seed|round|budget|budgets|allowance|bonus|bonuses|signing|sign-on|referral|grant|grants|donat\w*|worth|turnover|sales|assets|loans?|credits?|reimburse\w*|insurance|coverage|deductible|401\s*\(?k\)?|match(?:ing)?|equity|stock|options|wellness|home office|learning|education|tuition|conference|equipment|gym|meals?|lunch|commuter|travel|relocation|customers?|users|clients|deals?|contracts?|projects?|prize|fine|fees?|costs?|price|priced|spend|spent|savings|profit|market cap|billion|bn)\b/i;

/**
 * Find an advertised salary inside a job description. Requires a currency
 * marker AND pay vocabulary (or an explicit pay period) close by; rejects
 * funding/budget/bonus contexts. Origin 'description'.
 */
export function findSalaryInText(text: string, opts: SalaryParseOptions = {}): Salary | null {
  if (typeof text !== 'string' || !text) return null;
  const body = text.length > 30_000 ? text.slice(0, 30_000) : text;
  if (!ANY_CURRENCY_RE.test(body)) return null;
  const cc = opts.countryCode ? opts.countryCode.toUpperCase() : null;
  const lines = body.split('\n');
  let checked = 0;
  for (let i = 0; i < lines.length && checked < 40; i++) {
    const line = lines[i];
    if (!line || !/\d/.test(line) || !ANY_CURRENCY_RE.test(line)) continue;
    checked++;
    const norm = normalizeSpaces(line);
    for (const c of scan(norm, cc, 8)) {
      if (!c.hasMarker) continue;
      const v = validate(c, true);
      if (!v) continue;
      // Same clause around the amount (cut at sentence punctuation), plus a wider
      // window including the previous lines (headings such as "Salary Range").
      const before = norm.slice(Math.max(0, c.start - 40), c.start).split(/[.;!?](?:\s|$)/).pop() ?? '';
      const after = norm.slice(c.end, c.end + 30).split(/[.;!?](?:\s|$)/)[0] ?? '';
      const wide = `${lines[i - 2] ?? ''}\n${lines[i - 1] ?? ''}\n${norm.slice(Math.max(0, c.start - 150), Math.min(norm.length, c.end + 60))}`;
      // Money for something else right next to the amount ("raised $40M", "$1,000 learning budget"),
      // unless pay vocabulary directly introduces it ("Salary: $120k plus bonus").
      if ((NON_PAY_RE.test(before) || NON_PAY_RE.test(after)) && !STRONG_CONTEXT_RE.test(before)) continue;
      // Pay vocabulary nearby, or the amount itself states a pay period ("$25/hour").
      if (!c.explicitPeriod && !STRONG_CONTEXT_RE.test(wide) && !PAY_CONTEXT_RE.test(wide)) continue;
      return toSalary(v, clipRaw(norm.slice(c.start, c.end)), 'description');
    }
  }
  return null;
}

/** Normalize a structured salary from a source field (origin 'structured'). */
export function normalizeStructuredSalary(
  input: StructuredSalaryInput | null | undefined,
  opts: SalaryParseOptions & { sourceCountryCode?: string | null } = {},
): Salary | null {
  if (!input || typeof input !== 'object') return null;
  const cc = opts.countryCode ? opts.countryCode.toUpperCase() : null;
  const raw = typeof input.raw === 'string' && input.raw.trim() ? clipRaw(input.raw) : null;
  let min = toPositive(input.min);
  let max = toPositive(input.max);
  let currency = normalizeCurrency(input.currency, cc);
  let period = normalizePeriod(input.period);

  if (min === null && max === null) {
    if (!raw) return null;
    const parsed = parseSalaryText(raw, opts);
    if (!parsed) return null;
    return { ...parsed, currency: parsed.currency ?? currency, period: parsed.period ?? period, origin: 'structured' };
  }
  if (min !== null && max !== null && min > max) [min, max] = [max, min];
  const fromRaw = raw && (!currency || !period) ? parseSalaryText(raw, opts) : null;
  if (!currency) currency = fromRaw?.currency ?? null;
  // A per-country source endpoint implies the local currency.
  if (!currency && opts.sourceCountryCode) currency = currencyForCountry(opts.sourceCountryCode);
  if (!period) period = fromRaw?.period ?? null;
  if (!period) period = inferPeriod(min, max, currency);
  if (period && (!inBounds(min, currency, period) || !inBounds(max, currency, period))) {
    // The figures contradict the stated period (unit mix-up upstream): keep figures, drop the period.
    period = null;
  }
  if ([min, max].some((v) => v !== null && usdEq(v, currency) > 50_000_000)) return null;
  return { min, max, currency, period, raw, origin: 'structured' };
}

/* ------------------------------------------------------------------ */
/* Comparison                                                          */
/* ------------------------------------------------------------------ */

/** Periods per year used for conversion: year = 12 months = 52 weeks = 260 days = 2080 hours. */
export const PERIODS_PER_YEAR: Record<SalaryPeriod, number> = { year: 1, month: 12, week: 52, day: 260, hour: 2080 };

/**
 * Convert a salary to the target currency and period for comparisons.
 * ExchangeRates are USD-based: amount_in_X = amount_in_USD * rates[X].
 * Returns null when it cannot be converted (no figures, unknown
 * currency/period, or no rate for a foreign currency).
 */
export function salaryToComparable(
  salary: Salary,
  targetCurrency: string,
  targetPeriod: SalaryPeriod,
  rates: ExchangeRates | null,
): { min: number | null; max: number | null } | null {
  if (!salary || (salary.min == null && salary.max == null)) return null;
  if (!salary.period || !salary.currency || !PERIODS_PER_YEAR[salary.period] || !PERIODS_PER_YEAR[targetPeriod]) return null;
  const from = salary.currency.toUpperCase();
  const to = (targetCurrency || '').toUpperCase();
  if (!to) return null;
  let fx = 1;
  if (from !== to) {
    if (!rates?.rates) return null;
    const rFrom = from === 'USD' ? (rates.rates.USD ?? 1) : rates.rates[from];
    const rTo = to === 'USD' ? (rates.rates.USD ?? 1) : rates.rates[to];
    if (!rFrom || !rTo || !Number.isFinite(rFrom) || !Number.isFinite(rTo)) return null;
    fx = rTo / rFrom;
  }
  const periodFactor = PERIODS_PER_YEAR[salary.period] / PERIODS_PER_YEAR[targetPeriod];
  const conv = (v: number | null) => (v == null || !Number.isFinite(v) ? null : round2(v * fx * periodFactor));
  return { min: conv(salary.min), max: conv(salary.max) };
}

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

function normalizeSpaces(s: string): string {
  return s
    .replace(/[\u2009\u202f\u00a0]/g, ' ')
    .replace(/[\u2010-\u2013\u2015\u2212]/g, '–')
    .replace(/[ \t]+/g, ' ');
}

function clipRaw(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > 160 ? `${t.slice(0, 159)}…` : t;
}

function toPositive(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? round2(v) : null;
  if (typeof v === 'string' && v.trim()) {
    const m = /(\d[\d.,'’\s]*)\s*([kKmM])?(?![A-Za-z])/.exec(v.trim());
    if (!m) return null;
    const n = parseAmount(m[1].trim());
    if (n === null || n <= 0) return null;
    return round2(n * (m[2] ? (m[2].toLowerCase() === 'k' ? 1e3 : 1e6) : 1));
  }
  return null;
}
