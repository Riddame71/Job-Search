/**
 * Mapping tests against trimmed, real upstream payloads captured on 2026-12-18
 * (see __fixtures__/). Descriptions are shortened; field shapes are unchanged.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { AtsBoard } from './shared';
import { mapGreenhouseJob, projectGreenhouseJob, type GreenhouseJob } from './greenhouse';
import { mapLeverPosting, projectLeverPosting, type LeverPosting } from './lever';
import { mapAshbyJob, projectAshbyJob, type AshbyJob } from './ashby';
import { mapWorkableJob, mergeWorkableJobs, projectWorkableJob, type WorkableJob } from './workable';
import { mapSrPosting, projectSrPosting, type SmartRecruitersPosting } from './smartrecruiters';
import { mapRecruiteeOffer, projectRecruiteeOffer, type RecruiteeOffer } from './recruitee';
import { mapPersonioPosition, parsePersonioXml, personioYears } from './personio';
import { extractBreezyDescription, mapBreezyPosition, projectBreezyPosition, type BreezyPosition } from './breezy';
import { mapWorkdayDetail, mapWorkdayPosting, parsePostedOn } from './workday';
import { mapTeamtailorJob, parseTeamtailorRss, projectTeamtailorItem } from './teamtailor';

const FIX = path.join(__dirname, '__fixtures__');
const json = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8')) as T;
const board = (slug: string, name: string | null = null): AtsBoard => ({ slug, name, hq: null, custom: false });

describe('greenhouse', () => {
  const data = json<{ jobs: GreenhouseJob[] }>('greenhouse.json');

  it('maps title, dates, decoded HTML, workplace metadata and pay ranges', () => {
    const raw = mapGreenhouseJob(projectGreenhouseJob(data.jobs[0]), board('airbnb', 'Airbnb'))!;
    expect(raw.externalId).toBe(`airbnb:${data.jobs[0].id}`);
    expect(raw.company).toBe('Airbnb');
    expect(raw.url).toBe(data.jobs[0].absolute_url);
    expect(raw.postedAt).toBe(data.jobs[0].first_published); // publication date, not updated_at
    expect(raw.updatedAt).toBe(data.jobs[0].updated_at);
    expect(raw.descriptionHtml?.startsWith('<')).toBe(true); // entity-decoded
    expect(raw.descriptionHtml).not.toContain('&lt;');
    expect(raw.salary).toMatchObject({ currency: 'EUR', period: 'year' });
    expect(raw.salary?.min).toBeGreaterThan(0);
    expect(raw.postedBy).toBe('employer');
    expect(raw.locations).toEqual([data.jobs[0].location?.name]);
  });

  it('leaves salary null when no pay range is published', () => {
    const raw = mapGreenhouseJob(projectGreenhouseJob(data.jobs[1]), board('airbnb', 'Airbnb'))!;
    expect(raw.salary).toBeNull();
    expect(raw.remote).toBe('hybrid'); // "Workplace Type: Hybrid" metadata
  });

  it('treats placeholder pay ranges (under one currency unit) as unknown', () => {
    const job = { ...data.jobs[1], pay_input_ranges: [{ min_cents: 1, max_cents: 1, currency_type: 'USD', title: 'Base salary' }] };
    expect(mapGreenhouseJob(projectGreenhouseJob(job), board('mongodb', 'MongoDB'))!.salary).toBeNull();
  });

  it('marks jobs from recruitment-agency boards as postedBy agency', () => {
    const raw = mapGreenhouseJob(projectGreenhouseJob(data.jobs[1]), { ...board('acme', 'Acme Staffing'), agency: true })!;
    expect(raw.postedBy).toBe('agency');
  });

  it('marks light listings (no content) as truncated', () => {
    const { content: _content, ...light } = data.jobs[1];
    void _content;
    const raw = mapGreenhouseJob(projectGreenhouseJob(light as GreenhouseJob), board('airbnb', 'Airbnb'))!;
    expect(raw.descriptionHtml).toBeNull();
    expect(raw.descriptionTruncated).toBe(true);
  });
});

describe('lever', () => {
  const [p] = json<LeverPosting[]>('lever.json');
  it('maps createdAt, workplace, commitment, lists and apply URL', () => {
    const raw = mapLeverPosting(projectLeverPosting(p), board('palantir', 'Palantir'))!;
    expect(raw.externalId).toBe(`palantir:${p.id}`);
    expect(raw.title).toBe('Administrative Business Partner');
    expect(raw.postedAt).toBe(p.createdAt);
    expect(raw.remote).toBe('hybrid');
    expect(raw.employmentTypes).toEqual(['full_time']);
    expect(raw.countryCode).toBe('SG');
    expect(raw.locations).toEqual(['Singapore, Singapore']);
    expect(raw.applyUrl).toBe(p.applyUrl);
    expect(raw.descriptionHtml).toContain('<h3>What We Require</h3>');
    expect(raw.descriptionHtml).toContain('<ul>');
    expect(raw.salary).toBeNull();
  });
});

describe('ashby', () => {
  const data = json<{ jobs: AshbyJob[] }>('ashby.json');
  it('maps compensation, workplace type, secondary locations and publishedAt', () => {
    const raw = mapAshbyJob(projectAshbyJob(data.jobs[0]), board('ramp', 'Ramp'))!;
    expect(raw.title).toBe('Software Engineer, Security, Cloud'); // trimmed
    expect(raw.remote).toBe('hybrid'); // workplaceType wins over legacy isRemote
    expect(raw.locations?.[0]).toBe('New York, NY (HQ)');
    expect(raw.locations).toContain('Remote (US)');
    expect(raw.city).toBeNull(); // several locations → no single structured city
    expect(raw.salary).toEqual({ min: 211400, max: 290600, currency: 'USD', period: 'year', raw: '$211.4K - $290.6K' });
    expect(raw.employmentTypes).toEqual(['full_time']);
    expect(raw.postedAt).toBe(data.jobs[0].publishedAt);
    expect(raw.metadata?.compensationIncludesEquity).toBe(true);
  });

  it('skips unlisted jobs', () => {
    expect(mapAshbyJob({ ...projectAshbyJob(data.jobs[0]), isListed: false }, board('ramp'))).toBeNull();
  });
});

describe('workable', () => {
  const data = json<{ name: string; jobs: WorkableJob[] }>('workable.json');
  it('uses published_on (not created_at) and structured locations', () => {
    const raw = mapWorkableJob(projectWorkableJob(data.jobs[0]), board('blueground'), { companyName: data.name })!;
    expect(raw.company).toBe('Blueground');
    expect(raw.postedAt).toBe('2026-12-08');
    expect(raw.metadata?.postedAtPrecision).toBe('day');
    expect(raw.locations).toEqual(['New York, New York, United States']);
    expect(raw.countryCode).toBe('US');
    expect(raw.remote).toBeNull(); // telecommuting false does not prove on-site
    expect(raw.employmentTypes).toEqual(['full_time']);
    expect(raw.experienceLevel).toBe('Associate');
    expect(raw.applyUrl).toBe('https://apply.workable.com/j/DF694D45CA/apply');
  });

  it('merges the per-location entries of one job (same shortcode) into one job', () => {
    const base = projectWorkableJob(data.jobs[0]);
    const at = (country: string, countryCode: string) => ({ ...base, country, city: '', state: '', locations: [{ country, countryCode, city: '', region: null, hidden: false }] });
    const merged = mergeWorkableJobs([at('Philippines', 'PH'), at('India', 'IN'), at('Pakistan', 'PK'), at('India', 'IN')]);
    expect(merged).toHaveLength(1);
    const raw = mapWorkableJob(merged[0], board('ajaia'), { companyName: 'AJAIA' })!;
    expect(raw.locations).toEqual(['Philippines', 'India', 'Pakistan']);
    expect(raw.countryCode).toBeNull(); // several countries
  });
});

describe('smartrecruiters', () => {
  it('maps a search listing (no description → truncated) with country code and labels', () => {
    const list = json<{ content: SmartRecruitersPosting[] }>('smartrecruiters-list.json');
    const raw = mapSrPosting(projectSrPosting(list.content[0]), board('Ubisoft2', 'Ubisoft'))!;
    expect(raw.title).toBe('Senior IT Business Analyst [Procurement]');
    expect(raw.url).toBe('https://jobs.smartrecruiters.com/Ubisoft2/744000167882248');
    expect(raw.countryCode).toBe('RO');
    expect(raw.locations).toEqual(['Bucharest, Bucharest, Romania']);
    expect(raw.remote).toBeNull();
    expect(raw.employmentTypes).toEqual(['full_time']);
    expect(raw.experienceLevel).toBe('Mid-Senior Level');
    expect(raw.descriptionTruncated).toBe(true);
    expect(raw.postedAt).toBe('2026-12-18T13:17:30.903Z');
  });

  it('maps details with job ad sections and posting/apply URLs', () => {
    const d = json<SmartRecruitersPosting>('smartrecruiters-detail.json');
    const raw = mapSrPosting({ ...projectSrPosting(d), postingUrl: d.postingUrl, applyUrl: d.applyUrl, jobAd: d.jobAd }, board('Ubisoft2', 'Ubisoft'))!;
    expect(raw.descriptionTruncated).toBe(false);
    expect(raw.descriptionHtml).toContain('<h3>');
    expect(raw.url).toBe(d.postingUrl);
  });
});

describe('recruitee', () => {
  const data = json<{ offers: RecruiteeOffer[] }>('recruitee.json');
  it('maps explicit hybrid flag, published_at, apply URL and infobox notes', () => {
    const raw = mapRecruiteeOffer(projectRecruiteeOffer(data.offers[0]), board('bunq', 'bunq'))!;
    expect(raw.remote).toBe('hybrid');
    expect(raw.postedAt).toBe('2026-12-15T10:26:39.000Z');
    expect(raw.updatedAt).toBe('2026-12-17T09:53:57.000Z');
    expect(raw.countryCode).toBe('FR');
    expect(raw.city).toBe('Paris');
    expect(raw.employmentTypes).toEqual(['full_time']);
    expect(raw.applyUrl).toBe('https://careers.bunq.com/o/branch-manager-france/c/new');
    expect(raw.descriptionHtml).toContain('not sponsoring visas'); // applicant-facing infobox statement
    expect(raw.descriptionHtml).not.toContain('I require visa sponsorship'); // answer options are not copied
    expect(raw.salary).toBeNull();
  });
});

describe('personio', () => {
  const xml = fs.readFileSync(path.join(FIX, 'personio.xml'), 'utf8');
  it('parses the XML feed into positions with sections and offices', () => {
    const positions = parsePersonioXml(xml);
    expect(positions).toHaveLength(2);
    const raw = mapPersonioPosition(positions[0], board('personio', 'Personio'))!;
    expect(raw.title).toBe('(Junior) Account Manager - Small Business DACH (d/f/m)'); // whitespace normalized
    expect(raw.url).toBe('https://personio.jobs.personio.de/job/2919702');
    expect(raw.locations).toEqual(['Munich']);
    expect(raw.employmentTypes).toEqual(['full_time']);
    expect(raw.experienceLevel).toBe('entry-level');
    expect(raw.postedAt).toBe('2026-12-03T10:48:46+00:00');
    expect(raw.descriptionHtml).toContain('<h3>');
    expect(raw.descriptionTruncated).toBe(false);
    expect(raw.company).toBe('Personio');
  });

  it('flags positions without any description as truncated', () => {
    const p = { ...parsePersonioXml(xml)[0], sections: [], combinedHtml: null };
    const raw = mapPersonioPosition(p, board('personio', 'Personio'))!;
    expect(raw.descriptionHtml).toBeNull();
    expect(raw.descriptionTruncated).toBe(true);
  });

  it('parses yearsOfExperience codes', () => {
    expect(personioYears('lt-1')).toEqual({ min: 0, max: 1 });
    expect(personioYears('2-5')).toEqual({ min: 2, max: 5 });
    expect(personioYears('10+')).toEqual({ min: 10, max: null });
    expect(personioYears(undefined)).toBeNull();
  });
});

describe('teamtailor', () => {
  const feed = json<{ items: Parameters<typeof projectTeamtailorItem>[0][] }>('teamtailor.json');
  const rss = parseTeamtailorRss(fs.readFileSync(path.join(FIX, 'teamtailor.rss'), 'utf8'));

  it('maps the JSON Feed item with its schema.org JobPosting and RSS extras', () => {
    const job = projectTeamtailorItem(feed.items[0])!;
    Object.assign(job, rss.get(job.id));
    const raw = mapTeamtailorJob(job, board('career', 'Teamtailor'))!;
    expect(raw.externalId).toBe('career:87bf4458-c896-4582-b7bd-ebcd2bb5cbcd');
    expect(raw.title).toBe('Customer Support Agent - Finnish/English Speaking');
    expect(raw.url).toBe('https://career.teamtailor.com/jobs/8909399-customer-support-agent-finnish-english-speaking');
    expect(raw.postedAt).toBe('2026-12-18T09:13:51+01:00');
    expect(raw.locations).toEqual(['Helsinki, Finland']); // addressRegion "Europe" is a continent, not a state
    expect(raw.countryCode).toBe('FI');
    expect(raw.remote).toBe('hybrid'); // RSS remoteStatus
    expect(raw.department).toBe('Customer Support');
    expect(raw.employmentTypes).toEqual(['full_time']);
    expect(raw.salary).toEqual({ min: 2700, max: 2700, currency: 'EUR', period: 'month', raw: null });
    expect(raw.companyLogo).toMatch(/^https:\/\/images\.teamtailor-cdn\.com\//);
    expect(raw.descriptionTruncated).toBe(false);
  });

  it('works without the RSS extras (workplace type unknown)', () => {
    const raw = mapTeamtailorJob(projectTeamtailorItem(feed.items[1])!, board('career', 'Teamtailor'))!;
    expect(raw.remote).toBeNull();
    expect(raw.department).toBeNull();
    expect(raw.countryCode).toBe('US');
  });
});

describe('breezy', () => {
  const list = json<BreezyPosition[]>('breezy.json');
  it('maps listing fields, salary text and company logo only when provided', () => {
    const raw = mapBreezyPosition(projectBreezyPosition(list[0]), board('breezy'))!;
    expect(raw.externalId).toBe('breezy:98323abf2296-employee-12');
    expect(raw.company).toBe('MS Breezy Trial');
    expect(raw.companyLogo).toBeNull();
    expect(raw.salaryText).toBe('$0.05 – $0.06 / hour');
    expect(raw.countryCode).toBe('US');
    expect(raw.employmentTypes).toEqual([]); // type "Other" is not an employment type
    expect(raw.descriptionTruncated).toBe(true);
  });

  it('extracts the description from the public job page', () => {
    const html = fs.readFileSync(path.join(FIX, 'breezy-page.html'), 'utf8');
    expect(extractBreezyDescription(html)).toBe('<p>Roses and Rainbows until 30 days in.</p>');
    expect(extractBreezyDescription('<html></html>')).toBeNull();
  });
});

describe('workday', () => {
  const fetchedAt = Date.parse('2026-12-18T12:00:00Z');
  it('converts only exact relative dates', () => {
    expect(parsePostedOn('Posted Today')).toEqual({ days: 0, minDays: null });
    expect(parsePostedOn('Posted Yesterday')).toEqual({ days: 1, minDays: null });
    expect(parsePostedOn('Posted 3 Days Ago')).toEqual({ days: 3, minDays: null });
    expect(parsePostedOn('Posted 30+ Days Ago')).toEqual({ days: null, minDays: 30 });
    expect(parsePostedOn(null)).toEqual({ days: null, minDays: null });
  });

  it('maps a listing with day-precision date and drops "N Locations" summaries', () => {
    const b = board('nvidia|wd5|NVIDIAExternalCareerSite', 'NVIDIA');
    const raw = mapWorkdayPosting(
      { title: 'Product Manager - Open Models', externalPath: '/job/China-Beijing/Product-Manager---Open-Models_JR2023506', locationsText: '3 Locations', postedOn: 'Posted 23 Days Ago', bulletFields: ['JR2023506'] },
      b,
      fetchedAt,
    )!;
    expect(raw.url).toBe('https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/China-Beijing/Product-Manager---Open-Models_JR2023506');
    expect(raw.postedAt).toBe(new Date(fetchedAt - 23 * 86_400_000).toISOString());
    expect(raw.metadata?.postedAtPrecision).toBe('day');
    expect(raw.locations).toEqual([]);
    expect(raw.metadata?.locationsSummary).toBe('3 Locations');
    expect(raw.descriptionTruncated).toBe(true);

    const old = mapWorkdayPosting({ title: 'PM', externalPath: '/job/x/PM_1', locationsText: 'Remote', postedOn: 'Posted 30+ Days Ago' }, b, fetchedAt)!;
    expect(old.postedAt).toBeNull();
    expect(String(old.metadata?.postedAtNote)).toMatch(/at least 30 days/);
  });

  it('maps details with the exact start date, description and company', () => {
    const d = json<Parameters<typeof mapWorkdayDetail>[0]>('workday-detail.json');
    const path_ = '/job/USA-CA-Pleasanton/Product-Manager--Integration-Products_JR-0111507';
    const raw = mapWorkdayDetail(d, board('workday|wd5|Workday', 'Workday'), path_)!;
    expect(raw.postedAt).toBe('2026-12-02T00:00:00.000Z');
    expect(raw.company).toBe('Workday');
    expect(raw.remote).toBe('hybrid'); // remoteType "Flex"
    expect(raw.countryCode).toBe('US');
    expect(raw.employmentTypes).toEqual(['full_time']);
    expect(raw.descriptionHtml).toContain('<p>');
    expect(raw.url).toBe('https://workday.wd5.myworkdayjobs.com/Workday/job/USA-CA-Pleasanton/Product-Manager--Integration-Products_JR-0111507');
  });
});
