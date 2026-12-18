/**
 * Boolean facts with evidence + language and poster detection (PRD §6.7, §6.8):
 * relocation assistance, security clearance, equity, required human
 * languages, English-speaking role, and direct-employer vs recruitment-agency
 * postings. Every detector requires explicit wording and returns the phrase
 * that justified it; explicit negatives win over positives.
 * OWNER: normalization agent (L1b).
 */
import type { PostedBy, Signal } from '@/lib/types';
import type { SourceCategory } from '@/lib/sources/types';
import { sentenceAt } from './util';

const NONE: Signal = { value: null, evidence: null };

/**
 * First match of any pattern → its sentence. A bare heading ("SECURITY
 * CLEARANCE", where the sentence is just the matched phrase) is only used as
 * evidence when no informative sentence exists.
 */
function firstSentence(text: string, patterns: RegExp[], reject?: (sentence: string) => boolean): string | null {
  let best: { index: number; sentence: string } | null = null;
  let headingOnly: { index: number; sentence: string } | null = null;
  for (const re of patterns) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    let n = 0;
    while ((m = re.exec(text)) && n++ < 4) {
      if (best && m.index >= best.index) break;
      const sentence = sentenceAt(text, m.index, m.index + m[0].length);
      if (reject?.(sentence)) continue;
      if (sentence.length <= m[0].length + 3) {
        if (!headingOnly || m.index < headingOnly.index) headingOnly = { index: m.index, sentence };
        continue;
      }
      best = { index: m.index, sentence };
      break;
    }
  }
  return best?.sentence ?? headingOnly?.sentence ?? null;
}

function signal(text: string, quick: RegExp, negative: RegExp[], positive: RegExp[], reject?: (s: string) => boolean): Signal {
  if (!text || !quick.test(text)) return NONE;
  const neg = firstSentence(text, negative);
  if (neg) return { value: false, evidence: neg };
  const pos = firstSentence(text, positive, reject);
  if (pos) return { value: true, evidence: pos };
  return NONE;
}

/* ------------------------------------------------------------------ */
/* Relocation                                                          */
/* ------------------------------------------------------------------ */

