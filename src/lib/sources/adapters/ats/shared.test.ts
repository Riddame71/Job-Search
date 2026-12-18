import { describe, expect, it } from 'vitest';
import type { AdapterContext } from '@/lib/sources/types';
import type { SourceSearchParams } from '@/lib/types';
import { createLimiter, HttpError } from '@/lib/server/http';
import {
  buildQueryPlan,
  containsPhrase,
  employmentTypesFrom,
  fanOut,
  isThrottled,
  joinPlace,
  nameFromSlug,
  parseBoardInput,
  resetThrottle,
  resolveBoards,
  salaryPeriodFrom,
  splitExternalId,
  toMs,
  workplaceFromLabel,
  type BoardPayload,
  type CompanyEntry,
  type FanOutSpec,
} from './shared';

const NOW = new Date('2026-12-18T12:00:00Z');
const DAY = 86_400_000;

const baseParams: SourceSearchParams = {
  titles: [],
  relatedTitles: false,
  exactTitle: false,
  keywords: [],
  locations: [],
  workplace: [],
  maxAgeDays: null,
  page: 1,
  limit: 300,
  customBoards: [],
};

function fakeCtx(signal = new AbortController().signal): AdapterContext & { warnings: string[] } {
  const warnings: string[] = [];
  return {
    signal,
    fetchJson: async () => {
      throw new Error('no network in tests');
    },
    fetchText: async () => {
      throw new Error('no network in tests');
    },
    limit: createLimiter(4),
    warn: (m) => warnings.push(m),
    env: {},
    now: NOW,
    warnings,
  };
}

interface FakeJob {
  id: string;
  title: string;
  postedMs: number | null;
}

let uniq = 0;
/** Fan-out spec over in-memory boards; `boards[slug]` = jobs, or an Error to throw, or 'hang'. */
function fakeSpec(boards: Record<string, FakeJob[] | Error | 'hang'>, budgetMs = 2000): FanOutSpec<FakeJob> {
  return {
    ats: 'greenhouse',
    label: 'Fake',
    queryMode: 'board',
    budgetMs,
    async load(board): Promise<BoardPayload<FakeJob>> {
      const b = boards[board.slug];
      if (b === 'hang') return new Promise(() => {});
      if (b instanceof Error) throw b;
      return { jobs: b ?? [] };
    },
    jobKey: (j) => j.id,
    title: (j) => j.title,
    publishedAtMs: (j) => j.postedMs,
    map: (j, board) => ({ externalId: `${board.slug}:${j.id}`, title: j.title, company: board.name ?? board.slug, url: `https://example.com/${j.id}` }),
  };
}

const entries = (...slugs: string[]): CompanyEntry[] => slugs.map((slug) => ({ slug, name: slug.toUpperCase(), verifiedAt: '2026-12-18' }));

describe('parseBoardInput', () => {
  it('accepts plain slugs and careers URLs', () => {
    expect(parseBoardInput('greenhouse', 'airbnb')).toBe('airbnb');
    expect(parseBoardInput('greenhouse', 'https://boards.greenhouse.io/airbnb')).toBe('airbnb');
    expect(parseBoardInput('greenhouse', 'https://job-boards.greenhouse.io/airbnb/jobs/123')).toBe('airbnb');
    expect(parseBoardInput('greenhouse', 'https://boards.greenhouse.io/embed/job_board?for=stripe')).toBe('stripe');
    expect(parseBoardInput('lever', 'https://jobs.lever.co/palantir/abc')).toBe('palantir');
    expect(parseBoardInput('ashby', 'jobs.ashbyhq.com/ramp')).toBe('ramp');
    expect(parseBoardInput('workable', 'https://apply.workable.com/blueground/')).toBe('blueground');
    expect(parseBoardInput('smartrecruiters', 'https://careers.smartrecruiters.com/BoschGroup')).toBe('BoschGroup');
    expect(parseBoardInput('recruitee', 'https://bunq.recruitee.com/o/some-job')).toBe('bunq');
    expect(parseBoardInput('personio', 'https://personio.jobs.personio.de/job/1')).toBe('personio');
    expect(parseBoardInput('breezy', 'https://acme.breezy.hr/p/abc')).toBe('acme');
    expect(parseBoardInput('recruitee', 'bunq.recruitee.com')).toBe('bunq');
    // Some real board slugs contain dots.
    expect(parseBoardInput('ashby', 'kraken.com')).toBe('kraken.com');
  });

  it('parses Workday sites and validates the slug format', () => {
    expect(parseBoardInput('workday', 'https://workday.wd5.myworkdayjobs.com/en-US/Workday')).toBe('workday|wd5|Workday');
    expect(parseBoardInput('workday', 'https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/x')).toBe('nvidia|wd5|NVIDIAExternalCareerSite');
    expect(parseBoardInput('workday', 'nvidia|wd5|NVIDIAExternalCareerSite')).toBe('nvidia|wd5|NVIDIAExternalCareerSite');
    expect(parseBoardInput('workday', 'nvidia')).toBeNull();
  });

  it('rejects injection attempts', () => {
    expect(parseBoardInput('greenhouse', '../../etc/passwd')).toBeNull();
    expect(parseBoardInput('greenhouse', 'a b')).toBeNull();
    expect(parseBoardInput('lever', '')).toBeNull();
    expect(parseBoardInput('greenhouse', 'https://evil.example.com/airbnb')).toBeNull();
    expect(parseBoardInput('recruitee', 'https://recruitee.com.evil.io/x')).toBeNull();
  });
});

