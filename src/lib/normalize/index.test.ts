import { describe, expect, it } from 'vitest';
import type { RawJobInput } from '@/lib/types';
import type { SourceDefinition } from '@/lib/sources/types';
import { buildLocationText, cleanUrl, isGenericCareersUrl, normalizeJob } from './index';

const NOW = new Date('2026-12-18T10:00:00Z');

function def(over: Partial<SourceDefinition> = {}): SourceDefinition {
  return {
    id: 'greenhouse',
    name: 'Greenhouse',
    homepage: 'https://www.greenhouse.io',
    category: 'ats',
    method: 'public_ats',
    description: 'test',
    countries: 'global',
    remoteOnly: false,
    jobTypes: ['all'],
    capabilities: {} as SourceDefinition['capabilities'],
    rateLimit: 'n/a',
    cacheTtlSeconds: 600,
    timeoutMs: 10_000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: [],
    tested: null,
    ...over,
  };
}

const GREENHOUSE_CONTENT =
  '&lt;div class=&quot;content-intro&quot;&gt;&lt;p&gt;&lt;strong&gt;About Acme&lt;/strong&gt;&lt;/p&gt;&lt;p&gt;Acme builds payments infrastructure for 10,000 businesses. We raised $40M in our Series B.&lt;/p&gt;&lt;/div&gt;' +
  '&lt;h3&gt;What you&#39;ll do&lt;/h3&gt;&lt;ul&gt;&lt;li&gt;Design and build APIs in Go and Python&lt;/li&gt;&lt;li&gt;Own our Kubernetes infrastructure on AWS&lt;/li&gt;&lt;/ul&gt;' +
  '&lt;h3&gt;What you&#39;ll bring&lt;/h3&gt;&lt;ul&gt;&lt;li&gt;5+ years of experience in backend engineering&lt;/li&gt;&lt;li&gt;Bachelor&#39;s degree in Computer Science or equivalent&lt;/li&gt;&lt;li&gt;Fluent German and English&lt;/li&gt;&lt;/ul&gt;' +
  '&lt;h3&gt;Nice to have&lt;/h3&gt;&lt;ul&gt;&lt;li&gt;Experience with Kafka&lt;/li&gt;&lt;/ul&gt;' +
  '&lt;h3&gt;Benefits&lt;/h3&gt;&lt;ul&gt;&lt;li&gt;Stock options&lt;/li&gt;&lt;li&gt;Relocation assistance and visa sponsorship available&lt;/li&gt;&lt;/ul&gt;' +
  '&lt;p&gt;The base salary range for this role is €80,000 - €100,000 per year.&lt;/p&gt;&lt;p&gt;Applications close on 15 January 2027.&lt;/p&gt;' +
  '&lt;script&gt;alert(1)&lt;/script&gt;';

function greenhouseRaw(over: Partial<RawJobInput> = {}): RawJobInput {
  return {
    externalId: '4012345',
    title: 'Senior Backend Engineer (m/w/d)',
    company: 'Acme',
    url: 'https://boards.greenhouse.io/acme/jobs/4012345',
    applyUrl: 'https://acme.com/careers',
    locations: ['Berlin, Germany'],
    postedAt: '2026-12-10T08:00:00Z',
    updatedAt: '2026-12-17T08:00:00Z',
    descriptionHtml: GREENHOUSE_CONTENT,
    tags: ['Engineering', 'engineering'],
    department: 'Engineering',
    ...over,
  };
}

