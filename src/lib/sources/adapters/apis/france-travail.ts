/**
 * France Travail (ex Pôle emploi) — "Offres d'emploi v2" official API.
 * Register an application at https://francetravail.io (free) and subscribe it to
 * "API Offres d'emploi" to get a client id + secret.
 *
 *  Token:   POST https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=%2Fpartenaire
 *           grant_type=client_credentials&client_id&client_secret&scope=api_offresdemploiv2 o2dsoffre
 *  Search:  GET  https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search
 *           ?motsCles=&range=0-149&publieeDepuis=1|3|7|14|31&sort=1&region=&departement=
 *           (200 = all results, 206 = partial, 204 = no results)
 *  Details: GET  https://api.francetravail.io/partenaire/offresdemploi/v2/offres/{id}
 *
 * Provenance: intitule → title, entreprise.* → company, lieuTravail → location,
 * dateCreation → postedAt, dateActualisation → updatedAt, description (full text),
 * salaire.libelle ("Annuel de 45000.0 Euros à 55000.0 Euros…") → salary,
 * typeContrat / dureeTravailLibelleConverti / alternance → employment types,
 * contact.urlPostulation / origineOffre.partenaires[].url → applyUrl.
 */
import type { RawJobInput, SalaryPeriod, SourceSearchParams } from '@/lib/types';
import type { AdapterContext, AdapterSearchResult, SourceAdapter } from '@/lib/sources/types';
import { bareStateCode, cleanText, countrySupport, dedupeRaw, locationQueries, searchTerms, settleAll, toNumber } from './shared';

const NAME = 'France Travail';
const API = 'https://api.francetravail.io/partenaire/offresdemploi/v2/offres';
const TOKEN_URL = 'https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=%2Fpartenaire';
const SCOPE = 'api_offresdemploiv2 o2dsoffre';
const PAGE_SIZE = 150;
const MAX_REQUESTS = 8;

/* ---------------- OAuth token cache (per serverless instance) ---------------- */

const tokens = new Map<string, { token: string; expires: number }>();
const pendingTokens = new Map<string, Promise<string>>();

/** Exposed for tests. */
export function clearFranceTravailTokenCache() {
  tokens.clear();
  pendingTokens.clear();
}

async function getToken(ctx: AdapterContext): Promise<string> {
  const id = ctx.env.FRANCE_TRAVAIL_CLIENT_ID ?? '';
  const secret = ctx.env.FRANCE_TRAVAIL_CLIENT_SECRET ?? '';
  const hit = tokens.get(id);
  if (hit && hit.expires > Date.now() + 60_000) return hit.token;
  const pending = pendingTokens.get(id);
  if (pending) return pending;
  const p = (async () => {
    const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret, scope: SCOPE }).toString();
    const res = await ctx.fetchJson<{ access_token?: string; expires_in?: number }>(TOKEN_URL, {
      method: 'POST',
      body,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      retries: 1,
    });
    if (!res.access_token) throw new Error('France Travail: no access token returned (check client id/secret and API subscription).');
    tokens.set(id, { token: res.access_token, expires: Date.now() + Math.max(60, res.expires_in ?? 1499) * 1000 });
    return res.access_token;
  })();
  pendingTokens.set(id, p);
  try {
    return await p;
  } finally {
    pendingTokens.delete(id);
  }
}

/* ---------------- upstream types ---------------- */

export interface FtOffer {
  id: string;
  intitule?: string;
  description?: string;
  dateCreation?: string;
  dateActualisation?: string;
  lieuTravail?: { libelle?: string; latitude?: number; longitude?: number; codePostal?: string; commune?: string };
  romeCode?: string;
  romeLibelle?: string;
  appellationlibelle?: string;
  entreprise?: { nom?: string; description?: string; logo?: string; url?: string; entrepriseAdaptee?: boolean };
  typeContrat?: string;
  typeContratLibelle?: string;
  natureContrat?: string;
  experienceExige?: string;
  experienceLibelle?: string;
  formations?: { niveauLibelle?: string; domaineLibelle?: string; exigence?: string }[];
  langues?: { libelle?: string; exigence?: string }[];
  competences?: { libelle?: string; exigence?: string }[];
  salaire?: { libelle?: string; commentaire?: string; complement1?: string; complement2?: string };
  dureeTravailLibelle?: string;
  dureeTravailLibelleConverti?: string;
  alternance?: boolean;
  contact?: { nom?: string; urlPostulation?: string; coordonnees1?: string };
  nombrePostes?: number;
  accessibleTH?: boolean;
  qualificationLibelle?: string;
  secteurActiviteLibelle?: string;
  origineOffre?: { origine?: string; urlOrigine?: string; partenaires?: { nom?: string; url?: string; logo?: string }[] };
}
interface FtSearchResponse {
  resultats?: FtOffer[];
}

