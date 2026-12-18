import { describe, expect, it } from 'vitest';
import { mapWwrItem, splitWwrTitle, wwrCompanyInfo, wwrJobId, wwrScope } from './weworkremotely';
import { parseFeedItems } from './util';

/** Captured from https://weworkremotely.com/categories/remote-sales-and-marketing-jobs.rss (2026-12-18), description shortened. */
const FIXTURE = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss">
  <channel>
    <title>We Work Remotely: Remote jobs in design, programming, marketing and more</title>
    <item>
      <media:content url="https://wwr-pro.s3.amazonaws.com/logos/0171/5466/logo.gif" type="image/png"/>
      <title>garden3d: Head of Marketing &amp; Communications</title>
      <region>Anywhere in the World</region>
      <country></country>
      <state>New York</state>
      <skills></skills>
      <category>Sales and Marketing</category>
      <type>Full-Time</type>
      <description>&lt;img src="https://we-work-remotely.imgix.net/logos/0171/5466/logo.gif?ixlib=rails-4.0.0&amp;w=50&amp;h=50" /&gt;

&lt;p&gt;
  &lt;strong&gt;Headquarters:&lt;/strong&gt; New York City
    &lt;br /&gt;&lt;strong&gt;URL:&lt;/strong&gt; &lt;a href="https://garden3d.net/"&gt;https://garden3d.net/&lt;/a&gt;
&lt;/p&gt;

&lt;p&gt;We are hiring a &lt;strong&gt;Head of Marketing &amp;amp; Communications&lt;/strong&gt;.&lt;/p&gt;</description>
      <pubDate>Thu, 17 Dec 2026 16:06:01 +0000</pubDate>
      <expires_at>Sat, 16 Jan 2027 16:06:01 +0000</expires_at>
      <guid>https://weworkremotely.com/remote-jobs/garden3d-head-of-marketing-communications-1</guid>
      <link>https://weworkremotely.com/remote-jobs/garden3d-head-of-marketing-communications-1?utm_source=rss&amp;utm_medium=feed&amp;utm_campaign=remote-sales-and-marketing-jobs</link>
    </item>
    <item>
      <title>Maverick Trading: Remote Stock &amp; Options Trader: Firm-Funded Account + Coaching (Profit Share)</title>
      <region>Anywhere in the World</region>
      <country>🇨🇦 Canada and 🇺🇸 United States of America</country>
      <state></state>
      <skills>Trading, Finance</skills>
      <category>Management and Finance</category>
      <type>Contract</type>
      <description>&lt;p&gt;Trade with firm capital.&lt;/p&gt;</description>
      <pubDate>Tue, 15 Dec 2026 16:00:29 +0000</pubDate>
      <guid>https://weworkremotely.com/remote-jobs/maverick-trading-remote-stock-options-trader</guid>
      <link>https://weworkremotely.com/remote-jobs/maverick-trading-remote-stock-options-trader?utm_source=rss</link>
    </item>
    <item>
      <title>No company separator here</title>
      <guid>https://weworkremotely.com/remote-jobs/broken</guid>
    </item>
  </channel>
</rss>`;

describe('We Work Remotely parsing', () => {
  it('splits "Company: Title" on the first colon', () => {
    expect(splitWwrTitle('garden3d: Head of Marketing &amp; Communications')).toEqual({
      company: 'garden3d',
      title: 'Head of Marketing & Communications',
    });
    expect(splitWwrTitle('Yooli: FULL TIME: Software Engineer Position - React and Rest')).toEqual({
      company: 'Yooli',
      title: 'FULL TIME: Software Engineer Position - React and Rest',
    });
    expect(splitWwrTitle('NoGigiddy:  Entry-Level Account Manager')).toEqual({ company: 'NoGigiddy', title: 'Entry-Level Account Manager' });
    expect(splitWwrTitle('Just a title')).toBeNull();
    expect(splitWwrTitle(': missing company')).toBeNull();
  });

  it('prefers the explicit country list over the region', () => {
    expect(wwrScope('Anywhere in the World', '')).toBe('Anywhere in the World');
    expect(wwrScope('USA Only', null)).toBe('USA Only');
    expect(wwrScope('Anywhere in the World', '🇺🇸 United States of America')).toBe('United States of America');
    expect(wwrScope('Anywhere in the World', '🇩🇪 Germany, 🇨🇾 Cyprus, 🇪🇸 Spain, and 🇦🇲 Armenia')).toBe('Germany, Cyprus, Spain, and Armenia');
    expect(wwrScope(null, null)).toBeNull();
  });

  it('extracts company HQ / URL and the job id', () => {
    const info = wwrCompanyInfo(
      '<p>\n  <strong>Headquarters:</strong> NYC and TLV\n    <br /><strong>URL:</strong> <a href="http://a.team/ai-jobs?utm_source=wwr&amp;utm_medium=post">x</a></p>',
    );
    expect(info).toEqual({ headquarters: 'NYC and TLV', website: 'http://a.team/ai-jobs?utm_source=wwr&utm_medium=post' });
    expect(wwrJobId('https://weworkremotely.com/remote-jobs/contra-copy-writer?utm_source=rss')).toBe('contra-copy-writer');
    expect(wwrJobId('https://example.com/x')).toBeNull();
  });

  it('maps a captured RSS item', () => {
    const items = parseFeedItems(FIXTURE);
    expect(items).toHaveLength(3);
    const job = mapWwrItem(items[0], 'Sales and Marketing');
    expect(job).toMatchObject({
      externalId: 'garden3d-head-of-marketing-communications-1',
      title: 'Head of Marketing & Communications',
      company: 'garden3d',
      url: 'https://weworkremotely.com/remote-jobs/garden3d-head-of-marketing-communications-1',
      companyLogo: 'https://wwr-pro.s3.amazonaws.com/logos/0171/5466/logo.gif',
      companyWebsite: 'https://garden3d.net/',
      companyHeadquarters: 'New York City',
      locations: ['Anywhere in the World'],
      remote: 'remote',
      remoteScopeText: 'Anywhere in the World',
      employmentTypes: ['Full-Time'],
      postedAt: '2026-12-17T16:06:01.000Z',
    });
    expect(job?.descriptionHtml?.startsWith('<p>')).toBe(true); // logo <img> removed
    expect(job?.descriptionHtml).toContain('Head of Marketing &amp; Communications');
    expect(job?.applyUrl).toBeUndefined(); // the "apply" link is the WWR page itself
    expect(job?.metadata).toMatchObject({ expiresAt: '2027-01-16T16:06:01.000Z', headquartersState: 'New York' });

    const second = mapWwrItem(items[1], 'Management and Finance');
    expect(second).toMatchObject({
      company: 'Maverick Trading',
      title: 'Remote Stock & Options Trader: Firm-Funded Account + Coaching (Profit Share)',
      remoteScopeText: 'Canada and United States of America',
      employmentTypes: ['Contract'],
      tags: ['Management and Finance', 'Trading', 'Finance'],
    });
    expect(mapWwrItem(items[2], null)).toBeNull();
  });
});
