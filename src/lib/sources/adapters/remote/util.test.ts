import { describe, expect, it } from 'vitest';
import {
  cutoffMs,
  fixMojibake,
  homepageOf,
  isVacancyUrl,
  locationsOverlap,
  parseDate,
  parseFeedItems,
  plannedQueries,
  remoteOnlySupport,
  salaryPeriod,
  stripFlags,
  unescapeHtml,
  xmlAttr,
  xmlText,
  EUROPE,
  EUROPE_REGIONS,
} from './util';
import { DEFAULT_PARAMS } from '@/lib/server/run-source';
import type { LocationSelection, SourceSearchParams } from '@/lib/types';

const params = (p: Partial<SourceSearchParams> = {}): SourceSearchParams => ({ ...DEFAULT_PARAMS, ...p });
const country = (code: string): LocationSelection => ({
  id: `country:${code}`, kind: 'country', label: code, name: code, countryCode: code, countryName: null, stateCode: null,
  stateName: null, county: null, city: null, postalCode: null, regionId: null, countryCodes: [code], lat: null, lon: null,
});

describe('parseDate', () => {
  it('parses RFC 2822 (RSS pubDate)', () => {
    expect(parseDate('Thu, 17 Dec 2026 16:06:01 +0000')?.toISOString()).toBe('2026-12-17T16:06:01.000Z');
    expect(parseDate('Fri, 18 Dec 2026 11:30:08 +0200')?.toISOString()).toBe('2026-12-18T09:30:08.000Z');
    expect(parseDate('Wed, 16 Dec 2026 21:47:38 GMT')?.toISOString()).toBe('2026-12-16T21:47:38.000Z');
  });
  it('parses ISO with offset and zone-less ISO as UTC (Remotive)', () => {
    expect(parseDate('2026-12-17T04:16:56-05:00')?.toISOString()).toBe('2026-12-17T09:16:56.000Z');
    expect(parseDate('2026-12-17T08:53:56')?.toISOString()).toBe('2026-12-17T08:53:56.000Z');
    expect(parseDate('2026-12-01T16:01:40Z')?.toISOString()).toBe('2026-12-01T16:01:40.000Z');
  });
  it('parses epoch seconds and milliseconds (numbers or numeric strings)', () => {
    expect(parseDate(1797511240)?.toISOString()).toBe('2026-12-17T12:40:40.000Z');
    expect(parseDate('1797511240')?.toISOString()).toBe('2026-12-17T12:40:40.000Z');
    expect(parseDate(1797511240000)?.toISOString()).toBe('2026-12-17T12:40:40.000Z');
  });
  it('returns null for empty / invalid values', () => {
    for (const v of [null, undefined, '', 'not a date', 0, -5, {}]) expect(parseDate(v)).toBeNull();
  });
});

describe('fixMojibake', () => {
  it('repairs UTF-8 decoded as Latin-1 (Remote OK)', () => {
    expect(fixMojibake('At Tether, we\u00e2\u0080\u0099re not just building')).toBe('At Tether, we’re not just building');
    expect(fixMojibake('businesses\u00e2\u0080\u0094from exchanges')).toBe('businesses—from exchanges');
    expect(fixMojibake('M\u00c3\u00bcnchen')).toBe('München');
  });
  it('repairs the Windows-1252 variant', () => {
    expect(fixMojibake('we\u00e2\u20ac\u2122re')).toBe('we’re');
  });
  it('leaves correct text untouched', () => {
    for (const s of ['Café in Zürich', 'São Paulo — remote', 'naïve résumé', 'we’re', '']) expect(fixMojibake(s)).toBe(s);
  });
});

describe('stripFlags / unescapeHtml / salaryPeriod', () => {
  it('removes flag emoji from WWR country lists', () => {
    expect(stripFlags('🇨🇦 Canada and 🇺🇸 United States of America')).toBe('Canada and United States of America');
    expect(stripFlags('🇩🇪 Germany, 🇨🇾 Cyprus, and 🇦🇲 Armenia')).toBe('Germany, Cyprus, and Armenia');
  });
  it('decodes double-escaped HTML only', () => {
    expect(unescapeHtml('&lt;div class=&quot;x&quot;&gt;Hi&lt;/div&gt;')).toBe('<div class="x">Hi</div>');
    expect(unescapeHtml('<p>Tom &amp; Jerry</p>')).toBe('<p>Tom &amp; Jerry</p>');
    expect(unescapeHtml(null)).toBeNull();
  });
  it('maps period words', () => {
    expect(salaryPeriod('yearly')).toBe('year');
    expect(salaryPeriod('annual')).toBe('year');
    expect(salaryPeriod('hourly')).toBe('hour');
    expect(salaryPeriod('monthly')).toBe('month');
    expect(salaryPeriod('fortnightly')).toBeNull();
    expect(salaryPeriod(null)).toBeNull();
  });
});

