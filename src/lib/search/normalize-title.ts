/**
 * Job-title normalization + tokenization shared by title matching, the title
 * dictionary and duplicate detection.  OWNER: search-engine agent (L2).
 *
 * Pipeline (applied identically to job titles and query titles):
 *   1. lowercase, strip diacritics, drop gender markers ("(m/w/d)", "*in")
 *   2. protect tech tokens (C++, C#, .NET, Node.js, FP&A, R&D …)
 *   3. split into segments on separators (",", " - ", "|", "(", ":" …)
 *   4. tokens: spelling variants (programme → program), abbreviations
 *      (Sr → senior, Mgr → manager, VP → vice president), contextual "dev"/"pm",
 *      compounds (front end → frontend) and light plural stemming.
 *
 * Client-safe (no dependencies).
 */

/** Seniority / level words that may "float" anywhere in a title. */
export const LEVEL_TOKENS: ReadonlySet<string> = new Set([
  'senior',
  'junior',
  'principal',
  'staff',
  'i',
  'ii',
  'iii',
  'iv',
  'v',
  'vi',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
]);

/** Words that may follow a qualifier in an inverted title ("Manager, Product Management"). */
export const NEUTRAL_SUFFIX_TOKENS: ReadonlySet<string> = new Set([
  'management',
  'team',
  'group',
  'org',
  'organization',
  'department',
  'function',
  'division',
  'unit',
]);

/** Words that separate a head from its qualifier in inverted titles ("Head of Product"). */
export const INVERSION_WORDS: ReadonlySet<string> = new Set(['of', 'for', 'at', 'in', 'within']);

const ABBREVIATIONS: Record<string, string[]> = {
  sr: ['senior'],
  snr: ['senior'],
  jr: ['junior'],
  jnr: ['junior'],
  mgr: ['manager'],
  mngr: ['manager'],
  mgmt: ['management'],
  mngmt: ['management'],
  eng: ['engineer'],
  engr: ['engineer'],
  dir: ['director'],
  vp: ['vice', 'president'],
  svp: ['senior', 'vice', 'president'],
  evp: ['executive', 'vice', 'president'],
  avp: ['assistant', 'vice', 'president'],
  assoc: ['associate'],
  asst: ['assistant'],
  exec: ['executive'],
  coord: ['coordinator'],
  spec: ['specialist'],
  rep: ['representative'],
  ops: ['operations'],
  hr: ['human', 'resources'],
  qa: ['quality', 'assurance'],
  qc: ['quality', 'control'],
  ml: ['machine', 'learning'],
  ai: ['artificial', 'intelligence'],
  swe: ['software', 'engineer'],
  sde: ['software', 'development', 'engineer'],
  sdet: ['software', 'development', 'engineer', 'in', 'test'],
  sre: ['site', 'reliability', 'engineer'],
  ceo: ['chief', 'executive', 'officer'],
  cto: ['chief', 'technology', 'officer'],
  cfo: ['chief', 'financial', 'officer'],
  coo: ['chief', 'operating', 'officer'],
  cmo: ['chief', 'marketing', 'officer'],
  cpo: ['chief', 'product', 'officer'],
  cio: ['chief', 'information', 'officer'],
  ciso: ['chief', 'information', 'security', 'officer'],
  chro: ['chief', 'human', 'resources', 'officer'],
  cro: ['chief', 'revenue', 'officer'],
  pmm: ['product', 'marketing', 'manager'],
  apm: ['associate', 'product', 'manager'],
  gpm: ['group', 'product', 'manager'],
  tpm: ['technical', 'program', 'manager'],
  sdr: ['sales', 'development', 'representative'],
  bdr: ['business', 'development', 'representative'],
  bdm: ['business', 'development', 'manager'],
  csm: ['customer', 'success', 'manager'],
  hrbp: ['human', 'resources', 'business', 'partner'],
  dba: ['database', 'administrator'],
  rn: ['registered', 'nurse'],
  lpn: ['licensed', 'practical', 'nurse'],
  lvn: ['licensed', 'vocational', 'nurse'],
  cna: ['certified', 'nursing', 'assistant'],
  emt: ['emergency', 'medical', 'technician'],
  pr: ['public', 'relations'],
  intl: ['international'],
  natl: ['national'],
  govt: ['government'],
  dept: ['department'],
  acct: ['account'],
  acctg: ['accounting'],
  mktg: ['marketing'],
  biz: ['business'],
  bizdev: ['business', 'development'],
  bizops: ['business', 'operations'],
  revops: ['revenue', 'operations'],
  devrel: ['developer', 'relations'],
};

