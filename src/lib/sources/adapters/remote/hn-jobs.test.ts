import { describe, expect, it } from 'vitest';
import { mapHnJob, parseHnJobTitle } from './hn-jobs';

/** Titles captured from HN Algolia tags=job (2026-12-18). */
describe('parseHnJobTitle', () => {
  it('parses "Company (YC Batch) Is Hiring <role> in <place>"', () => {
    expect(parseHnJobTitle('Glasskube (YC S24) Is Hiring a Founding GTM in Chicago')).toEqual({
      company: 'Glasskube', role: 'Founding GTM', location: 'Chicago', batch: 'YC S24', remote: null,
    });
    expect(parseHnJobTitle('Sprites (YC W22) is hiring an AI harness engineer in San Francisco')).toMatchObject({
      company: 'Sprites', role: 'AI harness engineer', location: 'San Francisco',
    });
    expect(parseHnJobTitle('Tasklet (YC P26) Is Hiring for Customer Success in SF')).toMatchObject({ role: 'Customer Success', location: 'SF' });
    expect(parseHnJobTitle('Zeit AI (YC S24) is hiring a product engineer (London)')).toMatchObject({ role: 'product engineer', location: 'London' });
  });

  it('strips purpose clauses and dashes, keeps non-place parentheticals', () => {
    expect(parseHnJobTitle('Jiga (YC W21) Is Hiring Staff Product Manager to Make Manufacturing Great Again')?.role).toBe('Staff Product Manager');
    expect(parseHnJobTitle('Autostep (YC P26) Is Hiring – AI/Software Engineering Contractor')?.role).toBe('AI/Software Engineering Contractor');
    expect(parseHnJobTitle('Bitmovin (YC S15) Is Hiring Technical Graduates in Denver (Engineering/CS Focus)')).toMatchObject({
      role: 'Technical Graduates (Engineering/CS Focus)', location: 'Denver',
    });
    expect(parseHnJobTitle('Flexport Is Hiring a Biz Ops Leader in Office of CEO')).toMatchObject({
      company: 'Flexport', role: 'Biz Ops Leader in Office of CEO', location: null, batch: null,
    });
  });

  it('handles titles without a role or with only a place', () => {
    expect(parseHnJobTitle('EasyPost (YC S13) Is Hiring')).toMatchObject({ company: 'EasyPost', role: null, batch: 'YC S13' });
    expect(parseHnJobTitle('9 Mothers (YC P26) Is Hiring in Austin, TX')).toMatchObject({ company: '9 Mothers', role: null, location: 'Austin, TX' });
  });

  it('parses "Role – Company" and rejects non-job posts', () => {
    expect(parseHnJobTitle('Head of Software Engineering – NOX Metals')).toMatchObject({ company: 'NOX Metals', role: 'Head of Software Engineering' });
    expect(parseHnJobTitle('YC wrote software to run our internship expo – and an 8-bit SIM to show it off')).toBeNull();
    expect(parseHnJobTitle('')).toBeNull();
  });
});

describe('mapHnJob', () => {
  it('exposes vacancy-specific links as applyUrl only', () => {
    const a = mapHnJob({
      objectID: '50950255',
      title: 'Glasskube (YC S24) Is Hiring a Founding GTM in Chicago',
      url: 'https://www.ycombinator.com/companies/glasskube/jobs/RUjNOvW-founding-gtm',
      created_at: '2026-12-18T12:01:11Z',
    })!;
    expect(a).toMatchObject({
      externalId: '50950255',
      title: 'Founding GTM',
      company: 'Glasskube',
      url: 'https://news.ycombinator.com/item?id=50950255',
      applyUrl: 'https://www.ycombinator.com/companies/glasskube/jobs/RUjNOvW-founding-gtm',
      locations: ['Chicago'],
      postedAt: '2026-12-18T12:01:11.000Z',
      tags: ['YC S24'],
      descriptionTruncated: true,
    });
    const b = mapHnJob({ objectID: '50785408', title: 'Artie (YC S23) Is Hiring Senior/Staff Engineers and Enterprise AES', url: 'https://artie.com/careers' })!;
    expect(b.applyUrl).toBeNull();
    const c = mapHnJob({ objectID: '50615161', title: 'EasyPost (YC S13) Is Hiring', url: 'https://www.easypost.com/careers/' })!;
    expect(c.title).toBe('EasyPost (YC S13) Is Hiring'); // no invented role
  });
  it('uses job_text for text posts', () => {
    const j = mapHnJob({ objectID: '50654353', title: 'Head of Software Engineering – NOX Metals', job_text: 'I&#x27;m hiring<p>Email me' })!;
    expect(j.descriptionHtml).toContain('hiring');
    expect(j.descriptionTruncated).toBe(false);
  });
});
