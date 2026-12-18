/** Mapping tests for the JSON feeds and RSS boards, using captured records (2026-12-18). */
import { describe, expect, it } from 'vitest';
import { mapRemoteOkJob } from './remoteok';
import { mapRemotiveJob } from './remotive';
import { mapHimalayasJob } from './himalayas';
import { mapJobicyJob, packJobicyTags } from './jobicy';
import { mapArbeitnowJob, splitArbeitnowTypes } from './arbeitnow';
import { mapWorkingNomadsJob } from './workingnomads';
import { mapDribbbleItem, mapJobspressoItem, parseDribbbleTitle, parseJobspressoCreator, splitAt } from './rss-boards';

describe('Remote OK', () => {
  it('skips the legal notice and maps salary only when advertised', () => {
    expect(mapRemoteOkJob({ legal: 'API Terms of Service…' } as never)).toBeNull();
    const j = mapRemoteOkJob({
      id: '1139087', slug: 'remote-senior-deal-desk-manager-clickhouse-1139087', epoch: 1797475207, date: '2026-12-17T02:40:07+00:00',
      company: 'ClickHouse', company_logo: '', logo: '', position: 'Senior Deal Desk Manager', tags: ['sales'],
      description: '<p>We\u00e2\u0080\u0099re hiring</p>', location: 'US Only', salary_min: 150000, salary_max: 200000,
      apply_url: 'https://remoteOK.com/remote-jobs/remote-senior-deal-desk-manager-clickhouse-1139087',
      url: 'https://remoteOK.com/remote-jobs/remote-senior-deal-desk-manager-clickhouse-1139087',
    })!;
    expect(j).toMatchObject({
      externalId: '1139087', company: 'ClickHouse', companyLogo: null, applyUrl: null, remote: 'remote', remoteScopeText: 'US Only',
      salary: { min: 150000, max: 200000, currency: 'USD', period: 'year', raw: null }, postedAt: '2026-12-17T02:40:07.000Z',
      descriptionHtml: '<p>We’re hiring</p>',
    });
    expect(mapRemoteOkJob({ id: '1', position: 'X', company: 'Y', url: 'https://remoteok.com/x', salary_min: 0, salary_max: 0 })?.salary).toBeNull();
  });
});

describe('Remotive', () => {
  it('maps the public API record', () => {
    expect(
      mapRemotiveJob({
        id: 2091220, url: 'https://remotive.com/remote-jobs/finance/x-2091220', title: 'Payments Operations Specialist', company_name: 'YNAB',
        company_logo: 'https://remotive.com/job/2091220/logo', category: 'Finance', tags: ['fintech'], job_type: 'full_time',
        publication_date: '2026-12-17T08:53:56', candidate_required_location: 'USA', salary: '$75k - $95k', description: '<p>x</p>',
      }),
    ).toMatchObject({
      externalId: '2091220', remote: 'remote', remoteScopeText: 'USA', locations: ['USA'], employmentTypes: ['full_time'],
      salaryText: '$75k - $95k', postedAt: '2026-12-17T08:53:56.000Z', tags: ['Finance', 'fintech'],
    });
  });
});

describe('Himalayas', () => {
  it('uses pubDate as updatedAt (never postedAt) and empty restrictions as worldwide', () => {
    const j = mapHimalayasJob({
      title: 'Director of Product', companyName: 'Veracity Insurance', companySlug: 'veracity-insurance', companyLogo: '',
      employmentType: 'Full Time', minSalary: 175000, maxSalary: 200000, salaryPeriod: 'annual', seniority: ['Director'], currency: 'USD',
      locationRestrictions: [], categories: ['Product-Manager'], description: '<p>x</p>', pubDate: 1797568591, expiryDate: 1802752590,
      applicationLink: 'https://himalayas.app/companies/veracity-insurance/jobs/director-of-product?utm_source=api',
      guid: 'https://himalayas.app/companies/veracity-insurance/jobs/director-of-product',
    })!;
    expect(j).toMatchObject({
      externalId: 'veracity-insurance/jobs/director-of-product', postedAt: null, updatedAt: '2026-12-18T04:36:31.000Z',
      remoteScopeText: 'Worldwide', locations: [], companyLogo: null, experienceLevel: 'Director', tags: ['Product Manager'],
      applyUrl: 'https://himalayas.app/companies/veracity-insurance/jobs/director-of-product?utm_source=api',
      salary: { min: 175000, max: 200000, currency: 'USD', period: 'year', raw: null },
    });
  });
  it('keeps fortnightly pay as raw text', () => {
    const j = mapHimalayasJob({ title: 'T', companyName: 'C', guid: 'https://himalayas.app/companies/c/jobs/t', minSalary: 2000, maxSalary: 2500, salaryPeriod: 'fortnightly', currency: 'AUD', locationRestrictions: ['Australia'] })!;
    expect(j.salary).toEqual({ min: 2000, max: 2500, currency: 'AUD', period: null, raw: 'AUD 2000–2500 per fortnightly' });
    expect(j.locations).toEqual(['Australia']);
  });
});

