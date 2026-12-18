import { describe, expect, it } from 'vitest';
import { careerjet, careerjetDate, mapCareerjetJob } from './careerjet';
import { city, fakeContext, params } from './testing';

/** Shape per https://www.careerjet.com/partners/api (v4 response example). */
const FIXTURE = {
  type: 'JOBS',
  hits: 62,
  message: '62 matching jobs found',
  pages: 1,
  response_time: 0.322,
  jobs: [
    {
      title: 'Product Manager',
      company: 'Zalando',
      date: 'Tue,15 Dec 2026 19:13:43 GMT',
      description: 'As a <b>Product Manager</b> you will...',
      locations: 'Berlin',
      salary: '€65000 - 80000',
      salary_currency_code: 'EUR',
      salary_min: 65000,
      salary_max: 80000,
      salary_type: 'Y',
      url: 'https://jobviewtrack.com/v2/abc123',
    },
  ],
};

describe('careerjet', () => {
  it('parses the documented date format', () => {
    expect(careerjetDate('Tue,15 Dec 2026 19:13:43 GMT')).toBe('2026-12-15T19:13:43.000Z');
    expect(careerjetDate('garbage')).toBeNull();
  });

  it('maps salary type, currency and a stable URL-based id', () => {
    const a = mapCareerjetJob(FIXTURE.jobs[0], 'DE')!;
    const b = mapCareerjetJob(FIXTURE.jobs[0], 'DE')!;
    expect(a.externalId).toBe(b.externalId);
    expect(a.externalId).toMatch(/^[0-9a-f]{20}$/);
    expect(a.salary).toEqual({ min: 65000, max: 80000, currency: 'EUR', period: 'year', raw: '€65000 - 80000' });
    expect(a.countryCode).toBe('DE');
    expect(a.descriptionTruncated).toBe(true);
    expect(a.postedAt).toBe('2026-12-15T19:13:43.000Z');
  });

  it('requires the end-user IP and sends locale, basic auth and user params', async () => {
    const noIp = fakeContext(() => FIXTURE, { CAREERJET_API_KEY: 'k' });
    await expect(careerjet.search(params(), noIp.ctx)).rejects.toThrow(/IP address/);

    const { ctx, calls } = fakeContext(() => FIXTURE, { CAREERJET_API_KEY: 'k', CAREERJET_USER_IP: '203.0.113.7', CAREERJET_USER_AGENT: 'Mozilla/5.0 test' });
    const res = await careerjet.search(params({ locations: [city('Berlin', 'DE', 'Germany')] }), ctx);
    const u = new URL(calls[0].url);
    expect(u.host).toBe('search.api.careerjet.net');
    expect(u.searchParams.get('locale_code')).toBe('de_DE');
    expect(u.searchParams.get('location')).toBe('Berlin');
    expect(u.searchParams.get('user_ip')).toBe('203.0.113.7');
    expect(u.searchParams.get('user_agent')).toBe('Mozilla/5.0 test');
    expect(u.searchParams.get('sort')).toBe('date');
    expect(calls[0].opts?.headers?.authorization).toBe(`Basic ${Buffer.from('k:').toString('base64')}`);
    expect(res.total).toBe(62);
    expect(res.jobs).toHaveLength(1);
  });
});
