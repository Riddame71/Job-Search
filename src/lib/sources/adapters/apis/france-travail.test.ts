import { beforeEach, describe, expect, it } from 'vitest';
import { clearFranceTravailTokenCache, departementFromPostal, franceTravail, ftAreas, mapFtOffer, parseFtSalary, publieeDepuis, type FtOffer } from './france-travail';
import { city, country, fakeContext, params, postal, state } from './testing';

/** Shape per https://francetravail.io/data/api/offres-emploi (Offres d'emploi v2). */
const OFFER: FtOffer = {
  id: '201ABCD',
  intitule: 'Chef de produit digital H/F',
  description: 'Au sein de la direction digitale, vous pilotez la roadmap produit...\nProfil recherché : 5 ans d’expérience.',
  dateCreation: '2026-12-16T14:21:05.000Z',
  dateActualisation: '2026-12-17T08:00:12.000Z',
  lieuTravail: { libelle: '75 - Paris 9e Arrondissement', latitude: 48.87, longitude: 2.33, codePostal: '75009', commune: '75109' },
  romeCode: 'M1403',
  romeLibelle: 'Études et prospectives socio-économiques',
  appellationlibelle: 'Chef de produit digital',
  entreprise: { nom: 'ACME FRANCE', description: 'Éditeur de logiciels', logo: 'https://entreprise.francetravail.fr/static/logo.png', url: 'https://www.acme.fr' },
  typeContrat: 'CDI',
  typeContratLibelle: 'Contrat à durée indéterminée',
  natureContrat: 'Contrat travail',
  experienceExige: 'E',
  experienceLibelle: '5 An(s)',
  langues: [{ libelle: 'Anglais', exigence: 'E' }],
  salaire: { libelle: 'Annuel de 55000.0 Euros à 65000.0 Euros sur 12.0 mois', commentaire: 'Selon profil' },
  dureeTravailLibelle: '35H Horaires normaux',
  dureeTravailLibelleConverti: 'Temps plein',
  alternance: false,
  contact: { nom: 'ACME FRANCE - Mme Dupont', urlPostulation: 'https://www.acme.fr/carrieres/chef-de-produit-123' },
  nombrePostes: 1,
  qualificationLibelle: 'Cadre',
  secteurActiviteLibelle: 'Édition de logiciels applicatifs',
  origineOffre: { origine: '1', urlOrigine: 'https://candidat.francetravail.fr/offres/recherche/detail/201ABCD' },
};

beforeEach(() => clearFranceTravailTokenCache());

describe('france travail mapping', () => {
  it('maps offer fields with provenance', () => {
    const j = mapFtOffer(OFFER)!;
    expect(j.url).toBe('https://candidat.francetravail.fr/offres/recherche/detail/201ABCD');
    expect(j.applyUrl).toBe('https://www.acme.fr/carrieres/chef-de-produit-123');
    expect(j.locations).toEqual(['Paris 9e Arrondissement, France']);
    expect(j.postalCode).toBe('75009');
    expect(j.countryCode).toBe('FR');
    expect(j.salary).toEqual({ min: 55000, max: 65000, currency: 'EUR', period: 'year', raw: 'Annuel de 55000.0 Euros à 65000.0 Euros sur 12.0 mois' });
    expect(j.postedAt).toBe('2026-12-16T14:21:05.000Z');
    expect(j.updatedAt).toBe('2026-12-17T08:00:12.000Z');
    expect(j.employmentTypes).toEqual(['full_time']);
    expect(j.companyIndustry).toBe('Édition de logiciels applicatifs');
  });

  it('parses salary variants and never invents one', () => {
    expect(parseFtSalary('Mensuel de 1801.80 Euros sur 12 mois')).toMatchObject({ min: 1801.8, max: 1801.8, period: 'month' });
    expect(parseFtSalary('Horaire de 11.88 Euros sur 151.67 heures')).toMatchObject({ min: 11.88, period: 'hour' });
    expect(parseFtSalary('Selon profil')).toBeNull();
    expect(mapFtOffer({ ...OFFER, salaire: { libelle: 'Selon profil' } })!.salary).toBeNull();
  });

  it('maps temp/apprenticeship contracts', () => {
    expect(mapFtOffer({ ...OFFER, typeContrat: 'MIS', dureeTravailLibelleConverti: 'Temps partiel' })!.employmentTypes).toEqual(['part_time', 'temporary']);
    expect(mapFtOffer({ ...OFFER, alternance: true })!.employmentTypes).toContain('apprenticeship');
  });
});

describe('france travail locations and windows', () => {
  it('maps postal codes to départements and regions to INSEE codes', () => {
    expect(departementFromPostal('75009')).toBe('75');
    expect(departementFromPostal('20090')).toBe('2A');
    expect(departementFromPostal('20200')).toBe('2B');
    expect(departementFromPostal('97400')).toBe('974');
    expect(ftAreas({ locations: [postal('69002', 'FR', 'France')] })).toEqual([{ departement: '69' }]);
    expect(ftAreas({ locations: [state('Île-de-France', 'FR', 'France', 'IDF')] })).toEqual([{ region: '11' }]);
    expect(ftAreas({ locations: [state('Auvergne-Rhône-Alpes', 'FR', 'France', null)] })).toEqual([{ region: '84' }]);
    expect(ftAreas({ locations: [country('FR', 'France')] })).toEqual([]);
    expect(ftAreas({ locations: [city('Lyon', 'FR', 'France')] })).toEqual([]); // unknown département → nationwide
    expect([1, 2, 7, 10, 30, 60].map((d) => publieeDepuis(d))).toEqual([1, 3, 7, 14, 31, null]);
  });
});

describe('france travail search', () => {
  it('gets an OAuth token once, then searches with Bearer auth; handles 204', async () => {
    const env = { FRANCE_TRAVAIL_CLIENT_ID: 'cid', FRANCE_TRAVAIL_CLIENT_SECRET: 'sec' };
    const { ctx, calls } = fakeContext((url) => {
      if (url.includes('access_token')) return { access_token: 'tok-1', expires_in: 1499, token_type: 'Bearer' };
      if (url.includes('motsCles=chef')) return ''; // 204 No Content
      return JSON.stringify({ resultats: [OFFER] });
    }, env);
    const res = await franceTravail.search(params({ titles: ['product manager', 'chef de produit'], maxAgeDays: 5 }), ctx);
    const token = calls.filter((c) => c.url.includes('access_token'));
    expect(token).toHaveLength(1);
    expect(token[0].opts?.method).toBe('POST');
    expect(token[0].opts?.body).toContain('grant_type=client_credentials');
    expect(token[0].opts?.body).toContain('scope=api_offresdemploiv2+o2dsoffre');
    const search = calls.filter((c) => c.url.includes('/offres/search'));
    expect(search).toHaveLength(2);
    const u = new URL(search[0].url);
    expect(u.searchParams.get('publieeDepuis')).toBe('7');
    expect(u.searchParams.get('range')).toBe('0-149');
    expect(search[0].opts?.headers?.authorization).toBe('Bearer tok-1');
    expect(res.jobs).toHaveLength(1);

    await franceTravail.search(params({ titles: ['data analyst'] }), ctx);
    expect(calls.filter((c) => c.url.includes('access_token'))).toHaveLength(1); // cached token reused
  });

  it('is France-only and needs both credentials', () => {
    expect(franceTravail.supports!(params({ locations: [country('DE', 'Germany')] })).ok).toBe(false);
    expect(franceTravail.isConfigured!({ FRANCE_TRAVAIL_CLIENT_ID: 'x' })).toBe(false);
  });
});
