import { describe, expect, it } from 'vitest';
import { ATS_INFO, parseBoardInput } from './boards';

describe('parseBoardInput', () => {
  it('accepts plain slugs for the selected ATS', () => {
    expect(parseBoardInput('greenhouse', 'stripe')).toEqual({ ok: true, ats: 'greenhouse', slug: 'stripe', detectedFromUrl: false });
    expect(parseBoardInput('lever', '  netflix ')).toMatchObject({ ok: true, slug: 'netflix' });
  });

  it('rejects empty and malformed slugs', () => {
    expect(parseBoardInput('greenhouse', '').ok).toBe(false);
    expect(parseBoardInput('greenhouse', 'two words').ok).toBe(false);
    expect(parseBoardInput('workday', 'nvidia').ok).toBe(false);
  });

  it('reads slugs from careers URLs and detects the ATS', () => {
    expect(parseBoardInput('greenhouse', 'https://boards.greenhouse.io/stripe/jobs/123')).toMatchObject({ ok: true, ats: 'greenhouse', slug: 'stripe' });
    expect(parseBoardInput('greenhouse', 'https://job-boards.greenhouse.io/figma')).toMatchObject({ ok: true, ats: 'greenhouse', slug: 'figma' });
    expect(parseBoardInput('greenhouse', 'https://boards.greenhouse.io/embed/job_board?for=airbnb')).toMatchObject({ ok: true, slug: 'airbnb' });
    expect(parseBoardInput('greenhouse', 'https://jobs.lever.co/netflix')).toMatchObject({ ok: true, ats: 'lever', slug: 'netflix', detectedFromUrl: true });
    expect(parseBoardInput('lever', 'jobs.ashbyhq.com/linear')).toMatchObject({ ok: true, ats: 'ashby', slug: 'linear' });
    expect(parseBoardInput('recruitee', 'https://acme.recruitee.com/o/pm')).toMatchObject({ ok: true, ats: 'recruitee', slug: 'acme' });
    expect(parseBoardInput('personio', 'https://acme.jobs.personio.de/')).toMatchObject({ ok: true, ats: 'personio', slug: 'acme' });
    expect(parseBoardInput('breezy', 'https://acme.breezy.hr')).toMatchObject({ ok: true, ats: 'breezy', slug: 'acme' });
    expect(parseBoardInput('teamtailor', 'https://acme.teamtailor.com/jobs')).toMatchObject({ ok: true, ats: 'teamtailor', slug: 'acme' });
    expect(parseBoardInput('smartrecruiters', 'https://careers.smartrecruiters.com/Visa')).toMatchObject({ ok: true, ats: 'smartrecruiters', slug: 'Visa' });
    expect(parseBoardInput('workable', 'https://apply.workable.com/acme/')).toMatchObject({ ok: true, ats: 'workable', slug: 'acme' });
  });

  it('handles Workday tenant|wdN|site slugs and URLs (with locale segment)', () => {
    expect(parseBoardInput('workday', 'nvidia|wd5|NVIDIAExternalCareerSite')).toMatchObject({ ok: true, slug: 'nvidia|wd5|NVIDIAExternalCareerSite' });
    expect(parseBoardInput('greenhouse', 'https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite')).toMatchObject({
      ok: true,
      ats: 'workday',
      slug: 'nvidia|wd5|NVIDIAExternalCareerSite',
    });
    expect(ATS_INFO.workday.boardUrl('nvidia|wd5|NVIDIAExternalCareerSite')).toBe('https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite');
  });

  it('rejects unsupported URLs', () => {
    expect(parseBoardInput('greenhouse', 'https://example.com/careers').ok).toBe(false);
  });
});
