import { describe, expect, it } from 'vitest';
import type { TrackerRecord } from '@/lib/types';
import { makeJob } from '@/lib/engine/test-fixtures';
import {
  applyNotes,
  applyStatus,
  csvField,
  exportAppliedCsv,
  exportTrackerJson,
  jobAliases,
  lookupTrackerRecord,
  mergeTrackerImport,
  parseTrackerImport,
  sanitizeJob,
} from './tracker';

const T0 = new Date('2026-12-01T10:00:00.000Z');
const T1 = new Date('2026-12-05T10:00:00.000Z');
const T2 = new Date('2026-12-09T10:00:00.000Z');
const T3 = new Date('2026-12-12T10:00:00.000Z');

const job = makeJob({
  id: 'greenhouse:123',
  sourceId: 'greenhouse',
  externalId: '123',
  title: 'Product Manager',
  company: 'Acme',
  url: 'https://boards.greenhouse.io/acme/jobs/123?utm_source=x#apply',
  locationText: 'Berlin, Germany',
  postedAt: '2026-11-30T00:00:00.000Z',
});

describe('aliases + lookup', () => {
  it('aliases include ids and canonical URLs', () => {
    const aliases = jobAliases(job);
    expect(aliases).toContain('greenhouse:123');
    expect(aliases).toContain('https://boards.greenhouse.io/acme/jobs/123');
  });

  it('finds a record by id, by alias and by canonical URL (utm, fragment, slash, host case ignored)', () => {
    const rec = applyStatus(undefined, job, 'saved', T0);
    const tracker = { [rec.id]: rec };
    expect(lookupTrackerRecord(tracker, job)).toBe(rec);
    const merged = makeJob({ id: 'agg:9', allIds: ['agg:9', 'greenhouse:123'] });
    expect(lookupTrackerRecord(tracker, merged)).toBe(rec);
    const sameUrl = makeJob({ id: 'other:1', url: 'https://BOARDS.greenhouse.io/acme/jobs/123/?utm_medium=email' });
    expect(lookupTrackerRecord(tracker, sameUrl)).toBe(rec);
    expect(lookupTrackerRecord(tracker, makeJob({ id: 'nope:1' }))).toBeUndefined();
  });
});

describe('applyStatus', () => {
  it('stamps appliedAt on the first transition to applied and keeps it through later stages', () => {
    const saved = applyStatus(undefined, job, 'saved', T0);
    expect(saved.appliedAt).toBeNull();
    const applied = applyStatus(saved, job, 'applied', T1);
    expect(applied.appliedAt).toBe(T1.toISOString());
    const interviewing = applyStatus(applied, job, 'interviewing', T2);
    expect(interviewing.appliedAt).toBe(T1.toISOString());
    const rejected = applyStatus(interviewing, job, 'rejected', T3);
    expect(rejected.appliedAt).toBe(T1.toISOString());
    expect(rejected.statusHistory.map((h) => h.status)).toEqual(['saved', 'applied', 'interviewing', 'rejected']);
    expect(rejected.createdAt).toBe(T0.toISOString());
    expect(rejected.updatedAt).toBe(T3.toISOString());
  });

  it('creating directly as applied stamps appliedAt; moving back before applying clears it', () => {
    const applied = applyStatus(undefined, job, 'applied', T0);
    expect(applied.appliedAt).toBe(T0.toISOString());
    expect(applyStatus(applied, job, 'saved', T1).appliedAt).toBeNull();
  });

  it('same status again does not add history; snapshot is refreshed', () => {
    const a = applyStatus(undefined, job, 'saved', T0);
    const updatedJob = { ...job, descriptionText: 'Full description' };
    const b = applyStatus(a, updatedJob, 'saved', T1);
    expect(b.statusHistory).toHaveLength(1);
    expect(b.job.descriptionText).toBe('Full description');
    expect(b.job).not.toBe(updatedJob); // a detached snapshot
  });

  it('applyNotes creates a saved record when untracked and keeps the status otherwise', () => {
    const n = applyNotes(undefined, job, 'Call recruiter\u0000 on Monday', T0);
    expect(n.status).toBe('saved');
    expect(n.notes).toBe('Call recruiter on Monday');
    const applied = applyStatus(n, job, 'applied', T1);
    const n2 = applyNotes(applied, job, 'Sent portfolio', T2);
    expect(n2.status).toBe('applied');
    expect(n2.notes).toBe('Sent portfolio');
  });
});

describe('CSV export', () => {
  it('csvField quotes per RFC 4180 and neutralizes formulas', () => {
    expect(csvField('plain')).toBe('plain');
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('line1\nline2')).toBe('"line1\nline2"');
    expect(csvField('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvField('+1')).toBe("'+1");
    expect(csvField(null)).toBe('');
  });

  it('exports applied-stage records with BOM, header and CRLF', () => {
    const saved = applyStatus(undefined, makeJob({ id: 's:1', title: 'Saved only' }), 'saved', T0);
    const applied = applyNotes(applyStatus(undefined, job, 'applied', T1), job, 'Referral, via "Anna"', T1);
    const offer = applyStatus(applyStatus(undefined, makeJob({ id: 's:2', title: 'Data Scientist', company: 'Globex' }), 'applied', T0), makeJob({ id: 's:2', title: 'Data Scientist', company: 'Globex' }), 'offer', T2);
    const csv = exportAppliedCsv([saved, applied, offer]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0]).toBe('Title,Company,Location,Salary,Posted,Applied date,Status,Source,URL,Notes');
    expect(lines).toHaveLength(4); // header + 2 rows + trailing empty
    expect(lines[3]).toBe('');
    // Most recently applied first.
    expect(lines[1].startsWith('Product Manager,Acme,"Berlin, Germany",,2026-11-30,2026-12-05,')).toBe(true);
    expect(lines[1]).toContain('"Referral, via ""Anna"""');
    expect(lines[2].startsWith('Data Scientist,Globex,')).toBe(true);
    expect(csv).not.toContain('Saved only');
  });
});