/** British/US spelling variants mapped to one form. */
const VARIANTS: Record<string, string> = {
  programme: 'program',
  programmes: 'program',
  organisation: 'organization',
  organisational: 'organizational',
  centre: 'center',
  licence: 'license',
  catalogue: 'catalog',
  colour: 'color',
  behaviour: 'behavior',
  behavioural: 'behavioral',
  labour: 'labor',
  defence: 'defense',
  modelling: 'modeling',
  travelling: 'traveling',
  counselling: 'counseling',
  counsellor: 'counselor',
  analyse: 'analyze',
  paediatric: 'pediatric',
  orthopaedic: 'orthopedic',
  anaesthetist: 'anesthetist',
  haematology: 'hematology',
  oncologist: 'oncologist',
};

/** Two-token sequences merged into one token so "front end" == "front-end" == "frontend". */
const COMPOUNDS: Record<string, string> = {
  'front end': 'frontend',
  'back end': 'backend',
  'full stack': 'fullstack',
  'e commerce': 'ecommerce',
  'e learning': 'elearning',
  'dev ops': 'devops',
  'co founder': 'cofounder',
  'pre sales': 'presales',
  'post sales': 'postsales',
  'on site': 'onsite',
  'data base': 'database',
  'web site': 'website',
  'x ray': 'xray',
  'in house': 'inhouse',
  'life cycle': 'lifecycle',
  'work force': 'workforce',
  'head hunter': 'headhunter',
  'book keeper': 'bookkeeper',
  'sales force': 'salesforce',
  'word press': 'wordpress',
  'java script': 'javascript',
  'type script': 'typescript',
  'node js': 'nodejs',
  'no code': 'nocode',
  'low code': 'lowcode',
  'dot net': 'dotnet',
};

const SEGMENT_MARK = '\u0001';

/** Gender markers in (mostly German/French/Nordic) job titles: (m/w/d), (f/m/x), (h/f), (all genders) … */
const GENDER_PAREN_RE =
  /\(\s*(?:[mwfdxhvk]|div|divers|diverse|gn\*?|all\s+genders?|alle\s+geschlechter|any\s+gender)(?:\s*[/|,*]\s*(?:[mwfdxhvk]|div|divers|diverse|i))*\s*\)/gu;
const GENDER_BARE_RE = /(^|\s)[mwf]\s*\/\s*[mwf]\s*\/\s*[dxi](?=\s|$)/gu;
const GENDER_SUFFIX_RE = /(\p{L})(?:\*|:|_|\/-?)in(?:nen)?(?!\p{L})/gu;

/** "&" abbreviations expanded before "&" becomes "and". */
const AMPERSAND_TOKENS: [RegExp, string][] = [
  [/(^|[^\p{L}\p{N}])fp\s*&\s*a(?![\p{L}\p{N}])/gu, '$1 financial planning and analysis '],
  [/(^|[^\p{L}\p{N}])r\s*&\s*d(?![\p{L}\p{N}])/gu, '$1 research and development '],
  [/(^|[^\p{L}\p{N}])l\s*&\s*d(?![\p{L}\p{N}])/gu, '$1 learning and development '],
  [/(^|[^\p{L}\p{N}])m\s*&\s*a(?![\p{L}\p{N}])/gu, '$1 mergers and acquisitions '],
  [/(^|[^\p{L}\p{N}])p\s*&\s*l(?![\p{L}\p{N}])/gu, '$1 pnl '],
];

const NON_ASCII_RE = /[^\x00-\x7f]/;

/** Lowercase + strip diacritics ("Développeur" → "developpeur", "München" → "munchen"). */
export function foldText(s: string): string {
  const lower = s.toLowerCase();
  if (!NON_ASCII_RE.test(lower)) return lower;
  return lower
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/ß/g, 'ss')
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'o')
    .replace(/œ/g, 'oe')
    .replace(/ł/g, 'l')
    .replace(/đ/g, 'd');
}

function hasDigit(t: string): boolean {
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c >= 48 && c <= 57) return true;
  }
  return false;
}

