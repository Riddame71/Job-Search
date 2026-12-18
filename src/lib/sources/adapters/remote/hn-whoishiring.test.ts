import { describe, expect, it } from 'vitest';
import { firstParagraph, headerSegments, mapHnHiringComment, parseHnHeader, pickThreads, splitYcBatch } from './hn-whoishiring';

/** First paragraphs captured from "Ask HN: Who is hiring? (December 2026)" via the HN Algolia API (2026-12-18). */
const H = {
  exponent:
    'Exponent | Senior Software Engineer, Software Engineer | New York City (Flatiron) | HYBRID | Full-time | Senior $175k-$190k, Software Engineer $130k-$145k, plus bonus and equity | <a href="https:&#x2F;&#x2F;exponentfi.com&#x2F;careers" rel="nofollow">https:&#x2F;&#x2F;exponentfi.com&#x2F;careers</a>',
  ojin: 'Ojin | Staff Platform Engineer | HYBRID (Berlin) or REMOTE (CET ±2h) | Full-time',
  newLantern:
    'New Lantern | Infrastructure &#x2F; Platform Engineer | San Francisco, CA | ONSITE | Full-time | VISA | 220K–300K | <a href="https:&#x2F;&#x2F;newlantern.ai" rel="nofollow">https:&#x2F;&#x2F;newlantern.ai</a>',
  sumer:
    'SumerSports | Remote (US) | ML Ops Platform Engineer | Full-Time | $170-200K + 15% Bonus | fully paid health care benefits | Unlimited PTO | US Work Authorization Required - ** No Visa Sponsorship or Transfer support at this time **',
  affiliate: 'Affiliate Group| Software Engineer &amp; Data Analyst | Full-Time | REMOTE (US &amp; Canada) | $90,000 - $150,000 USD',
  ajax: 'Full Stack Engineer | Ajax | NYC Onsite | $210K–$270K + Equity',
  transcore:
    'TransCore | Multiple Roles (SRE &#x2F; Senior Engineer &#x2F; Principal Engineer) | Hybrid (Greater Atlanta Metro Area) | Full-time | <a href="https:&#x2F;&#x2F;transcore.com&#x2F;careers" rel="nofollow">https:&#x2F;&#x2F;transcore.com&#x2F;careers</a>',
  affitor:
    'Affitor | Software Engineer Intern | San Francisco Bay Area | ONSITE (hybrid: remote most of the week, in person weekly) | INTERNS | <a href="https:&#x2F;&#x2F;affitor.com&#x2F;careers&#x2F;engineer-intern?utm_source=hn" rel="nofollow">https:&#x2F;&#x2F;affitor.com&#x2F;careers&#x2F;engineer-intern?utm_source=hn</a>',
  tether: 'Tether &#x2F; Holepunch – Senior Node.js Software Engineer – 100% Remote Worldwide',
  evenstamp:
    'Evenstamp (<a href="https:&#x2F;&#x2F;evenstamp.com" rel="nofollow">https:&#x2F;&#x2F;evenstamp.com</a>) | [Systems &#x2F; Security Engineer] | REMOTE | Full-time',
  multifactor:
    'Multifactor (YC F25) | San Francisco | ONSITE | Full-time | Senior Software Engineer, Agent Infrastructure; Senior Full-Stack Engineer | $160k–$230k + 0.25%–0.5%',
  closed: 'APPLICATIONS CLOSED',
  seekingWork: 'SEEKING WORK | Remote (CET &#x2F; UTC+1) | Async-first\nPython &#x2F; Data Engineer &amp; Technical DACH Localization',
  wantsToBeHired: 'Location: Abuja, Nigeria   \nRemote: yes   \nWilling to relocate: yes\nRole: Associate or Junior Product Manager',
  noRole: 'Eagle | NYC | ONSITE | Full-time | $200K-$300K + equity',
};

