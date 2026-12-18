/**
 * Employment-type normalization (PRD §6.4).
 *
 * Order of evidence: structured source values (mapped from many spellings and
 * languages) → job title ("(Contract)", "Part-time", "Intern") → explicit
 * description statements ("This is a full-time position", "Employment type:
 * Contract"). Nothing found → [] (unknown), never a guess.
 * OWNER: normalization agent (L1b).
 */
import { EMPLOYMENT_TYPES, type EmploymentType } from '@/lib/types';

/** Raw value → types. Tested against a lowercased, space-normalized value. */
const STRUCTURED_RULES: [RegExp, EmploymentType[]][] = [
  [/\b(?:full[\s-]?time|fulltime|ft|vollzeit|temps plein|tiempo completo|jornada completa|tempo integral|heltid|voltijd|tempo pieno|pełny etat)\b/, ['full_time']],
  [/\b(?:part[\s-]?time|parttime|pt|teilzeit|temps partiel|medio tiempo|tiempo parcial|jornada parcial|meio período|deltid|deeltijd|part time)\b/, ['part_time']],
  [/\b(?:werkstudent(?:in)?|working student|student job)\b/, ['part_time']],
  [/\b(?:contract(?:or|ors)?|contract[\s-]to[\s-]hire|c2h|corp[\s-]to[\s-]corp|c2c|fixed[\s-]term|ftc|befristet|cdd|interim|w2 contract|1099 contract)\b/, ['contract']],
  [/\b(?:temp|temporary|temporär|seasonal|saisonal|casual|zeitarbeit|intérim)\b/, ['temporary']],
  [/\b(?:freelance|freelancer|freelancing|self[\s-]employed|independent contractor|1099|freiberuflich|freie mitarbeit|indépendant)\b/, ['freelance']],
  [/\b(?:intern|interns|internship|internships|praktikum|praktikant(?:in)?|stage|stagiaire|pasantía|pasantia|co[\s-]?op|summer analyst|summer associate)\b/, ['internship']],
  [/\b(?:apprentice|apprenticeship|apprenticeships|ausbildung|azubi|lehrstelle|lehre|alternance|apprentissage|duales studium)\b/, ['apprenticeship']],
];
/** "Permanent"/"Regular" means full-time only when the same value does not say part-time. */
const PERMANENT_RE = /\b(?:permanent|regular|cdi|unbefristet|festanstellung|indefinido)\b/;
const PART_TIME_RE = /\b(?:part[\s-]?time|parttime|teilzeit|temps partiel|tiempo parcial)\b/;

