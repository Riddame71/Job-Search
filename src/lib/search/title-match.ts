/**
 * Title matching shared by server prefilter + client relevance.
 * OWNER: search-engine agent (L2).  TEMPORARY STUB.
 */
export interface TitleMatchOptions {
  related: boolean;
  exact: boolean;
}

/**
 * 0 = no match; 1 = exact title; ~0.9 phrase contained; ~0.7 all tokens (any order,
 * stemmed, abbreviations expanded: Sr→Senior, Mgr→Manager); ~0.5 related title.
 */
export function titleMatchScore(jobTitle: string, queryTitles: string[], opts: TitleMatchOptions): number {
  void jobTitle; void queryTitles; void opts;
  return 1;
}
