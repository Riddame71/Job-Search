/**
 * Title matching shared by the server prefilter, ATS adapters (fan-out
 * pre-filtering) and the client relevance engine.
 * OWNER: search-engine agent (L2).
 *
 * Both sides are normalized by `tokenizeTitle()` (case, diacritics, gender
 * markers, abbreviations Sr→senior / Mgr→manager / VP→vice president,
 * contextual PM, compounds, plural stemming). Match kinds and scores:
 *
 *   exact    1.0    same tokens                       "Sr. Product Manager" ~ "Senior Product Manager"
 *   phrase   ~0.9   query tokens contiguous           "Senior Product Manager", "Product Manager, Payments"
 *   phrase   ~0.85  across a coordination             "Product and Program Manager", "UX/UI Designer"
 *   core     ~0.8   core contiguous + level elsewhere  query "Senior PM…" ~ "Product Manager, Senior"
 *   tokens   ~0.7   inverted / segmented title        "Manager, Product", "Head of Product" (query "Product Head")
 *   related  ~0.5   related title (opts.related)      "Product Owner" for "Product Manager"
 *
 * Precision rules: no -ing/-ion stemming ("Production Manager" ≠ "Product
 * Manager"); tokens must be contiguous inside one segment, so "Product
 * Marketing Manager" does not match "Product Manager"; in inverted titles the
 * qualifier must end its segment (or be followed by neutral words such as
 * "management"), so "Manager, Product Marketing" does not match either.
 *
 * Client-safe. Results are memoized per (query, title).
 */
import { LEVEL_TOKENS, NEUTRAL_SUFFIX_TOKENS, tokenizeTitle, type TitleTokens } from './normalize-title';
import { relatedTitlesFor } from './titles';

export interface TitleMatchOptions {
  related: boolean;
  exact: boolean;
}

export type TitleMatchKind = 'exact' | 'phrase' | 'core' | 'tokens' | 'related';

export interface TitleMatchDetail {
  /** 0 = no match … 1 = exact. 1 with kind null = no title constraint (no query titles). */
  score: number;
  kind: TitleMatchKind | null;
  /** The query (or related) title that produced the best score. */
  matched: string | null;
}

/** A compiled multi-title matcher (memoizes per job title). */
export type TitleMatcher = (jobTitle: string) => TitleMatchDetail;

interface CompiledTitle {
  source: string;
  tokens: string[];
  /** Tokens without level words. */
  core: string[];
  /** Level words the job title must contain ("senior"). */
  levels: string[];
}

interface CompiledRelated {
  source: string;
  tokens: string[];
  /** Level words inherited from the user's query (e.g. "Senior …"). */
  levels: string[];
}

const NO_MATCH: TitleMatchDetail = { score: 0, kind: null, matched: null };
const NO_CONSTRAINT: TitleMatchDetail = { score: 1, kind: null, matched: null };

/* ------------------------------------------------------------------ */
/* Sequence helpers                                                    */
/* ------------------------------------------------------------------ */

function seqAt(hay: string[], needle: string[], at: number): boolean {
  if (at < 0 || at + needle.length > hay.length) return false;
  for (let k = 0; k < needle.length; k++) if (hay[at + k] !== needle[k]) return false;
  return true;
}

/** Index of `needle` as a contiguous run inside `hay`, else -1. */
function indexOfSeq(hay: string[], needle: string[], from = 0): number {
  if (!needle.length) return -1;
  const first = needle[0];
  for (let i = from; i + needle.length <= hay.length; i++) {
    if (hay[i] === first && seqAt(hay, needle, i)) return i;
  }
  return -1;
}

const CONJUNCTIONS = new Set(['and', 'or']);

/**
 * Contiguous match allowing one coordination inside the needle:
 * "product and program manager" contains "product manager".
 */