const RELOCATION_NEG = [
  /\bno relocation\b|\bno relo\b/gi,
  /\brelocation (?:assistance |support |package |costs? )?(?:is |will )?(?:not|n['’]t) (?:be )?(?:available|offered|provided|supported|covered|possible)\b/gi,
  /\b(?:unable|not able|cannot|can ?not|can['’]t|do not|does not|don['’]t|doesn['’]t|will not|won['’]t|are not able) (?:to )?(?:offer|provide|support|cover|pay for|assist with|help with)\s+(?:any )?(?:relocation|relo)\b/gi,
  /\bwithout relocation (?:assistance|support)\b/gi,
  /\b(?:local candidates only|must (?:already )?be local|only (?:considering|accepting) local candidates)\b/gi,
];
const RELOCATION_POS = [
  /\brelocation (?:assistance|support|package|bonus|allowance|stipend|budget|reimbursement|help|benefits?|costs? (?:covered|paid|reimbursed))\b/gi,
  /\brelocation (?:is |can be |will be )?(?:available|offered|provided|supported|possible|covered|paid)\b/gi,
  /\b(?:offer|offers|offering|provide|provides|providing|including|includes|with|plus|full|paid|generous)\s+(?:full |generous |paid |comprehensive )?relocation\b/gi,
  /\b(?:help|support|assist)(?:s|ing)? (?:you )?(?:with )?(?:your )?(?:relocation|relocating)\b/gi,
  /\b(?:we(?:['’]ll| will| can)) (?:help you |assist (?:you )?with |support (?:you )?(?:with )?)?relocat(?:e|ion|ing)\b/gi,
  /\brelocation (?:and|&|\+) (?:visa|immigration) (?:support|assistance|sponsorship)\b|\b(?:visa|immigration) (?:and|&|\+) relocation\b/gi,
  /\bumzugs(?:hilfe|unterstützung|kosten(?:übernahme)?|pauschale)\b|\baide (?:à la|au) (?:relocalisation|déménagement)\b/gi,
];

/** Relocation assistance offered by the employer ("willing to relocate" is a candidate requirement, not assistance). */
export function detectRelocation(text: string): Signal {
  return signal(text, /relocat|relo\b|umzug|déménagement|local candidates|must (?:already )?be local/i, RELOCATION_NEG, RELOCATION_POS, (s) =>
    /\b(?:willing|able|open|ready|prepared) to relocate\b/i.test(s) && !/\b(?:assistance|support|package|bonus|allowance|stipend|we (?:offer|provide|will|can))\b/i.test(s),
  );
}

/* ------------------------------------------------------------------ */
/* Security clearance                                                  */
/* ------------------------------------------------------------------ */

const CLEARANCE_LEVEL = '(?:active |current |valid |existing |interim )?(?:top secret|ts\\/sci|ts-sci|ts\\/ sci|secret|sc|dv|edv|nv1|nv2|baseline|public trust|q|l|nato|reliability|bpss|ctc|government|federal|national security|dod|doe)';
const CLEARANCE_NEG = [
  /\bno (?:security )?clearance (?:is )?(?:required|needed|necessary)\b/gi,
  /\b(?:security )?clearance (?:is )?not (?:required|needed|necessary)\b/gi,
  /\b(?:does|do|will) not require (?:a |any )?(?:security )?clearance\b/gi,
];
const CLEARANCE_POS = [
  new RegExp(`\\b${CLEARANCE_LEVEL}(?: security)? clearance\\b`, 'gi'),
  /\bsecurity clearance\b/gi,
  /\b(?:ts\/sci|ts-sci|top secret\/sci)\b/gi,
  /\b(?:sc|dv|edv|ts|secret|nv1|nv2) cleared\b/gi,
  /\b(?:full[- ]scope |ci |counterintelligence )?polygraph\b/gi,
  /\b(?:eligible|eligibility) (?:for|to obtain) (?:a |an )?(?:security |government |federal )?clearance\b/gi,
  /\b(?:ability|able) to (?:obtain|attain|acquire|get|hold|maintain) (?:and maintain )?(?:a |an )?(?:security |government |federal |dod |secret |top secret |ts\/sci )?clearance\b/gi,
  /\bsicherheits(?:überprüfung|ermächtigung)\b|\bhabilitation (?:secret|confidentiel) défense\b/gi,
];

/** Security clearance required. "customs clearance" / "clearance sale" are ignored. */
export function detectSecurityClearance(text: string): Signal {
  return signal(text, /clearance|cleared|ts\/sci|ts-sci|polygraph|sicherheits|habilitation/i, CLEARANCE_NEG, CLEARANCE_POS, (s) =>
    /\bcustoms clearance\b|\bclearance (?:sale|items|rack)\b|\b(?:ground|height|bridge|medical|tax|credit|financial) clearance\b/i.test(s) && !/\bsecurity clearance\b|ts\/sci|top secret|\bsecret\b/i.test(s),
  );
}

/* ------------------------------------------------------------------ */
/* Equity                                                              */
/* ------------------------------------------------------------------ */

const EQUITY_NEG = [/\bno equity\b/gi, /\bequity (?:is )?not (?:offered|available|included|part of)\b/gi, /\b(?:does|do) not (?:offer|include) equity\b/gi];
const EQUITY_POS = [
  /\b(?:stock|share) options?\b/gi,
  /\bRSUs?\b/g,
  /\brestricted stock(?: units?)?\b/gi,
  // ESOP = ownership plan; an ESPP (discounted stock purchase) is a benefit, not equity compensation.
  /\b(?:ESOPs?|VSOP)\b/g,
  /\bemployee (?:stock|share) (?:ownership|option)s?\b/gi,
  /\bequity (?:package|grant|grants|compensation|stake|options?|award|awards|incentives?|plan|refresh(?:ers)?|ownership|participation|upside|component|in the company|in a)\b/gi,
  /\b(?:salary|base|compensation|pay|cash|wage)\s*(?:\+|and|plus|&|,)\s*(?:meaningful |generous |competitive |significant |early[- ]stage |startup )?equity\b/gi,
  /\bequity\s*(?:\+|and|&)\s*(?:salary|benefits|bonus|competitive salary)\b/gi,
  /\b(?:meaningful|generous|competitive|significant|early[- ]stage|startup|substantial|attractive) equity\b/gi,
  /\bvirtual (?:stock|share) options?\b|\bphantom (?:stock|shares|equity)\b/gi,
  /\bownership stake\b|\bshares in the company\b|\bstock grants?\b|\bequity\s*:\s*(?:yes|offered|included)\b/gi,
  /\bmitarbeiterbeteiligung\b|\bvirtuelle anteile\b|\bactions gratuites\b|\bBSPCE\b/gi,
];

/** Equity offered (stock options, RSUs, VSOP…). DEI "equity", "private equity", "equity research" are ignored. */
export function detectEquity(text: string): Signal {
  return signal(text, /equity|stock|share option|rsu|esop|espp|vsop|phantom|ownership stake|beteiligung|bspce|actions gratuites/i, EQUITY_NEG, EQUITY_POS, (s) =>
    /\b(?:diversity|inclusion|private equity|equity research|home equity|health equity|pay equity|racial equity|social equity|equity (?:markets?|derivatives|capital markets|analyst|trading|sales|investments?|fund))\b/i.test(s) &&
    !/\b(?:stock|share) options?\b|\bRSUs?\b|\bequity (?:package|grant|compensation|stake)\b|\b(?:salary|base|compensation)\s*(?:\+|and|plus|&)\s*equity\b/i.test(s),
  );
}

/* ------------------------------------------------------------------ */
/* Languages                                                           */
/* ------------------------------------------------------------------ */

/** Canonical name → regex alternatives (capitalized names; matched case-sensitively for most). */
const LANGUAGES: [string, string][] = [
  ['English', 'English|Englisch|Anglais|Inglés|Ingles'],
  ['German', 'German|Deutsch|Allemand|Alemán'],
  ['French', 'French|Französisch|Français|Francais|Francés'],
  ['Spanish', 'Spanish|Spanisch|Espagnol|Español|Castilian'],
  ['Portuguese', 'Portuguese|Portugiesisch|Portugais|Portugués|Brazilian Portuguese'],
  ['Italian', 'Italian|Italienisch|Italien|Italiano'],
  ['Dutch', 'Dutch|Flemish|Niederländisch|Néerlandais|Nederlands'],
  ['Swedish', 'Swedish|Schwedisch|Svenska'],
  ['Norwegian', 'Norwegian|Norwegisch|Norsk'],
  ['Danish', 'Danish|Dänisch|Dansk'],
  ['Finnish', 'Finnish|Finnisch|Suomi'],
  ['Icelandic', 'Icelandic'],
  ['Polish', 'Polish|Polnisch'],
  ['Czech', 'Czech|Tschechisch'],
  ['Slovak', 'Slovak|Slowakisch'],
  ['Hungarian', 'Hungarian|Ungarisch'],
  ['Romanian', 'Romanian|Rumänisch'],
  ['Bulgarian', 'Bulgarian'],
  ['Greek', 'Greek|Griechisch'],
  ['Turkish', 'Turkish|Türkisch'],
  ['Russian', 'Russian|Russisch'],
  ['Ukrainian', 'Ukrainian|Ukrainisch'],
  ['Serbian', 'Serbian'],
  ['Croatian', 'Croatian'],
  ['Slovenian', 'Slovenian|Slovene'],
  ['Lithuanian', 'Lithuanian'],
  ['Latvian', 'Latvian'],
  ['Estonian', 'Estonian'],
  ['Arabic', 'Arabic|Arabisch|Arabe'],
  ['Hebrew', 'Hebrew|Hebräisch'],
  ['Persian', 'Persian|Farsi'],
  ['Hindi', 'Hindi'],
  ['Urdu', 'Urdu'],
  ['Bengali', 'Bengali|Bangla'],
  ['Punjabi', 'Punjabi'],
  ['Tamil', 'Tamil'],
  ['Telugu', 'Telugu'],
  ['Marathi', 'Marathi'],
  ['Gujarati', 'Gujarati'],
  ['Kannada', 'Kannada'],
  ['Malayalam', 'Malayalam'],
  ['Mandarin', 'Mandarin|Putonghua'],
  ['Cantonese', 'Cantonese'],
  ['Chinese', 'Chinese|Chinesisch'],
  ['Japanese', 'Japanese|Japanisch|Japonais'],
  ['Korean', 'Korean|Koreanisch'],
  ['Vietnamese', 'Vietnamese'],
  ['Thai', 'Thai'],
  ['Indonesian', 'Indonesian|Bahasa Indonesia|Bahasa'],
  ['Malay', 'Malay|Bahasa Malaysia|Bahasa Melayu'],
  ['Tagalog', 'Tagalog|Filipino'],
  ['Swahili', 'Swahili|Kiswahili'],
  ['Afrikaans', 'Afrikaans'],
  ['Zulu', 'Zulu|isiZulu'],
  ['Amharic', 'Amharic'],
  ['Catalan', 'Catalan|Català'],
  ['Basque', 'Basque|Euskara'],
  ['Irish', 'Irish Gaelic|Gaeilge'],
  ['Welsh', 'Welsh|Cymraeg'],
  ['Albanian', 'Albanian'],
  ['Georgian', 'Georgian'],
  ['Armenian', 'Armenian'],
  ['Azerbaijani', 'Azerbaijani|Azeri'],
  ['Kazakh', 'Kazakh'],
  ['Uzbek', 'Uzbek'],
  ['Nepali', 'Nepali'],
  ['Sinhala', 'Sinhala|Sinhalese'],
  ['Somali', 'Somali'],
  ['Yoruba', 'Yoruba'],
  ['Hausa', 'Hausa'],
  ['Igbo', 'Igbo'],
];

const LANG_ALT = LANGUAGES.map(([, alts]) => alts).join('|');
const LANG_LOOKUP = new Map<string, string>();
for (const [name, alts] of LANGUAGES) for (const a of alts.split('|')) LANG_LOOKUP.set(a.toLowerCase(), name);
const L = `(${LANG_ALT})`;
const LEVEL = '(?:A1|A2|B1|B2|C1|C2)';

/** Requirement phrasings around a language name. Group 1 (or 2) = language. */
const WRITTEN_SPOKEN = '(?: (?:both|written and (?:spoken|verbal|oral)|(?:spoken|verbal|oral) and written|written & (?:spoken|verbal)))?';
const LANGUAGE_PATTERNS: RegExp[] = [
  // Strong signals: "fluent German", "fluency in Japanese", "native-level French", "business-level Japanese".
  new RegExp(`\\b(?:[Ff]luen(?:t|cy)|[Pp]roficien(?:t|cy)|[Nn]ative|[Bb]usiness|[Bb]ilingual|[Cc]onversational|[Vv]erhandlungssicher(?:e|es)?|[Ff]ließend(?:e|es)?)(?:[- ](?:level|fluent|proficiency|speaking|knowledge))?(?: (?:in|of|with))?${WRITTEN_SPOKEN}(?: the)? ${L}\\b(?!-(?:based|owned))`, 'g'),
  // Weaker adjectives need a language word after the name: "excellent English communication skills".
  new RegExp(`\\b(?:[Ee]xcellent|[Ss]trong|[Gg]ood|[Vv]ery good|[Pp]erfect|[Aa]dvanced|[Ww]orking|[Pp]rofessional|[Ee]xpert|[Ss]ehr gute)${WRITTEN_SPOKEN}(?: (?:knowledge of|command of))?(?: the)? ${L}(?= (?:and (?:${LANG_ALT}) )?(?:language|skills|communication|proficiency|fluency|knowledge|written|spoken|verbal|writing|speaking|level|is required|required)\\b|\\s*[,)/])`, 'g'),
  new RegExp(`\\b${L} (?:and|&|or) ${L} (?:language )?(?:skills|fluency|proficiency|speaker|speaking)\\b`, 'g'),
  new RegExp(`\\b${L} (?:language )?(?:skills|fluency|proficiency|knowledge|level)?\\s*(?:\\(|:|-|–|at)?\\s*(?:level )?${LEVEL}\\b`, 'g'),
  new RegExp(`\\b${LEVEL}(?:[- ]level)?(?: \\w+)?(?: in)? ${L}\\b`, 'g'),
  new RegExp(`\\b${L}[- ](?:speaking|speaker|speakers)\\b(?! (?:market|markets|countries|country|region|regions|world|clients|customers|audience|community))`, 'g'),
  new RegExp(`\\b(?:[Nn]ative|[Ff]luent) ${L}[- ]?(?:speaker|speaking)?\\b`, 'g'),
  // Only requirements count ("German is a plus" is not a requirement).
  new RegExp(`\\b${L} (?:language )?(?:is |are )?(?:required|essential|mandatory|a must|necessary|needed|a requirement)\\b`, 'g'),
  new RegExp(`\\b(?:[Ss]peak|[Ss]peaks|[Ss]peaking|[Ww]rite|[Rr]ead) (?:fluent |excellent |good |native )?${L}\\b(?! (?:market|food|culture))`, 'g'),
  new RegExp(`\\b(?:[Kk]nowledge|[Cc]ommand|[Mm]astery) of (?:the )?${L}(?: language)?\\b`, 'g'),
  new RegExp(`\\b${L} (?:as (?:a |your )?(?:native|mother tongue|first language))\\b`, 'g'),
  new RegExp(`\\b(?:written and spoken|spoken and written|verbal and written|oral and written) ${L}\\b`, 'g'),
  new RegExp(`\\b${L} \\((?:written and spoken|spoken and written|fluent|native|business(?: level)?|C1|C2|B2)\\)`, 'g'),
  new RegExp(`\\b${L}kenntnisse\\b|\\b(?:${LANG_ALT})- und (?:(?:sehr )?gute |fließende |verhandlungssichere |solide )?(?:${LANG_ALT})kenntnisse\\b`, 'g'),
  // German word order: "Deutsch fließend", "Deutsch in Wort und Schrift", "Deutsch auf C1-Niveau".
  new RegExp(`\\b${L} (?:fließend|verhandlungssicher|in Wort und Schrift|auf (?:muttersprachlichem |verhandlungssicherem )?(?:Niveau|(?:C1|C2|B2)[- ]Niveau))`, 'g'),
];
/** Title forms: "(German speaking)", "- French", "German-speaking", "with Italian". */
const TITLE_LANGUAGE_PATTERNS: RegExp[] = [
  new RegExp(`\\b${L}[- ]?(?:[Ss]peaking|[Ss]peaker)\\b`, 'g'),
  new RegExp(`\\(\\s*${L}(?:[- ](?:[Ss]peaking|[Ss]peaker|[Nn]ative|[Ff]luent))?\\s*\\)`, 'g'),
  new RegExp(`(?:[-–|,]|\\b[Ww]ith)\\s+${L}(?:\\s+(?:[Ss]peaking|[Ss]peaker|[Nn]ative|[Ff]luent))?\\s*(?:$|[-–|,(])`, 'g'),
  new RegExp(`\\b(?:[Ff]luent|[Nn]ative|[Bb]ilingual) ${L}\\b`, 'g'),
];

function namesFrom(m: RegExpExecArray): string[] {
  const out: string[] = [];
  for (let i = 1; i < m.length; i++) {
    const g = m[i];
    if (!g) continue;
    const name = LANG_LOOKUP.get(g.toLowerCase());
    if (name) out.push(name);
  }
  // "Deutsch- und Englischkenntnisse": languages embedded in the match text.
  if (!out.length) {
    for (const part of m[0].split(/[\s-]+/)) {
      const name = LANG_LOOKUP.get(part.replace(/kenntnisse$/i, '').toLowerCase());
      if (name) out.push(name);
    }
  }
  return out;
}

/** Any language name (same case rules as the patterns). */
const LANG_WORD_RE = new RegExp(`\\b(?:${LANG_ALT})`, 'g');
const WINDOW = 120;

/**
 * Only the text around language names can hold a language requirement: cut
 * the body down to merged windows around them (one cheap scan instead of
 * running every pattern over the whole description). '' when none occur.
 */
function languageWindows(body: string): string {
  LANG_WORD_RE.lastIndex = 0;
  const parts: string[] = [];
  let winStart = -1;
  let winEnd = -1;
  let m: RegExpExecArray | null;
  while ((m = LANG_WORD_RE.exec(body))) {
    const s = Math.max(0, m.index - WINDOW);
    const e = Math.min(body.length, m.index + m[0].length + WINDOW);
    if (winStart !== -1 && s <= winEnd) {
      winEnd = Math.max(winEnd, e);
    } else {
      if (winStart !== -1) parts.push(body.slice(winStart, winEnd));
      winStart = s;
      winEnd = e;
    }
  }
  if (winStart !== -1) parts.push(body.slice(winStart, winEnd));
  return parts.join('\n');
}

/** Required human languages, e.g. ['German', 'English']. */
export function detectLanguages(text: string, title = ''): string[] {
  const found: string[] = [];
  const add = (n: string) => {
    if (!found.includes(n)) found.push(n);
  };
  if (title) {
    for (const re of TITLE_LANGUAGE_PATTERNS) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(title))) namesFrom(m).forEach(add);
    }
  }
  if (text) {
    const body = languageWindows(text.length > 20_000 ? text.slice(0, 20_000) : text);
    if (!body) return found.slice(0, 8);
    for (const re of LANGUAGE_PATTERNS) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      let n = 0;
      while ((m = re.exec(body)) && n++ < 10) namesFrom(m).forEach(add);
    }
  }
  return found.slice(0, 8);
}

/* ------------------------------------------------------------------ */
/* English-speaking                                                    */
/* ------------------------------------------------------------------ */

const STOPWORDS: Record<string, string[]> = {
  en: ['the', 'and', 'to', 'of', 'a', 'in', 'for', 'is', 'on', 'with', 'you', 'we', 'our', 'are', 'will', 'be', 'as', 'your', 'this', 'that', 'or', 'at', 'by', 'an', 'from', 'have', 'it', 'who', 'what', 'about', 'can', 'all', 'their', 'work', 'team', 'experience', 'role', 'working', 'skills'],
  de: ['der', 'die', 'und', 'das', 'ist', 'mit', 'für', 'wir', 'sie', 'zu', 'auf', 'den', 'ein', 'eine', 'von', 'im', 'bei', 'oder', 'als', 'auch', 'nicht', 'du', 'dich', 'dein', 'deine', 'ihre', 'unser', 'unsere', 'sind', 'werden', 'wird', 'des', 'dem', 'einen', 'aus', 'über', 'sowie'],
  fr: ['le', 'la', 'les', 'et', 'des', 'une', 'un', 'du', 'pour', 'vous', 'nous', 'est', 'avec', 'dans', 'sur', 'de', 'à', 'au', 'en', 'vos', 'votre', 'notre', 'nos', 'qui', 'que', 'sont', 'par', 'ce', 'aux', 'êtes', 'poste'],
  es: ['el', 'la', 'los', 'las', 'y', 'de', 'en', 'para', 'con', 'por', 'una', 'un', 'que', 'es', 'del', 'se', 'su', 'nuestro', 'nuestra', 'como', 'al', 'sus', 'más', 'tu', 'equipo', 'experiencia'],
  pt: ['o', 'a', 'os', 'as', 'e', 'de', 'em', 'para', 'com', 'por', 'uma', 'um', 'que', 'é', 'do', 'da', 'dos', 'das', 'no', 'na', 'sua', 'seu', 'você', 'nossa', 'nosso', 'experiência'],
  it: ['il', 'lo', 'la', 'gli', 'le', 'e', 'di', 'in', 'per', 'con', 'una', 'un', 'che', 'è', 'del', 'della', 'dei', 'delle', 'nel', 'nella', 'sono', 'nostro', 'nostra', 'esperienza'],
  nl: ['de', 'het', 'een', 'en', 'van', 'voor', 'met', 'je', 'wij', 'we', 'zijn', 'op', 'te', 'is', 'jij', 'jouw', 'ons', 'onze', 'bij', 'als', 'naar', 'ervaring'],
};
const STOP_INDEX = new Map<string, string[]>();
for (const [lang, words] of Object.entries(STOPWORDS)) {
  for (const w of words) STOP_INDEX.set(w, [...(STOP_INDEX.get(w) ?? []), lang]);
}

const ENGLISH_WORKING_LANGUAGE_RE =
  /\b(?:english is (?:our|the) (?:working|company|official|business|corporate|team) language|(?:our|the) (?:working|company|official|business|corporate) language is english|english[- ]speaking (?:company|team|environment|workplace|office)|international (?:english[- ]speaking )?team (?:working|communicating) in english|arbeitssprache (?:ist )?englisch|englisch (?:ist )?(?:unsere )?(?:arbeits|firmen|unternehmens)sprache|langue de travail (?:est )?l['’]anglais)\b/i;

/**
 * true = posting predominantly in English or English stated as the working
 * language; false = predominantly another language; null = too little text.
 */
export function detectEnglishSpeaking(text: string): boolean | null {
  if (!text) return null;
  if (ENGLISH_WORKING_LANGUAGE_RE.test(text)) return true;
  const sample = text.length > 3000 ? text.slice(0, 3000) : text;
  const tokens = sample.toLowerCase().match(/[\p{L}']+/gu);
  if (!tokens || tokens.length < 25) return null;
  const counts: Record<string, number> = {};
  for (const t of tokens) {
    const langs = STOP_INDEX.get(t);
    if (!langs) continue;
    for (const l of langs) counts[l] = (counts[l] ?? 0) + 1;
  }
  const en = counts.en ?? 0;
  let other = 0;
  for (const [l, c] of Object.entries(counts)) if (l !== 'en' && c > other) other = c;
  const total = tokens.length;
  if (en / total >= 0.12 && en >= other * 1.5) return true;
  if (other / total >= 0.12 && other > en * 1.5) return false;
  return null;
}

/* ------------------------------------------------------------------ */
/* Direct employer vs agency                                           */
/* ------------------------------------------------------------------ */

/** Well-known recruitment / staffing / executive-search firms (normalized lowercase names). */
const KNOWN_AGENCIES = [
  'hays', 'randstad', 'adecco', 'michael page', 'pagegroup', 'page group', 'page personnel', 'page executive', 'robert half',
  'robert walters', 'walters people', 'harvey nash', 'manpower', 'manpowergroup', 'kelly services', 'kelly', 'aerotek', 'teksystems',
  'insight global', 'hudson rpo', 'hudson global', 'morgan mckinley', 'huxley', 'harnham', 'spencer ogden', 'kforce', 'allegis',
  'allegis group', 'experis', 'modis', 'akkodis', 'cpl', 'cpl resources', 'brunel', 'gi group', 'korn ferry', 'heidrick',
  'heidrick & struggles', 'spencer stuart', 'selby jennings', 'hamilton barnes', 'oliver bernard', 'nigel frank',
  'nigel frank international', 'jefferson frank', 'mason frank', 'frank recruitment group', 'tenth revolution group', 'jobot',
  'cybercoders', 'motion recruitment', 'apex systems', 'collabera', 'volt', 'vaco', 'beacon hill', 'addison group', 'mondo',
  'alexander mann solutions', 'cielo', 'sthree', 'computer futures', 'progressive recruitment', 'real staffing', 'la fosse',
  'investigo', 'goodman masson', 'sanderson recruitment', 'lorien', 'odgers berndtson', 'egon zehnder', 'russell reynolds', 'boyden',
  'stanton chase', 'staffmark', 'express employment professionals', 'aston carter', 'actalent', 'spherion', 'lucas group',
  'hydrogen group', 'hirewell', 'phaidon international', 'reed specialist recruitment', 'reed recruitment', 'gattaca',
  'matchtech', 'networkers', 'sthree group', 'trinity recruitment', 'tiro partners', 'yolk recruitment', 'xpertise recruitment',
  'nelson frank', 'anderson frank', 'durlston partners', 'searchability', 'ascend staffing', 'kelly ocg', 'cross country healthcare',
  'aya healthcare', 'amn healthcare', 'tek systems', 'robert half technology', 'randstad sourceright', 'hays specialist recruitment',
  'adecco group', 'lhh', 'nesco resource', 'pridestaff', 'tandym group', 'atrium staffing', 'eliassen group', 'judge group',
  'the judge group', 'diversified', 'signature consultants', 'yoh', 'yoh services', 'talentbridge', 'harvey nash group',
];
const AGENCY_SET = new Set(KNOWN_AGENCIES);
/** Names that are agencies only as exact company names (avoid "Kelly Moore Paints", "Brunel University", "Volt Athletics"). */
const EXACT_ONLY = new Set(['kelly', 'cpl', 'brunel', 'volt', 'diversified', 'mondo', 'cielo', 'yoh', 'huxley', 'vaco', 'hays', 'lorien', 'boyden', 'networkers', 'gattaca', 'modis', 'lhh']);

const AGENCY_NAME_RE =
  /\b(?:recruit(?:ment|ers?|ing)|staffing|talent solutions|personnel(?: services)?|search partners|executive search|headhunt(?:ers?|ing)|employment agency|resourcing|workforce solutions|placements?|personalberatung|personaldienstleist\w*|zeitarbeit|personalvermittlung|intérim|interim management)\b/i;
const AGENCY_TEXT_RE =
  /\b(?:on behalf of (?:our|a|my) (?:client|partner)s?|our client(?:,| is| are| has| based| a| who| seeks)\b|my client(?:,| is| are| has)\b|we are recruiting (?:for|on behalf)|we['’]re recruiting for (?:a|an|our)|recruitment agency|recruitment business|employment business|acting as an? (?:employment )?(?:agency|business)|(?:is|are) acting as an? employment|exclusively (?:partnered|retained|working) with|(?:proud|delighted|excited|pleased|thrilled) to be (?:exclusively )?partner(?:ing|ed) with|im auftrag (?:unseres|eines) (?:kunden|mandanten)|pour le compte de notre client|para (?:un|nuestro) cliente)\b/i;

const AGENCY_TEXT_G = new RegExp(AGENCY_TEXT_RE.source, 'gi');
/** Sentences where agencies are mentioned only to be turned away. */
const AGENCY_DISCLAIMER_RE =
  /\b(?:unsolicited|do(?:es)? not (?:accept|work with|engage)|not accepting|will not (?:accept|pay|be responsible)|no (?:recruitment |staffing )?agenc(?:y|ies)|agencies (?:need not|should not|please)|third[- ]party (?:recruiters?|agenc\w+)|(?:signed|written) (?:agreement|contract)|fees?|please,? no)\b/i;

function normalizeCompany(name: string): string {
  return name
    .toLowerCase()
    .replace(/[.,()]/g, ' ')
    .replace(/\b(?:inc|llc|ltd|limited|plc|gmbh|ag|sa|sas|bv|nv|corp|corporation|co|company|group|holdings|international|uk|usa|us|emea|europe)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Is this company name a recruitment agency? Returns the matched name/pattern or null. */
export function agencyName(company: string): string | null {
  if (!company) return null;
  const full = company.toLowerCase().replace(/\s+/g, ' ').trim();
  const norm = normalizeCompany(company);
  if (AGENCY_SET.has(full) || AGENCY_SET.has(norm)) return company;
  for (const a of KNOWN_AGENCIES) {
    if (EXACT_ONLY.has(a)) continue;
    if (a.length < 4) continue;
    const i = full.indexOf(a);
    if (i === -1) continue;
    const before = i === 0 ? ' ' : full[i - 1];
    const after = full[i + a.length] ?? ' ';
    if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return company;
  }
  const m = AGENCY_NAME_RE.exec(company);
  return m ? company : null;
}

export interface PostedByInput {
  hint?: PostedBy | null;
  company: string;
  text: string;
  category: SourceCategory;
}

/** Direct employer vs recruitment agency. Source hint wins; ATS sources are employers unless agency signals. */
export function detectPostedBy(input: PostedByInput): { value: PostedBy; evidence: string | null } {
  if (input.hint === 'employer' || input.hint === 'agency') return { value: input.hint, evidence: 'Provided by the source' };
  const byName = agencyName(input.company);
  if (byName) return { value: 'agency', evidence: `Company "${byName}" is a recruitment agency` };
  if (input.text) {
    const body = input.text.length > 12_000 ? input.text.slice(0, 12_000) : input.text;
    AGENCY_TEXT_G.lastIndex = 0;
    let m: RegExpExecArray | null;
    let n = 0;
    while ((m = AGENCY_TEXT_G.exec(body)) && n++ < 6) {
      const sentence = sentenceAt(body, m.index, m.index + m[0].length);
      // Employers' "we do not accept unsolicited CVs from recruitment agencies" boilerplate.
      if (AGENCY_DISCLAIMER_RE.test(sentence)) continue;
      return { value: 'agency', evidence: sentence };
    }
  }
  if (input.category === 'ats') return { value: 'employer', evidence: 'Posted on the employer’s own careers board' };
  return { value: 'unknown', evidence: null };
}