describe('JSON export / import', () => {
  it('round-trips records', () => {
    const a = applyStatus(undefined, job, 'applied', T1);
    const text = exportTrackerJson([a], T2);
    const data = JSON.parse(text);
    expect(data).toMatchObject({ app: 'global-job-search', kind: 'tracker', version: 1, exportedAt: T2.toISOString() });
    const parsed = parseTrackerImport(text);
    expect(parsed.errors).toEqual([]);
    expect(parsed.records).toHaveLength(1);
    expect(parsed.records[0]).toMatchObject({ id: a.id, status: 'applied', appliedAt: a.appliedAt, createdAt: a.createdAt });
    expect(parsed.records[0].job.title).toBe('Product Manager');
  });

  it('rejects wrong files with clear errors', () => {
    expect(parseTrackerImport('not json').errors).toEqual(['The file is not valid JSON.']);
    expect(parseTrackerImport('{"app":"other"}').errors).toEqual(['This file is not a Global Job Search tracker export.']);
    expect(parseTrackerImport('{"app":"global-job-search","kind":"tracker","version":2,"records":[]}').errors[0]).toMatch(/Unsupported export version/);
    const bad = parseTrackerImport(JSON.stringify({ app: 'global-job-search', kind: 'tracker', version: 1, records: [null, { id: 'x', status: 'nope', job: {} }, { id: 'y', status: 'saved', job: { id: 'y' } }] }));
    expect(bad.records).toHaveLength(0);
    expect(bad.skipped).toBe(3);
    expect(bad.errors).toHaveLength(3);
  });

  it('sanitizes untrusted content: javascript: URLs, control chars, unsafe HTML', () => {
    const evil = {
      id: 'evil:1',
      title: 'Engineer\u0007',
      company: 'Evil',
      url: 'javascript:alert(1)',
      applyUrl: 'data:text/html,boom',
      companyLogo: 'https://cdn.example/logo.png',
      descriptionHtml: '<img src=x onerror=alert(1)><p>Hi</p>',
      descriptionText: 'Hello',
      metadata: { __proto__: { polluted: true } },
    };
    const noSanitizer = sanitizeJob(evil);
    expect(noSanitizer?.url).toBe('');
    expect(noSanitizer?.applyUrl).toBeNull();
    expect(noSanitizer?.companyLogo).toBe('https://cdn.example/logo.png');
    expect(noSanitizer?.descriptionHtml).toBeNull(); // HTML dropped without a sanitizer
    expect(noSanitizer?.title).toBe('Engineer');
    expect(noSanitizer?.metadata).toEqual({});
    const withSanitizer = sanitizeJob(evil, (html) => html.replace(/<img[^>]*>/g, ''));
    expect(withSanitizer?.descriptionHtml).toBe('<p>Hi</p>');
    // Unknown facts stay unknown.
    expect(noSanitizer?.postedAt).toBeNull();
    expect(noSanitizer?.salary).toBeNull();
    expect(noSanitizer?.visa.status).toBe('unknown');
  });

  it('merges imports: newer updatedAt wins, older is skipped, new records are added, aliases match', () => {
    const local = applyStatus(undefined, job, 'saved', T1);
    const current: Record<string, TrackerRecord> = { [local.id]: local };

    const newer = { ...applyStatus(undefined, job, 'applied', T2), id: 'agg:77', aliases: ['agg:77', 'greenhouse:123'] };
    const older = { ...applyStatus(undefined, job, 'rejected', T0) };
    const other = applyStatus(undefined, makeJob({ id: 'x:1', title: 'Designer' }), 'interviewing', T2);

    const r1 = mergeTrackerImport(current, [newer, other]);
    expect(r1.added).toBe(1);
    expect(r1.updated).toBe(1);
    expect(r1.skipped).toBe(0);
    expect(Object.keys(r1.next).sort()).toEqual(['greenhouse:123', 'x:1']);
    expect(r1.next['greenhouse:123'].status).toBe('applied');
    expect(r1.next['greenhouse:123'].createdAt).toBe(T1.toISOString() < T2.toISOString() ? T1.toISOString() : T2.toISOString());
    expect(r1.changed).toHaveLength(2);

    const r2 = mergeTrackerImport(r1.next, [older]);
    expect(r2.skipped).toBe(1);
    expect(r2.next['greenhouse:123'].status).toBe('applied');
  });

  it('duplicate records inside one import collapse into one', () => {
    const a = applyStatus(undefined, job, 'saved', T0);
    const b = applyStatus(undefined, job, 'applied', T1);
    const r = mergeTrackerImport({}, [a, b]);
    expect(r.added).toBe(1);
    expect(r.updated).toBe(1);
    expect(Object.keys(r.next)).toEqual(['greenhouse:123']);
    expect(r.next['greenhouse:123'].status).toBe('applied');
  });
});