/** Title tokens: careful with "Contract Manager", "Internal Auditor", "Temperature …". */
const TITLE_RULES: [RegExp, EmploymentType][] = [
  [/\b(?:intern|interns|internship|praktikum|praktikant(?:in)?|stagiaire|co-?op student|summer (?:analyst|associate|intern))\b/i, 'internship'],
  [/\b(?:apprentice|apprenticeship|ausbildung|azubi)\b/i, 'apprenticeship'],
  [/\bpart[\s-]?time\b|\bteilzeit\b|\bwerkstudent(?:in)?\b/i, 'part_time'],
  [/\bfull[\s-]?time\b|\bvollzeit\b/i, 'full_time'],
  [/\bfreelance(?:r)?\b/i, 'freelance'],
  [/\btemporary\b|\btemp\b(?![-\s]?(?:erature|late))|\bseasonal\b|\bmaternity cover\b|\bfixed[\s-]term\b/i, 'temporary'],
  [
    /\(\s*contract(?:or)?\s*\)|\[\s*contract\s*\]|[-–|,]\s*contract(?:or)?\s*(?:$|[-–|,(])|\bcontract[\s-]to[\s-]hire\b|\b\d{1,2}[\s-]?(?:month|mo|week)s?\s+contract\b|\bcontract (?:role|position|opportunity|assignment|basis)\b|\bftc\b|\bcontractor\b(?!\s+(?:manager|management|relations|compliance|safety|coordinator|administrator|liaison))/i,
    'contract',
  ],
];

/** Explicit statements in the description. */
const TEXT_RULES: [RegExp, EmploymentType][] = [
  [/\b(?:this is|this will be|it is|is|we offer|offering) an? (?:full[\s-]?time|permanent(?:,? full[\s-]?time)?) (?:role|position|job|opportunity|contract|employment)\b|\b(?:employment|job|contract|position|work(?:ing)?) (?:type|status|hours)\s*[:\-–]\s*(?:full[\s-]?time|permanent|vollzeit)\b|\bfull[\s-]?time,? permanent\b|\bpermanent,? full[\s-]?time\b/i, 'full_time'],
  [/\b(?:this is|this will be|it is|is|we offer|offering) an? part[\s-]?time (?:role|position|job|opportunity|contract)\b|\b(?:employment|job|contract|position|work(?:ing)?) (?:type|status|hours)\s*[:\-–]\s*(?:part[\s-]?time|teilzeit)\b/i, 'part_time'],
  [/\b(?:this is|this will be|it is|is) an? (?:\d{1,2}[\s-]?(?:month|week)s?\s+)?(?:fixed[\s-]term\s+)?contract(?:or)? (?:role|position|job|opportunity|assignment|engagement)\b|\b(?:employment|job|contract|position) (?:type|status)\s*[:\-–]\s*(?:contract|contractor|fixed[\s-]term|freelance contract)\b|\b\d{1,2}[\s-]?(?:month|mo)s? (?:initial )?contract\b/i, 'contract'],
  [/\b(?:this is|this will be|it is|is) an? (?:temporary|temp|seasonal) (?:role|position|job|opportunity|assignment|contract)\b|\b(?:employment|job|contract|position) (?:type|status)\s*[:\-–]\s*(?:temporary|temp|seasonal)\b/i, 'temporary'],
  [/\b(?:this is|this will be|it is|is) an? freelance (?:role|position|job|opportunity|project|assignment|engagement)\b|\b(?:employment|job|contract|position) (?:type|status)\s*[:\-–]\s*freelance\b/i, 'freelance'],
  [/\b(?:this is|this will be|it is|is) an? (?:paid |unpaid |summer |\d{1,2}[\s-]?(?:month|week)s? )?internship\b|\b(?:employment|job|contract|position) (?:type|status)\s*[:\-–]\s*internship\b/i, 'internship'],
  [/\b(?:this is|this will be|it is|is) an? (?:\w+ )?apprenticeship\b|\b(?:employment|job|contract|position) (?:type|status)\s*[:\-–]\s*apprenticeship\b/i, 'apprenticeship'],
];

function ordered(set: Set<EmploymentType>): EmploymentType[] {
  return EMPLOYMENT_TYPES.filter((t) => set.has(t));
}

/** Map raw structured values ("FULL_TIME", "Full-time", "Contractor", "Vollzeit", 'full_time'…). */
export function mapEmploymentTypes(values: unknown): EmploymentType[] {
  const list = Array.isArray(values) ? values : typeof values === 'string' ? [values] : [];
  const out = new Set<EmploymentType>();
  let fullTimeExplicit = false;
  for (const v of list) {
    if (typeof v !== 'string' || !v.trim()) continue;
    const raw = v.trim().toLowerCase();
    if ((EMPLOYMENT_TYPES as readonly string[]).includes(raw)) {
      out.add(raw as EmploymentType);
      if (raw === 'full_time') fullTimeExplicit = true;
      continue;
    }
    const s = raw.replace(/[_/]+/g, ' ').replace(/\s+/g, ' ');
    for (const [re, types] of STRUCTURED_RULES) {
      if (!re.test(s)) continue;
      types.forEach((t) => out.add(t));
      if (types[0] === 'full_time') fullTimeExplicit = true;
    }
    if (PERMANENT_RE.test(s) && !PART_TIME_RE.test(s)) out.add('full_time');
  }
  // ["Permanent", "Part-time"] → part-time (permanent is about contract duration, not hours).
  if (out.has('part_time') && !fullTimeExplicit) out.delete('full_time');
  return ordered(out);
}

/** Employment types from the title only. */
export function employmentFromTitle(title: string): EmploymentType[] {
  if (!title) return [];
  const out = new Set<EmploymentType>();
  for (const [re, t] of TITLE_RULES) if (re.test(title)) out.add(t);
  return ordered(out);
}

/** Explicit employment-type statements in the description. */
export function employmentFromText(text: string): EmploymentType[] {
  if (!text) return [];
  const head = text.length > 15_000 ? text.slice(0, 15_000) : text;
  const out = new Set<EmploymentType>();
  for (const [re, t] of TEXT_RULES) if (re.test(head)) out.add(t);
  return ordered(out);
}

/** Combined: structured wins; else title; else explicit description statements. */
export function detectEmploymentTypes(raw: unknown, title: string, text: string): EmploymentType[] {
  const structured = mapEmploymentTypes(raw);
  if (structured.length) return structured;
  const fromTitle = employmentFromTitle(title);
  if (fromTitle.length) return fromTitle;
  return employmentFromText(text);
}