describe('normalizeJob — realistic ATS job', () => {
  const job = normalizeJob(greenhouseRaw(), def(), NOW);

  it('fills identity, provenance and timestamps', () => {
    expect(job.id).toBe('greenhouse:4012345');
    expect(job.allIds).toEqual(['greenhouse:4012345']);
    expect(job.sources).toEqual([
      {
        sourceId: 'greenhouse', sourceName: 'Greenhouse', jobId: 'greenhouse:4012345', externalId: '4012345',
        url: 'https://boards.greenhouse.io/acme/jobs/4012345', applyUrl: null, postedAt: '2026-12-10T08:00:00.000Z',
      },
    ]);
    expect(job.discoveredAt).toBe(NOW.toISOString());
    expect(job.postedAt).toBe('2026-12-10T08:00:00.000Z');
    expect(job.updatedAt).toBe('2026-12-17T08:00:00.000Z');
    expect(job.jobStatus).toBe('open');
  });

  it('sanitizes the escaped description and derives text', () => {
    expect(job.descriptionHtml).toContain('<h3>What you\'ll do</h3>');
    expect(job.descriptionHtml).not.toMatch(/script|class=/);
    expect(job.descriptionText).toContain('• Design and build APIs in Go and Python');
    expect(job.descriptionTruncated).toBe(false);
  });

  it('extracts the enrichment fields with evidence', () => {
    expect(job.salary).toMatchObject({ min: 80_000, max: 100_000, currency: 'EUR', period: 'year', origin: 'description' });
    expect(job.applicationDeadline).toBe('2027-01-15T12:00:00.000Z');
    expect(job.visa.status).toBe('offered');
    expect(job.relocation.value).toBe(true);
    expect(job.equity.value).toBe(true);
    expect(job.securityClearance.value).toBeNull();
    expect(job.education).toEqual(['bachelor']);
    expect(job.languages).toEqual(['German']);
    expect(job.englishSpeaking).toBe(true);
    expect(job.experienceLevel).toBe('senior');
    expect(job.experienceLevelOrigin).toBe('inferred');
    expect(job.yearsExperienceMin).toBe(5);
    expect(job.postedBy).toBe('employer');
    expect(job.sections.responsibilities).toHaveLength(2);
    expect(job.sections.requirements).toHaveLength(3);
    expect(job.sections.preferred).toEqual(['Experience with Kafka']);
    expect(job.sections.about).toMatch(/^Acme builds payments/);
    expect(job.skills).toEqual(expect.arrayContaining(['Go', 'Python', 'Kubernetes', 'AWS', 'Kafka']));
    expect(job.tags).toEqual(['Engineering']);
    expect(job.department).toBe('Engineering');
  });

  it('parses locations through the geo module', () => {
    expect(job.locationText).toBe('Berlin, Germany');
    expect(job.locations[0]).toMatchObject({ city: 'Berlin', countryCode: 'DE' });
  });

  it('never uses a careers homepage as applyUrl', () => {
    expect(job.applyUrl).toBeNull();
  });
});

describe('normalizeJob — plain-text remote board job', () => {
  const job = normalizeJob(
    {
      externalId: 'r-77',
      title: 'Customer Support Specialist',
      company: 'Remote Co',
      url: 'https://remotive.example/jobs/r-77',
      applyUrl: 'https://remoteco.example/apply/r-77',
      descriptionText:
        'About the role\nHelp our customers succeed.\n\nRequirements:\n- 2+ years in customer support\n- Excellent written English\n\nWe are unable to sponsor visas.',
      salaryText: '$25 - $30 per hour',
      postedAt: '2 days ago',
      employmentTypes: ['Part-time'],
    },
    def({ id: 'remotive', name: 'Remotive', category: 'remote', remoteOnly: true }),
    NOW,
  );

  it('renders plain text as HTML and keeps the text', () => {
    expect(job.descriptionHtml).toContain('<ul><li>2+ years in customer support</li><li>Excellent written English</li></ul>');
    expect(job.descriptionText).toContain('- 2+ years in customer support');
  });

  it('remote-only source without a location shows "Remote"', () => {
    expect(job.remoteType).toBe('remote');
    expect(job.locationText).toBe('Remote');
  });

  it('uses the salary text field as structured salary', () => {
    expect(job.salary).toMatchObject({ min: 25, max: 30, currency: 'USD', period: 'hour', origin: 'structured' });
  });

  it('keeps a distinct specific apply URL, maps relative dates and detects the negatives', () => {
    expect(job.applyUrl).toBe('https://remoteco.example/apply/r-77');
    expect(job.postedAt).toBe(new Date(NOW.getTime() - 2 * 86_400_000).toISOString());
    expect(job.visa.status).toBe('not_offered');
    expect(job.employmentTypes).toEqual(['part_time']);
    expect(job.sections.requirements).toEqual(['2+ years in customer support', 'Excellent written English']);
    expect(job.postedBy).toBe('unknown');
  });
});