describe('resolveBoards', () => {
  it('merges custom boards first, dedupes case-insensitively, and reports invalid ones', () => {
    const { boards, invalid } = resolveBoards('greenhouse', entries('airbnb', 'stripe'), [
      { ats: 'greenhouse', slug: 'https://boards.greenhouse.io/Stripe', name: 'Stripe Inc' },
      { ats: 'greenhouse', slug: 'newco' },
      { ats: 'lever', slug: 'palantir' },
      { ats: 'greenhouse', slug: 'bad slug!' },
    ]);
    expect(boards.map((b) => b.slug)).toEqual(['Stripe', 'newco', 'airbnb']);
    expect(boards[0]).toMatchObject({ custom: true, name: 'Stripe Inc' });
    expect(boards[1].name).toBeNull();
    expect(invalid).toEqual(['bad slug!']);
  });
});

describe('helpers', () => {
  it('joins place parts without repeats', () => {
    expect(joinPlace(['Singapore', 'Singapore', 'Singapore'])).toBe('Singapore');
    expect(joinPlace(['Berlin', null, 'Germany'])).toBe('Berlin, Germany');
    expect(joinPlace(['New York', 'New York', 'United States'])).toBe('New York, New York, United States');
  });

  it('parses dates in ATS formats', () => {
    expect(toMs('2026-12-15 10:26:39 UTC')).toBe(Date.parse('2026-12-15T10:26:39Z'));
    expect(toMs('2026-12-14T10:20:24-05:00')).toBe(Date.parse('2026-12-14T15:20:24Z'));
    expect(toMs(1786469891368)).toBe(1786469891368);
    expect(toMs(1786469891)).toBe(1786469891000);
    expect(toMs('not a date')).toBeNull();
    expect(toMs(null)).toBeNull();
  });

  it('maps workplace labels conservatively', () => {
    expect(workplaceFromLabel('Hybrid')).toBe('hybrid');
    expect(workplaceFromLabel('OnSite')).toBe('onsite');
    expect(workplaceFromLabel('On-site')).toBe('onsite');
    expect(workplaceFromLabel('Remote')).toBe('remote');
    expect(workplaceFromLabel('Flex')).toBe('hybrid');
    expect(workplaceFromLabel('Remote or On-site')).toBeNull();
    expect(workplaceFromLabel('unspecified')).toBeNull();
  });

  it('maps employment types and salary periods', () => {
    expect(employmentTypesFrom(['FullTime', 'Part-time', 'Intern', 'Contractor', 'Other'])).toEqual(['full_time', 'part_time', 'internship', 'contract', 'Other']);
    expect(salaryPeriodFrom('1 YEAR')).toBe('year');
    expect(salaryPeriodFrom('per-hour-wage')).toBe('hour');
    expect(salaryPeriodFrom('France Annual Pay Range')).toBe('year');
    expect(salaryPeriodFrom('weird')).toBeNull();
  });

  it('matches whole phrases only', () => {
    expect(containsPhrase('Senior Java Developer', 'java')).toBe(true);
    expect(containsPhrase('JavaScript Developer', 'java')).toBe(false);
    expect(containsPhrase('Développeur Back-end', 'developpeur')).toBe(true);
  });

  it('splits external ids at the first colon', () => {
    expect(splitExternalId('workday|wd5|Workday:/job/USA/Product-Manager_JR-1')).toEqual({ slug: 'workday|wd5|Workday', id: '/job/USA/Product-Manager_JR-1' });
    expect(splitExternalId('nocolon')).toBeNull();
    expect(nameFromSlug('acme-corp')).toBe('Acme Corp');
  });

  it('builds query plans with a rolling cut-off', () => {
    const t = buildQueryPlan({ ...baseParams, titles: ['Product Manager'], maxAgeDays: 7 }, NOW);
    expect(t.mode).toBe('titles');
    expect(t.cutoffMs).toBe(NOW.getTime() - 7 * DAY);
    const k = buildQueryPlan({ ...baseParams, keywords: ['Kotlin'] }, NOW);
    expect(k.mode).toBe('keywords');
    expect(k.matches('Senior Kotlin Engineer')).toBe(true);
    expect(k.matches('Product Designer')).toBe(false);
    expect(buildQueryPlan(baseParams, NOW).mode).toBe('newest');
  });
});

