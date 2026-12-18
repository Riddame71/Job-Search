/**
 * Visa-sponsorship classification with evidence (PRD §6.2).
 *
 *  - Structured source flag wins: false → 'not_offered'; true → 'offered',
 *    unless the posting explicitly says it does NOT sponsor (conflict →
 *    never 'offered').
 *  - Otherwise explicit phrases in the posting: any explicit negative →
 *    'not_offered' (with all evidence); explicit positive → 'offered'.
 *  - Never inferred from absence: no statement → 'unknown'.
 *
 * Evidence = trimmed sentences (<= 240 chars each, <= 3).
 * OWNER: normalization agent (L1b).
 */
import type { VisaInfo } from '@/lib/types';
import { sentenceAt } from './util';

const MAX_EVIDENCE = 3;

/** Quick pre-check: nothing visa-related at all → unknown without further work. */
const QUICK_RE = /sponsor|visa|work permit|immigration|h-?1b|skilled worker|blue card/i;

/** Words that make a generic "we can sponsor" sentence about visas/work permits. */
const VISA_CONTEXT_RE = /\b(?:visas?|immigration|work permits?|work authori[sz]ation|h-?1b|h1-?b|green cards?|right to work|skilled worker|tier 2|blue card|relocat\w*|e-3|tn status|o-1|l-1|citizenship|residency|employment pass|permit)\b/i;

/** Negation shortly before a positive phrase ("we are not currently able to offer …"). */
const NEGATION_BEFORE_RE = /\b(?:not|unable|cannot|can['’]?t|won['’]?t|don['’]?t|doesn['’]?t|isn['’]?t|aren['’]?t|never|no longer|nor|neither)\b[^.;!?]*$/i;

/** "with or without sponsorship" and question forms are not statements about the employer's policy. */
const NEUTRAL_RE = /\bwith or without (?:\w+ )?sponsorship\b|\bwhether (?:or not )?you (?:will )?(?:now or in the future )?require\b|\bdo you (?:now or will you in the future )?require\b|\bwill you (?:now or in the future )?require\b/i;

