import { describe, expect, it } from 'vitest';
import { adzuna, adzunaTargets, mapAdzunaJob, type AdzunaJob } from './adzuna';
import { city, country, fakeContext, params, region } from './testing';

/** Shape per https://developer.adzuna.com/docs/search (live example payloads). */
const FIXTURE = {
  __CLASS__: 'Adzuna::API::Response::JobSearchResults',
  count: 1834,
  mean: 61234.5,
  results: [
    {
      __CLASS__: 'Adzuna::API::Response::Job',
      id: '4977353321',
      adref: 'eyJhbGciOiJIUzI1NiJ9.eyJzIjoibkZ...',
      title: 'Senior <strong>Product</strong> Manager',
      description: 'We are looking for a Senior Product Manager to own our payments roadmap &amp; …',
      created: '2026-12-16T09:12:44Z',
      redirect_url: 'https://www.adzuna.co.uk/jobs/land/ad/4977353321?se=abc&v=def',
      company: { __CLASS__: 'Adzuna::API::Response::Company', display_name: 'Monzo' },
      location: { __CLASS__: 'Adzuna::API::Response::Location', display_name: 'London, UK', area: ['UK', 'London'] },
      category: { __CLASS__: 'Adzuna::API::Response::Category', label: 'IT Jobs', tag: 'it-jobs' },
      salary_min: 85000,
      salary_max: 95000,
      salary_is_predicted: '0',
      contract_type: 'permanent',
      contract_time: 'full_time',
      latitude: 51.5,
      longitude: -0.12,
    },
    {
      id: '4977350001',
      title: 'Product Manager',
      description: 'Snippet…',
      created: '2026-12-15T10:00:00Z',
      redirect_url: 'https://www.adzuna.co.uk/jobs/land/ad/4977350001',
      company: { display_name: 'Acme Ltd' },
      location: { display_name: 'Manchester, Greater Manchester', area: ['UK', 'North West England', 'Greater Manchester', 'Manchester'] },
      salary_min: 52000,
      salary_max: 52000,
      salary_is_predicted: '1',
      contract_type: 'contract',
    },
  ] as AdzunaJob[],
};

const ENV = { ADZUNA_APP_ID: 'id123', ADZUNA_APP_KEY: 'key456' };

describe('adzuna mapping', () => {
  it('maps advertised salaries, snippets and per-endpoint country', () => {
    const j = mapAdzunaJob(FIXTURE.results[0], 'gb')!;
    expect(j.externalId).toBe('gb-4977353321');
    expect(j.title).toBe('Senior Product Manager');
    expect(j.company).toBe('Monzo');
    expect(j.url).toContain('adzuna.co.uk/jobs/land/ad/4977353321');
    expect(j.countryCode).toBe('GB');
    expect(j.locations).toEqual(['London, UK']);
    expect(j.salary).toEqual({ min: 85000, max: 95000, currency: 'GBP', period: 'year', raw: null });
    expect(j.postedAt).toBe('2026-12-16T09:12:44Z');
    expect(j.descriptionTruncated).toBe(true);
    expect(j.descriptionText).toContain('&');
    expect(j.employmentTypes).toEqual(['full_time']);
  });

  it('never presents predicted salaries as advertised', () => {
    const j = mapAdzunaJob(FIXTURE.results[1], 'gb')!;
    expect(j.salary).toBeNull();
    expect(j.metadata?.salaryIsPredicted).toBe(true);
    expect(j.employmentTypes).toEqual(['contract']);
  });
});

describe('adzuna search', () => {
  it('requires both keys', () => {
    expect(adzuna.isConfigured!({})).toBe(false);
    expect(adzuna.isConfigured!({ ADZUNA_APP_ID: 'x' })).toBe(false);
    expect(adzuna.isConfigured!(ENV)).toBe(true);
  });

  it('builds per-country requests with what_phrase, max_days_old and date sort', async () => {
    const { ctx, calls } = fakeContext(() => FIXTURE, ENV);
    const res = await adzuna.search(params({ locations: [country('GB', 'United Kingdom')], maxAgeDays: 3 }), ctx);
    expect(calls).toHaveLength(1);
    const u = new URL(calls[0].url);
    expect(u.pathname).toBe('/v1/api/jobs/gb/search/1');
    expect(u.searchParams.get('what_phrase')).toBe('product manager');
    expect(u.searchParams.get('max_days_old')).toBe('3');
    expect(u.searchParams.get('sort_by')).toBe('date');
    expect(u.searchParams.get('results_per_page')).toBe('50');
    expect(u.searchParams.get('app_id')).toBe('id123');
    expect(res.jobs).toHaveLength(2);
    expect(res.total).toBe(1834);
    expect(res.hasMore).toBe(true);
  });

  it('searches a default country set with a warning when no location is selected', async () => {
    const { ctx, calls, warnings } = fakeContext(() => ({ count: 0, results: [] }), ENV);
    await adzuna.search(params(), ctx);
    expect(calls.map((c) => new URL(c.url).pathname.split('/')[4])).toEqual(['us', 'gb', 'de', 'ca', 'au', 'in']);
    expect(warnings.join(' ')).toMatch(/no location selected/i);
  });

  it('maps regions to supported member countries and cities to where=', () => {
    const targets = adzunaTargets({ locations: [region('dach', ['DE', 'AT', 'CH', 'LI']), city('Austin', 'US', 'United States', 'US-TX', 'Texas')] });
    expect(targets).toEqual([
      { cc: 'de', where: null },
      { cc: 'at', where: null },
      { cc: 'ch', where: null },
      { cc: 'us', where: 'Austin, TX' },
    ]);
  });

  it('is unsupported for uncovered countries and caps fan-out with a warning', async () => {
    expect(adzuna.supports!(params({ locations: [country('JP', 'Japan')] })).ok).toBe(false);
    const { ctx, calls, warnings } = fakeContext(() => ({ count: 0, results: [] }), ENV);
    await adzuna.search(params({ titles: ['a', 'b', 'c', 'd'], locations: [region('europe', ['GB', 'DE', 'FR', 'ES', 'IT', 'NL', 'PL'])] }), ctx);
    expect(calls).toHaveLength(12);
    expect(warnings.some((w) => /12 of 28/.test(w))).toBe(true);
  });

  it('isolates a failing country endpoint', async () => {
    const { ctx, warnings } = fakeContext((url) => (url.includes('/de/') ? new Error('HTTP 500') : FIXTURE), ENV);
    const res = await adzuna.search(params({ locations: [country('GB'), country('DE')] }), ctx);
    expect(res.jobs.length).toBe(2);
    expect(warnings.some((w) => /1 of 2 requests failed/.test(w))).toBe(true);
  });
});
