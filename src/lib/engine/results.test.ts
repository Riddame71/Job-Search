import { describe, expect, it, vi } from 'vitest';
import type { Job, SearchFilters, SearchQuery, TrackerRecord } from '@/lib/types';
import { DEFAULT_ADVANCED, DEFAULT_FILTERS, DEFAULT_QUERY } from '@/lib/defaults';
import { computeResults, type ResultsContext } from './results';
import { makeJob, makeLocation, makeSelection } from './test-fixtures';

// Deterministic location matcher (the real one is tested by the geo module):
// country-code matching + remote eligibility when includeRemote is set.
vi.mock('@/lib/geo/match', () => ({
  matchLocation: (
    job: Job,
    include: { countryCode: string | null }[],
    exclude: { countryCode: string | null }[],
    opts: { includeRemote: boolean },
  ) => {
    const codes = job.locations.map((l) => l.countryCode).filter(Boolean);
    if (exclude.some((s) => codes.includes(s.countryCode))) return { match: false, score: 0, reason: 'excluded' };
    if (!include.length) return { match: true, score: 1, reason: null };
    if (include.some((s) => codes.includes(s.countryCode))) return { match: true, score: 0.7, reason: 'country' };
    if (opts.includeRemote && job.remoteType === 'remote') {
      if (job.remoteScope.type === 'worldwide') return { match: true, score: 0.5, reason: 'remote worldwide' };
      if (include.some((s) => s.countryCode && job.remoteScope.countries.includes(s.countryCode))) return { match: true, score: 0.5, reason: 'remote' };
    }
    return { match: false, score: 0, reason: null };
  },
}));