/** Light plural stemming (consistent on both sides; never touches -ing/-ion words). */
export function stemToken(t: string): string {
  const n = t.length;
  if (n <= 3 || t.charCodeAt(n - 1) !== 115 /* s */ || hasDigit(t)) return t;
  if (t.endsWith('ies')) return t.slice(0, -3) + 'y';
  if (t.endsWith('sses')) return t.slice(0, -2);
  const prev = t[n - 2];
  // business, status, analysis, analyses?, atlas, macos … stay as they are.
  if (prev === 's' || prev === 'u' || prev === 'i' || prev === 'y' || prev === 'a' || prev === 'o') return t;
  return t.slice(0, -1);
}

function variant(t: string): string {
  const v = VARIANTS[t];
  if (v) return v;
  if (t.endsWith('isation')) return t.slice(0, -7) + 'ization';
  if (t.endsWith('isations')) return t.slice(0, -8) + 'ization';
  return t;
}

const SEPARATOR_RE = /[,;|:()[\]{}·•]/g;
const SEPARATOR_TEST_RE = /[,;|:()[\]{}·•]/;
const OTHER_PUNCT_ASCII_RE = /[^a-z0-9\u0001]+/g;
const OTHER_PUNCT_UNICODE_RE = /[^\p{L}\p{N}\u0001]+/gu;

/**
 * Pre-processes raw text into segment strings (separators → SEGMENT_MARK).
 * Each step is guarded by a cheap `includes()` so typical titles skip most regexes.
 */
