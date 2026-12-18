import { describe, expect, it } from 'vitest';
import { JOB_TITLES, RELATED_TITLES, expandTitles, relatedTitlesFor, suggestTitles } from './titles';

describe('dictionary', () => {
  it('has several hundred unique titles', () => {
    expect(JOB_TITLES.length).toBeGreaterThan(600);
    expect(new Set(JOB_TITLES.map((t) => t.toLowerCase())).size).toBe(JOB_TITLES.length);
  });

  it('relates product manager to PRD examples but not to marketing', () => {
    const rel = RELATED_TITLES['product manager'];
    expect(rel).toEqual(expect.arrayContaining(['Product Owner', 'Product Lead']));
    expect(rel.map((r) => r.toLowerCase())).not.toContain('product marketing manager');
  });

  it('normalized lookup works with abbreviations', () => {
    expect(relatedTitlesFor('Prod Manager')).toEqual([]);
    expect(relatedTitlesFor('product mgr')).toEqual(expect.arrayContaining(['Product Owner']));
  });

  it('never relates to a generalization of itself', () => {
    expect(relatedTitlesFor('ICU Nurse').map((r) => r.toLowerCase())).not.toContain('nurse');
  });
});

describe('expandTitles', () => {
  it('returns originals only when related=false', () => {
    expect(expandTitles(['Product Manager', 'product manager', ' '], false)).toEqual(['Product Manager']);
  });

  it('appends related titles after the originals, deduplicated', () => {
    const out = expandTitles(['Product Manager', 'Product Owner'], true);
    expect(out.slice(0, 2)).toEqual(['Product Manager', 'Product Owner']);
    expect(out).toContain('Product Lead');
    expect(out.filter((t) => t.toLowerCase() === 'product owner')).toHaveLength(1);
  });
});

describe('suggestTitles', () => {
  const history = ['Product Manager', 'Data Engineer', 'Business Analyst'];

  it('shows history for an empty query', () => {
    expect(suggestTitles('', history, 8).map((s) => s.title)).toEqual(history);
  });

  it('puts history first, then dictionary, then related', () => {
    const s = suggestTitles('product', history, 8);
    expect(s[0]).toEqual({ title: 'Product Manager', kind: 'history' });
    expect(s.some((x) => x.kind === 'dictionary')).toBe(true);
    expect(s.length).toBeLessThanOrEqual(8);
    expect(new Set(s.map((x) => x.title.toLowerCase())).size).toBe(s.length);
  });

  it('matches word prefixes and abbreviations', () => {
    expect(suggestTitles('prod man', [], 8).map((s) => s.title)).toContain('Product Manager');
    expect(suggestTitles('sr software', [], 8).map((s) => s.title)).toContain('Senior Software Engineer');
    expect(suggestTitles('analyst', [], 8).length).toBeGreaterThan(3);
  });

  it('offers related titles for an exact title', () => {
    const s = suggestTitles('Product Manager', [], 8);
    expect(s[0].title).toBe('Product Manager');
    expect(s.some((x) => x.kind === 'related' && x.relatedTo === 'Product Manager')).toBe(true);
  });

  it('honours exclude and includeCustom', () => {
    const s = suggestTitles('Product Manager', [], 8, { exclude: ['product manager'] });
    expect(s.map((x) => x.title.toLowerCase())).not.toContain('product manager');
    const c = suggestTitles('Chief Vibes Officer', [], 5, { includeCustom: true });
    expect(c[c.length - 1]).toEqual({ title: 'Chief Vibes Officer', kind: 'custom' });
  });

  it('is fast enough for keystroke use', () => {
    const t0 = performance.now();
    for (const q of ['a', 'an', 'ana', 'anal', 'analy', 'analys', 'analyst']) suggestTitles(q, history, 8);
    expect(performance.now() - t0).toBeLessThan(200);
  });
});