function containsWithCoordination(hay: string[], needle: string[]): boolean {
  const n = needle.length;
  if (n < 2 || hay.length < n + 2) return false;
  for (let split = 1; split < n; split++) {
    const head = needle.slice(0, split);
    const tail = needle.slice(split);
    let i = indexOfSeq(hay, head);
    while (i !== -1) {
      const conj = i + split;
      if (CONJUNCTIONS.has(hay[conj]) && conj + 1 < hay.length && seqAt(hay, tail, conj + 2)) return true;
      i = indexOfSeq(hay, head, i + 1);
    }
  }
  return false;
}

/** The qualifier chunk ends its segment, or is followed only by neutral/level words. */
function qualifierIn(segment: string[], chunk: string[]): boolean {
  let i = indexOfSeq(segment, chunk);
  while (i !== -1) {
    let ok = true;
    for (let k = i + chunk.length; k < segment.length; k++) {
      const t = segment[k];
      if (!NEUTRAL_SUFFIX_TOKENS.has(t) && !LEVEL_TOKENS.has(t)) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
    i = indexOfSeq(segment, chunk, i + 1);
  }
  return false;
}

/**
 * Inverted / segmented titles: the core splits into a qualifier part and a head
 * part found in two different segments ("Manager, Product" ~ "product manager").
 */
function invertedMatch(title: TitleTokens, core: string[]): boolean {
  if (core.length < 2) return false;
  const segs = title.inversionSegments;
  if (segs.length < 2) return false;
  for (let split = 1; split < core.length; split++) {
    const qualifier = core.slice(0, split);
    const head = core.slice(split);
    for (let b = 0; b < segs.length; b++) {
      if (indexOfSeq(segs[b], head) === -1) continue;
      for (let a = 0; a < segs.length; a++) {
        if (a !== b && qualifierIn(segs[a], qualifier)) return true;
      }
    }
  }
  return false;
}

function hasAll(set: Set<string>, words: string[]): boolean {
  for (const w of words) if (!set.has(w)) return false;
  return true;
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Small penalty for extra words so "Product Manager" ranks above "Product Manager, Payments Platform". */
function extraPenalty(titleLen: number, queryLen: number): number {
  return Math.min(0.08, 0.015 * Math.max(0, titleLen - queryLen));
}

/* ------------------------------------------------------------------ */
/* Scoring                                                             */
/* ------------------------------------------------------------------ */

function scoreTitle(title: TitleTokens, q: CompiledTitle, exact: boolean): { score: number; kind: TitleMatchKind | null } {
  const toks = title.tokens;
  if (!toks.length || !q.tokens.length) return { score: 0, kind: null };
  // Every match kind needs all core tokens, so a missing first core token is a fast reject.
  if (!title.set.has(q.core[0])) return { score: 0, kind: null };
  const pen = extraPenalty(toks.length, q.tokens.length);
  if (arraysEqual(toks, q.tokens)) return { score: 1, kind: 'exact' };
  if (indexOfSeq(toks, q.tokens) !== -1) return { score: 0.9 - pen, kind: 'phrase' };
  if (exact) return { score: 0, kind: null };
  if (containsWithCoordination(toks, q.tokens)) return { score: 0.85 - pen, kind: 'phrase' };
  if (!q.core.length || !hasAll(title.set, q.core)) return { score: 0, kind: null };
  if (q.levels.length) {
    if (!hasAll(title.set, q.levels)) return { score: 0, kind: null };
    if (indexOfSeq(toks, q.core) !== -1 || containsWithCoordination(toks, q.core)) {
      return { score: 0.8 - pen, kind: 'core' };
    }
  }
  if (invertedMatch(title, q.core)) return { score: 0.7 - pen, kind: 'tokens' };
  return { score: 0, kind: null };
}

function scoreRelated(title: TitleTokens, r: CompiledRelated): number {
  const toks = title.tokens;
  if (!r.tokens.length || !title.set.has(r.tokens[0])) return 0;
  if (r.levels.length && !hasAll(title.set, r.levels)) return 0;
  if (arraysEqual(toks, r.tokens)) return 0.55;
  if (indexOfSeq(toks, r.tokens) !== -1) return 0.5 - extraPenalty(toks.length, r.tokens.length);
  return 0;
}

function compileTitle(source: string): CompiledTitle | null {
  const tokens = tokenizeTitle(source).tokens;
  if (!tokens.length) return null;
  const core = tokens.filter((t) => !LEVEL_TOKENS.has(t));
  const levels = tokens.filter((t) => LEVEL_TOKENS.has(t));
  return { source, tokens, core: core.length ? core : tokens, levels: core.length ? levels : [] };
}

/**
 * Compile query titles once and score many job titles quickly.
 * Empty query → every title gets `{ score: 1, kind: null }` (no constraint).
 */
export function compileTitleMatcher(queryTitles: string[], opts: TitleMatchOptions): TitleMatcher {
  const compiled: CompiledTitle[] = [];
  const seenKeys = new Set<string>();
  for (const q of queryTitles) {
    const c = typeof q === 'string' ? compileTitle(q.trim()) : null;
    if (!c) continue;
    const key = c.tokens.join(' ');
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    compiled.push(c);
  }
  if (!compiled.length) return () => NO_CONSTRAINT;

  const related: CompiledRelated[] = [];
  if (opts.related && !opts.exact) {
    const relKeys = new Set(seenKeys);
    for (const c of compiled) {
      // Exact family first; else the family of the title without level words
      // ("Senior Product Manager" → product manager family, requiring "senior").
      let list = relatedTitlesFor(c.source);
      let levels: string[] = [];
      if (!list.length && c.levels.length) {
        list = relatedTitlesFor(c.core.join(' '));
        levels = c.levels;
      }
      for (const r of list) {
        const tokens = tokenizeTitle(r).tokens;
        const key = tokens.join(' ');
        if (!tokens.length || relKeys.has(key)) continue;
        relKeys.add(key);
        related.push({ source: r, tokens, levels });
      }
    }
  }

  const cache = new Map<string, TitleMatchDetail>();
  return (jobTitle: string): TitleMatchDetail => {
    const hit = cache.get(jobTitle);
    if (hit) return hit;
    const title = tokenizeTitle(jobTitle ?? '');
    let best: TitleMatchDetail = NO_MATCH;
    for (const c of compiled) {
      const r = scoreTitle(title, c, opts.exact);
      if (r.score > best.score) best = { score: r.score, kind: r.kind, matched: c.source };
      if (best.score >= 1) break;
    }
    if (best.score < 0.55) {
      for (const r of related) {
        const s = scoreRelated(title, r);
        if (s > best.score) best = { score: s, kind: 'related', matched: r.source };
      }
    }
    if (cache.size > 20_000) cache.clear();
    cache.set(jobTitle, best);
    return best;
  };
}

const matcherCache = new Map<string, TitleMatcher>();

/** Memoized matcher for a query (shared across calls with the same titles/options). */
export function getTitleMatcher(queryTitles: string[], opts: TitleMatchOptions): TitleMatcher {
  const key = `${opts.related ? 1 : 0}${opts.exact ? 1 : 0}|${queryTitles.join('\u0002')}`;
  let m = matcherCache.get(key);
  if (!m) {
    m = compileTitleMatcher(queryTitles, opts);
    if (matcherCache.size >= 64) matcherCache.clear();
    matcherCache.set(key, m);
  }
  return m;
}

/** Detailed best match of a job title against the query titles. */
export function titleMatchDetail(jobTitle: string, queryTitles: string[], opts: TitleMatchOptions): TitleMatchDetail {
  return getTitleMatcher(queryTitles, opts)(jobTitle);
}

/**
 * 0 = no match; 1 = exact title; ~0.9 phrase contained; ~0.7 all tokens (any order,
 * stemmed, abbreviations expanded: Sr→Senior, Mgr→Manager); ~0.5 related title.
 * No query titles → 1 (no constraint).
 */
export function titleMatchScore(jobTitle: string, queryTitles: string[], opts: TitleMatchOptions): number {
  return getTitleMatcher(queryTitles, opts)(jobTitle).score;
}