describe('parseHnHeader', () => {
  it('parses the conventional Company | Role | Location | Workplace | Type | Salary | URL line', () => {
    const h = parseHnHeader(H.exponent)!;
    expect(h).toMatchObject({
      company: 'Exponent',
      title: 'Senior Software Engineer, Software Engineer',
      remote: 'hybrid',
      employmentTypes: ['Full-time'],
      salaryText: 'Senior $175k-$190k, Software Engineer $130k-$145k, plus bonus and equity',
      applyUrl: null, // a generic /careers page is not an application link
    });
    expect(h.locations).toEqual(['New York City (Flatiron)', 'HYBRID']);
    expect(h.links).toEqual(['https://exponentfi.com/careers']);
  });

  it('keeps mixed workplace text for the normalizer and records the remote scope', () => {
    const h = parseHnHeader(H.ojin)!;
    expect(h.title).toBe('Staff Platform Engineer');
    expect(h.remote).toBeNull();
    expect(h.remoteScopeText).toBe('HYBRID (Berlin) or REMOTE (CET ±2h)');
    expect(h.locations).toEqual(['HYBRID (Berlin) or REMOTE (CET ±2h)']);
  });

  it('reads the VISA flag, onsite and the company homepage', () => {
    const h = parseHnHeader(H.newLantern)!;
    expect(h).toMatchObject({
      company: 'New Lantern',
      title: 'Infrastructure / Platform Engineer',
      remote: 'onsite',
      visaSponsorship: true,
      salaryText: '220K–300K',
      companyWebsite: 'https://newlantern.ai',
      applyUrl: null,
    });
    expect(h.locations).toEqual(['San Francisco, CA', 'ONSITE']);
  });

  it('detects explicit "no visa sponsorship" and ignores benefits / eligibility notes', () => {
    const h = parseHnHeader(H.sumer)!;
    expect(h).toMatchObject({
      company: 'SumerSports',
      title: 'ML Ops Platform Engineer',
      remote: 'remote',
      remoteScopeText: 'Remote (US)',
      visaSponsorship: false,
      salaryText: '$170-200K + 15% Bonus',
    });
    expect(h.locations).toEqual(['Remote (US)']);
  });

  it('handles missing spaces before pipes and escaped ampersands', () => {
    expect(parseHnHeader(H.affiliate)).toMatchObject({
      company: 'Affiliate Group',
      title: 'Software Engineer & Data Analyst',
      remoteScopeText: 'REMOTE (US & Canada)',
      salaryText: '$90,000 - $150,000 USD',
    });
  });

  it('handles role-first headers', () => {
    expect(parseHnHeader(H.ajax)).toMatchObject({
      company: 'Ajax',
      title: 'Full Stack Engineer',
      salaryText: '$210K–$270K + Equity',
      tags: ['Equity'],
    });
  });

  it('accepts "Multiple Roles", intern titles, vacancy links and bracketed roles', () => {
    expect(parseHnHeader(H.transcore)?.title).toBe('Multiple Roles (SRE / Senior Engineer / Principal Engineer)');
    const a = parseHnHeader(H.affitor)!;
    expect(a.title).toBe('Software Engineer Intern');
    expect(a.employmentTypes).toEqual(['INTERNS']);
    expect(a.applyUrl).toBe('https://affitor.com/careers/engineer-intern?utm_source=hn');
    const e = parseHnHeader(H.evenstamp)!;
    expect(e).toMatchObject({ company: 'Evenstamp', title: 'Systems / Security Engineer', remote: 'remote', companyWebsite: 'https://evenstamp.com' });
  });

  it('supports dash-separated headers and YC batches', () => {
    expect(parseHnHeader(H.tether)).toMatchObject({ company: 'Tether / Holepunch', title: 'Senior Node.js Software Engineer', remote: 'remote' });
    const m = parseHnHeader(H.multifactor)!;
    expect(m).toMatchObject({ company: 'Multifactor', title: 'Senior Software Engineer, Agent Infrastructure; Senior Full-Stack Engineer', tags: ['YC F25'] });
    expect(m.locations).toEqual(['San Francisco', 'ONSITE']);
  });

  it('rejects notices, "seeking work" / "wants to be hired" posts and headers without a role', () => {
    for (const k of ['closed', 'seekingWork', 'wantsToBeHired', 'noRole'] as const) expect(parseHnHeader(H[k]), k).toBeNull();
  });
});

describe('helpers', () => {
  it('splits header segments', () => {
    expect(headerSegments('A | B | C')).toEqual(['A', 'B', 'C']);
    expect(headerSegments('A – B – C')).toEqual(['A', 'B', 'C']);
    expect(headerSegments('Zoo -- https://zoo.dev/ -- Los Angeles')).toEqual(['Zoo', 'https://zoo.dev/', 'Los Angeles']);
    expect(headerSegments('Only - one dash')).toEqual([]);
  });
  it('strips YC batches', () => {
    expect(splitYcBatch('SpruceID (YC W21)')).toEqual({ company: 'SpruceID', batch: 'YC W21' });
    expect(splitYcBatch('June (by BridgeMaker)')).toEqual({ company: 'June (by BridgeMaker)', batch: null });
  });
  it('takes the first paragraph', () => {
    expect(firstParagraph('Head | Role | X<p>Body<p>More')).toBe('Head | Role | X');
  });
  it('picks threads covering the window', () => {
    const threads = [
      { id: 'dec', created_at_i: Date.parse('2026-12-01T16:01:40Z') / 1000 },
      { id: 'nov', created_at_i: Date.parse('2026-11-02T16:01:37Z') / 1000 },
      { id: 'oct', created_at_i: Date.parse('2026-10-01T15:02:07Z') / 1000 },
    ];
    const now = Date.parse('2026-12-18T12:00:00Z');
    expect(pickThreads(threads, now - 7 * 86400000).map((t) => t.id)).toEqual(['dec']);
    expect(pickThreads(threads, now - 30 * 86400000).map((t) => t.id)).toEqual(['dec', 'nov']);
    expect(pickThreads(threads, now - 60 * 86400000).map((t) => t.id)).toEqual(['dec', 'nov', 'oct']);
    expect(pickThreads(threads, null).map((t) => t.id)).toEqual(['dec', 'nov']);
  });
});

describe('mapHnHiringComment', () => {
  it('builds a RawJobInput linking to the comment', () => {
    const job = mapHnHiringComment(
      { objectID: '50911461', comment_text: `${H.newLantern}<p>We build radiology software.`, created_at: '2026-12-15T22:05:31Z', parent_id: 50716606, author: 'x' },
      { id: 50716606, title: 'Ask HN: Who is hiring? (December 2026)' },
    )!;
    expect(job).toMatchObject({
      externalId: '50911461',
      title: 'Infrastructure / Platform Engineer',
      company: 'New Lantern',
      url: 'https://news.ycombinator.com/item?id=50911461',
      postedAt: '2026-12-15T22:05:31.000Z',
      visaSponsorship: true,
    });
    expect(job.descriptionHtml).toContain('radiology');
  });
  it('returns null for deleted comments', () => {
    expect(mapHnHiringComment({ objectID: '1', comment_text: null }, { id: 1, title: '' })).toBeNull();
  });
});
