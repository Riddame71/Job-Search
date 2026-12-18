import { describe, expect, it } from 'vitest';
import { arbeitsagentur, mapAaJob, type AaJob } from './arbeitsagentur';
import { city, country, fakeContext, params, region, state } from './testing';

/** Trimmed from live v6 responses (2026-12-18). */
const RANGE: AaJob = {
  stellenangebotsart: 'ARBEIT',
  stellenangebotsTitel: 'Projektmanager (m/w/d)',
  arbeitszeitVollzeit: true,
  eintrittszeitraum: { von: '2026-12-14' },
  verguetungsangabe: 'JAHRESGEHALT',
  artDerVerguetung: 'GEHALTSSPANNE',
  gehaltsspanneVon: 60000,
  gehaltsspanneBis: 75000,
  vertragsdauer: 'KEINE_ANGABE',
  stellenlokationen: [{ adresse: { plz: '88046', ort: 'Friedrichshafen', region: 'BADEN_WUERTTEMBERG', land: 'DEUTSCHLAND' }, breite: 47.67, laenge: 9.5 }],
  chiffrenummer: 'VA44-61696-FN',
  veroeffentlichungszeitraum: { von: '2026-12-11' },
  datumErsteVeroeffentlichung: '2026-12-11',
  aenderungsdatum: '2026-12-11T16:32:31.975',
  hauptberuf: 'Projektleiter/in / Projektmanager/in',
  firma: 'FERCHAU GmbH Niederlassung Friedrichshafen',
  referenznummer: '12265-417190_JB5320696-S',
  alleBerufe: ['Projektleiter/in / Projektmanager/in'],
};
const EXTERNAL: AaJob = {
  stellenangebotsTitel: 'Projektmanager (m/w/d)',
  verguetungsangabe: 'KEINE_ANGABEN',
  vertragsdauer: 'BEFRISTET',
  arbeitszeitTeilzeitFlexibel: true,
  homeofficemoeglich: true,
  homeofficetyp: 'NACH_VEREINBARUNG',
  stellenlokationen: [
    { adresse: { plz: '07318', ort: 'Saalfeld/Saale', region: 'THUERINGEN', land: 'DEUTSCHLAND' } },
    { adresse: { ort: 'Dresden', region: 'SACHSEN', land: 'DEUTSCHLAND' } },
  ],
  datumErsteVeroeffentlichung: '2026-12-16',
  veroeffentlichungszeitraum: { von: '2026-12-17' },
  aenderungsdatum: '2026-12-17T16:23:06.453',
  externeURL: 'https://www.jobware.de/job/065632836?jw_chl_seg=ARBEITSAGENTUR',
  firma: 'TALLAG Saalfeld GmbH',
  referenznummer: '12908-065632836-S',
};

describe('arbeitsagentur mapping', () => {
  it('maps a structured salary range and first publication date', () => {
    const j = mapAaJob(RANGE)!;
    expect(j.externalId).toBe('12265-417190_JB5320696-S');
    expect(j.url).toBe('https://www.arbeitsagentur.de/jobsuche/jobdetail/12265-417190_JB5320696-S');
    expect(j.salary).toEqual({ min: 60000, max: 75000, currency: 'EUR', period: 'year', raw: '60.000–75.000 € pro Jahr' });
    expect(j.postedAt).toBe('2026-12-11');
    expect(j.updatedAt).toBe('2026-12-11T15:32:31.000Z'); // Berlin winter time (UTC+1)
    expect(j.locations).toEqual(['Friedrichshafen, Baden-Württemberg, Deutschland']);
    expect(j.city).toBe('Friedrichshafen');
    expect(j.postalCode).toBe('88046');
    expect(j.countryCode).toBe('DE');
    expect(j.employmentTypes).toEqual(['full_time']);
    expect(j.applyUrl).toBeNull();
    expect(j.remote).toBeNull();
  });

  it('uses the FIRST publication date (not the current period) and the external vacancy URL', () => {
    const j = mapAaJob(EXTERNAL)!;
    expect(j.postedAt).toBe('2026-12-16');
    expect(j.applyUrl).toBe('https://www.jobware.de/job/065632836?jw_chl_seg=ARBEITSAGENTUR');
    expect(j.remote).toBe('hybrid');
    expect(j.employmentTypes).toEqual(['part_time', 'temporary']);
    expect(j.locations).toHaveLength(2);
    expect(j.city).toBeNull();
    expect(j.salary).toBeNull();
  });

  it('drops salaries that are implausible for their stated period', () => {
    const hourly = { ...RANGE, verguetungsangabe: 'STUNDENLOHN', gehaltsspanneVon: 70000, gehaltsspanneBis: 82000 };
    expect(mapAaJob(hourly)!.salary).toBeNull();
    const fixed = { ...RANGE, artDerVerguetung: 'FESTGEHALT', festgehalt: 48000 };
    expect(mapAaJob(fixed)!.salary).toMatchObject({ min: 48000, max: 48000, period: 'year' });
  });

  it('converts the Markdown details description and flags temp agencies', () => {
    const j = mapAaJob({ ...RANGE, istArbeitnehmerUeberlassung: true, stellenangebotsBeschreibung: '## Aufgaben\n* Planung\n* Steuerung\n\n[Bewerben](https://recruiting.example.com/job/1)' })!;
    expect(j.descriptionHtml).toBe('<h3>Aufgaben</h3><ul><li>Planung</li><li>Steuerung</li></ul><p><a href="https://recruiting.example.com/job/1" rel="nofollow noopener">Bewerben</a></p>');
    expect(j.postedBy).toBe('agency');
  });
});

