import { describe, expect, it } from 'vitest';
import { datePostedParam, jsearch, jsearchTargets, mapJSearchJob, type JSearchJob } from './jsearch';
import { city, country, fakeContext, params } from './testing';

/** Shape per the JSearch /search documentation (RapidAPI). */
const JOB: JSearchJob = {
  job_id: 'Vb3k2Xq9AAAAAAAAAA==',
  employer_name: 'Stripe',
  employer_logo: 'https://logo.example/stripe.png',
  employer_website: 'https://stripe.com',
  employer_company_type: 'Finance',
  job_publisher: 'LinkedIn',
  job_employment_type: 'FULLTIME',
  job_employment_types: ['FULLTIME'],
  job_title: 'Product Manager, Payments',
  job_apply_link: 'https://www.linkedin.com/jobs/view/4123456789',
  job_apply_is_direct: false,
  apply_options: [
    { publisher: 'LinkedIn', apply_link: 'https://www.linkedin.com/jobs/view/4123456789', is_direct: false },
    { publisher: 'Stripe Careers', apply_link: 'https://stripe.com/jobs/listing/product-manager/123', is_direct: true },
  ],
  job_description: 'Stripe is a financial infrastructure platform...\n\nResponsibilities...',
  job_is_remote: false,
  job_posted_at_timestamp: 1797400000,
  job_posted_at_datetime_utc: '2026-12-16T08:26:40.000Z',
  job_location: 'San Francisco, CA',
  job_city: 'San Francisco',
  job_state: 'California',
  job_country: 'US',
  job_latitude: 37.77,
  job_longitude: -122.41,
  job_benefits: ['health_insurance'],
  job_offer_expiration_datetime_utc: '2027-01-15T00:00:00.000Z',
  job_required_experience: { no_experience_required: false, required_experience_in_months: 60, experience_mentioned: true },
  job_min_salary: 180000,
  job_max_salary: 230000,
  job_salary_currency: 'USD',
  job_salary_period: 'YEAR',
  job_highlights: { Qualifications: ['5+ years of PM experience'], Responsibilities: ['Own the roadmap'] },
};

describe('jsearch', () => {
  it('maps the posting URL, the direct employer apply link and structured salary', () => {
    const j = mapJSearchJob(JOB)!;
    expect(j.url).toBe('https://www.linkedin.com/jobs/view/4123456789');
    expect(j.applyUrl).toBe('https://stripe.com/jobs/listing/product-manager/123');
    expect(j.salary).toEqual({ min: 180000, max: 230000, currency: 'USD', period: 'year', raw: null });
    expect(j.postedAt).toBe('2026-12-16T08:26:40.000Z');
    expect(j.applicationDeadline).toBe('2027-01-15T00:00:00.000Z');
    expect(j.countryCode).toBe('US');
    expect(j.remote).toBeNull();
    expect(j.employmentTypes).toEqual(['FULLTIME']);
    expect(j.metadata?.highlights).toEqual(JOB.job_highlights);
    expect(j.metadata?.publisher).toBe('LinkedIn');
  });

  it('maps the date window and location targets', () => {
    expect([1, 3, 7, 14, null].map((d) => datePostedParam(d))).toEqual(['today', '3days', 'week', 'month', 'all']);
    expect(jsearchTargets({ locations: [country('DE', 'Germany'), city('Austin', 'US', 'United States', 'TX', 'Texas')] })).toEqual([
      { country: 'de', place: 'Germany' },
      { country: 'us', place: 'Austin, United States' },
    ]);
  });

  it('sends RapidAPI headers and query parameters', async () => {
    const { ctx, calls } = fakeContext(() => ({ status: 'OK', data: [JOB] }), { RAPIDAPI_KEY: 'rk' });
    const res = await jsearch.search(params({ locations: [country('DE', 'Germany')], workplace: ['remote'] }), ctx);
    const u = new URL(calls[0].url);
    expect(u.host).toBe('jsearch.p.rapidapi.com');
    expect(u.searchParams.get('query')).toBe('product manager jobs in Germany');
    expect(u.searchParams.get('country')).toBe('de');
    expect(u.searchParams.get('date_posted')).toBe('week');
    expect(u.searchParams.get('work_from_home')).toBe('true');
    expect(calls[0].opts?.headers).toMatchObject({ 'x-rapidapi-key': 'rk', 'x-rapidapi-host': 'jsearch.p.rapidapi.com' });
    expect(res.jobs).toHaveLength(1);
  });
});
