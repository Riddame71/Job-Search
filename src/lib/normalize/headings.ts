/**
 * Section-heading classifier shared by textToHtml (plain-text heading
 * detection) and sections.ts (structured extraction).
 * OWNER: normalization agent (L1b).
 */

export type SectionKey = 'responsibilities' | 'requirements' | 'preferred' | 'benefits' | 'about';

/*
 * Rules are tested in order; the first match wins. Order matters:
 * "Preferred qualifications" must hit `preferred` before `requirements`,
 * "About you" must hit `requirements` and "About the role" `responsibilities`
 * before the generic "About <Company>" rule.
 */
const RULES: [SectionKey, RegExp][] = [
  [
    'preferred',
    /^(?:nice[- ]to[- ]haves?|(?:it(?:['’]s| is| would be) )?(?:a )?(?:big |huge )?plus(?:es)?|bonus points?|bonus skills|preferred|desir(?:able|ed)|good[- ]to[- ]haves?|extra (?:credit|points)|would be (?:great|nice|a plus)|even better if|ideally|additional (?:preferred )?(?:qualifications|skills)|optional|wünschenswert|von vorteil|idealerweise|atouts?|serait un plus|deseable)\b|\b(?:nice[- ]to[- ]haves?|preferred (?:qualifications|skills|experience|requirements)|bonus points)\b/i,
  ],
  [
    'requirements',
    /^(?:(?:key |job |minimum |basic |essential |core |technical |required |must[- ]have )?(?:requirements|qualifications|skills|competencies|criteria)|what you(?:['’]ll| will)? (?:bring|need|have)|what (?:we(?:['’]re| are)|we) (?:looking for|look for|need)|who (?:you are|we(?:['’]re| are) looking for)|about you|you(?:['’]ll| will)? (?:have|bring|are|need)|must[- ]haves?|must have|essentials?|(?:the )?ideal candidate|your (?:profile|skills|experience|background|qualifications)|profile|experience|education|ihr profil|dein profil|was (?:du|sie) mitbring(?:st|en)|anforderungen|qualifikationen|votre profil|profil recherché|requisitos|perfil)\b|\b(?:requirements|qualifications|skills (?:(?:&|and) )?(?:experience|qualifications)|experience (?:(?:&|and) )?(?:skills|qualifications))\b/i,
  ],
  [
    'responsibilities',
    /^(?:(?:key |main |your |job |role |primary |core )?(?:responsibilities|duties|tasks|accountabilities)|duties (?:&|and) responsibilities|what you(?:['’]ll| will) (?:do|be doing|work on|achieve|own)|what you(?:['’]ll| will) be working on|your (?:role|mission|impact|day[- ]to[- ]day)|the (?:role|job|position|opportunity|mission)|about (?:the|this) (?:role|job|position|opportunity)|(?:role|position|job) (?:overview|summary|description)|in this role(?: you will)?|day[- ]to[- ]day|a day in the life|what the job involves|deine aufgaben|ihre aufgaben|aufgaben|vos missions|missions?|responsabilidades|funciones)\b|\b(?:responsibilities|duties)\b/i,
  ],
  [
    'benefits',
    /^(?:benefits|perks|what we (?:offer|provide)|we offer|our offer|why (?:join|work (?:with|for)) us|why join|why you['’]ll love (?:it|working here|us)|what['’]s in it for you|what you(?:['’]ll)? get|(?:compensation|salary) (?:&|and) benefits|compensation(?: package)?|total rewards|rewards|wir bieten|was wir bieten|unser angebot|deine benefits|avantages|ce que nous offrons|nous offrons|beneficios|ofrecemos)\b|\b(?:benefits|perks)\b/i,
  ],
  [
    'about',
    /^(?:about us|about the (?:company|team|business)|about our (?:company|team)|who we are|our (?:story|mission|company|team)|company (?:description|overview|profile)|the company|the team|über uns|wer wir sind|qui sommes[- ]nous|à propos|sobre nosotros|quiénes somos|about [\p{Lu}0-9][\p{L}0-9&.'’-]*(?: [\p{L}0-9&.'’-]+){0,3})$/iu,
  ],
];

/** Strip decorations around a heading: bullets, numbering, emoji, trailing colon. */
export function cleanHeading(raw: string): string {
  return raw
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/^\d{1,2}[.)]\s*/, '')
    .replace(/[\s:：\-–—|]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Classify a heading text into a section, or null when it is not one of the
 * known sections (callers treat unknown headings as section terminators).
 */
export function classifyHeading(raw: string): SectionKey | null {
  const h = cleanHeading(raw);
  if (!h || h.length > 80) return null;
  for (const [key, re] of RULES) if (re.test(h)) return key;
  return null;
}
