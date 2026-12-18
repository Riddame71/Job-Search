/**
 * Tiny, dependency-free text helpers shared by every geo module (client-safe).
 * OWNER: geo agent (L1a).
 */

const SPECIAL_LETTERS: Record<string, string> = {
  ß: 'ss', ẞ: 'ss', æ: 'ae', Æ: 'ae', ø: 'o', Ø: 'o', œ: 'oe', Œ: 'oe', ł: 'l', Ł: 'l',
  đ: 'd', Đ: 'd', ð: 'd', Ð: 'd', þ: 'th', Þ: 'th', ı: 'i', ŋ: 'n', ħ: 'h', Ħ: 'h',
};
const SPECIAL_RE = /[ßẞæÆøØœŒłŁđĐðÐþÞıŋħĦ]/g;
const COMBINING_RE = /[\u0300-\u036f]/g;
const APOSTROPHE_RE = /['’‘`´ʻʼ]/g;
const NON_ALNUM_RE = /[^a-z0-9]+/g;

/**
 * Accent/case/punctuation-insensitive key: "München" → "munchen",
 * "Saint-Denis" → "saint denis", "U.S.A." → "u s a", "Xi'an" → "xian".
 * Every index and every lookup in the geo modules goes through this function.
 */
export function fold(s: string): string {
  if (!s) return '';
  let t = s;
  // Fast path: plain ASCII needs no Unicode normalisation.
  // eslint-disable-next-line no-control-regex
  if (/[^\u0000-\u007f]/.test(t)) {
    t = t.normalize('NFD').replace(COMBINING_RE, '').replace(SPECIAL_RE, (c) => SPECIAL_LETTERS[c] ?? c);
  }
  return t.toLowerCase().replace(APOSTROPHE_RE, '').replace(NON_ALNUM_RE, ' ').trim();
}

/** URL/id-safe slug: "Orange County" → "orange-county". */
export function slugify(s: string): string {
  return fold(s).replace(/ /g, '-');
}

/** True when the string only uses Latin script letters (plus spaces/punctuation/digits). */
export function isLatinScript(s: string): boolean {
  // Basic Latin, Latin-1 Supplement, Latin Extended-A/B, IPA ext., Latin Extended Additional, combining marks.
  return /^[\u0000-\u024f\u0250-\u02af\u0300-\u036f\u1e00-\u1eff\u2018\u2019\u02bb\u02bc]*$/.test(s);
}

/** Escape a literal for use inside a RegExp. */
export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