function preprocess(title: string): string {
  let s = foldText(title);
  const mark = ` ${SEGMENT_MARK} `;
  if (s.includes('(')) {
    s = s.replace(GENDER_PAREN_RE, ' ');
    if (s.includes('(in)')) s = s.replace(/\(in\)/g, '');
  }
  if (s.includes('/')) s = s.replace(GENDER_BARE_RE, '$1 ');
  if (s.includes('in') && /[*:_/]-?in/.test(s)) s = s.replace(GENDER_SUFFIX_RE, '$1');
  // Protect tech tokens before punctuation is removed.
  if (s.includes('+')) s = s.replace(/c\+\+/g, ' cplusplus ');
  if (s.includes('#')) s = s.replace(/(^|[^\p{L}\p{N}])c#/gu, '$1 csharp ').replace(/(^|[^\p{L}\p{N}])f#/gu, '$1 fsharp ');
  if (s.includes('.net')) s = s.replace(/\.net(?![\p{L}\p{N}])/gu, ' dotnet ');
  if (s.includes('.js')) s = s.replace(/(\p{L}+)\.js(?![\p{L}\p{N}])/gu, ' $1js ');
  if (s.includes('&')) for (const [re, rep] of AMPERSAND_TOKENS) s = s.replace(re, rep);
  if (s.includes('&') || s.includes('+')) s = s.replace(/[&+]/g, ' and ');
  // Apostrophes vanish ("children's" → "childrens").
  if (s.includes("'") || s.includes('’') || s.includes('`') || s.includes('´')) s = s.replace(/['’`´]/g, '');
  // Segment separators: dashes, spaced hyphens/slashes and punctuation.
  if (s.includes('–') || s.includes('—')) s = s.replace(/[–—]+/g, mark);
  if (s.includes('-')) s = s.replace(/\s-+\s|\s-+(?=\S)|(?<=\S)-+\s/g, mark);
  if (s.includes('/') || s.includes('\\')) {
    s = s.replace(/\s[/\\]+\s?|[/\\]+\s/g, mark);
    // A slash between two words ("UX/UI", "Product/Project") is a coordination.
    s = s.replace(/([\p{L}\p{N}])[/\\]+(?=[\p{L}\p{N}])/gu, '$1 and ');
  }
  if (SEPARATOR_TEST_RE.test(s)) s = s.replace(SEPARATOR_RE, mark);
  // Intra-word hyphens join ("front-end" → "frontend"); others become spaces.
  if (s.includes('-')) s = s.replace(/(\p{L})-+(?=\p{L})/gu, '$1');
  // Remaining punctuation and any whitespace run → one space.
  return s.replace(NON_ASCII_RE.test(s) ? OTHER_PUNCT_UNICODE_RE : OTHER_PUNCT_ASCII_RE, ' ');
}

const DEV_PREV = new Set(['business', 'biz', 'software', 'product', 'game']);
const DEV_NEXT = new Set(['engineer', 'manager', 'lead', 'team', 'director', 'ops', 'operations']);
/** First words of COMPOUNDS (cheap pre-check before building the pair key). */
const COMPOUND_FIRST = new Set(Object.keys(COMPOUNDS).map((k) => k.split(' ')[0]));
const MAX_ABBR_LEN = Math.max(...Object.keys(ABBREVIATIONS).map((k) => k.length)) + 1;

function expandToken(t: string, prev: string | undefined, next: string | undefined, context: () => string[], out: string[]): void {
  if (t === 'dev') {
    out.push((prev && DEV_PREV.has(prev)) || (next && DEV_NEXT.has(next)) ? 'development' : 'developer');
    return;
  }
  if (t === 'pm' || t === 'pms') {
    const all = context();
    if (all.includes('product')) out.push('product', 'manager');
    else if (all.includes('project') || all.includes('projects')) out.push('project', 'manager');
    else if (all.includes('program')) out.push('program', 'manager');
    else out.push('pm');
    return;
  }
  if (t.length <= MAX_ABBR_LEN) {
    const abbr = ABBREVIATIONS[t] ?? (t.endsWith('s') ? ABBREVIATIONS[t.slice(0, -1)] : undefined);
    if (abbr) {
      out.push(...abbr);
      return;
    }
  }
  out.push(t);
}

function finishTokens(tokens: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (i + 1 < tokens.length && COMPOUND_FIRST.has(t)) {
      const c = COMPOUNDS[`${t} ${tokens[i + 1]}`];
      if (c) {
        out.push(stemToken(c));
        i++;
        continue;
      }
    }
    out.push(stemToken(t));
  }
  return out;
}

export interface TitleTokens {
  /** All tokens in order (segments concatenated). */
  tokens: string[];
  /** Tokens per separator-delimited segment. */
  segments: string[][];
  /** Segments additionally split on inversion words ("Head of Product" → [head] [product]). */
  inversionSegments: string[][];
  /** Token set for quick membership checks. */
  set: Set<string>;
}

function tokenizeUncached(title: string): TitleTokens {
  const pre = preprocess(title);
  // Raw words per segment, with spelling variants applied.
  const rawSegments: string[][] = [];
  for (const segStr of pre.split(SEGMENT_MARK)) {
    const seg: string[] = [];
    for (const w of segStr.split(' ')) if (w) seg.push(variant(w));
    if (seg.length) rawSegments.push(seg);
  }
  let all: string[] | null = null;
  const context = () => (all ??= rawSegments.flat());

  const segments: string[][] = [];
  const tokens: string[] = [];
  let hasInversionWord = false;
  for (const seg of rawSegments) {
    const expanded: string[] = [];
    for (let i = 0; i < seg.length; i++) expandToken(seg[i], seg[i - 1], seg[i + 1], context, expanded);
    const finished = finishTokens(expanded);
    if (!finished.length) continue;
    segments.push(finished);
    for (const t of finished) {
      tokens.push(t);
      if (INVERSION_WORDS.has(t)) hasInversionWord = true;
    }
  }

  let inversionSegments = segments;
  if (hasInversionWord) {
    inversionSegments = [];
    for (const seg of segments) {
      let cur: string[] = [];
      for (const t of seg) {
        if (INVERSION_WORDS.has(t)) {
          if (cur.length) inversionSegments.push(cur);
          cur = [];
        } else {
          cur.push(t);
        }
      }
      if (cur.length) inversionSegments.push(cur);
    }
  }
  return { tokens, segments, inversionSegments, set: new Set(tokens) };
}

const TOKEN_CACHE_MAX = 50_000;
const tokenCache = new Map<string, TitleTokens>();

/** Tokenize a title (memoized; safe to call for every job on every render). */
export function tokenizeTitle(title: string): TitleTokens {
  const hit = tokenCache.get(title);
  if (hit) return hit;
  const t = tokenizeUncached(title ?? '');
  if (tokenCache.size >= TOKEN_CACHE_MAX) tokenCache.clear();
  tokenCache.set(title, t);
  return t;
}

/** Canonical key for a title: normalized tokens joined by spaces ("Sr. Product Mgr" → "senior product manager"). */
export function normalizeTitleKey(title: string): string {
  return tokenizeTitle(title).tokens.join(' ');
}
