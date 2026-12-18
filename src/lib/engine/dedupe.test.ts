import { describe, expect, it } from 'vitest';
import { constituentsOf, dedupeJobs, dedupeTitleKey, descriptionSimilarity, locationsCompatible, mergeJobs, normalizeCompany } from './dedupe';
import { makeJob, makeLocation } from './test-fixtures';

const DESC =
  'We are looking for a product manager to own the payments roadmap, work with engineering and design, ' +
  'define requirements, analyse customer feedback, run discovery interviews, prioritise the backlog and ' +
  'ship features that delight merchants across Europe. You will partner with sales, support and finance.';
const OTHER_DESC =
  'Join our warehouse operations team to coordinate inbound logistics, supervise forklift drivers, ' +
  'maintain safety compliance, schedule shifts, manage inventory counts and report weekly metrics ' +
  'to the regional director. Night shifts and weekend availability required for this physical role.';

const berlin = makeLocation({ city: 'Berlin', state: 'Berlin', country: 'Germany', countryCode: 'DE' });
const munich = makeLocation({ city: 'Munich', state: 'Bavaria', country: 'Germany', countryCode: 'DE' });
const germany = makeLocation({ country: 'Germany', countryCode: 'DE' });

describe('normalizeCompany', () => {
  it.each([
    ['Stripe, Inc.', 'stripe'],
    ['The Home Depot', 'home depot'],
    ['Siemens AG', 'siemens'],
    ['Müller GmbH & Co. KG', 'muller'],
    ['ACME LTD', 'acme'],
  ])('%s → %s', (input, out) => {
    expect(normalizeCompany(input)).toBe(out);
  });
});

describe('dedupeTitleKey', () => {
  it('drops workplace / own-location suffix segments only', () => {
    const a = makeJob({ title: 'Product Manager (Remote)' });
    const b = makeJob({ title: 'Product Manager - Berlin', locations: [berlin] });
    const c = makeJob({ title: 'Product Manager, Payments' });
    expect(dedupeTitleKey(a)).toBe(dedupeTitleKey(makeJob({ title: 'Product Manager' })));
    expect(dedupeTitleKey(b)).toBe(dedupeTitleKey(makeJob({ title: 'Product Manager' })));
    expect(dedupeTitleKey(c)).not.toBe(dedupeTitleKey(makeJob({ title: 'Product Manager' })));
  });
});

describe('similarity + location helpers', () => {
  it('descriptionSimilarity is high for the same text and 0 for short/unrelated text', () => {
    const a = makeJob({ descriptionText: DESC });
    const b = makeJob({ descriptionText: `${DESC} Apply now!` });
    const c = makeJob({ descriptionText: OTHER_DESC });
    const short = makeJob({ descriptionText: 'Great job.' });
    expect(descriptionSimilarity(a, b)).toBeGreaterThan(0.9);
    expect(descriptionSimilarity(a, c)).toBeLessThan(0.2);
    expect(descriptionSimilarity(a, short)).toBe(0);
  });

  it('locationsCompatible: same city yes, different cities no, country vs city yes', () => {
    expect(locationsCompatible(makeJob({ locations: [berlin] }), makeJob({ locations: [berlin] }))).toBe(true);
    expect(locationsCompatible(makeJob({ locations: [berlin] }), makeJob({ locations: [munich] }))).toBe(false);
    expect(locationsCompatible(makeJob({ locations: [berlin] }), makeJob({ locations: [germany] }))).toBe(true);
  });
});

