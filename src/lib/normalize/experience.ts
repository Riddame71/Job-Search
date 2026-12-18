/**
 * Experience level + years of experience (PRD §6.5).
 *
 *  - Structured source seniority is mapped ("Mid-Senior level", "entry_level").
 *  - Otherwise the level is inferred from the title (intern, junior/graduate,
 *    associate, senior/staff/principal/lead, director/head of, VP/chief).
 *  - Years: "5+ years", "3–5 years", "at least 2 years", "minimum of five
 *    years", "5 Jahre Berufserfahrung" — only when tied to experience wording.
 *  - "No experience required" → noExperienceRequired.
 *  - As a last resort the level is inferred from the years requirement.
 * OWNER: normalization agent (L1b).
 */
import type { ExperienceLevel } from '@/lib/types';

export interface ExperienceInfo {
  level: ExperienceLevel | null;
  origin: 'structured' | 'inferred' | null;
  yearsMin: number | null;
  yearsMax: number | null;
  noExperienceRequired: boolean;
  /** Phrase that established the years / no-experience fact. */
  evidence: string | null;
}

/** Structured seniority strings → level (tested on lowercased, separator-normalized text). */
const STRUCTURED_RULES: [RegExp, ExperienceLevel][] = [
  [/\b(?:intern|internship|student|trainee|praktikum|werkstudent)\b/, 'internship'],
  [/\b(?:entry|entry level|junior|jr|graduate|new grad|beginner|early career|no experience|berufseinsteiger|einsteiger|débutant)\b/, 'entry'],
  [/\b(?:mid senior|mid-senior|mid level|mid|intermediate|experienced|professional|berufserfahren|confirmé)\b/, 'mid_senior'],
  [/\b(?:associate)\b/, 'associate'],
  [/\b(?:senior|sr|lead|staff|principal|expert|advanced|senior level|sénior)\b/, 'senior'],
  [/\b(?:director|head|head of)\b/, 'director'],
  [/\b(?:executive|vp|vice president|c level|c-level|chief|cxo|board)\b/, 'executive'],
];

/** Map a structured seniority value from the source. */
export function mapExperienceLevel(value: unknown): ExperienceLevel | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase().replace(/[_/]+/g, ' ').replace(/\s+/g, ' ');
  if (!v || /^(?:not applicable|n\/?a|none|any|all|other|unknown|unspecified)$/.test(v)) return null;
  if ((['internship', 'entry', 'associate', 'mid_senior', 'senior', 'director', 'executive'] as string[]).includes(value.trim())) {
    return value.trim() as ExperienceLevel;
  }
  // Most specific first: "Senior Director" → director, "Associate Director" → director, "Mid-Senior" → mid_senior.
  if (/\b(?:executive|vp|vice president|c level|chief|cxo)\b/.test(v)) return 'executive';
  if (/\b(?:director|head of|head)\b/.test(v)) return 'director';
  if (/\bmid[\s-]?senior\b/.test(v)) return 'mid_senior';
  for (const [re, level] of STRUCTURED_RULES) if (re.test(v)) return level;
  return null;
}

/** Role nouns that take level numerals ("Software Engineer III"); avoids "IV Therapy Nurse". */
const ROLE_NOUN =
  '(?:engineer|developer|analyst|scientist|designer|manager|specialist|consultant|accountant|administrator|architect|associate|technician|representative|coordinator|programmer|researcher|auditor)';
