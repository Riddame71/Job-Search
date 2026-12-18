/**
 * Boolean query: AND / OR / NOT / "exact phrase" / parentheses, implicit AND.
 * Example: "Product Manager" AND SaaS NOT Internship
 * OWNER: search-engine agent (L2).
 *
 * Grammar (precedence NOT > AND > OR):
 *   or      := and ( OR and )*
 *   and     := not ( [AND] not )*          (adjacent terms = implicit AND)
 *   not     := ( NOT | "-" ) not | primary
 *   primary := "(" or ")" | "phrase" | term
 *
 * Operators are case-insensitive (`and`/`AND`, also `&&`, `||`); quote a word
 * to search for it literally ("or"). `term*` is a prefix wildcard. Terms match
 * on word boundaries ("AI" does not match "maintain"). Parse errors are
 * returned, never thrown. Client-safe.
 */
export type BoolNode =
  | { type: 'term'; value: string; phrase: boolean }
  | { type: 'and'; children: BoolNode[] }
  | { type: 'or'; children: BoolNode[] }
  | { type: 'not'; child: BoolNode };

export type ParseResult = { ok: true; node: BoolNode | null } | { ok: false; error: string };

type Token =
  | { kind: 'and' | 'or' | 'not' | 'lparen' | 'rparen' | 'minus'; pos: number }
  | { kind: 'term'; value: string; phrase: boolean; pos: number };

class BoolParseError extends Error {}

const MAX_QUERY_LENGTH = 2000;
const MAX_DEPTH = 40;

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = input.length;
  while (i < n) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen', pos: i++ });
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen', pos: i++ });
      continue;
    }
    if (ch === '"' || ch === '“' || ch === '”') {
      const start = i;
      i++;
      let value = '';
      while (i < n && input[i] !== '"' && input[i] !== '”' && input[i] !== '“') value += input[i++];
      if (i >= n) throw new BoolParseError('Missing closing quote (")');
      i++; // closing quote
      const clean = value.trim().replace(/\s+/g, ' ').toLowerCase();
      if (!clean) throw new BoolParseError('Empty quotes ("")');
      tokens.push({ kind: 'term', value: clean, phrase: true, pos: start });
      continue;
    }
    if ((ch === '-' || ch === '!') && i + 1 < n && !/\s/.test(input[i + 1]) && (tokens.length === 0 || isBoundaryBefore(input, i))) {
      tokens.push({ kind: 'minus', pos: i++ });
      continue;
    }
    // Bare word: up to whitespace, parenthesis or quote.
    const start = i;
    let word = '';
    while (i < n && !/\s/.test(input[i]) && input[i] !== '(' && input[i] !== ')' && input[i] !== '"' && input[i] !== '“' && input[i] !== '”') {
      word += input[i++];
    }
    const upper = word.toUpperCase();
    if (upper === 'AND' || word === '&&' || word === '&') tokens.push({ kind: 'and', pos: start });
    else if (upper === 'OR' || word === '||' || word === '|') tokens.push({ kind: 'or', pos: start });
    else if (upper === 'NOT') tokens.push({ kind: 'not', pos: start });
    // Punctuation-only words (a spaced " - ", "…") carry no searchable content.
    else if (/[\p{L}\p{N}]/u.test(word)) tokens.push({ kind: 'term', value: word.toLowerCase(), phrase: false, pos: start });
  }
  return tokens;
}

