import { describe, expect, it } from 'vitest';
import { compileTerm, containsTerm, evaluateBoolean, parseBooleanQuery, positiveTerms, type BoolNode } from './boolean';

function parse(q: string): BoolNode | null {
  const r = parseBooleanQuery(q);
  if (!r.ok) throw new Error(`unexpected parse error: ${r.error}`);
  return r.node;
}

function matches(q: string, text: string): boolean {
  return evaluateBoolean(parse(q), text.toLowerCase());
}

describe('parseBooleanQuery', () => {
  it('empty input → null node', () => {
    expect(parseBooleanQuery('')).toEqual({ ok: true, node: null });
    expect(parseBooleanQuery('   ')).toEqual({ ok: true, node: null });
  });

  it('parses the PRD example', () => {
    expect(parse('"Product Manager" AND SaaS NOT Internship')).toEqual({
      type: 'and',
      children: [
        { type: 'term', value: 'product manager', phrase: true },
        { type: 'term', value: 'saas', phrase: false },
        { type: 'not', child: { type: 'term', value: 'internship', phrase: false } },
      ],
    });
  });

  it('precedence NOT > AND > OR', () => {
    expect(parse('a OR b AND c')).toEqual({
      type: 'or',
      children: [
        { type: 'term', value: 'a', phrase: false },
        { type: 'and', children: [{ type: 'term', value: 'b', phrase: false }, { type: 'term', value: 'c', phrase: false }] },
      ],
    });
    expect(parse('NOT a AND b')).toEqual({
      type: 'and',
      children: [{ type: 'not', child: { type: 'term', value: 'a', phrase: false } }, { type: 'term', value: 'b', phrase: false }],
    });
  });

  it('implicit AND, -term, parentheses, flattening', () => {
    expect(parse('a b -c')).toEqual({
      type: 'and',
      children: [
        { type: 'term', value: 'a', phrase: false },
        { type: 'term', value: 'b', phrase: false },
        { type: 'not', child: { type: 'term', value: 'c', phrase: false } },
      ],
    });
    expect(parse('(a OR b) (c OR d)')).toEqual({
      type: 'and',
      children: [
        { type: 'or', children: [{ type: 'term', value: 'a', phrase: false }, { type: 'term', value: 'b', phrase: false }] },
        { type: 'or', children: [{ type: 'term', value: 'c', phrase: false }, { type: 'term', value: 'd', phrase: false }] },
      ],
    });
    expect(parse('a OR b OR c')).toEqual({
      type: 'or',
      children: ['a', 'b', 'c'].map((v) => ({ type: 'term', value: v, phrase: false })),
    });
  });

  it('accepts lowercase operators and symbol operators', () => {
    expect(parse('saas and not internship')).toEqual(parse('saas AND NOT internship'));
    expect(parse('a || b && c')).toEqual(parse('a OR b AND c'));
  });

  it('keeps hyphenated words as terms', () => {
    expect(parse('e-commerce')).toEqual({ type: 'term', value: 'e-commerce', phrase: false });
  });

  it.each([
    ['(a OR b', 'Missing closing parenthesis'],
    ['a OR b)', 'Unexpected ")"'],
    ['"product manager', 'Missing closing quote'],
    ['a AND', 'Expected a term after AND'],
    ['a OR', 'Expected a term after OR'],
    ['NOT', 'Expected a term after NOT'],
    ['OR a', 'Unexpected OR'],
    ['()', 'Empty parentheses'],
    ['""', 'Empty quotes'],
  ])('reports errors without throwing: %s', (q, msg) => {
    const r = parseBooleanQuery(q);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(msg);
  });
});

describe('evaluateBoolean', () => {
  const text = 'Senior Product Manager for our SaaS platform. Work with AI and ML teams. Full-time, remote.';

  it('null node matches everything', () => {
    expect(evaluateBoolean(null, 'anything')).toBe(true);
  });

  it('evaluates the PRD example', () => {
    expect(matches('"Product Manager" AND SaaS NOT Internship', text)).toBe(true);
    expect(matches('"Product Manager" AND SaaS NOT Internship', `${text} This is an internship.`)).toBe(false);
  });

  it('matches whole words only', () => {
    expect(matches('AI', 'We maintain email systems')).toBe(false);
    expect(matches('AI', 'Applied AI team')).toBe(true);
    expect(matches('java', 'JavaScript developer')).toBe(false);
  });

  it('supports prefix wildcards', () => {
    expect(matches('manag*', 'Management role')).toBe(true);
    expect(matches('manag*', 'Engineer')).toBe(false);
  });

  it('phrases tolerate whitespace and require word order', () => {
    expect(matches('"product manager"', 'product\n  manager')).toBe(true);
    expect(matches('"product manager"', 'manager product')).toBe(false);
  });

  it('OR / NOT / parentheses', () => {
    expect(matches('(python OR golang) -senior', 'Golang engineer')).toBe(true);
    expect(matches('(python OR golang) -senior', 'Senior Golang engineer')).toBe(false);
    expect(matches('NOT (a OR b)', 'c d')).toBe(true);
    expect(matches('NOT (a OR b)', 'b')).toBe(false);
  });

  it('handles special tech terms', () => {
    expect(containsTerm('we use c++ and c#', 'c++')).toBe(true);
    expect(containsTerm('asp.net core', '.net')).toBe(true);
    expect(compileTerm('Node.js', false)('node.js backend')).toBe(true);
  });

  it('lists positive terms', () => {
    expect(positiveTerms(parse('"product manager" saas NOT intern'))).toEqual([
      { value: 'product manager', phrase: true },
      { value: 'saas', phrase: false },
    ]);
  });
});