describe('dedupeJobs', () => {
  it('merges true duplicates across sources by shared canonical URL (tracking params ignored)', () => {
    const a = makeJob({
      sourceId: 'greenhouse',
      externalId: 'gh-12345',
      company: 'Stripe',
      url: 'https://boards.greenhouse.io/stripe/jobs/12345?utm_source=linkedin',
      locations: [berlin],
      postedBy: 'employer',
    });
    const b = makeJob({
      sourceId: 'aggregator',
      externalId: 'agg-1',
      company: 'Stripe, Inc.',
      url: 'https://aggregator.example/jobs/1',
      applyUrl: 'https://boards.greenhouse.io/stripe/jobs/12345/',
      locations: [berlin],
    });
    const out = dedupeJobs([b, a], { sourceRank: (id) => (id === 'greenhouse' ? 2 : 0) });
    expect(out).toHaveLength(1);
    const m = out[0];
    expect(m.sources.map((s) => s.sourceId).sort()).toEqual(['aggregator', 'greenhouse']);
    expect(m.allIds.sort()).toEqual([a.id, b.id].sort());
    // Prefers the ATS copy as primary and its link as the apply URL.
    expect(m.id).toBe(a.id);
    expect(m.applyUrl).toBe(a.url);
    expect(constituentsOf(m)).toHaveLength(2);
  });

  it('merges by shared external id', () => {
    const a = makeJob({ sourceId: 's1', externalId: 'REQ-99881', url: 'https://a.example/1', locations: [berlin] });
    const b = makeJob({ sourceId: 's2', externalId: 'REQ-99881', url: 'https://b.example/2', locations: [munich] });
    expect(dedupeJobs([a, b])).toHaveLength(1);
  });

  it('merges by compatible location + similar description, keeping earliest date and richest description', () => {
    const a = makeJob({
      sourceId: 's1',
      externalId: 'x1',
      url: 'https://a.example/1',
      locations: [berlin],
      descriptionText: DESC.slice(0, 220),
      descriptionTruncated: true,
      postedAt: '2026-12-10T00:00:00.000Z',
    });
    const b = makeJob({
      sourceId: 's2',
      externalId: 'y2',
      url: 'https://b.example/2',
      locations: [berlin],
      descriptionText: DESC,
      postedAt: '2026-12-12T00:00:00.000Z',
      salary: { min: 70000, max: 90000, currency: 'EUR', period: 'year', raw: '€70k–90k', origin: 'structured' },
    });
    const out = dedupeJobs([a, b]);
    expect(out).toHaveLength(1);
    expect(out[0].postedAt).toBe('2026-12-10T00:00:00.000Z');
    expect(out[0].descriptionText).toBe(DESC);
    expect(out[0].descriptionTruncated).toBe(false);
    expect(out[0].salary?.min).toBe(70000);
  });

  it('never merges the same title at the same company in different cities', () => {
    const a = makeJob({ sourceId: 's1', externalId: 'x1', locations: [berlin], descriptionText: DESC });
    const b = makeJob({ sourceId: 's2', externalId: 'y2', locations: [munich], descriptionText: DESC });
    expect(dedupeJobs([a, b])).toHaveLength(2);
  });

  it('a country-only copy cannot chain two different cities together', () => {
    const a = makeJob({ sourceId: 's1', externalId: 'x1', locations: [berlin], descriptionText: DESC });
    const c = makeJob({ sourceId: 's3', externalId: 'z3', locations: [germany], descriptionText: DESC });
    const b = makeJob({ sourceId: 's2', externalId: 'y2', locations: [munich], descriptionText: DESC });
    const out = dedupeJobs([a, c, b]);
    expect(out).toHaveLength(2);
    const merged = out.find((j) => j.allIds.length === 2)!;
    expect(merged.allIds.sort()).toEqual([a.id, c.id].sort());
  });

  it('never merges two postings from the same source', () => {
    const a = makeJob({ sourceId: 's1', externalId: 'x1', locations: [berlin], descriptionText: DESC });
    const b = makeJob({ sourceId: 's1', externalId: 'x2', locations: [berlin], descriptionText: DESC });
    expect(dedupeJobs([a, b])).toHaveLength(2);
  });

  it('does not merge when descriptions differ or posting dates are far apart', () => {
    const a = makeJob({ sourceId: 's1', externalId: 'x1', locations: [berlin], descriptionText: DESC });
    const b = makeJob({ sourceId: 's2', externalId: 'y2', locations: [berlin], descriptionText: OTHER_DESC });
    expect(dedupeJobs([a, b])).toHaveLength(2);
    const c = makeJob({ sourceId: 's1', externalId: 'x3', locations: [berlin], descriptionText: DESC, postedAt: '2026-01-01T00:00:00.000Z' });
    const d = makeJob({ sourceId: 's2', externalId: 'y4', locations: [berlin], descriptionText: DESC, postedAt: '2026-12-01T00:00:00.000Z' });
    expect(dedupeJobs([c, d])).toHaveLength(2);
  });

  it('does not merge different titles or companies even with the same URL host', () => {
    const a = makeJob({ sourceId: 's1', externalId: 'x1', company: 'Acme', locations: [berlin], descriptionText: DESC });
    const b = makeJob({ sourceId: 's2', externalId: 'y2', company: 'Globex', locations: [berlin], descriptionText: DESC });
    const c = makeJob({ sourceId: 's3', externalId: 'z3', title: 'Product Marketing Manager', locations: [berlin], descriptionText: DESC });
    expect(dedupeJobs([a, b, c])).toHaveLength(3);
  });

  it('conflicting sponsorship statements never become "offered"', () => {
    const a = makeJob({ sourceId: 's1', externalId: 'REQ-55555', visa: { status: 'offered', evidence: ['We sponsor visas'], origin: 'description' } });
    const b = makeJob({ sourceId: 's2', externalId: 'REQ-55555', visa: { status: 'not_offered', evidence: ['No sponsorship'], origin: 'description' } });
    expect(dedupeJobs([a, b])[0].visa.status).toBe('not_offered');
  });

  it('same id twice: the later copy wins, first position kept; singletons keep identity', () => {
    const a1 = makeJob({ id: 's1:1', sourceId: 's1', externalId: '1', title: 'Product Manager' });
    const other = makeJob({ sourceId: 's2', externalId: '2', title: 'Data Engineer' });
    const a2 = { ...a1, title: 'Product Manager', descriptionText: 'updated' };
    const out = dedupeJobs([a1, other, a2]);
    expect(out.map((j) => j.id)).toEqual(['s1:1', other.id]);
    expect(out[0]).toBe(a2);
    expect(out[1]).toBe(other);
  });
});

describe('mergeJobs', () => {
  it('re-merges incrementally and replaces updated copies of the same id', () => {
    const a = makeJob({ sourceId: 'greenhouse', externalId: 'gh-777', url: 'https://boards.greenhouse.io/acme/jobs/777', locations: [berlin] });
    const b = makeJob({ sourceId: 'agg', externalId: 'agg-1', applyUrl: 'https://boards.greenhouse.io/acme/jobs/777', locations: [berlin] });
    const first = mergeJobs([], [a]);
    expect(first).toHaveLength(1);
    const second = mergeJobs(first, [b]);
    expect(second).toHaveLength(1);
    expect(second[0].sources).toHaveLength(2);
    const bUpdated = { ...b, descriptionText: DESC };
    const third = mergeJobs(second, [bUpdated]);
    expect(third).toHaveLength(1);
    expect(third[0].descriptionText).toBe(DESC);
    expect(constituentsOf(third[0])).toHaveLength(2);
  });
});