describe('normalizeJob — no fabrication', () => {
  it('never copies updatedAt into postedAt and keeps unknowns unknown', () => {
    const job = normalizeJob(
      { externalId: '1', title: 'Engineer', company: 'Acme', url: 'https://acme.com/jobs/1', updatedAt: '2026-12-17T00:00:00Z' },
      def({ category: 'aggregator' }),
      NOW,
    );
    expect(job.postedAt).toBeNull();
    expect(job.updatedAt).toBe('2026-12-17T00:00:00.000Z');
    expect(job.salary).toBeNull();
    expect(job.visa).toEqual({ status: 'unknown', evidence: [], origin: null });
    expect(job.employmentTypes).toEqual([]);
    expect(job.experienceLevel).toBeNull();
    expect(job.education).toEqual([]);
    expect(job.languages).toEqual([]);
    expect(job.englishSpeaking).toBeNull();
    expect(job.applicationDeadline).toBeNull();
    expect(job.remoteType).toBe('unknown');
    expect(job.locationText).toBe('');
    expect(job.descriptionHtml).toBeNull();
    expect(job.descriptionText).toBe('');
    expect(job.postedBy).toBe('unknown');
    expect(job.easyApply).toBeNull();
  });

  it('passes structured facts through', () => {
    const job = normalizeJob(
      {
        externalId: '2', title: 'Nurse', company: 'City Hospital', url: 'https://jobs.example/2',
        salary: { min: 30_000, max: 40_000, currency: 'GBP', period: 'year' }, visaSponsorship: true, easyApply: true,
        postedBy: 'employer', experienceLevel: 'Entry level', countryCode: 'gb', city: 'Leeds',
      },
      def({ category: 'aggregator' }),
      NOW,
    );
    expect(job.salary).toMatchObject({ min: 30_000, max: 40_000, currency: 'GBP', period: 'year', origin: 'structured' });
    expect(job.visa).toMatchObject({ status: 'offered', origin: 'structured' });
    expect(job.easyApply).toBe(true);
    expect(job.postedBy).toBe('employer');
    expect(job.experienceLevel).toBe('entry');
    expect(job.experienceLevelOrigin).toBe('structured');
    expect(job.locations[0]).toMatchObject({ countryCode: 'GB' });
    expect(job.locationText).not.toBe('');
  });

  it('detects agencies on aggregator sources', () => {
    const job = normalizeJob(
      { externalId: '3', title: 'Java Developer', company: 'Hays', url: 'https://jobs.example/3', descriptionText: 'Our client is a leading bank.' },
      def({ category: 'aggregator' }),
      NOW,
    );
    expect(job.postedBy).toBe('agency');
  });
});

describe('normalizeJob — totality on odd input', () => {
  const odd: unknown[] = [
    {},
    { externalId: undefined, title: 42, company: null, url: 'javascript:alert(1)', locations: 'Paris', tags: [null, 3, {}], salary: 'x', postedAt: {}, descriptionHtml: 12 },
    { externalId: 'x', title: '<b>T</b>', company: 'C', url: '//cdn.example.com/job', locations: [null, '', '   '], salary: { min: NaN, max: Infinity, currency: 5 } },
    { externalId: 'y', title: 'T', company: 'C', url: 'u', descriptionHtml: '<p'.repeat(5_000), descriptionText: '\u0000\uffff', employmentTypes: 'Full-time' },
    { externalId: 'z', title: 'T', company: 'C', url: 'https://x.com', metadata: [1, 2], remote: 'maybe', countryCode: 'Germany', postedAt: -1 },
    null,
  ];
  it.each(odd.map((o, i) => [i, o]))('case %i does not throw', (_i, raw) => {
    const job = normalizeJob(raw as RawJobInput, def(), NOW);
    expect(typeof job.id).toBe('string');
    expect(typeof job.title).toBe('string');
    expect(typeof job.url).toBe('string');
    expect(job.url.startsWith('javascript')).toBe(false);
    expect(Array.isArray(job.tags)).toBe(true);
    expect(job.metadata && typeof job.metadata === 'object' && !Array.isArray(job.metadata)).toBe(true);
  });

  it('generates a stable id when the adapter forgot the external id', () => {
    const a = normalizeJob({ title: 'A', company: 'B', url: 'https://b.com/1' } as RawJobInput, def(), NOW);
    const b = normalizeJob({ title: 'A', company: 'B', url: 'https://b.com/1' } as RawJobInput, def(), NOW);
    expect(a.id).toBe(b.id);
    expect(a.id.startsWith('greenhouse:h')).toBe(true);
  });
});