const NOW = new Date('2026-12-18T12:00:00.000Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
const daysAgo = (d: number) => hoursAgo(d * 24);

function q(p: Partial<SearchQuery> = {}, adv: Partial<SearchQuery['advanced']> = {}): SearchQuery {
  return { ...DEFAULT_QUERY, titles: [], ...p, advanced: { ...DEFAULT_ADVANCED, relatedTitles: false, ...adv } };
}

/** Filters that let everything through (unknown dates included, any date). */
function f(p: Partial<SearchFilters> = {}): SearchFilters {
  return { ...DEFAULT_FILTERS, datePosted: 'any', includeUnknownDates: true, hideNotInterested: false, ...p };
}

function ctx(p: Partial<ResultsContext> = {}): ResultsContext {
  return { tracker: {}, seen: {}, rates: null, now: NOW, excludedKeywords: [], excludedCompanies: [], ...p };
}

const ids = (jobs: Job[]) => jobs.map((j) => j.id).sort();

function record(job: Job, status: TrackerRecord['status']): TrackerRecord {
  return {
    id: job.id,
    aliases: [job.id],
    status,
    notes: '',
    job,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    appliedAt: status === 'applied' ? NOW.toISOString() : null,
    statusHistory: [{ status, at: NOW.toISOString() }],
  };
}

describe('computeResults — title matching', () => {
  const jobs = [
    makeJob({ id: 'a', title: 'Senior Product Manager' }),
    makeJob({ id: 'b', title: 'Product Manager, Payments' }),
    makeJob({ id: 'c', title: 'Manager, Product' }),
    makeJob({ id: 'd', title: 'Production Manager' }),
    makeJob({ id: 'e', title: 'Product Marketing Manager' }),
    makeJob({ id: 'f', title: 'Product Manager' }),
  ];

  it('matches title variants but not look-alikes', () => {
    const r = computeResults(jobs, q({ titles: ['Product Manager'] }), f(), 'relevance', ctx());
    expect(ids(r.jobs)).toEqual(['a', 'b', 'c', 'f']);
    expect(r.matchedCount).toBe(4);
    expect(r.jobs[0].id).toBe('f'); // exact title ranks first
  });

  it('exact title mode keeps only the phrase', () => {
    const r = computeResults(jobs, q({ titles: ['Product Manager'] }, { exactTitle: true }), f(), 'relevance', ctx());
    expect(ids(r.jobs)).toEqual(['a', 'b', 'f']);
  });

  it('no titles → every job matches', () => {
    expect(computeResults(jobs, q(), f(), 'relevance', ctx()).jobs).toHaveLength(jobs.length);
  });
});

describe('computeResults — keywords, boolean and exclusions', () => {
  const jobs = [
    makeJob({ id: 'py', title: 'Software Engineer', descriptionText: 'We use Python and Django on AWS.', skills: ['Python'] }),
    makeJob({ id: 'go', title: 'Software Engineer', descriptionText: 'Backend services in Go and Kubernetes.' }),
    makeJob({ id: 'java', title: 'Java Developer', company: 'Initech', descriptionText: 'Spring Boot microservices; clearance required.' }),
  ];

  it('include keywords: any vs all, matched over searchIn fields', () => {
    expect(ids(computeResults(jobs, q({}, { includeKeywords: ['python', 'kubernetes'] }), f(), 'relevance', ctx()).jobs)).toEqual(['go', 'py']);
    expect(ids(computeResults(jobs, q({}, { includeKeywords: ['python', 'django'], includeMode: 'all' }), f(), 'relevance', ctx()).jobs)).toEqual(['py']);
    // Restricted to titles only: "python" is not in any title.
    expect(computeResults(jobs, q({}, { includeKeywords: ['python'], searchIn: ['title'] }), f(), 'relevance', ctx()).jobs).toHaveLength(0);
    // Company field.
    expect(ids(computeResults(jobs, q({}, { includeKeywords: ['initech'], searchIn: ['company'] }), f(), 'relevance', ctx()).jobs)).toEqual(['java']);
  });

  it('exclude keywords (advanced) and settings excluded keywords/companies', () => {
    expect(ids(computeResults(jobs, q({}, { excludeKeywords: ['clearance'] }), f(), 'relevance', ctx()).jobs)).toEqual(['go', 'py']);
    expect(ids(computeResults(jobs, q(), f(), 'relevance', ctx({ excludedKeywords: ['kubernetes'] })).jobs)).toEqual(['java', 'py']);
    expect(ids(computeResults(jobs, q(), f(), 'relevance', ctx({ excludedCompanies: ['Initech LLC'] })).jobs)).toEqual(['go', 'py']);
  });

  it('boolean query filters; a parse error is reported and does not filter', () => {
    const r = computeResults(jobs, q({}, { booleanQuery: '(python OR go) AND NOT django' }), f(), 'relevance', ctx());
    expect(ids(r.jobs)).toEqual(['go']);
    expect(r.booleanError).toBeNull();
    const bad = computeResults(jobs, q({}, { booleanQuery: '(python OR' }), f(), 'relevance', ctx());
    expect(bad.booleanError).toBeTruthy();
    expect(bad.jobs).toHaveLength(3);
  });

  it('keyword hits raise relevance', () => {
    const r = computeResults(jobs, q({}, { includeKeywords: ['python', 'django', 'go'] }), f(), 'relevance', ctx());
    expect(r.jobs[0].id).toBe('py');
    expect(r.scores.py).toBeGreaterThan(r.scores.go);
  });
});

describe('computeResults — locations', () => {
  const de = makeSelection({ id: 'country:DE', kind: 'country', countryCode: 'DE', name: 'Germany' });
  const jobs = [
    makeJob({ id: 'berlin', locations: [makeLocation({ city: 'Berlin', countryCode: 'DE', country: 'Germany' })] }),
    makeJob({ id: 'paris', locations: [makeLocation({ city: 'Paris', countryCode: 'FR', country: 'France' })] }),
    makeJob({ id: 'remote-ww', remoteType: 'remote', remoteScope: { type: 'worldwide', countries: [], regions: [], raw: 'Remote' } }),
    makeJob({ id: 'remote-us', remoteType: 'remote', remoteScope: { type: 'countries', countries: ['US'], regions: [], raw: 'Remote (US)' } }),
  ];

  it('include location with/without remote eligibility (PRD §5.1)', () => {
    expect(ids(computeResults(jobs, q({ locations: [de], includeRemote: true }), f(), 'relevance', ctx()).jobs)).toEqual(['berlin', 'remote-ww']);
    expect(ids(computeResults(jobs, q({ locations: [de], includeRemote: false }), f(), 'relevance', ctx()).jobs)).toEqual(['berlin']);
  });

  it('excluded locations', () => {
    expect(ids(computeResults(jobs, q({ excludedLocations: [de] }), f(), 'relevance', ctx()).jobs)).toEqual(['paris', 'remote-us', 'remote-ww']);
  });

  it('a physical match scores higher than remote eligibility', () => {
    const r = computeResults(jobs, q({ locations: [de], includeRemote: true }), f(), 'relevance', ctx());
    expect(r.jobs[0].id).toBe('berlin');
  });
});

describe('computeResults — date posted', () => {
  const jobs = [
    makeJob({ id: 'h2', postedAt: hoursAgo(2) }),
    makeJob({ id: 'h30', postedAt: hoursAgo(30) }),
    makeJob({ id: 'd10', postedAt: daysAgo(10) }),
    makeJob({ id: 'd20', postedAt: daysAgo(20) }),
    makeJob({ id: 'unknown', postedAt: null }),
  ];

  it('rolling N×24h windows', () => {
    expect(ids(computeResults(jobs, q(), f({ datePosted: 1, includeUnknownDates: false }), 'relevance', ctx()).jobs)).toEqual(['h2']);
    expect(ids(computeResults(jobs, q(), f({ datePosted: 2, includeUnknownDates: false }), 'relevance', ctx()).jobs)).toEqual(['h2', 'h30']);
    expect(ids(computeResults(jobs, q(), f({ datePosted: 14, includeUnknownDates: false }), 'relevance', ctx()).jobs)).toEqual(['d10', 'h2', 'h30']);
  });

  it('unknown dates only when includeUnknownDates', () => {
    expect(ids(computeResults(jobs, q(), f({ datePosted: 1, includeUnknownDates: true }), 'relevance', ctx()).jobs)).toEqual(['h2', 'unknown']);
    expect(ids(computeResults(jobs, q(), f({ datePosted: 'any', includeUnknownDates: false }), 'relevance', ctx()).jobs)).toEqual(['d10', 'd20', 'h2', 'h30']);
  });

  it('"older than 14 days" = known dates older than 14 days', () => {
    expect(ids(computeResults(jobs, q(), f({ datePosted: 'older_than_14', includeUnknownDates: false }), 'relevance', ctx()).jobs)).toEqual(['d20']);
  });

  it('counts unknown dates in facets', () => {
    expect(computeResults(jobs, q(), f(), 'relevance', ctx()).facets.unknownDate).toBe(1);
  });
});

describe('computeResults — every facet filter', () => {
  const usd = (min: number, max: number) => ({ min, max, currency: 'USD', period: 'year' as const, raw: null, origin: 'structured' as const });
  const yes = { value: true, evidence: 'stated' };
  const base = makeJob({ id: 'base' });
  const cases: [string, Partial<SearchFilters>, Partial<Job>][] = [
    ['workplace', { workplace: ['remote'] }, { remoteType: 'remote' }],
    ['remoteScope worldwide', { workplace: ['remote'], remoteScope: 'worldwide' }, { remoteType: 'remote', remoteScope: { type: 'worldwide', countries: [], regions: [], raw: null } }],
    ['visa', { visa: ['offered'] }, { visa: { status: 'offered', evidence: ['We sponsor'], origin: 'description' } }],
    ['employmentTypes', { employmentTypes: ['contract'] }, { employmentTypes: ['contract'] }],
    ['experienceLevels', { experienceLevels: ['senior'] }, { experienceLevel: 'senior' }],
    ['noExperienceRequired', { noExperienceRequired: true }, { noExperienceRequired: true }],
    ['salaryDisclosure disclosed', { salaryDisclosure: 'disclosed' }, { salary: usd(100000, 120000) }],
    ['salaryMin', { salaryMin: 90000 }, { salary: usd(80000, 100000) }],
    ['companies', { companies: ['Globex'] }, { company: 'Globex Corporation' }],
    ['industries', { industries: ['fintech'] }, { companyIndustry: 'Fintech' }],
    ['companySizes', { companySizes: ['51-200'] }, { companySize: '51-200' }],
    ['postedBy', { postedBy: ['employer'] }, { postedBy: 'employer' }],
    ['education', { education: ['master'] }, { education: ['master'] }],
    ['englishSpeaking', { englishSpeaking: true }, { englishSpeaking: true }],
    ['languages', { languages: ['German'] }, { languages: ['german'] }],
    ['securityClearance required', { securityClearance: 'required' }, { securityClearance: yes }],
    ['equity', { equity: true }, { equity: yes }],
    ['relocation', { relocation: true }, { relocation: yes }],
    ['hasDeadline', { hasDeadline: true }, { applicationDeadline: '2027-01-31' }],
    ['easyApply', { easyApply: true }, { easyApply: true }],
    ['sources', { sources: ['other-source'] }, { sourceId: 'other-source', sources: [{ sourceId: 'other-source', sourceName: 'Other', jobId: 'other-source:1', externalId: '1', url: 'https://x.example/1', applyUrl: null, postedAt: null }] }],
  ];

  it.each(cases)('%s keeps only matching jobs', (_name, filter, matching) => {
    const yesJob = makeJob({ id: 'yes', ...matching } as Partial<Job>);
    const r = computeResults([base, yesJob], q(), f(filter), 'relevance', ctx());
    expect(ids(r.jobs)).toEqual(['yes']);
    // Facets are computed before facet filters: both jobs are counted.
    expect(r.facets.total).toBe(2);
  });

  it('inverse filters: excludedCompanies, excludeAgencies, securityClearance exclude, undisclosed salary', () => {
    const agency = makeJob({ id: 'agency', postedBy: 'agency', company: 'Hays', securityClearance: yes, salary: usd(1, 2) });
    expect(ids(computeResults([base, agency], q(), f({ excludeAgencies: true }), 'relevance', ctx()).jobs)).toEqual(['base']);
    expect(ids(computeResults([base, agency], q(), f({ excludedCompanies: ['hays'] }), 'relevance', ctx()).jobs)).toEqual(['base']);
    expect(ids(computeResults([base, agency], q(), f({ securityClearance: 'exclude' }), 'relevance', ctx()).jobs)).toEqual(['base']);
    expect(ids(computeResults([base, agency], q(), f({ salaryDisclosure: 'undisclosed' }), 'relevance', ctx()).jobs)).toEqual(['base']);
  });

  it('maxYearsExperience keeps jobs without a stated requirement', () => {
    const five = makeJob({ id: 'five', yearsExperienceMin: 5 });
    const two = makeJob({ id: 'two', yearsExperienceMin: 2 });
    expect(ids(computeResults([base, five, two], q(), f({ maxYearsExperience: 3 }), 'relevance', ctx()).jobs)).toEqual(['base', 'two']);
  });

  it('salary range converts currency and period; undisclosed salaries are excluded by a range', () => {
    const eurMonthly = makeJob({ id: 'eur', salary: { min: 8000, max: 9000, currency: 'EUR', period: 'month', raw: null, origin: 'structured' } });
    const rates = { base: 'USD' as const, rates: { USD: 1, EUR: 0.5 }, fetchedAt: '2026-12-17T00:00:00.000Z', provider: 'test' };
    // 8000 EUR/month = 96k EUR/year = 192k USD/year at 0.5 EUR per USD.
    const r = computeResults([base, eurMonthly], q(), f({ salaryMin: 150000 }), 'relevance', ctx({ rates }));
    expect(ids(r.jobs)).toEqual(['eur']);
    // Without rates a foreign salary cannot be compared → excluded from a range.
    expect(computeResults([eurMonthly], q(), f({ salaryMin: 150000 }), 'relevance', ctx()).jobs).toHaveLength(0);
  });

  it('newlyDiscovered uses first-seen times', () => {
    const fresh = makeJob({ id: 'fresh' });
    const old = makeJob({ id: 'old' });
    const seen = { fresh: hoursAgo(3), old: daysAgo(5) };
    const r = computeResults([fresh, old], q(), f({ newlyDiscovered: true }), 'relevance', ctx({ seen }));
    expect(ids(r.jobs)).toEqual(['fresh']);
    expect(r.facets.newlyDiscovered).toBe(1);
  });

  it('hideNotInterested / hideApplied use the tracker (also via aliases)', () => {
    const ni = makeJob({ id: 'ni' });
    const applied = makeJob({ id: 'applied' });
    const merged = makeJob({ id: 'merged', allIds: ['merged', 'old-id'] });
    const tracker = { ni: record(ni, 'not_interested'), applied: record(applied, 'interviewing'), 'old-id': { ...record(merged, 'not_interested'), id: 'old-id', aliases: ['old-id'] } };
    const all = [base, ni, applied, merged];
    expect(ids(computeResults(all, q(), f({ hideNotInterested: true }), 'relevance', ctx({ tracker })).jobs)).toEqual(['applied', 'base']);
    expect(ids(computeResults(all, q(), f({ hideApplied: true }), 'relevance', ctx({ tracker })).jobs)).toEqual(['base', 'merged', 'ni']);
  });
});

describe('computeResults — facets', () => {
  it('counts over query matches before facet filters', () => {
    const jobs = [
      makeJob({ id: '1', title: 'Product Manager', remoteType: 'remote', company: 'Acme Inc', sourceId: 's1' }),
      makeJob({ id: '2', title: 'Product Manager', remoteType: 'onsite', company: 'ACME', sourceId: 's2' }),
      makeJob({ id: '3', title: 'Data Engineer', remoteType: 'remote', company: 'Globex', sourceId: 's1' }),
    ];
    const r = computeResults(jobs, q({ titles: ['Product Manager'] }), f({ workplace: ['remote'] }), 'relevance', ctx());
    expect(ids(r.jobs)).toEqual(['1']);
    expect(r.facets.total).toBe(2);
    expect(r.facets.workplace.remote).toBe(1);
    expect(r.facets.workplace.onsite).toBe(1);
    expect(r.facets.sources).toEqual({ s1: 1, s2: 1 });
    expect(r.facets.companies).toEqual([{ name: 'Acme Inc', count: 2 }]);
  });
});

describe('computeResults — sorting', () => {
  const usd = (min: number | null, max: number | null) => ({ min, max, currency: 'USD', period: 'year' as const, raw: null, origin: 'structured' as const });
  const jobs = [
    makeJob({ id: 'new', postedAt: hoursAgo(1), salary: usd(50000, 60000) }),
    makeJob({ id: 'mid', postedAt: daysAgo(3), salary: usd(150000, 200000) }),
    makeJob({ id: 'old', postedAt: daysAgo(9), salary: null }),
    makeJob({ id: 'nodate', postedAt: null, salary: usd(90000, null) }),
  ];

  it('newest / oldest with unknown dates last', () => {
    expect(computeResults(jobs, q(), f(), 'newest', ctx()).jobs.map((j) => j.id)).toEqual(['new', 'mid', 'old', 'nodate']);
    expect(computeResults(jobs, q(), f(), 'oldest', ctx()).jobs.map((j) => j.id)).toEqual(['old', 'mid', 'new', 'nodate']);
  });

  it('salary high→low and low→high with unknown salary last', () => {
    expect(computeResults(jobs, q(), f(), 'salary_desc', ctx()).jobs.map((j) => j.id)).toEqual(['mid', 'nodate', 'new', 'old']);
    expect(computeResults(jobs, q(), f(), 'salary_asc', ctx()).jobs.map((j) => j.id)).toEqual(['new', 'nodate', 'mid', 'old']);
  });

  it('salary sort converts to the settings currency per year', () => {
    const rates = { base: 'USD' as const, rates: { USD: 1, GBP: 0.8 }, fetchedAt: '2026-12-17T00:00:00.000Z', provider: 'test' };
    const gbpHourly = makeJob({ id: 'gbp', salary: { min: 100, max: 120, currency: 'GBP', period: 'hour', raw: null, origin: 'structured' } });
    // 120 GBP/h × 2080 = 249,600 GBP/yr ≈ 312k USD → ranks above 'mid' (200k USD).
    const r = computeResults([...jobs, gbpHourly], q(), f(), 'salary_desc', ctx({ rates, currency: 'USD' }));
    expect(r.jobs[0].id).toBe('gbp');
  });

  it('discovered = most recently first-seen first, using the seen map', () => {
    const seen = { new: daysAgo(4), mid: hoursAgo(1), old: daysAgo(2), nodate: daysAgo(10) };
    const r = computeResults(jobs, q(), f(), 'discovered', ctx({ seen }));
    expect(r.jobs.map((j) => j.id)).toEqual(['mid', 'old', 'new', 'nodate']);
  });

  it('relevance prefers recent, complete postings when titles tie', () => {
    const r = computeResults(jobs, q(), f(), 'relevance', ctx());
    expect(r.jobs[0].id).toBe('new');
    expect(r.jobs[r.jobs.length - 1].id).toBe('nodate');
  });
});
