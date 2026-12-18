import { describe, expect, it } from 'vitest';
import {
  bareStateCode,
  capList,
  cleanText,
  dmyToIsoDate,
  htmlToText,
  locationQueries,
  markdownToHtml,
  searchTerms,
  selectionCovers,
  settleAll,
  zonedToIso,
} from './shared';
import { city, country, fakeContext, params, region } from './testing';

describe('shared helpers', () => {
  it('dedupes and caps search terms with a warning', () => {
    const { ctx, warnings } = fakeContext(() => null);
    expect(searchTerms(params({ titles: ['PM', 'pm', ' Product  Owner '] }), 5, ctx)).toEqual(['PM', 'Product Owner']);
    expect(searchTerms(params({ titles: ['a', 'b', 'c'] }), 2, ctx, 'X')).toEqual(['a', 'b']);
    expect(warnings[0]).toMatch(/first 2 of 3/);
    expect(searchTerms(params({ titles: [], keywords: ['react'] }), 5)).toEqual(['react']);
    expect(capList([1, 2, 3], 2, ctx, 'cap')).toEqual([1, 2]);
  });

  it('expands location selections into per-country queries', () => {
    const qs = locationQueries([region('nordics', ['SE', 'NO', 'DK', 'FI', 'IS']), city('Berlin', 'DE', 'Germany'), city('Malmö', 'SE', 'Sweden')], ['SE', 'DE']);
    expect(qs.map((q) => [q.countryCode, q.place?.name ?? null])).toEqual([
      ['SE', null],
      ['DE', 'Berlin'],
    ]);
    expect(selectionCovers([], ['DE'])).toBe(true);
    expect(selectionCovers([country('FR')], ['DE'])).toBe(false);
    expect(bareStateCode('US-CA')).toBe('CA');
    expect(bareStateCode('ON')).toBe('ON');
  });

  it('converts local wall-clock times across DST', () => {
    expect(zonedToIso('2026-12-18T11:38:09', 'Europe/Stockholm')).toBe('2026-12-18T10:38:09.000Z');
    expect(zonedToIso('2026-07-01T12:00:00', 'Europe/Berlin')).toBe('2026-07-01T10:00:00.000Z');
    expect(zonedToIso('2026-12-18', 'Europe/Berlin')).toBe('2026-12-18');
    expect(zonedToIso('2026-12-18T10:00:00Z', 'Europe/Berlin')).toBe('2026-12-18T10:00:00.000Z');
    expect(dmyToIsoDate('5/1/2027')).toBe('2027-01-05');
    expect(dmyToIsoDate('31/13/2027')).toBeNull();
  });

  it('cleans text and converts Markdown safely', () => {
    expect(cleanText('Senior <b>PM</b> &amp; Lead')).toBe('Senior PM & Lead');
    expect(htmlToText('<p>A</p><ul><li>B</li></ul>')).toBe('A\n• B');
    expect(markdownToHtml('**Wir bieten**\n* Gehalt\n* <script>x</script>\n\nManager*in gesucht')).toBe(
      '<p><strong>Wir bieten</strong></p><ul><li>Gehalt</li><li>&lt;script&gt;x&lt;/script&gt;</li></ul><p>Manager*in gesucht</p>',
    );
    expect(markdownToHtml('[x](javascript:alert(1))')).toBe('<p>[x](javascript:alert(1))</p>');
  });

  it('isolates failures and rethrows when all requests fail', async () => {
    const { ctx, warnings } = fakeContext(() => null);
    const ok = await settleAll(ctx, [async () => 1, async () => Promise.reject(new Error('boom'))], 'S');
    expect(ok).toEqual([1]);
    expect(warnings[0]).toMatch(/1 of 2 requests failed \(boom\)/);
    await expect(settleAll(ctx, [async () => Promise.reject(new Error('down'))], 'S')).rejects.toThrow('down');
  });
});
