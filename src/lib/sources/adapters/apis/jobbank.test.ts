import { describe, expect, it } from 'vitest';
import { jobbank, parseJobBankFeed, parseJobBankSalary } from './jobbank';
import { city, country, fakeContext, params, state } from './testing';

/** Trimmed from the live Job Bank Atom feed (2026-12-18). */
const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en">
  <title><![CDATA[project manager - Job Bank]]></title>
  <updated>2026-12-18T08:26:18Z</updated>
  <entry>
    <title type="html"><![CDATA[construction manager]]></title>
    <link rel="alternate" type="text/html" href="https://www.jobbank.gc.ca/jobsearch/jobposting/50949385"/>
    <id>https://www.jobbank.gc.ca/jobsearch/jobSearchRSSfeed?id=3657112</id>
    <updated>2026-12-17T17:00:00Z</updated>
    <summary type="html"><![CDATA[<strong>Job number:</strong> 3657112<br /><strong>Location:</strong> Regina (SK)  <br /><strong>Employer:</strong> EllisDon<br /><strong>Salary:</strong> $27.00 to $71.00 hourly]]></summary>
  </entry>
  <entry>
    <title type="html"><![CDATA[project manager]]></title>
    <link rel="alternate" type="text/html" href="https://www.jobbank.gc.ca/jobsearch/jobposting/50950001"/>
    <id>https://www.jobbank.gc.ca/jobsearch/jobSearchRSSfeed?id=3746999</id>
    <updated>2026-12-18T00:42:00Z</updated>
    <summary type="html"><![CDATA[<strong>Job number:</strong> 3746999<br /><strong>Location:</strong> Toronto (ON)  <br /><strong>Employer:</strong> Acme &amp; Sons Inc.<br /><strong>Salary:</strong> $85,000 to $95,000 annually (to be negotiated)]]></summary>
  </entry>
</feed>`;

describe('job bank', () => {
  it('parses entries with CAD salary, province and posting date', () => {
    const jobs = parseJobBankFeed(FEED);
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      externalId: '50949385',
      title: 'construction manager',
      company: 'EllisDon',
      url: 'https://www.jobbank.gc.ca/jobsearch/jobposting/50949385',
      locations: ['Regina, SK, Canada'],
      city: 'Regina',
      state: 'SK',
      countryCode: 'CA',
      postedAt: '2026-12-17T17:00:00Z',
      salary: { min: 27, max: 71, currency: 'CAD', period: 'hour', raw: '$27.00 to $71.00 hourly' },
    });
    expect(jobs[1].company).toBe('Acme & Sons Inc.');
    expect(jobs[1].salary).toMatchObject({ min: 85000, max: 95000, currency: 'CAD', period: 'year' });
  });

  it('parses salary variants', () => {
    expect(parseJobBankSalary('$30.30 hourly')).toMatchObject({ min: 30.3, max: 30.3, period: 'hour' });
    expect(parseJobBankSalary('$4,500 monthly')).toMatchObject({ min: 4500, period: 'month' });
    expect(parseJobBankSalary('$1,800 bi-weekly')).toBeNull();
    expect(parseJobBankSalary(undefined)).toBeNull();
  });

  it('requests the feed per title with a province filter when places are in one province', async () => {
    const { ctx, calls } = fakeContext(() => FEED);
    const res = await jobbank.search(params({ titles: ['project manager', 'software developer'], locations: [city('Toronto', 'CA', 'Canada', 'ON', 'Ontario')] }), ctx);
    expect(calls).toHaveLength(2);
    const u = new URL(calls[0].url);
    expect(u.searchParams.get('searchstring')).toBe('project manager');
    expect(u.searchParams.get('sort')).toBe('D');
    expect(u.searchParams.get('fprov')).toBe('ON');
    expect(res.jobs).toHaveLength(2); // de-duplicated across both feeds

    const whole = fakeContext(() => FEED);
    await jobbank.search(params({ locations: [country('CA', 'Canada'), state('Quebec', 'CA', 'Canada', null)] }), whole.ctx);
    expect(new URL(whole.calls[0].url).searchParams.get('fprov')).toBeNull();
    expect(jobbank.supports!(params({ locations: [country('US', 'United States')] })).ok).toBe(false);
  });
});