describe('isVacancyUrl / homepageOf', () => {
  it('accepts vacancy-specific links', () => {
    for (const u of [
      'https://www.ycombinator.com/companies/glasskube/jobs/RUjNOvW-founding-gtm',
      'https://www.workatastartup.com/jobs/131519',
      'https://jobs.ashbyhq.com/bild-ai/f147abf8-7548-46e4-bf0f-5873fdf16036',
      'https://job-boards.greenhouse.io/piramidalinc/jobs/4443102009',
      'https://jobs.lever.co/postera/c7d50a36-db0a-4574-bfe4-8700b74a22c0',
      'https://questdb.com/careers/core-database-engineer/',
      'https://bitmovin.com/careers/8660599002/',
      'https://www.ashbyhq.com/careers?ashby_jid=695b1ce6-c375-4fad-94ef-61b50a3fbd28&utm_source=hn',
    ])
      expect(isVacancyUrl(u), u).toBe(true);
  });
  it('rejects generic careers / company pages', () => {
    for (const u of [
      'https://www.ycombinator.com/companies/truevault',
      'https://www.ycombinator.com/companies/mbodi-ai/jobs',
      'https://artie.com/careers',
      'https://tasklet.ai/careers',
      'https://jiga.io/about-us/',
      'https://jobs.ashbyhq.com/weave-os',
      'https://newlantern.ai',
      'not a url',
      null,
    ])
      expect(isVacancyUrl(u), String(u)).toBe(false);
  });
  it('detects homepages', () => {
    expect(homepageOf('https://newlantern.ai/')).toBe('https://newlantern.ai');
    expect(homepageOf('onefootprint.com')).toBe('https://onefootprint.com');
    expect(homepageOf('https://artie.com/careers')).toBeNull();
  });
});

describe('query planning and support', () => {
  it('dedupes titles case-insensitively and warns when capped', () => {
    const warnings: string[] = [];
    const q = plannedQueries(params({ titles: ['Product Manager', 'product manager', 'Business Analyst', 'Data Analyst'] }), { warn: (m) => warnings.push(m) }, 'X', 2);
    expect(q).toEqual(['Product Manager', 'Business Analyst']);
    expect(warnings[0]).toContain('Data Analyst');
  });
  it('falls back to keywords without titles', () => {
    expect(plannedQueries(params({ keywords: ['rust'] }), { warn: () => {} }, 'X', 5)).toEqual(['rust']);
  });
  it('remote-only boards are unsupported only when workplace excludes remote', () => {
    expect(remoteOnlySupport(params(), 'Board').ok).toBe(true);
    expect(remoteOnlySupport(params({ workplace: ['remote', 'hybrid'] }), 'Board').ok).toBe(true);
    const r = remoteOnlySupport(params({ workplace: ['onsite'] }), 'Board');
    expect(r.ok).toBe(false);
  });
  it('coverage overlap', () => {
    expect(locationsOverlap(params(), EUROPE, EUROPE_REGIONS)).toBe(true);
    expect(locationsOverlap(params({ locations: [country('DE')] }), EUROPE, EUROPE_REGIONS)).toBe(true);
    expect(locationsOverlap(params({ locations: [country('US')] }), EUROPE, EUROPE_REGIONS)).toBe(false);
    expect(locationsOverlap(params({ locations: [country('US'), country('FR')] }), EUROPE, EUROPE_REGIONS)).toBe(true);
  });
  it('cutoff', () => {
    const now = new Date('2026-12-18T00:00:00Z');
    expect(cutoffMs(params({ maxAgeDays: 7 }), now)).toBe(Date.parse('2026-12-11T00:00:00Z'));
    expect(cutoffMs(params({ maxAgeDays: null }), now)).toBeNull();
  });
});

describe('parseFeedItems', () => {
  it('parses RSS items, CDATA and attributes', () => {
    const xml = `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss"><channel><title>T</title>
      <item><title>A &amp; B</title><description><![CDATA[<p>Hi &amp; bye</p>]]></description>
      <media:content url="https://x/logo.png" type="image/png"/><guid isPermaLink="false">g1</guid></item></channel></rss>`;
    const items = parseFeedItems(xml);
    expect(items).toHaveLength(1);
    expect(xmlText(items[0].title)).toBe('A & B');
    expect(xmlText(items[0].description)).toBe('<p>Hi &amp; bye</p>');
    expect(xmlAttr(items[0]['media:content'], 'url')).toBe('https://x/logo.png');
    expect(xmlText(items[0].guid)).toBe('g1');
  });
  it('rejects HTML pages', () => {
    expect(() => parseFeedItems('<!DOCTYPE html><html><title>Sign Up</title></html>')).toThrow();
  });
});
