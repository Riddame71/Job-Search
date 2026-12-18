/**
 * Education requirements (PRD §6.8): none_required, high_school,
 * associate_degree, bachelor, master, phd. Only explicit mentions count;
 * mentions about benefits ("tuition reimbursement for your master's"), the
 * team ("our PhDs") or studying are ignored. Nothing found → [].
 * OWNER: normalization agent (L1b).
 */
import { EDUCATION_LEVELS, type EducationLevel } from '@/lib/types';
import { sentenceAt } from './util';

/** Combined mentions: "BS/MS", "BSc or MSc", "Bachelor or Master", "BA/MA" (case-sensitive abbreviations). */
const COMBINED_RE = /\b(?:B\.?S\.?c?|B\.?A\.?|B\.?Eng|[Bb]achelor(?:['’]?s)?)\s*(?:\/|or|and|&)\s*(?:M\.?S\.?c?|M\.?A\.?|M\.?Eng|[Mm]aster(?:['’]?s)?)(?![A-Za-z])/g;

const RULES: [EducationLevel, RegExp][] = [
  [
    'none_required',
    /\bno (?:college |university |formal |four-year |4-year )?degree (?:is )?(?:required|necessary|needed)\b|\bdegree (?:is )?not (?:required|necessary|needed|essential)\b|\b(?:a )?degree(?: is)? (?:optional|not a requirement)\b|\b(?:don['’]t|do not|doesn['’]t) (?:need|require) (?:a |any )?(?:college |university )?degree\b|\bwithout a (?:college |university )?degree\b|\bno formal (?:education|qualifications?) (?:is )?(?:required|necessary|needed)\b|\bkein (?:abgeschlossenes )?studium (?:erforderlich|notwendig)\b|\bsans diplôme\b/gi,
  ],
  ['high_school', /\bhigh[- ]school (?:diploma|degree|education|graduate|or (?:ged|equivalent))\b|\bsecondary (?:school|education) (?:diploma|certificate|completion)\b|\bmatric(?:ulation)? certificate\b|\bmittlere reife\b|\babitur\b|\bbaccalauréat\b/gi],
  // Case-sensitive: "a level of …" / "aged" must not match.
  ['high_school', /\bGED\b|\bA[- ]Levels?\b|\bA-levels?\b|\bGCSEs?\b/g],
  ['associate_degree', /\bassociate['’]?s? degree\b|\bassociate of (?:arts|science|applied science)\b|\b(?:2|two)[- ]year (?:college )?degree\b|\bHND\b|\bfoundation degree\b/gi],
  [
    'bachelor',
    /\bbachelor['’]?s?\b|\bb\.?\s?sc\.?(?=[\s,)/]|$)|\bb\.s\.(?=\s|,)|\bBS (?:degree|in)\b|\bb\.a\.(?=\s|,)|\bBA (?:degree|in)\b|\bb\.?\s?eng\b|\bbeng\b|\bb\.?\s?tech\b|\bundergraduate degree\b|\b(?:university|college|4[- ]year|four[- ]year|tertiary) degree\b|(?<!(?:master['’]?s?|masters|doctoral|associate['’]?s?|advanced|graduate|postgraduate|phd|ph\.d\.?|mba)\s)\bdegree in\b|\bdegree-level\b|\bdegree (?:educated|qualified)\b|\bhochschulabschluss\b|\babgeschlossenes studium\b|\bstudium (?:der|im bereich|in)\b|\blicence (?:en|professionnelle)\b|\bbac\s?\+\s?[34]\b|\blicenciatura\b|\bgrado universitario\b/gi,
  ],
  [
    'master',
    /\bmaster['’]s\b|\bmasters? (?:degree|of (?:science|arts|business|engineering|laws|public|computer|fine|education))\b|\bmasters? in\b|\bm\.?\s?sc\.?(?=[\s,)/]|$)|\bm\.s\.(?=\s|,)|\bMS (?:degree|in)\b|\bm\.a\.(?=\s|,)|\bMBA\b|\bm\.?\s?eng\b|\bmeng\b|\bpostgraduate degree\b|\bgraduate degree\b|\badvanced degree\b|\bmaster-level\b|\bdiplom(?:-ingenieur)?\b|\bbac\s?\+\s?5\b|\bmáster\b|\bmaestría\b/gi,
  ],
  ['bachelor', COMBINED_RE],
  ['master', COMBINED_RE],
  ['phd', /\bph\.?\s?d\.?(?![a-z])|\bdoctorate\b|\bdoctoral degree\b|\bd\.?phil\b|\bdoctor of philosophy\b|\bdoctorat\b|\bdoctorado\b/gi],
];

/** Sentences about benefits, the team or studying — not a requirement for the candidate. */
const NON_REQUIREMENT_RE =
  /\b(?:tuition|reimburse\w*|scholarships?|sponsor (?:your|a|an)|support (?:you|your)|pursue|pursuing|studying|currently enrolled|we(?:['’]ll| will) pay|our (?:team|founders|engineers|scientists|staff)|team of|alumni|phds on|interns? (?:who|currently)|education budget|learning budget)\b/i;

/** Detect explicit education requirements. Returns levels in canonical order. */
export function detectEducation(text: string): { levels: EducationLevel[]; evidence: string[] } {
  if (!text) return { levels: [], evidence: [] };
  const body = text.length > 20_000 ? text.slice(0, 20_000) : text;
  if (!/degree|bachelor|master|ph\.?\s?d|doctor|diploma|school|ged|levels?|gcse|b\.?sc|m\.?sc|mba|b\.?s\.|m\.?s\.|b\.?a\.|\b[bm]s\b|\b[bm]a\b|beng|meng|btech|hnd|studium|abitur|licence|bac|universit|college/i.test(body)) {
    return { levels: [], evidence: [] };
  }
  const found = new Set<EducationLevel>();
  const evidence: string[] = [];
  for (const [level, re] of RULES) {
    if (found.has(level)) continue;
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    let n = 0;
    while ((m = re.exec(body)) && n++ < 6) {
      const sentence = sentenceAt(body, m.index, m.index + m[0].length);
      if (level !== 'none_required' && NON_REQUIREMENT_RE.test(sentence)) continue;
      // "MS Office", "MS Excel" are not degrees.
      if (/^MS /.test(m[0]) && /\bMS (?:office|excel|word|teams|project|access|sql)\b/i.test(body.slice(m.index, m.index + 12))) continue;
      found.add(level);
      if (evidence.length < 3 && !evidence.includes(sentence)) evidence.push(sentence);
      break;
    }
  }
  return { levels: EDUCATION_LEVELS.filter((l) => found.has(l)), evidence };
}
