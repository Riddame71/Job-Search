import { describe, expect, it } from 'vitest';
import { jobtech, mapJobTechHit, type JtHit } from './jobtech';
import { country, fakeContext, params } from './testing';

/** Trimmed from a live JobTech /search hit (2026-12-18). */
const HIT: JtHit = {
  id: '31871722',
  headline: 'Projektledare',
  webpage_url: 'https://arbetsformedlingen.se/platsbanken/annonser/31871722',
  logo_url: 'https://arbetsformedlingen.se/rest/employer-logo-api/api/v1/organisation/2120001561/logotyper/logo.png',
  application_deadline: '2027-01-10T23:59:59',
  number_of_vacancies: 2,
  description: { text: 'Vill du vara med och utveckla Borås?', text_formatted: '<p>Vill du vara med och utveckla Borås?</p>' },
  employment_type: { label: 'Vanlig anställning' },
  salary_type: { label: 'Fast månads- vecko- eller timlön' },
  salary_description: null,
  duration: { label: 'Tills vidare' },
  working_hours_type: { label: 'Heltid' },
  employer: { name: 'Borås kommun', workplace: 'Borås Stad', url: 'https://www.boras.se/ledigajobb' },
  application_details: { url: 'https://www.boras.se/4.db3c66418ad09de8f56865b.html?tjanst=8507125355142350006', via_af: false },
  experience_required: true,
  occupation: { label: 'Projektledare, bygg och anläggning' },
  occupation_field: { label: 'Bygg och anläggning' },
  workplace_model: { concept_id: null, label: null },
  workplace_address: { municipality: 'Borås', region: 'Västra Götalands län', country: 'Sverige', country_code: '199', postcode: '50180', city: 'Borås' },
  workplace_addresses: [{ municipality: 'Borås', region: 'Västra Götalands län', country: 'Sverige', country_code: '199', postcode: '50180', city: 'Borås' }],
  must_have: { languages: [{ label: 'Svenska' }] },
  publication_date: '2026-12-18T11:38:09',
  removed: false,
  source_type: 'VIA_JOBPOSTING',
};

describe('jobtech', () => {
  it('maps a hit with Stockholm-time dates converted to UTC', () => {
    const j = mapJobTechHit(HIT)!;
    expect(j.externalId).toBe('31871722');
    expect(j.company).toBe('Borås kommun');
    expect(j.postedAt).toBe('2026-12-18T10:38:09.000Z');
    expect(j.applicationDeadline).toBe('2027-01-10T22:59:59.000Z');
    expect(j.locations).toEqual(['Borås, Västra Götalands län, Sverige']);
    expect(j.countryCode).toBe('SE');
    expect(j.applyUrl).toContain('boras.se');
    expect(j.employmentTypes).toEqual(['full_time']);
    expect(j.descriptionHtml).toContain('<p>');
    expect(j.remote).toBeNull();
    expect(j.metadata?.requiredLanguages).toEqual(['Svenska']);
  });

  it('maps workplace model labels and skips removed ads', () => {
    expect(mapJobTechHit({ ...HIT, workplace_model: { label: 'Hybridarbete' } })!.remote).toBe('hybrid');
    expect(mapJobTechHit({ ...HIT, workplace_model: { label: 'Distansarbete' } })!.remote).toBe('remote');
    expect(mapJobTechHit({ ...HIT, removed: true })).toBeNull();
  });

  it('sends q, limit and published-after in minutes; remote flag when only remote', async () => {
    const { ctx, calls } = fakeContext(() => ({ total: { value: 1047 }, hits: [HIT] }));
    const res = await jobtech.search(params({ titles: ['projektledare'], maxAgeDays: 7, workplace: ['remote'] }), ctx);
    const u = new URL(calls[0].url);
    expect(u.searchParams.get('q')).toBe('projektledare');
    expect(u.searchParams.get('limit')).toBe('100');
    expect(u.searchParams.get('published-after')).toBe(String(7 * 1440));
    expect(u.searchParams.get('remote')).toBe('true');
    expect(res.total).toBe(1047);
    expect(res.hasMore).toBe(true);
    expect(jobtech.supports!(params({ locations: [country('NO', 'Norway')] })).ok).toBe(false);
  });
});