describe('arbeitsagentur search', () => {
  it('queries v6 with the public key header, location and day window', async () => {
    const { ctx, calls } = fakeContext(() => ({ ergebnisliste: [RANGE, EXTERNAL], maxErgebnisse: 135, page: 1, size: 100 }));
    const res = await arbeitsagentur.search(params({ locations: [city('Berlin', 'DE', 'Germany', null, 'Berlin')], maxAgeDays: 7 }), ctx);
    expect(calls).toHaveLength(1);
    const u = new URL(calls[0].url);
    expect(u.pathname).toBe('/jobboerse/jobsuche-service/pc/v6/jobs');
    expect(u.searchParams.get('was')).toBe('product manager');
    expect(u.searchParams.get('wo')).toBe('Berlin');
    expect(u.searchParams.get('umkreis')).toBe('25');
    expect(u.searchParams.get('veroeffentlichtseit')).toBe('7');
    expect(u.searchParams.get('angebotsart')).toBe('1');
    expect(calls[0].opts?.headers?.['X-API-Key']).toBe('jobboerse-jobsuche');
    expect(res.jobs).toHaveLength(2);
    expect(res.total).toBe(135);
    expect(res.hasMore).toBe(true);
  });

  it('searches nationwide for a country/region selection; states use wo=<state>', async () => {
    const { ctx, calls } = fakeContext(() => ({ ergebnisliste: [], maxErgebnisse: 0 }));
    await arbeitsagentur.search(params({ locations: [region('dach', ['DE', 'AT', 'CH'])] }), ctx);
    expect(new URL(calls[0].url).searchParams.get('wo')).toBeNull();
    await arbeitsagentur.search(params({ locations: [state('Bayern', 'DE', 'Germany', 'BY')] }), ctx);
    expect(new URL(calls[1].url).searchParams.get('wo')).toBe('Bayern');
  });

  it('supports only selections covering Germany', () => {
    expect(arbeitsagentur.supports!(params()).ok).toBe(true);
    expect(arbeitsagentur.supports!(params({ locations: [region('europe', ['FR', 'DE'])] })).ok).toBe(true);
    expect(arbeitsagentur.supports!(params({ locations: [country('FR', 'France')] })).ok).toBe(false);
  });

  it('fetches details with the base64-encoded reference number', async () => {
    const { ctx, calls } = fakeContext(() => ({ ...RANGE, stellenangebotsBeschreibung: 'Text' }));
    const j = await arbeitsagentur.details!('12265-417190_JB5320696-S', ctx);
    expect(calls[0].url).toBe(
      `https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v4/jobdetails/${encodeURIComponent(Buffer.from('12265-417190_JB5320696-S').toString('base64'))}`,
    );
    expect(j?.descriptionHtml).toBe('<p>Text</p>');
  });
});