describe('URL helpers', () => {
  it.each([
    ['https://acme.com/jobs/1', 'https://acme.com/jobs/1'],
    ['  http://acme.com/a b  ', 'http://acme.com/a%20b'],
    ['//cdn.acme.com/logo.png', 'https://cdn.acme.com/logo.png'],
    ['acme.com', 'https://acme.com/'],
    ['www.acme.com/careers/123', 'https://www.acme.com/careers/123'],
    ['javascript:alert(1)', null],
    ['data:image/png;base64,AAAA', null],
    ['/jobs/123', null],
    ['not a url', null],
    ['', null],
  ])('cleanUrl(%s) = %s', (input, expected) => {
    expect(cleanUrl(input)).toBe(expected);
  });

  it.each([
    ['https://acme.com/', true],
    ['https://acme.com/careers', true],
    ['https://acme.com/en/careers/', true],
    ['https://acme.com/jobs?utm_source=x', true],
    ['https://acme.com/careers/123-backend-engineer', false],
    ['https://boards.greenhouse.io/acme/jobs/123', false],
    ['https://acme.com/careers?gh_jid=123', false],
    ['https://acme.com/careers#/job/123', false],
  ])('isGenericCareersUrl(%s) = %s', (url, expected) => {
    expect(isGenericCareersUrl(url)).toBe(expected);
  });

  it('buildLocationText dedupes and caps the list', () => {
    expect(buildLocationText(['London', 'london', 'Paris'], [], 'onsite')).toBe('London · Paris');
    expect(buildLocationText(['A', 'B', 'C', 'D', 'E', 'F', 'G'], [], 'onsite')).toBe('A · B · C · D +3 more');
    expect(buildLocationText([], [], 'remote')).toBe('Remote');
    expect(buildLocationText([], [], 'unknown')).toBe('');
  });
});

describe('normalizeJob — performance', () => {
  it('normalizes 1,000 realistic jobs quickly', () => {
    const cities = ['Berlin, Germany', 'London, UK', 'San Francisco, CA', 'Remote - US', 'Toronto, ON', 'Bengaluru, India', 'Paris, France', 'Hybrid - New York, NY', 'Sydney, Australia', 'Amsterdam'];
    const titles = ['Senior Software Engineer', 'Product Manager', 'Data Scientist', 'Junior Frontend Developer', 'Head of Marketing', 'Customer Success Manager', 'DevOps Engineer', 'Sales Development Representative'];
    const paragraph = 'You will collaborate with cross-functional teams to design, build and ship features used by millions of customers. ';
    const html = (i: number) =>
      `<div><p><strong>About us</strong></p><p>${paragraph.repeat(4)}</p><h3>Responsibilities</h3><ul>${Array.from({ length: 8 }, (_, k) => `<li>Responsibility ${k} for job ${i}: ${paragraph}</li>`).join('')}</ul>` +
      `<h3>Requirements</h3><ul><li>${3 + (i % 5)}+ years of experience with TypeScript, React and Node.js</li><li>Bachelor's degree in Computer Science</li><li>Excellent communication skills</li></ul>` +
      `<h3>Benefits</h3><ul><li>Competitive salary and equity</li><li>Health insurance</li></ul><p>The salary range is $${100 + (i % 50)},000 - $${150 + (i % 50)},000 per year.</p></div>`;
    const text = (i: number) => `About the role\n${paragraph.repeat(6)}\n\nRequirements:\n- ${2 + (i % 4)}+ years of experience\n- Fluent German\n\nWe offer visa sponsorship.`;
    const raws: RawJobInput[] = Array.from({ length: 1_000 }, (_, i) => ({
      externalId: String(i),
      title: titles[i % titles.length],
      company: `Company ${i % 97}`,
      url: `https://jobs.example.com/${i}`,
      applyUrl: `https://jobs.example.com/${i}/apply`,
      locations: [cities[i % cities.length], cities[(i * 7) % cities.length]],
      postedAt: new Date(NOW.getTime() - (i % 30) * 86_400_000).toISOString(),
      ...(i % 3 === 0 ? { descriptionText: text(i) } : { descriptionHtml: html(i) }),
      tags: ['engineering', 'remote'],
    }));
    // Warm-up (geo dataset load, JIT).
    for (let i = 0; i < 20; i++) normalizeJob(raws[i], def(), NOW);
    const t0 = performance.now();
    for (const raw of raws) normalizeJob(raw, def(), NOW);
    const perJob = (performance.now() - t0) / raws.length;
    console.info(`[normalize benchmark] ${perJob.toFixed(3)} ms/job over ${raws.length} jobs`);
    // Target is < 2 ms/job; the assertion leaves headroom for slow CI machines.
    expect(perJob).toBeLessThan(6);
  });
});
