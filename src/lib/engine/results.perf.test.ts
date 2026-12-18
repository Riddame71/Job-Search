/**
 * Performance budget for computeResults() (PRD §14: filtering < 30 ms for
 * 3,000 jobs). Uses the real title, boolean, location and salary modules.
 */
import { describe, expect, it } from 'vitest';
import type { Job, SearchFilters, SearchQuery } from '@/lib/types';
import { DEFAULT_ADVANCED, DEFAULT_FILTERS, DEFAULT_QUERY } from '@/lib/defaults';
import { computeResults } from './results';
import { makeJob, makeLocation, makeSelection } from './test-fixtures';

/** Small deterministic PRNG (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TITLES = [
  'Product Manager', 'Senior Product Manager', 'Product Manager, Payments', 'Group Product Manager', 'Product Owner',
  'Software Engineer', 'Senior Software Engineer', 'Staff Software Engineer, Platform', 'Backend Engineer', 'Frontend Developer',
  'Data Scientist', 'Data Engineer', 'Machine Learning Engineer', 'DevOps Engineer', 'Site Reliability Engineer',
  'Product Marketing Manager', 'Production Manager', 'Project Manager', 'Program Manager', 'Engineering Manager',
  'UX Designer', 'Product Designer', 'Sales Manager', 'Account Executive', 'Customer Success Manager',
  'Registered Nurse', 'Accountant', 'Financial Analyst', 'HR Business Partner', 'Recruiter',
];
const PLACES: [string, string, string][] = [
  ['Berlin', 'Germany', 'DE'], ['Munich', 'Germany', 'DE'], ['Hamburg', 'Germany', 'DE'], ['London', 'United Kingdom', 'GB'],
  ['Manchester', 'United Kingdom', 'GB'], ['Paris', 'France', 'FR'], ['Amsterdam', 'Netherlands', 'NL'], ['Madrid', 'Spain', 'ES'],
  ['New York', 'United States', 'US'], ['San Francisco', 'United States', 'US'], ['Austin', 'United States', 'US'], ['Toronto', 'Canada', 'CA'],
  ['Sydney', 'Australia', 'AU'], ['Singapore', 'Singapore', 'SG'], ['Bangalore', 'India', 'IN'], ['Dubai', 'United Arab Emirates', 'AE'],
];
const WORDS =
  'team product roadmap customers engineering design data platform payments growth strategy stakeholders analytics experiment ' +
  'python java typescript react kubernetes cloud aws azure gcp sql dashboards metrics hiring mentoring agile scrum delivery ' +
  'requirements discovery research launch market pricing revenue operations compliance security quality testing automation';
const POOL = WORDS.split(' ');

function makeCorpus(n: number): Job[] {
  const r = rng(42);
  const now = Date.parse('2026-12-18T12:00:00.000Z');
  const jobs: Job[] = [];
  for (let i = 0; i < n; i++) {
    const [city, country, cc] = PLACES[Math.floor(r() * PLACES.length)];
    const remote = r() < 0.2;
    const words: string[] = [];
    for (let w = 0; w < 200; w++) words.push(POOL[Math.floor(r() * POOL.length)]);
    const posted = r() < 0.1 ? null : new Date(now - Math.floor(r() * 30 * 86_400_000)).toISOString();
    const hasSalary = r() < 0.4;
    jobs.push(
      makeJob({
        id: `bench:${i}`,
        externalId: String(i),
        sourceId: `src${i % 12}`,
        title: TITLES[Math.floor(r() * TITLES.length)],
        company: `Company ${Math.floor(r() * 400)}`,
        locations: remote ? [] : [makeLocation({ city, country, countryCode: cc, raw: `${city}, ${country}` })],
        locationText: remote ? 'Remote' : `${city}, ${country}`,
        remoteType: remote ? 'remote' : r() < 0.3 ? 'hybrid' : 'onsite',
        remoteScope: remote ? (r() < 0.5 ? { type: 'worldwide', countries: [], regions: [], raw: 'Remote' } : { type: 'countries', countries: [cc], regions: [], raw: `Remote (${cc})` }) : { type: 'unknown', countries: [], regions: [], raw: null },
        postedAt: posted,
        salary: hasSalary ? { min: 40000 + Math.floor(r() * 100000), max: null, currency: r() < 0.5 ? 'USD' : 'EUR', period: 'year', raw: null, origin: 'structured' } : null,
        descriptionText: words.join(' '),
        skills: [POOL[Math.floor(r() * POOL.length)], POOL[Math.floor(r() * POOL.length)]],
        employmentTypes: ['full_time'],
      }),
    );
  }
  return jobs;
}

describe('computeResults performance', () => {
  it('filters + sorts 3,000 jobs in < 30 ms (warm)', () => {
    const jobs = makeCorpus(3000);
    const de = makeSelection({ id: 'country:DE', kind: 'country', countryCode: 'DE', countryName: 'Germany', name: 'Germany' });
    const gb = makeSelection({ id: 'country:GB', kind: 'country', countryCode: 'GB', countryName: 'United Kingdom', name: 'United Kingdom' });
    const query: SearchQuery = {
      ...DEFAULT_QUERY,
      titles: ['Product Manager', 'Software Engineer'],
      locations: [de, gb],
      includeRemote: true,
      advanced: { ...DEFAULT_ADVANCED, relatedTitles: true, includeKeywords: ['payments', 'python'], excludeKeywords: ['clearance'], booleanQuery: '(react OR kubernetes) AND NOT "cobol"' },
    };
    const filters: SearchFilters = { ...DEFAULT_FILTERS, datePosted: 14, includeUnknownDates: true, workplace: [], salaryDisclosure: 'all' };
    const rates = { base: 'USD' as const, rates: { USD: 1, EUR: 0.92 }, fetchedAt: '2026-12-18T00:00:00.000Z', provider: 'test' };
    const ctx = { tracker: {}, seen: {}, rates, now: new Date('2026-12-18T12:00:00.000Z'), excludedKeywords: ['unpaid'], excludedCompanies: ['Company 13'], currency: 'USD' };

    const t0 = performance.now();
    const first = computeResults(jobs, query, filters, 'relevance', ctx);
    const cold = performance.now() - t0;
    expect(first.matchedCount).toBeGreaterThan(0);

    const runs: number[] = [];
    for (let i = 0; i < 7; i++) {
      // A different sort/filter each time, as in real use (new filter objects defeat no caches we rely on).
      const t = performance.now();
      computeResults(jobs, query, { ...filters, salaryMin: i % 2 ? 60000 : null }, i % 2 ? 'salary_desc' : 'newest', ctx);
      runs.push(performance.now() - t);
    }
    runs.sort((a, b) => a - b);
    const median = runs[Math.floor(runs.length / 2)];
    console.info(`[perf] computeResults 3,000 jobs: cold ${cold.toFixed(1)} ms, warm median ${median.toFixed(1)} ms (min ${runs[0].toFixed(1)} ms)`);
    expect(median).toBeLessThan(30);
  });
});
