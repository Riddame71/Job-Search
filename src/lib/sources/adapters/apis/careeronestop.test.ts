import { describe, expect, it } from 'vitest';
import { careeronestop, cosDate, cosLocations, mapCosJob } from './careeronestop';
import { city, country, fakeContext, params, state } from './testing';

/** Shape per https://www.careeronestop.org/Developers/WebAPI/Jobs/list-jobs.aspx */
const FIXTURE = {
  Jobs: [
    {
      JvId: '5C6E0D7B1A2F4D3E9B8A',
      JobTitle: 'Product Manager',
      Company: 'Dell Technologies',
      AccquisitionDate: '12/15/2026 10:20:31 AM',
      URL: 'https://www.careeronestop.org/Toolkit/Jobs/find-jobs-details.aspx?jobid=5C6E0D7B1A2F4D3E9B8A',
      Location: 'Round Rock, TX',
      Fc: true,
    },
  ],
  JobCount: '742',
};

describe('careeronestop', () => {
  it('maps jobs and dates', () => {
    expect(cosDate('12/15/2026 10:20:31 AM')).toBe('2026-12-15');
    expect(cosDate('2026-12-15T10:20:31')).toBe('2026-12-15');
    const j = mapCosJob(FIXTURE.Jobs[0])!;
    expect(j.externalId).toBe('5C6E0D7B1A2F4D3E9B8A');
    expect(j.locations).toEqual(['Round Rock, TX']);
    expect(j.countryCode).toBe('US');
    expect(j.postedAt).toBe('2026-12-15');
    expect(j.metadata?.federalContractor).toBe(true);
    expect(j.descriptionTruncated).toBe(false);
  });

  it('builds path segments and bearer auth', async () => {
    const { ctx, calls } = fakeContext(() => FIXTURE, { CAREERONESTOP_USER_ID: 'uid', CAREERONESTOP_TOKEN: 'tok' });
    const res = await careeronestop.search(params({ locations: [city('Austin', 'US', 'United States', 'US-TX', 'Texas')], maxAgeDays: 7 }), ctx);
    expect(calls[0].url).toBe(
      'https://api.careeronestop.org/v2/jobsearch/uid/product%20manager/Austin%2C%20TX/25/0/0/0/100/7?enableJobDescriptionSnippet=true&enableMetaData=false',
    );
    expect(calls[0].opts?.headers?.authorization).toBe('Bearer tok');
    expect(res.total).toBe(742);
    expect(res.hasMore).toBe(true);
  });

  it('maps location selections', () => {
    expect(cosLocations({ locations: [] })).toEqual(['US']);
    expect(cosLocations({ locations: [country('US', 'United States')] })).toEqual(['US']);
    expect(cosLocations({ locations: [state('California', 'US', 'United States', 'CA')] })).toEqual(['CA']);
    expect(careeronestop.supports!(params({ locations: [country('GB', 'United Kingdom')] })).ok).toBe(false);
  });
});