describe('fanOut', () => {
  it('pre-filters by keyword and known publication date, keeping unknown dates', async () => {
    const s = `kw-${++uniq}`;
    const spec = fakeSpec({
      [s]: [
        { id: '1', title: 'Kotlin Engineer', postedMs: NOW.getTime() - 2 * DAY },
        { id: '2', title: 'Kotlin Engineer II', postedMs: NOW.getTime() - 20 * DAY },
        { id: '3', title: 'Kotlin Lead', postedMs: null },
        { id: '4', title: 'Accountant', postedMs: NOW.getTime() },
      ],
    });
    const ctx = fakeCtx();
    const res = await fanOut(spec, entries(s), { ...baseParams, keywords: ['kotlin'], maxAgeDays: 7 }, ctx);
    expect(res.jobs.map((j) => j.externalId).sort()).toEqual([`${s}:1`, `${s}:3`]);
    expect(ctx.warnings).toEqual([]);
  });

  it('keeps only the newest N per board when there is no query', async () => {
    const s = `new-${++uniq}`;
    const jobs = Array.from({ length: 30 }, (_, i) => ({ id: String(i), title: `Job ${i}`, postedMs: NOW.getTime() - i * 3600_000 }));
    const res = await fanOut({ ...fakeSpec({ [s]: jobs }), newestPerBoard: 5 }, entries(s), baseParams, fakeCtx());
    expect(res.jobs.map((j) => j.externalId)).toEqual(['0', '1', '2', '3', '4'].map((i) => `${s}:${i}`));
  });

  it('aggregates board failures into one warning and keeps other boards', async () => {
    const [a, b, c] = [`ok-${++uniq}`, `bad-${uniq}`, `bad2-${uniq}`];
    const spec = fakeSpec({
      [a]: [{ id: '1', title: 'Kotlin Engineer', postedMs: null }],
      [b]: new HttpError('HTTP 404', 404, 'https://example.com'),
      [c]: new Error('boom'),
    });
    const ctx = fakeCtx();
    const res = await fanOut(spec, entries(a, b, c), { ...baseParams, keywords: ['kotlin'] }, ctx);
    expect(res.jobs).toHaveLength(1);
    expect(ctx.warnings).toHaveLength(1);
    expect(ctx.warnings[0]).toMatch(/^2 of 3 Fake boards failed: /);
    expect(ctx.warnings[0]).toContain('HTTP 404');
  });

  it('throws when every board failed', async () => {
    const s = `allbad-${++uniq}`;
    await expect(fanOut(fakeSpec({ [s]: new Error('down') }), entries(s), baseParams, fakeCtx())).rejects.toThrow(/All 1 Fake boards failed/);
  });

  it('returns finished boards and reports pending ones when the budget runs out', async () => {
    const [a, b] = [`fast-${++uniq}`, `slow-${uniq}`];
    const ctx = fakeCtx();
    const started = Date.now();
    const res = await fanOut(fakeSpec({ [a]: [{ id: '1', title: 'Kotlin Engineer', postedMs: null }], [b]: 'hang' }, 300), entries(a, b), { ...baseParams, keywords: ['kotlin'] }, ctx);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(res.jobs).toHaveLength(1);
    expect(res.stats.timedOut.map((x) => x.slug)).toEqual([b]);
    expect(ctx.warnings.some((w) => /1 of 2 Fake boards did not respond within 0s and were skipped: /.test(w))).toBe(true);
  });

  it('stops requesting an ATS that answers HTTP 429 and reports the skipped boards', async () => {
    const slugs = Array.from({ length: 10 }, (_, i) => `rl${i}-${++uniq}`);
    let loads = 0;
    const base = fakeSpec(Object.fromEntries(slugs.map((s) => [s, new HttpError('HTTP 429', 429, 'https://example.com')])), 100);
    const spec: FanOutSpec<FakeJob> = { ...base, ats: 'breezy', load: async (...args) => (loads++, base.load(...args)) };
    try {
      await expect(fanOut(spec, entries(...slugs), { ...baseParams, keywords: ['kotlin'] }, fakeCtx())).rejects.toThrow(/rate-limiting requests \(HTTP 429\)/);
      expect(isThrottled('breezy')).toBe(true);
      expect(loads).toBeLessThan(slugs.length); // the breaker kept the rest from being requested
    } finally {
      resetThrottle('breezy');
    }
  });

  it('reuses the cached board payload on the next search', async () => {
    const s = `cache-${++uniq}`;
    let loads = 0;
    const spec = fakeSpec({ [s]: [{ id: '1', title: 'Kotlin Engineer', postedMs: null }] });
    const counted: FanOutSpec<FakeJob> = { ...spec, load: async (...args) => (loads++, spec.load(...args)) };
    const first = await fanOut(counted, entries(s), { ...baseParams, keywords: ['kotlin'] }, fakeCtx());
    const second = await fanOut(counted, entries(s), { ...baseParams, keywords: ['engineer'] }, fakeCtx());
    expect(loads).toBe(1);
    expect(first.jobs).toHaveLength(1);
    expect(second.jobs).toHaveLength(1);
    expect(second.stats.cachedUnits).toBe(1);
  });
});