/** "-" starts a negation only at the start of a word (not inside "e-commerce"). */
function isBoundaryBefore(input: string, i: number): boolean {
  return i === 0 || /[\s(]/.test(input[i - 1]);
}

class Parser {
  private i = 0;
  private depth = 0;
  constructor(private readonly tokens: Token[]) {}

  parse(): BoolNode | null {
    if (!this.tokens.length) return null;
    const node = this.parseOr();
    if (this.i < this.tokens.length) {
      const t = this.tokens[this.i];
      if (t.kind === 'rparen') throw new BoolParseError('Unexpected ")" — check your parentheses');
      throw new BoolParseError('Unexpected input in boolean query');
    }
    return node;
  }

  private peek(): Token | undefined {
    return this.tokens[this.i];
  }

  private parseOr(): BoolNode {
    const children = [this.parseAnd()];
    while (this.peek()?.kind === 'or') {
      this.i++;
      if (!this.startsOperand(this.peek())) throw new BoolParseError('Expected a term after OR');
      children.push(this.parseAnd());
    }
    return children.length === 1 ? children[0] : flatten('or', children);
  }

  private parseAnd(): BoolNode {
    const children = [this.parseNot()];
    for (;;) {
      const t = this.peek();
      if (t?.kind === 'and') {
        this.i++;
        if (!this.startsOperand(this.peek())) throw new BoolParseError('Expected a term after AND');
        children.push(this.parseNot());
      } else if (this.startsOperand(t)) {
        children.push(this.parseNot()); // implicit AND
      } else {
        break;
      }
    }
    return children.length === 1 ? children[0] : flatten('and', children);
  }

  private parseNot(): BoolNode {
    const t = this.peek();
    if (t?.kind === 'not' || t?.kind === 'minus') {
      this.i++;
      if (!this.startsOperand(this.peek())) throw new BoolParseError('Expected a term after NOT');
      return { type: 'not', child: this.parseNot() };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): BoolNode {
    const t = this.peek();
    if (!t) throw new BoolParseError('Unexpected end of boolean query');
    if (t.kind === 'term') {
      this.i++;
      return { type: 'term', value: t.value, phrase: t.phrase };
    }
    if (t.kind === 'lparen') {
      this.i++;
      if (this.peek()?.kind === 'rparen') throw new BoolParseError('Empty parentheses');
      if (++this.depth > MAX_DEPTH) throw new BoolParseError('Boolean query is nested too deeply');
      const inner = this.parseOr();
      this.depth--;
      if (this.peek()?.kind !== 'rparen') throw new BoolParseError('Missing closing parenthesis ")"');
      this.i++;
      return inner;
    }
    if (t.kind === 'rparen') throw new BoolParseError('Unexpected ")" — check your parentheses');
    if (t.kind === 'and' || t.kind === 'or') throw new BoolParseError(`Unexpected ${t.kind.toUpperCase()} — add a term before it`);
    throw new BoolParseError('Unexpected input in boolean query');
  }

  private startsOperand(t: Token | undefined): boolean {
    return !!t && (t.kind === 'term' || t.kind === 'lparen' || t.kind === 'not' || t.kind === 'minus');
  }
}

function flatten(type: 'and' | 'or', children: BoolNode[]): BoolNode {
  const out: BoolNode[] = [];
  for (const c of children) {
    if (c.type === type) out.push(...c.children);
    else out.push(c);
  }
  return { type, children: out };
}

export function parseBooleanQuery(input: string): ParseResult {
  const text = (input ?? '').trim();
  if (!text) return { ok: true, node: null };
  if (text.length > MAX_QUERY_LENGTH) return { ok: false, error: `Boolean query is too long (max ${MAX_QUERY_LENGTH} characters)` };
  try {
    const tokens = tokenize(text);
    return { ok: true, node: new Parser(tokens).parse() };
  } catch (err) {
    if (err instanceof BoolParseError) return { ok: false, error: err.message };
    return { ok: false, error: 'Invalid boolean query' };
  }
}

/* ------------------------------------------------------------------ */
/* Matching                                                            */
/* ------------------------------------------------------------------ */

function isWordChar(ch: string | undefined): boolean {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  if ((c >= 97 && c <= 122) || (c >= 48 && c <= 57)) return true; // a-z 0-9
  if (c < 128) return false;
  return /[\p{L}\p{N}]/u.test(ch);
}

/**
 * Word-boundary search of an already-lowercased needle in lowercased text.
 * Boundaries are only enforced on sides where the needle starts/ends with a
 * letter or digit, so ".net" matches "asp.net" and "c++" matches "c++,".
 * `prefix` = no right boundary (wildcard "manag*").
 */
export function containsTerm(lowerText: string, needle: string, prefix = false): boolean {
  if (!needle) return true;
  const checkLeft = isWordChar(needle[0]);
  const checkRight = !prefix && isWordChar(needle[needle.length - 1]);
  let from = 0;
  for (;;) {
    const i = lowerText.indexOf(needle, from);
    if (i === -1) return false;
    const leftOk = !checkLeft || !isWordChar(lowerText[i - 1]);
    const rightOk = !checkRight || !isWordChar(lowerText[i + needle.length]);
    if (leftOk && rightOk) return true;
    from = i + 1;
  }
}

/** Compiled matcher for one term or phrase; phrases tolerate any whitespace between words. */
export function compileTerm(value: string, phrase: boolean): (lowerText: string) => boolean {
  const clean = value.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!clean) return () => true;
  const prefix = !phrase && clean.length > 1 && clean.endsWith('*');
  const needle = prefix ? clean.slice(0, -1) : clean;
  if (!needle.includes(' ')) return (text) => containsTerm(text, needle, prefix);
  // Multi-word: fast path for single spaces, regex fallback for other whitespace.
  const escaped = needle.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const left = isWordChar(needle[0]) ? '(?<![\\p{L}\\p{N}])' : '';
  const right = isWordChar(needle[needle.length - 1]) ? '(?![\\p{L}\\p{N}])' : '';
  const re = new RegExp(`${left}${escaped.join('\\s+')}${right}`, 'u');
  return (text) => containsTerm(text, needle) || re.test(text);
}

const compiledNodes = new WeakMap<BoolNode, (lowerText: string) => boolean>();

function compileNode(node: BoolNode): (lowerText: string) => boolean {
  const hit = compiledNodes.get(node);
  if (hit) return hit;
  let fn: (lowerText: string) => boolean;
  switch (node.type) {
    case 'term':
      fn = compileTerm(node.value, node.phrase);
      break;
    case 'not': {
      const child = compileNode(node.child);
      fn = (t) => !child(t);
      break;
    }
    case 'and': {
      const children = node.children.map(compileNode);
      fn = (t) => children.every((c) => c(t));
      break;
    }
    case 'or': {
      const children = node.children.map(compileNode);
      fn = (t) => children.some((c) => c(t));
      break;
    }
  }
  compiledNodes.set(node, fn);
  return fn;
}

/** Case-insensitive evaluation against already-lowercased text. */
export function evaluateBoolean(node: BoolNode | null, lowerText: string): boolean {
  if (!node) return true;
  return compileNode(node)(lowerText ?? '');
}

/** Positive (non-negated) terms of a query — used for relevance "keyword hits". */
export function positiveTerms(node: BoolNode | null): { value: string; phrase: boolean }[] {
  const out: { value: string; phrase: boolean }[] = [];
  const walk = (n: BoolNode, negated: boolean) => {
    if (n.type === 'term') {
      if (!negated) out.push({ value: n.value, phrase: n.phrase });
    } else if (n.type === 'not') {
      walk(n.child, !negated);
    } else {
      for (const c of n.children) walk(c, negated);
    }
  };
  if (node) walk(node, false);
  return out;
}
