import { describe, expect, it } from 'vitest';
import { jooble, joobleLocations, mapJoobleJob, parseJoobleResponse } from './jooble';
import { city, country, fakeContext, params } from './testing';

/** Raw response text per the Jooble REST API examples (https://jooble.org/api/about) — ids are 64-bit. */
const RAW = `{"totalCount":412,"jobs":[{"title":"Product Manager - Payments","location":"Berlin",
"snippet":"&nbsp;...We are hiring a <b>Product Manager</b> to lead our payments team...&nbsp;","salary":"€70k - €85k",
"source":"stepstone.de","type":"Full-time","link":"https://de.jooble.org/desc/-1234567890123456789?ckey=product+manager",
"company":"N26","updated":"2026-12-16T00:00:00.0000000","id":-1234567890123456789}]}`;
const FIXTURE = parseJoobleResponse(RAW);

describe('jooble', () => {
  it('keeps 64-bit ids exact and maps updated → updatedAt only (never postedAt)', () => {
    const j = mapJoobleJob(FIXTURE.jobs![0])!;
    expect(j.externalId).toBe('-1234567890123456789');
    expect(j.postedAt).toBeUndefined();
    expect(j.updatedAt).toBe('2026-12-16T00:00:00.0000000');
    expect(j.descriptionTruncated).toBe(true);
    expect(j.salaryText).toBe('€70k - €85k');
    expect(j.employmentTypes).toEqual(['Full-time']);
    expect(j.company).toBe('N26');
    expect(j.metadata?.publisher).toBe('stepstone.de');
  });

  it('POSTs keywords/location/page with datecreatedfrom for the window', async () => {
    const { ctx, calls } = fakeContext(() => RAW, { JOOBLE_API_KEY: 'secret' });
    const res = await jooble.search(params({ locations: [city('Berlin', 'DE', 'Germany', null, 'Berlin')], maxAgeDays: 7 }), ctx);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://jooble.org/api/secret');
    expect(calls[0].opts?.method).toBe('POST');
    expect(calls[0].opts?.json).toMatchObject({ keywords: 'product manager', location: 'Berlin, Berlin, Germany', page: '1', datecreatedfrom: '2026-12-11' });
    expect(res.total).toBe(412);
    expect(res.jobs).toHaveLength(1);
  });

  it('builds location strings and requires a key', () => {
    expect(joobleLocations({ locations: [country('IN', 'India'), city('Austin', 'US', 'United States', 'TX', 'Texas')] })).toEqual(['India', 'Austin, Texas, United States']);
    expect(jooble.isConfigured!({})).toBe(false);
  });
});