/* ---------------- mapping ---------------- */

const PERIODS: Record<string, SalaryPeriod> = { annuel: 'year', mensuel: 'month', hebdomadaire: 'week', journalier: 'day', horaire: 'hour' };

/** "Annuel de 45000.0 Euros à 55000.0 Euros sur 12.0 mois" → structured EUR salary. */
export function parseFtSalary(libelle?: string): RawJobInput['salary'] {
  if (!libelle) return null;
  const m = /^\s*(annuel|mensuel|hebdomadaire|journalier|horaire)\s+de\s+([\d\s.,]+?)\s*euros?(?:\s+à\s+([\d\s.,]+?)\s*euros?)?/i.exec(libelle);
  if (!m) return null;
  const num = (s?: string) => (s ? toNumber(s.replace(/\s/g, '').replace(/,(\d{1,2})$/, '.$1').replace(/,/g, '')) : null);
  const min = num(m[2]);
  const max = m[3] ? num(m[3]) : min;
  if (min === null || min <= 0) return null;
  return { min, max, currency: 'EUR', period: PERIODS[m[1].toLowerCase()], raw: libelle.trim() };
}

function mapTypes(o: FtOffer): string[] {
  const out = new Set<string>();
  const hours = o.dureeTravailLibelleConverti ?? '';
  if (/temps plein/i.test(hours)) out.add('full_time');
  if (/temps partiel/i.test(hours)) out.add('part_time');
  switch (o.typeContrat) {
    case 'CDD':
    case 'MIS': // mission d'intérim
    case 'SAI': // saisonnier
      out.add('temporary');
      break;
    case 'LIB': // profession libérale
    case 'FRA': // franchise
      out.add('freelance');
      break;
  }
  if (o.alternance || /apprentissage|professionnalisation/i.test(o.natureContrat ?? '')) out.add('apprenticeship');
  return [...out];
}

export function ftDetailUrl(id: string): string {
  return `https://candidat.francetravail.fr/offres/recherche/detail/${encodeURIComponent(id)}`;
}