/* Explicit negatives (spec list + common variants). */
const NEGATIVE: RegExp[] = [
  /\bno (?:\w+[- ]){0,2}sponsorship\b/gi, // "no visa sponsorship", "no H-1B sponsorship"
  /\bsponsorship\s*[:\-–]\s*(?:no|none|not available|unavailable|n\/a)\b/gi,
  /\b(?:unable|not able|not be able|won['’]?t be able|will not be able|are not in a position|is not in a position|not in a position)\s+to\s+(?:offer |provide |support |consider |accommodate |give )?(?:any )?(?:visa |work visa |work permit |immigration |employment |employer |h-?1b )?sponsor/gi,
  /\b(?:cannot|can ?not|can['’]?t|could not|couldn['’]?t)\s+(?:currently |presently |at this time )?(?:offer |provide |support |consider )?(?:any )?(?:visa |work visa |work permit |immigration |h-?1b )?sponsor/gi,
  /\b(?:do|does|will|would|are|is|did)\s+not\s+(?:currently |presently |at this time |be )?(?:offer(?:ing)? |provid(?:e|ing) |support(?:ing)? |consider(?:ing)? )?(?:any )?(?:(?:relocation|work) (?:or|and|&) )?(?:visa |work visa |work permit |immigration |employment |employer |h-?1b )?sponsor/gi,
  /\b(?:don['’]?t|doesn['’]?t|won['’]?t|aren['’]?t|isn['’]?t|wouldn['’]?t)\s+(?:currently |presently )?(?:offer(?:ing)? |provid(?:e|ing) |support(?:ing)? )?(?:any )?(?:(?:relocation|work) (?:or|and|&) )?(?:visa |work visa |immigration |h-?1b )?sponsor/gi,
  /\bsponsorship (?:is |will |would |can )?(?:not|n['’]?t) (?:be )?(?:available|offered|provided|possible|supported|an option|considered)\b/gi,
  /\bsponsorship (?:is )?unavailable\b/gi,
  /\bnot (?:currently |presently )?(?:offering|providing|sponsoring)\b(?:[^.;!?]{0,40}\bsponsor|[^.;!?]{0,40}\bvisas?\b)/gi,
  /\bnot (?:eligible|qualify|qualified) for (?:visa |immigration |employer |h-?1b )?sponsorship\b/gi,
  /\bwithout (?:the )?(?:need (?:for|of) |requiring |needing |requirement (?:for|of) |the requirement (?:for|of) )?(?:current or future |future |any |present or future )?(?:visa |employer |company |employment |immigration |work visa |h-?1b )?sponsorship\b/gi,
  /\b(?:not|never|no longer) (?:\w+ ){0,6}?require (?:\w+ ){0,3}?sponsorship\b/gi, // "will not now or in the future require sponsorship"
  /\brequir(?:e|es|ing) (?:visa |employer |immigration )?sponsorship (?:will|cannot|can ?not|won['’]?t|are|is) (?:not )?(?:be )?(?:considered|eligible|accepted|supported)\b/gi,
  /\b(?:we|company|employer) (?:do|does|will) not sponsor\b/gi,
];

/* Explicit positives that need no further context. */
const POSITIVE_STRONG: RegExp[] = [
  /\bvisa sponsorship (?:is |will be |may be |can be )?(?:available|offered|provided|possible|supported|considered|included)\b/gi,
  /\bsponsorship (?:is |will be |may be |can be )?(?:available|offered|provided|possible)\b/gi,
  /\bsponsorship\s*[:\-–]\s*(?:yes|available|provided|offered)\b/gi,
  /\b(?:offer|offers|offering|provide|provides|providing|including|includes|with|plus)\s+(?:full |complete |comprehensive )?(?:visa|immigration|work permit) (?:sponsorship|support|assistance)\b/gi,
  /\b(?:visa|immigration|work permit) (?:support|assistance|sponsorship) (?:is |will be |can be )?(?:available|offered|provided|included)\b/gi,
  /\b(?:h-?1b|h1-?b) (?:visa )?(?:sponsorship|transfers?)\b/gi,
  /\bskilled worker (?:visa )?sponsorship\b/gi,
  /\b(?:tier 2|skilled worker) (?:visa )?sponsor(?:ship)? licen[cs]e\b|\blicen[cs]ed (?:visa )?sponsor\b/gi,
  /\b(?:relocation|relo) (?:and|&|\+) (?:visa|immigration) (?:support|assistance|sponsorship|help)\b/gi,
  /\b(?:visa|immigration) (?:and|&|\+) relocation (?:support|assistance|package|help)\b/gi,
  /\bwe sponsor (?:\w+ ){0,2}?visas?\b/gi,
  /\b(?:able|happy|willing|open|pleased) to (?:offer|provide|consider) (?:visa |work visa |immigration )?sponsorship\b/gi,
  /\bwilling to sponsor\b/gi,
  /\bopen to sponsor(?:ing|ship)\b/gi,
  /\b(?:will|can) sponsor (?:your |the |a |an )?(?:work )?(?:visa|work permit|h-?1b|employment pass)\b/gi,
  /\bvisa sponsorship for (?:qualified|eligible|the right|exceptional|international|successful|all) (?:candidates|applicants|hires)\b/gi,
];

/* Positives that only count in a sentence about visas/work permits. */
const POSITIVE_WEAK: RegExp[] = [
  /\bwe(?:['’]re| are)? (?:can |will |do |also |gladly |happily |are able to |are happy to |are willing to |are open to )?sponsor\b/gi,
  /\bsponsorship (?:can|will|may) be (?:provided|offered|considered|arranged)\b/gi,
];

/** What may follow a generic "we can sponsor" for it to count without visa words in the sentence. */
const WEAK_TAIL_RE = /^\s*(?:[.!;,)]|$|for (?:the right|qualified|eligible|exceptional|strong|international|successful|suitable)\b|(?:if|where|when) (?:needed|required|necessary|applicable)\b|candidates\b|international\b)/i;

interface Hit {
  sentence: string;
  index: number;
}

function collect(text: string, patterns: RegExp[], out: Hit[], filter?: (sentence: string, index: number, match: string) => boolean): void {
  for (const re of patterns) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    let n = 0;
    while ((m = re.exec(text)) && n++ < 5) {
      const sentence = sentenceAt(text, m.index, m.index + m[0].length);
      if (NEUTRAL_RE.test(sentence) && !/\bno |\bnot |n['’]t\b|unable|cannot/i.test(sentence.replace(NEUTRAL_RE, ''))) continue;
      if (filter && !filter(sentence, m.index, m[0])) continue;
      out.push({ sentence, index: m.index });
    }
  }
}

function uniqueSentences(hits: Hit[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const h of hits.sort((a, b) => a.index - b.index)) {
    const k = h.sentence.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(h.sentence);
  }
  return out;
}

/** Scan text for explicit sponsorship statements. */
export function scanVisaStatements(text: string): { negative: string[]; positive: string[] } {
  if (!text || !QUICK_RE.test(text)) return { negative: [], positive: [] };
  const neg: Hit[] = [];
  const pos: Hit[] = [];
  collect(text, NEGATIVE, neg, (sentence) => !/\bwith or without (?:\w+ )?sponsorship\b/i.test(sentence));
  const positiveFilter = (needsContext: boolean) => (sentence: string, index: number, match: string) => {
    // A negation shortly before the positive phrase flips it ("not able to offer visa sponsorship",
    // "No visa sponsorship available").
    const lead = text.slice(Math.max(0, index - 45), index);
    const clause = lead.split(/[.;!?\n]/).pop() ?? '';
    if (NEGATION_BEFORE_RE.test(clause) || /\bno\s+(?:[\w-]+\s+){0,2}$/i.test(clause)) {
      neg.push({ sentence, index });
      return false;
    }
    if (!needsContext) return true;
    // "We can sponsor." / "we can sponsor for the right candidate" are about visas in a job ad;
    // "we sponsor local meetups" is not.
    const tail = text.slice(index + match.length, index + match.length + 50);
    return VISA_CONTEXT_RE.test(sentence) || WEAK_TAIL_RE.test(tail);
  };
  collect(text, POSITIVE_STRONG, pos, positiveFilter(false));
  collect(text, POSITIVE_WEAK, pos, positiveFilter(true));
  return { negative: uniqueSentences(neg), positive: uniqueSentences(pos) };
}

/**
 * Classify visa sponsorship from the structured flag and the posting text
 * (title + description). Never 'offered' when any explicit negative exists.
 */
export function detectVisa(text: string, structured?: boolean | null): VisaInfo {
  const { negative, positive } = scanVisaStatements(text);
  const all = () => {
    const seen = new Set(negative.map((s) => s.toLowerCase()));
    return [...negative, ...positive.filter((s) => !seen.has(s.toLowerCase()))].slice(0, MAX_EVIDENCE);
  };
  if (structured === false) {
    return { status: 'not_offered', evidence: all(), origin: 'structured' };
  }
  if (negative.length) {
    // Explicit negative (or a conflict with a structured/text positive) is never 'offered'.
    return { status: 'not_offered', evidence: all(), origin: 'description' };
  }
  if (structured === true) {
    return { status: 'offered', evidence: positive.slice(0, MAX_EVIDENCE), origin: 'structured' };
  }
  if (positive.length) {
    return { status: 'offered', evidence: positive.slice(0, MAX_EVIDENCE), origin: 'description' };
  }
  return { status: 'unknown', evidence: [], origin: null };
}
