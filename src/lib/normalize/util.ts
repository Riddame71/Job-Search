/**
 * Small text helpers shared by the normalization detectors.
 * Pure functions, no dependencies. OWNER: normalization agent (L1b).
 */

/** Safe string coercion: non-strings become '' (null/undefined) or String(v). */
export function str(v: unknown): string {
  if (typeof v === 'string') return v;
  if (v === null || v === undefined) return '';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return '';
}

/** Collapse all whitespace runs to single spaces and trim. */
export function collapseWs(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/** Clip to `max` characters, ending with an ellipsis when shortened (prefers a word boundary). */
export function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).trimEnd()}…`;
}

/** Case-insensitive de-duplication preserving first occurrence and order. */
export function uniqCi(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const k = v.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out;
}

const SENTENCE_END = /[.!?]/;

/**
 * The sentence (or line) of `text` containing the match at [start, end).
 * Sentence boundaries are newlines and `.`/`!`/`?` followed by whitespace.
 * Long sentences are trimmed to a window around the match so the result is
 * always <= `max` characters.
 */
export function sentenceAt(text: string, start: number, end: number, max = 240): string {
  let s = start;
  while (s > 0) {
    const ch = text[s - 1];
    if (ch === '\n') break;
    if (SENTENCE_END.test(ch) && s < text.length && /\s/.test(text[s] ?? '') && !isAbbrevBefore(text, s - 1)) break;
    s--;
    if (start - s > 600) break;
  }
  let e = end;
  while (e < text.length) {
    const ch = text[e];
    if (ch === '\n') break;
    if (SENTENCE_END.test(ch) && (e + 1 >= text.length || /\s/.test(text[e + 1])) && !isAbbrevBefore(text, e)) {
      e++;
      break;
    }
    e++;
    if (e - end > 600) break;
  }
  let sentence = text.slice(s, e).replace(/\s+/g, ' ').trim();
  sentence = sentence.replace(/^[•●▪◦‣∙·*\-–—\s]+/, '');
  if (sentence.length <= max) return sentence;
  // Window around the match.
  const relStart = Math.max(0, start - s);
  const half = Math.floor((max - 2) / 2);
  const from = Math.max(0, relStart - half);
  const raw = text.slice(s, e).replace(/\s+/g, ' ');
  const piece = raw.slice(from, from + max - 2).trim();
  return `${from > 0 ? '…' : ''}${piece}${from + max - 2 < raw.length ? '…' : ''}`.slice(0, max);
}

/** True when the '.' at `i` most likely ends an abbreviation ("e.g.", "U.S.", "Inc."), not a sentence. */
function isAbbrevBefore(text: string, i: number): boolean {
  if (text[i] !== '.') return false;
  const before = text.slice(Math.max(0, i - 5), i);
  return /(?:\b[A-Za-z]|\be\.g|\bi\.e|\betc|\bInc|\bLtd|\bvs|\bapprox|\bincl|\bSr|\bJr|\bDr|\bMr|\bMs|\bNo)$/.test(before);
}

/** Escape a string for literal use inside a RegExp. */
export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Run `fn`, returning `fallback` if it throws (keeps normalizeJob total). */
export function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}
