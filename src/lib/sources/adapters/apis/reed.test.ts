import { describe, expect, it } from 'vitest';
import { mapReedDetails, mapReedSearchJob, reed } from './reed';
import { city, country, fakeContext, params } from './testing';

/** Shapes per https://www.reed.co.uk/developers/jobseeker (search + job details). */
const SEARCH = {
  results: [
    {
      jobId: 51234567,
      employerId: 612345,
      employerName: 'Hays Technology',
      employerProfileId: null,
      employerProfileName: null,
      jobTitle: 'Senior Product Manager',
      locationName: 'London',
      minimumSalary: 80000.0,
      maximumSalary: 90000.0,
      currency: 'GBP',
      expirationDate: '29/01/2027',
      date: '15/12/2026',
      jobDescription: ' Our client, a leading fintech, is looking for a Senior Product Manager... ',
      applications: 12,
      jobUrl: 'https://www.reed.co.uk/jobs/senior-product-manager/51234567',
    },
  ],
  ambiguousLocations: [],
  totalResults: 233,
};
const DETAILS = {
  ...SEARCH.results[0],
  datePosted: '15/12/2026',
  externalUrl: 'https://careers.example.com/jobs/123',
  salaryType: 'per annum',
  salary: '£80,000 - £90,000 per annum',
  yearlyMinimumSalary: 80000,
  yearlyMaximumSalary: 90000,
  partTime: false,
  fullTime: true,
  contractType: 'Permanent',
  jobDescription: '<p>Our client, a leading fintech...</p><ul><li>Own the roadmap</li></ul>',
  applicationCount: 12,
};

describe('reed', () => {
  it('maps search results (dd/mm/yyyy dates, snippet, no invented period)', () => {
    const j = mapReedSearchJob(SEARCH.results[0])!;
    expect(j.externalId).toBe('51234567');
    expect(j.postedAt).toBe('2026-12-15');
    expect(j.applicationDeadline).toBe('2027-01-29');
    expect(j.salary).toEqual({ min: 80000, max: 90000, currency: 'GBP', period: null, raw: null });
    expect(j.countryCode).toBe('GB');
    expect(j.descriptionTruncated).toBe(true);
  });

  it('maps details with salary period, full HTML and external apply URL', () => {
    const j = mapReedDetails(DETAILS)!;
    expect(j.salary).toEqual({ min: 80000, max: 90000, currency: 'GBP', period: 'year', raw: '£80,000 - £90,000 per annum' });
    expect(j.descriptionHtml).toContain('<li>Own the roadmap</li>');
    expect(j.descriptionTruncated).toBe(false);
    expect(j.applyUrl).toBe('https://careers.example.com/jobs/123');
    expect(j.employmentTypes).toEqual(['full_time', 'Permanent']);
  });

  it('uses basic auth and location parameters; UK only', async () => {
    const { ctx, calls } = fakeContext(() => SEARCH, { REED_API_KEY: 'k' });
    const res = await reed.search(params({ locations: [city('Manchester', 'GB', 'United Kingdom')] }), ctx);
    const u = new URL(calls[0].url);
    expect(u.pathname).toBe('/api/1.0/search');
    expect(u.searchParams.get('keywords')).toBe('product manager');
    expect(u.searchParams.get('locationName')).toBe('Manchester');
    expect(u.searchParams.get('resultsToTake')).toBe('100');
    expect(calls[0].opts?.headers?.authorization).toBe(`Basic ${Buffer.from('k:').toString('base64')}`);
    expect(res.total).toBe(233);
    expect(res.hasMore).toBe(true);
    expect(reed.supports!(params({ locations: [country('DE', 'Germany')] })).ok).toBe(false);
    expect(reed.supports!(params({ locations: [country('GB', 'United Kingdom')] })).ok).toBe(true);
  });

  it('fetches details by id', async () => {
    const { ctx, calls } = fakeContext(() => DETAILS, { REED_API_KEY: 'k' });
    const j = await reed.details!('51234567', ctx);
    expect(calls[0].url).toBe('https://www.reed.co.uk/api/1.0/jobs/51234567');
    expect(j?.salary?.period).toBe('year');
  });
});