describe('Jobicy', () => {
  it('packs quoted phrases into ≤140-character OR groups', () => {
    expect(packJobicyTags(['product manager', 'business analyst', 'python'])).toEqual(['"product manager","business analyst",python']);
    const many = Array.from({ length: 12 }, (_, i) => `senior title number ${i}`);
    const groups = packJobicyTags(many);
    expect(groups.length).toBeGreaterThan(1);
    for (const g of groups) expect(g.length).toBeLessThanOrEqual(140);
    expect(groups.join(',').split(',')).toHaveLength(12);
  });
  it('maps a record', () => {
    expect(
      mapJobicyJob({
        id: 169751, url: 'https://jobicy.com/jobs/169751-commercial-counsel-8', jobTitle: 'Commercial Counsel', companyName: 'StackAdapt',
        jobIndustry: ['Legal &amp; Compliance'], jobType: ['Full-Time'], jobGeo: 'Canada,  USA', jobLevel: 'Director',
        jobDescription: '<p>x</p>', pubDate: '2026-12-18T08:21:30+00:00', salaryMin: 125600, salaryMax: 172700, salaryCurrency: 'USD', salaryPeriod: 'yearly',
      }),
    ).toMatchObject({
      externalId: '169751', locations: ['Canada', 'USA'], remoteScopeText: 'Canada,  USA', experienceLevel: 'Director',
      salary: { min: 125600, max: 172700, currency: 'USD', period: 'year' }, postedAt: '2026-12-18T08:21:30.000Z', tags: ['Legal & Compliance'],
    });
  });
});

describe('Arbeitnow', () => {
  it('splits German job types into employment types and level', () => {
    expect(splitArbeitnowTypes(['Unbefristeter arbeitsvertrag', 'berufserfahren'])).toEqual({ employmentTypes: ['Permanent'], experienceLevel: 'Experienced' });
    expect(splitArbeitnowTypes(['Working student (werkstudent)', 'working student', 'no experience required / student'])).toEqual({
      employmentTypes: ['Working student'], experienceLevel: 'No experience required',
    });
    expect(splitArbeitnowTypes(['Full Time'])).toEqual({ employmentTypes: ['Full Time'], experienceLevel: null });
  });
  it('maps remote/visa flags without inventing negatives', () => {
    const base = { slug: 's1', company_name: 'QESTIT', title: 'Head of X (m/w/d)', url: 'https://www.arbeitnow.com/jobs/companies/qestit/s1', tags: ['Remote', 'QA'], location: 'Görlitz', created_at: 1797595261, description: '&lt;p&gt;Hi&lt;/p&gt;' };
    const a = mapArbeitnowJob({ ...base, remote: true }, new Set(['s1']))!;
    expect(a).toMatchObject({ remote: 'remote', visaSponsorship: true, tags: ['QA'], postedAt: '2026-12-18T12:01:01.000Z', descriptionHtml: '<p>Hi</p>', countryCode: null });
    const b = mapArbeitnowJob({ ...base, remote: false }, new Set(), 'GB')!;
    expect(b).toMatchObject({ remote: null, visaSponsorship: null, countryCode: 'GB' });
  });
});

describe('Working Nomads', () => {
  it('derives the id from the go-link', () => {
    expect(
      mapWorkingNomadsJob({ url: 'https://www.workingnomads.com/job/go/2104337/', title: 'Ops Specialist', company_name: 'YNAB', category_name: 'Finance', tags: 'fintech,data', location: 'USA only', pub_date: '2026-12-17T04:16:56-05:00' }),
    ).toMatchObject({ externalId: '2104337', remoteScopeText: 'USA only', tags: ['Finance', 'fintech', 'data'], postedAt: '2026-12-17T09:16:56.000Z' });
  });
});

describe('RSS boards', () => {
  it('splits "Role at Company"', () => {
    expect(splitAt('Senior Manager, Enterprise Sales  at Fingerprint', 'Fingerprint')).toEqual({ title: 'Senior Manager, Enterprise Sales', company: 'Fingerprint' });
    expect(splitAt('General Manager (North America) at Valsoft Corporation')).toEqual({ title: 'General Manager (North America)', company: 'Valsoft Corporation' });
    expect(splitAt('No separator')).toBeNull();
  });
  it('parses Jobspresso creator and item', () => {
    expect(parseJobspressoCreator('thatgamecompany<br>⚲&nbsp;United States, Canada')).toEqual({ company: 'thatgamecompany', location: 'United States, Canada' });
    const j = mapJobspressoItem({
      title: 'Deal Operations Support', link: 'https://jobspresso.co/job/deal-operations-support-okta/',
      'dc:creator': { __cdata: 'Okta<br>⚲&nbsp;Asia-Pacific' }, pubDate: 'Fri, 18 Dec 2026 05:31:39 +0000',
      'content:encoded': { __cdata: '<p>Role</p>\n<p>The post <a href="https://jobspresso.co/job/x/">Deal</a> appeared first on <a href="https://jobspresso.co">Jobspresso</a>.</p>' },
      'post-id': { '#text': '170242' },
    })!;
    expect(j).toMatchObject({ externalId: '170242', company: 'Okta', locations: ['Asia-Pacific'], remoteScopeText: 'Asia-Pacific', postedAt: '2026-12-18T05:31:39.000Z' });
    expect(j.descriptionHtml).toBe('<p>Role</p>');
  });
  it('parses Dribbble titles', () => {
    expect(parseDribbbleTitle('Codeway is hiring for a position of Product Designer (Mobile Apps) in Barcelona, Spain')).toEqual({ title: 'Product Designer (Mobile Apps)', location: 'Barcelona, Spain' });
    const d = mapDribbbleItem({ title: 'Superark is hiring for a position of Brand &amp; Performance Designer in Remote', 'dc:creator': 'Superark', link: 'https://dribbble.com/jobs/312320-Brand-Performance-Designer?source=feed', pubDate: 'Tue, 15 Dec 2026 13:20:39 -0500' })!;
    expect(d).toMatchObject({ externalId: '312320', title: 'Brand & Performance Designer', remote: 'remote', url: 'https://dribbble.com/jobs/312320-Brand-Performance-Designer' });
  });
});