export function mapFtOffer(o: FtOffer): RawJobInput | null {
  const title = cleanText(o.intitule);
  if (!o?.id || !title) return null;
  const url = ftDetailUrl(o.id);
  const partner = o.origineOffre?.partenaires?.find((p) => p.url && /^https?:\/\//i.test(p.url))?.url;
  const origin = o.origineOffre?.urlOrigine && o.origineOffre.urlOrigine !== url ? o.origineOffre.urlOrigine : null;
  const apply = o.contact?.urlPostulation || partner || origin || null;
  // "75 - Paris 15e Arrondissement" → "Paris 15e Arrondissement"
  const label = o.lieuTravail?.libelle?.replace(/^\s*\d[\dAB]{1,2}\s*-\s*/, '').trim() || null;
  const salary = parseFtSalary(o.salaire?.libelle);
  const salaryNote = [o.salaire?.libelle, o.salaire?.commentaire].filter(Boolean).join(' — ');
  return {
    externalId: o.id,
    title,
    company: cleanText(o.entreprise?.nom),
    url,
    applyUrl: apply && /^https?:\/\//i.test(apply) ? apply : null,
    companyLogo: o.entreprise?.logo ?? null,
    companyWebsite: o.entreprise?.url ?? null,
    companyDescription: o.entreprise?.description ?? null,
    companyIndustry: o.secteurActiviteLibelle ?? null,
    locations: label ? [`${label}, France`] : [],
    countryCode: 'FR',
    postalCode: o.lieuTravail?.codePostal ?? null,
    employmentTypes: mapTypes(o),
    salary,
    salaryText: !salary && /\d/.test(salaryNote) ? salaryNote : null,
    postedAt: o.dateCreation ?? null,
    updatedAt: o.dateActualisation ?? null,
    descriptionText: o.description ?? null,
    tags: [o.appellationlibelle, o.romeLibelle].filter((x, i, a): x is string => !!x && a.indexOf(x) === i),
    metadata: {
      romeCode: o.romeCode ?? null,
      contract: o.typeContratLibelle ?? o.typeContrat ?? null,
      natureContrat: o.natureContrat ?? null,
      experience: o.experienceLibelle ?? null,
      experienceRequirement: o.experienceExige ?? null,
      qualification: o.qualificationLibelle ?? null,
      workingTime: o.dureeTravailLibelle ?? null,
      positions: o.nombrePostes ?? null,
      languages: (o.langues ?? []).map((l) => ({ language: l.libelle ?? null, requirement: l.exigence ?? null })),
      education: (o.formations ?? []).map((f) => [f.niveauLibelle, f.domaineLibelle].filter(Boolean).join(' — ')),
      skills: (o.competences ?? []).map((c) => c.libelle).filter(Boolean),
      salaryComment: o.salaire?.commentaire ?? null,
      accessibleTH: o.accessibleTH ?? null,
      partner: o.origineOffre?.partenaires?.[0]?.nom ?? null,
    },
  };
}

/* ---------------- location mapping ---------------- */

/** ISO 3166-2:FR region code / region name → INSEE region code (France Travail `region`). */
const REGIONS: Record<string, string> = {
  IDF: '11', CVL: '24', BFC: '27', NOR: '28', HDF: '32', GES: '44', PDL: '52', BRE: '53', NAQ: '75', OCC: '76', ARA: '84', PAC: '93', COR: '94',
  GP: '01', GUA: '01', MQ: '02', GF: '03', RE: '04', LRE: '04', YT: '06', MAY: '06',
  'ile-de-france': '11', 'centre-val de loire': '24', 'bourgogne-franche-comte': '27', normandie: '28', normandy: '28', 'hauts-de-france': '32',
  'grand est': '44', 'pays de la loire': '52', bretagne: '53', brittany: '53', 'nouvelle-aquitaine': '75', occitanie: '76',
  'auvergne-rhone-alpes': '84', "provence-alpes-cote d'azur": '93', corse: '94', corsica: '94',
  guadeloupe: '01', martinique: '02', guyane: '03', 'french guiana': '03', 'la reunion': '04', reunion: '04', mayotte: '06',
};
const INSEE_REGIONS = new Set(Object.values(REGIONS));

function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function regionCode(code: string | null | undefined, name: string | null | undefined): string | null {
  const c = bareStateCode(code);
  if (c && INSEE_REGIONS.has(c)) return c;
  if (c && REGIONS[c]) return REGIONS[c];
  return name ? (REGIONS[fold(name)] ?? null) : null;
}

/** French postal code → département code (Corsica 2A/2B, overseas 971–976). */
export function departementFromPostal(postal: string | null | undefined): string | null {
  const p = (postal ?? '').trim();
  if (!/^\d{5}$/.test(p)) return null;
  if (p.startsWith('97')) return p.slice(0, 3);
  if (p.startsWith('20')) return Number(p) < 20200 ? '2A' : '2B';
  return p.slice(0, 2);
}

interface FtArea {
  region?: string;
  departement?: string;
}

/** Selection → France Travail area filters; [] = whole country. */
export function ftAreas(params: Pick<SourceSearchParams, 'locations'>): FtArea[] {
  const queries = locationQueries(params.locations, ['FR']);
  if (!queries.length || queries.some((q) => !q.place)) return [];
  const out: FtArea[] = [];
  for (const q of queries) {
    const p = q.place!;
    const dep = departementFromPostal(p.postalCode);
    const reg = regionCode(p.stateCode, p.stateName);
    if (dep && p.kind !== 'state') out.push({ departement: dep });
    else if (reg) out.push({ region: reg });
    else return []; // a place we cannot map → search nationwide and let the app filter
  }
  const seen = new Set<string>();
  return out.filter((a) => {
    const k = `${a.region ?? ''}|${a.departement ?? ''}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** publieeDepuis accepts only 1, 3, 7, 14 or 31 days → the smallest window covering maxAgeDays. */
export function publieeDepuis(days: number | null): number | null {
  if (!days) return null;
  return [1, 3, 7, 14, 31].find((d) => d >= days) ?? null;
}

/* ---------------- adapter ---------------- */

export const franceTravail: SourceAdapter = {
  def: {
    id: 'france-travail',
    name: NAME,
    homepage: 'https://candidat.francetravail.fr/offres/emploi',
    category: 'government',
    method: 'official_api',
    description: "France's public employment service — national job offers including partner job boards (official API).",
    countries: ['FR'],
    remoteOnly: false,
    jobTypes: ['all'],
    capabilities: { keywordSearch: true, locationSearch: true, pagination: true, details: true, salary: true, postedDate: true },
    rateLimit: 'Per-application quota (≈ 10 calls/s). Up to 8 requests per search, cached 1 h; OAuth token cached ~25 min.',
    cacheTtlSeconds: 3600,
    timeoutMs: 20000,
    requiresConfig: {
      env: ['FRANCE_TRAVAIL_CLIENT_ID', 'FRANCE_TRAVAIL_CLIENT_SECRET'],
      signupUrl: 'https://francetravail.io/data/api/offres-emploi',
      note: 'Create an application on francetravail.io and subscribe it to "API Offres d\'emploi".',
    },
    enabledByDefault: true,
    limitations: ['France (incl. overseas departments) only; offers are mostly in French.', 'City filters below département level are applied in the app.'],
    attribution: 'Offres d’emploi : France Travail.',
    tested: null,
  },

  isConfigured: (env) => !!env.FRANCE_TRAVAIL_CLIENT_ID && !!env.FRANCE_TRAVAIL_CLIENT_SECRET,

  supports(params) {
    return countrySupport(params, ['FR'], 'France Travail only lists jobs in France.');
  },

  async search(params: SourceSearchParams, ctx: AdapterContext): Promise<AdapterSearchResult> {
    const token = await getToken(ctx);
    const headers = { authorization: `Bearer ${token}`, accept: 'application/json' };
    const terms = searchTerms(params, 6, ctx, NAME);
    const areas = ftAreas(params);
    let combos = (terms.length ? terms : ['']).flatMap((t) => (areas.length ? areas : [{} as FtArea]).map((a) => ({ t, a })));
    if (combos.length > MAX_REQUESTS) {
      ctx.warn(`France Travail: searched ${MAX_REQUESTS} of ${combos.length} title × area combinations.`);
      combos = combos.slice(0, MAX_REQUESTS);
    }
    const start = (params.page - 1) * PAGE_SIZE;
    const since = publieeDepuis(params.maxAgeDays);
    const pages = await settleAll(
      ctx,
      combos.map(({ t, a }) => async () => {
        const u = new URL(`${API}/search`);
        if (t) u.searchParams.set('motsCles', t);
        u.searchParams.set('range', `${start}-${start + PAGE_SIZE - 1}`);
        u.searchParams.set('sort', '1'); // newest first
        if (since) u.searchParams.set('publieeDepuis', String(since));
        if (a.region) u.searchParams.set('region', a.region);
        if (a.departement) u.searchParams.set('departement', a.departement);
        const text = await ctx.fetchText(u.toString(), { headers, ttlSeconds: 1800 });
        return text.trim() ? (JSON.parse(text) as FtSearchResponse) : { resultats: [] }; // 204 → no body
      }),
      NAME,
    );
    const jobs: RawJobInput[] = [];
    let hasMore = false;
    for (const p of pages) {
      const list = p.resultats ?? [];
      for (const o of list) {
        const j = mapFtOffer(o);
        if (j) jobs.push(j);
      }
      if (list.length >= PAGE_SIZE && start + PAGE_SIZE < 3150) hasMore = true;
    }
    return { jobs: dedupeRaw(jobs), total: null, hasMore, nextPage: hasMore ? params.page + 1 : null };
  },

  async details(externalId: string, ctx: AdapterContext): Promise<RawJobInput | null> {
    const token = await getToken(ctx);
    const o = await ctx.fetchJson<FtOffer>(`${API}/${encodeURIComponent(externalId)}`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
      ttlSeconds: 3600,
    });
    return mapFtOffer(o);
  },
};