/** Make a pattern of plain letters case-insensitive without the `i` flag ("ab" → "[aA][bB]"). */
const ci = (pattern: string) => pattern.replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`);
// Numerals are matched case-sensitively (uppercase only) so lowercase prose ("engineer i") never counts.
const ROLE_SENIOR_NUMERAL_RE = new RegExp(`\\b${ci(ROLE_NOUN.slice(3, -1)).replace(/^/, '(?:')})\\s+(?:III|IV|V)\\b`);
const ROLE_ENTRY_NUMERAL_RE = new RegExp(`\\b${ci(ROLE_NOUN.slice(3, -1)).replace(/^/, '(?:')})\\s+I\\b(?![IV])`);

/** Title-based inference. Ordered from most to least senior signal. */
export function inferLevelFromTitle(title: string): ExperienceLevel | null {
  if (!title) return null;
  const t = ` ${title.replace(/\s+/g, ' ')} `;
  if (/\b(?:intern|interns|internship|praktikant(?:in)?|praktikum|werkstudent(?:in)?|stagiaire|co-?op student|summer (?:analyst|associate|intern))\b/i.test(t)) return 'internship';
  if (/\b(?:chief [a-z]+ officer|ceo|cto|cfo|coo|cpo|cmo|cio|ciso|cro|chro|c-level|president|svp|evp|senior vice president|executive vice president|vice president|managing director|general partner)\b/i.test(t) && !/\bassistant vice president\b|\bavp\b/i.test(t)) return 'executive';
  if (/\bVP\b/.test(t)) return 'executive';
  if (/\b(?:director|head of|head,|global head|regional head|leiter(?:in)?|directeur|directrice)\b/i.test(t)) return 'director';
  if (/\b(?:senior|sr\.?|principal|staff (?:software|engineer|data|machine|ml|product|designer|scientist|research|security|site|infrastructure|backend|frontend|front-end|back-end|full[- ]?stack|platform|ux|ui|analyst|architect|developer|technical)|lead(?! gen(?:eration)?\b)(?!s\b)|tech lead|team lead|expert|distinguished|fellow)\b/i.test(t)) return 'senior';
  if (ROLE_SENIOR_NUMERAL_RE.test(title) || /\blevel (?:3|4|5)\b/i.test(t)) return 'senior';
  if (/\b(?:mid[- ]?level|mid[- ]?senior|intermediate)\b/i.test(t)) return 'mid_senior';
  if (/\b(?:junior|jr\.?|graduate|grad|new grad|entry[- ]level|early[- ]career|trainee|apprentice|einsteiger|berufseinsteiger|débutant)\b/i.test(t)) return 'entry';
  if (ROLE_ENTRY_NUMERAL_RE.test(title)) return 'entry';
  if (/^\s*associate\b/i.test(title) || /\bassociate (?:product|software|data|project|program|consultant|engineer|analyst|manager|designer|attorney|director)\b/i.test(t)) {
    return 'associate';
  }
  return null;
}

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20,
};
const NUM = '(\\d{1,2}(?:\\.5)?|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty)';
const num = (s: string): number => (/^\d/.test(s) ? Number(s) : (NUMBER_WORDS[s.toLowerCase()] ?? NaN));

/** Patterns yielding [min, max]. Each must be followed by experience wording (checked separately). */
const YEARS_PATTERNS: { re: RegExp; kind: 'range' | 'min' | 'max' | 'exact' }[] = [
  { re: new RegExp(`\\bbetween ${NUM} (?:and|&|to) ${NUM}\\+? (?:years?|yrs?)`, 'gi'), kind: 'range' },
  { re: new RegExp(`\\b${NUM}\\s*(?:-|–|—|to)\\s*${NUM}\\+?\\s*(?:\\+\\s*)?(?:years?|yrs?)`, 'gi'), kind: 'range' },
  { re: new RegExp(`\\b(?:at least|minimum(?: of)?|min\\.?|a minimum of|over|more than|in excess of|upwards of)\\s+${NUM}\\+?\\s*(?:years?|yrs?)`, 'gi'), kind: 'min' },
  { re: new RegExp(`\\b${NUM}\\s*\\+\\s*(?:years?|yrs?)`, 'gi'), kind: 'min' },
  { re: new RegExp(`\\b${NUM}\\s*(?:or more|plus)\\s+(?:years?|yrs?)`, 'gi'), kind: 'min' },
  { re: new RegExp(`\\b${NUM}\\s*(?:years?|yrs?)\\s*(?:or more|\\+|plus)`, 'gi'), kind: 'min' },
  { re: new RegExp(`\\b(?:up to|no more than|maximum(?: of)?|max\\.?)\\s+${NUM}\\s*(?:years?|yrs?)`, 'gi'), kind: 'max' },
  { re: new RegExp(`\\b${NUM}\\s*(?:years?|yrs?)(?:['’]|['’]s)?\\b`, 'gi'), kind: 'exact' },
  // German / French (ranges first: "7-10 Jahre", "3 à 5 ans")
  { re: /\b(\d{1,2})\s*(?:-|–|bis)\s*(\d{1,2})\s*(?:\+\s*)?jahre?n?\b/gi, kind: 'range' },
  { re: /\b(\d{1,2})\s*(?:-|–|à)\s*(\d{1,2})\s*ans?\s+d['’]exp[ée]rience\b/gi, kind: 'range' },
  { re: /\b(?:mindestens |mind\. )?(\d{1,2})\s*(?:\+\s*)?jahre?n?\b/gi, kind: 'min' },
  { re: /\b(?:au moins |minimum )?(\d{1,2})\s*(?:\+\s*)?ans?\s+d['’]exp[ée]rience\b/gi, kind: 'min' },
];

/** What must follow the years phrase for it to be an experience requirement. */
const EXPERIENCE_AFTER_RE =
  /^[\s'’s]*(?:of\s+|in\s+|as\s+|with\s+|working\s+|doing\s+|leading\s+|managing\s+|building\s+|developing\s+|delivering\s+|hands[- ]on\s+|professional\s+|relevant\s+|proven\s+|progressive\s+|related\s+|industry\s+|prior\s+|previous\s+|direct\s+|practical\s+|commercial\s+|post[- ]qualification\s+|full[- ]time\s+|total\s+|overall\s+|combined\s+|software\s+|product\s+|engineering\s+|technical\s+|work\s+|\w+\s+){0,4}?(?:experience|exp\b|expérience|berufserfahrung|erfahrung|pqe|track record|background|working|in (?:a|an|the)\b)/i;
/** "5+ years in sales", "3 years as a PM", "5 years of Python" — a field right after the years phrase. */
const DOMAIN_AFTER_RE =
  /^[\s'’]*(?:of|in|as|with|working|leading|managing|building|developing|doing|designing|delivering|selling|running|writing|using|owning|shipping)\s+\S/i;
/** "10 years of growth", "5 years in business", "4 years of vesting" — not an experience requirement. */
const NOT_EXPERIENCE_AFTER_RE =
  /^[\s'’]*(?:of (?:age|growth|history|operations?|existence|success|innovation|vesting|service to|being|continuous|profitable|partnership)|in (?:business|operation|the making|a row|existence|prison)|old\b|ago\b|later\b|warranty|guarantee|lease|vesting|cliff)/i;
/** Contexts that make a years phrase about something else. */
const NOT_EXPERIENCE_BEFORE_RE = /\b(?:vest(?:ing|s|ed)?|cliff|founded|since|ago|old|aged?|age of|warranty|contract of|term of|for over|for more than|been (?:around|in business|operating)|history|anniversary|we have|we've|our (?:team|founders|company)|company has|retire\w*|tenure|commitment of|guarantee|lease|after|within|every|per|parental|maternity|paternity|leave)\b[^.;\n]{0,25}$/i;

function evidenceAround(text: string, index: number, len: number): string {
  const start = Math.max(0, text.lastIndexOf('\n', index) + 1, index - 80);
  const endNl = text.indexOf('\n', index + len);
  const end = Math.min(endNl === -1 ? text.length : endNl, index + len + 100);
  return text.slice(start, end).replace(/\s+/g, ' ').trim().slice(0, 240);
}

/** Extract the first explicit years-of-experience requirement. */
export function extractYears(text: string): { min: number | null; max: number | null; evidence: string | null } | null {
  if (!text || !/\d|one|two|three|four|five|six|seven|eight|nine|ten/i.test(text)) return null;
  const body = text.length > 20_000 ? text.slice(0, 20_000) : text;
  if (!/years?|yrs?|jahre|ans\b/i.test(body)) return null;
  let best: { index: number; min: number | null; max: number | null; len: number } | null = null;
  for (const { re, kind } of YEARS_PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    let guard = 0;
    while ((m = re.exec(body)) && guard++ < 20) {
      if (best && m.index >= best.index) break;
      const after = body.slice(m.index + m[0].length, m.index + m[0].length + 80);
      const before = body.slice(Math.max(0, m.index - 40), m.index);
      const german = /jahr|ans\b/i.test(m[0]);
      if (!german && (!(EXPERIENCE_AFTER_RE.test(after) || DOMAIN_AFTER_RE.test(after)) || NOT_EXPERIENCE_AFTER_RE.test(after))) continue;
      if (german && !/berufserfahrung|erfahrung|exp[ée]rience/i.test(m[0] + after.slice(0, 40))) continue;
      if (NOT_EXPERIENCE_BEFORE_RE.test(before)) continue;
      let min: number | null = null;
      let max: number | null = null;
      if (kind === 'range') {
        min = num(m[1]);
        max = num(m[2]);
        if (min > max) [min, max] = [max, min];
      } else if (kind === 'min' || kind === 'exact') {
        min = num(m[1]);
      } else {
        // 'Up to N years': only the upper bound is stated.
        max = num(m[1]);
      }
      if ((min !== null && (!Number.isFinite(min) || min > 30)) || (max !== null && (!Number.isFinite(max) || max > 40))) continue;
      best = { index: m.index, min, max, len: m[0].length };
      break;
    }
  }
  if (!best) return null;
  return { min: best.min, max: best.max, evidence: evidenceAround(body, best.index, best.len) };
}

const NO_EXPERIENCE_RE = new RegExp(
  [
    '\\bno (?:prior |previous |professional |formal |work |relevant |industry )?experience (?:is )?(?:needed|required|necessary)\\b',
    '\\bno (?:prior |previous )?experience\\s*(?:[,.!;:?)]|$)',
    '\\bexperience (?:is )?not (?:required|necessary|needed|essential)\\b',
    '\\b(?:candidates|applicants|people|those) without (?:any )?(?:prior |previous )?experience\\b',
    '\\bzero experience\\b',
    '\\bkeine (?:vorherige |berufs)?erfahrung (?:erforderlich|notwendig|nötig)',
    '\\bohne (?:berufs)?erfahrung\\b',
    '\\bsans expérience\\b',
    '\\baucune expérience (?:requise|n[\'’]est requise)',
    '\\bsin experiencia\\b',
    '\\bquereinsteiger(?:innen)? willkommen',
  ].join('|'),
  'im',
);

/** Full experience analysis. `requirementsText` (if sections were found) is searched first for years. */
export function detectExperience(input: {
  structured?: unknown;
  title: string;
  text: string;
  requirementsText?: string | null;
}): ExperienceInfo {
  const noExpMatch = input.text ? NO_EXPERIENCE_RE.exec(input.text.length > 20_000 ? input.text.slice(0, 20_000) : input.text) : null;
  const years = (input.requirementsText ? extractYears(input.requirementsText) : null) ?? extractYears(input.text);
  const noExperienceRequired = !!noExpMatch && !(years?.min && years.min > 1);

  let level = mapExperienceLevel(input.structured);
  let origin: ExperienceInfo['origin'] = level ? 'structured' : null;
  if (!level) {
    level = inferLevelFromTitle(input.title);
    if (level) origin = 'inferred';
  }
  if (!level) {
    // Last resort: the explicit requirement.
    if (noExperienceRequired) level = 'entry';
    else if (years && years.min !== null) {
      if (years.min >= 8) level = 'senior';
      else if (years.min >= 3) level = 'mid_senior';
      else if (years.min === 2) level = 'associate';
      else if ((years.max ?? years.min) <= 2) level = 'entry';
    } else if (years && years.max !== null && years.max <= 2) level = 'entry';
    if (level) origin = 'inferred';
  }

  let yearsMin = years?.min ?? null;
  const yearsMax = years?.max ?? null;
  if (noExperienceRequired && yearsMin === null) yearsMin = 0;
  const evidence = years?.evidence ?? (noExpMatch ? evidenceAround(input.text, noExpMatch.index, noExpMatch[0].length) : null);
  return { level, origin, yearsMin, yearsMax, noExperienceRequired, evidence };
}
