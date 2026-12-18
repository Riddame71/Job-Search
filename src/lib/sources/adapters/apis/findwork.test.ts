import { describe, expect, it } from 'vitest';
import { findwork, mapFindworkJob } from './findwork';
import { fakeContext, params } from './testing';

/** Shape per https://findwork.dev/developers/ */
const FIXTURE = {
  count: 37,
  next: 'https://findwork.dev/api/jobs/?page=2&search=product+manager',
  previous: null,
  results: [
    {
      id: 81234,
      role: 'Senior Product Manager',
      company_name: 'Supabase',
      company_num_employees: '51-200',
      employment_type: 'full time',
      location: 'Anywhere',
      remote: true,
      logo: 'https://findwork-dev-images.s3.amazonaws.com/images/company/supabase.png',
      url: 'https://findwork.dev/81234/senior-product-manager-at-supabase',
      text: '<p>Supabase is hiring a Senior Product Manager...</p>',
      date_posted: '2026-12-14T10:41:02Z',
      keywords: ['postgres', 'product'],
      source: 'Hackernews',
    },
  ],
};

describe('findwork', () => {
  it('maps fields with provenance', () => {
    const j = mapFindworkJob(FIXTURE.results[0])!;
    expect(j.externalId).toBe('81234');
    expect(j.remote).toBe('remote');
    expect(j.companySize).toBe('51-200');
    expect(j.postedAt).toBe('2026-12-14T10:41:02Z');
    expect(j.descriptionHtml).toContain('Supabase');
    expect(j.tags).toEqual(['postgres', 'product']);
  });

  it('uses token auth and paginates via next', async () => {
    const { ctx, calls } = fakeContext(() => FIXTURE, { FINDWORK_API_KEY: 'tok' });
    const res = await findwork.search(params({ workplace: ['remote'] }), ctx);
    const u = new URL(calls[0].url);
    expect(u.searchParams.get('search')).toBe('product manager');
    expect(u.searchParams.get('remote')).toBe('true');
    expect(calls[0].opts?.headers?.authorization).toBe('Token tok');
    expect(res.hasMore).toBe(true);
    expect(res.total).toBe(37);
  });
});
