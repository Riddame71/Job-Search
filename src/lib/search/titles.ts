/**
 * Job-title dictionary, synonyms/related titles and autocomplete.
 * OWNER: search-engine agent (L2).  TEMPORARY STUB.
 */
export interface TitleSuggestion {
  title: string;
  kind: 'history' | 'dictionary' | 'related' | 'custom';
  /** For 'related': the title it relates to. */
  relatedTo?: string;
}

/** Common international job titles (several hundred). */
export const JOB_TITLES: string[] = [];

/** Canonical title (lowercase) → related titles (e.g. 'product manager' → ['product lead', 'product owner', ...]). */
export const RELATED_TITLES: Record<string, string[]> = {};

/** Expand user titles with related titles (only when related=true). Deduplicated, original first. */
export function expandTitles(titles: string[], related: boolean): string[] {
  void related;
  return titles;
}

/** Autocomplete: history first, then dictionary prefix/infix matches, then related titles. */
export function suggestTitles(q: string, history: string[], limit = 8): TitleSuggestion[] {
  void q; void history; void limit;
  return [];
}
