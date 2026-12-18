/**
 * Boolean query: AND / OR / NOT / "exact phrase" / parentheses, implicit AND.
 * Example: "Product Manager" AND SaaS NOT Internship
 * OWNER: search-engine agent (L2).  TEMPORARY STUB.
 */
export type BoolNode =
  | { type: 'term'; value: string; phrase: boolean }
  | { type: 'and'; children: BoolNode[] }
  | { type: 'or'; children: BoolNode[] }
  | { type: 'not'; child: BoolNode };

export type ParseResult = { ok: true; node: BoolNode | null } | { ok: false; error: string };

export function parseBooleanQuery(input: string): ParseResult {
  void input;
  return { ok: true, node: null };
}

/** Case-insensitive evaluation against already-lowercased text. */
export function evaluateBoolean(node: BoolNode | null, lowerText: string): boolean {
  void node; void lowerText;
  return true;
}
