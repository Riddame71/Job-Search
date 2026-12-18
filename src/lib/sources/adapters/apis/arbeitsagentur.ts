/**
 * Bundesagentur für Arbeit — Jobbörse (Germany's federal employment agency).
 *
 * Official public REST API used by the agency's own apps, documented by the
 * bundesAPI project (github.com/bundesAPI/jobsuche-api). Authentication is the
 * documented public client key header `X-API-Key: jobboerse-jobsuche`.
 *
 *  - Search:  GET  /pc/v6/jobs?was=&wo=&umkreis=&size=100&page=&veroeffentlichtseit=&angebotsart=1
 *             (v4 search now answers 403; v6 is the live version — verified 2026-12-18)
 *  - Details: GET  /pc/v4/jobdetails/{base64(referenznummer)} → full description (Markdown)
 *
 * Field provenance (v6 list):
 *  stellenangebotsTitel → title, firma → company, stellenlokationen[] → locations,
 *  datumErsteVeroeffentlichung (FIRST publication date) → postedAt,
 *  aenderungsdatum → updatedAt, externeURL → applyUrl (vacancy on the partner/employer site),
 *  verguetungsangabe + gehaltsspanneVon/Bis | festgehalt → salary (advertised only),
 *  homeofficemoeglich/homeofficetyp → remote (only when true),
 *  arbeitszeit* / vertragsdauer → employment types.
 */
import type { RawJobInput, SourceSearchParams } from '@/lib/types';
import type { AdapterContext, AdapterSearchResult, SourceAdapter } from '@/lib/sources/types';
import {
  capList,
  countrySupport,
  dedupeRaw,
  locationQueries,
  markdownToHtml,
  placeText,
  positive,
  searchTerms,
  settleAll,
  zonedToIso,
  type LocationQuery,
} from './shared';

const BASE = 'https://rest.arbeitsagentur.de/jobboerse/jobsuche-service';
const SEARCH_URL = `${BASE}/pc/v6/jobs`;
const DETAILS_URL = `${BASE}/pc/v4/jobdetails/`;
const HEADERS = { 'X-API-Key': 'jobboerse-jobsuche', accept: 'application/json' };
const PAGE_SIZE = 100;
const MAX_REQUESTS = 10;
const NAME = 'Bundesagentur für Arbeit';

/* ---------------- upstream types (subset) ---------------- */

interface AaAddress {
  plz?: string;
  ort?: string;
  region?: string;
  land?: string;
  strasse?: string;
}
interface AaLocation {
  adresse?: AaAddress;
  breite?: number;
  laenge?: number;
}
export interface AaJob {
  referenznummer?: string;
  refnr?: string;
  stellenangebotsTitel?: string;
  titel?: string;
  hauptberuf?: string;
  alleBerufe?: string[];
  firma?: string;
  stellenlokationen?: AaLocation[];
  arbeitsort?: AaAddress;
  datumErsteVeroeffentlichung?: string;
  veroeffentlichungszeitraum?: { von?: string; bis?: string };
  aenderungsdatum?: string;
  eintrittszeitraum?: { von?: string; bis?: string };
  externeURL?: string;
  externeUrl?: string;
  allianzpartnerUrl?: string;
  allianzpartnerName?: string;
  verguetungsangabe?: string;
  artDerVerguetung?: string;
  gehaltsspanneVon?: number;
  gehaltsspanneBis?: number;
  festgehalt?: number;
  vertragsdauer?: string;
  arbeitszeitVollzeit?: boolean;
  arbeitszeitTeilzeitVormittag?: boolean;
  arbeitszeitTeilzeitNachmittag?: boolean;
  arbeitszeitTeilzeitAbend?: boolean;
  arbeitszeitTeilzeitFlexibel?: boolean;
  arbeitszeitSchichtNachtWochenende?: boolean;
  istGeringfuegigeBeschaeftigung?: boolean;
  homeofficemoeglich?: boolean;
  homeofficetyp?: string;
  quereinstiegGeeignet?: boolean;
  stellenangebotsart?: string;
  chiffrenummer?: string;
  stellenangebotsBeschreibung?: string;
  istPrivateArbeitsvermittlung?: boolean;
  istArbeitnehmerUeberlassung?: boolean;
}
interface AaSearchResponse {
  ergebnisliste?: AaJob[];
  stellenangebote?: AaJob[];
  maxErgebnisse?: number | string;
  page?: number;
  size?: number;
}

/* ---------------- mapping ---------------- */

const STATES: Record<string, string> = {
  BADEN_WUERTTEMBERG: 'Baden-Württemberg',
  BAYERN: 'Bayern',
  BERLIN: 'Berlin',
  BRANDENBURG: 'Brandenburg',
  BREMEN: 'Bremen',
  HAMBURG: 'Hamburg',
  HESSEN: 'Hessen',
  MECKLENBURG_VORPOMMERN: 'Mecklenburg-Vorpommern',
  NIEDERSACHSEN: 'Niedersachsen',
  NORDRHEIN_WESTFALEN: 'Nordrhein-Westfalen',
  RHEINLAND_PFALZ: 'Rheinland-Pfalz',
  SAARLAND: 'Saarland',
  SACHSEN: 'Sachsen',
  SACHSEN_ANHALT: 'Sachsen-Anhalt',
  SCHLESWIG_HOLSTEIN: 'Schleswig-Holstein',
  THUERINGEN: 'Thüringen',
};

/** "NORDRHEIN_WESTFALEN" → "Nordrhein-Westfalen"; unknown enums → title case. */
function stateName(region?: string): string | null {
  if (!region) return null;
  if (STATES[region]) return STATES[region];
  if (/^(UEBERREGIONAL|BUNDESWEIT|AUSLAND)$/i.test(region)) return null;
  return region
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function countryName(land?: string): string | null {
  if (!land) return null;
  if (land === 'DEUTSCHLAND') return 'Deutschland';
  return land.charAt(0) + land.slice(1).toLowerCase();
}

function addressText(a: AaAddress): string {
  return [a.ort, stateName(a.region), countryName(a.land)].filter(Boolean).join(', ');
}

/** Advertised salary only; implausible values for the stated period are dropped, not "fixed". */
function mapSalary(r: AaJob): RawJobInput['salary'] {
  const period =
    r.verguetungsangabe === 'JAHRESGEHALT'
      ? 'year'
      : r.verguetungsangabe === 'MONATSGEHALT'
        ? 'month'
        : r.verguetungsangabe === 'STUNDENLOHN'
          ? 'hour'
          : null;
  if (!period) return null;
  const fixed = positive(r.festgehalt);
  const min = fixed ?? positive(r.gehaltsspanneVon);
  const max = fixed ?? positive(r.gehaltsspanneBis);
  if (min === null && max === null) return null;
  const bounds = { year: [3_000, 2_000_000], month: [300, 200_000], hour: [5, 1_000] }[period];
  for (const v of [min, max]) if (v !== null && (v < bounds[0] || v > bounds[1])) return null;
  const fmt = (n: number) => n.toLocaleString('de-DE');
  const rangeText = min !== null && max !== null && min !== max ? `${fmt(min)}–${fmt(max)} €` : `${fmt((min ?? max) as number)} €`;
  const label = { year: 'pro Jahr', month: 'pro Monat', hour: 'pro Stunde' }[period];
  return { min, max, currency: 'EUR', period, raw: `${rangeText} ${label}` };
}

function mapEmploymentTypes(r: AaJob): string[] {
  const out = new Set<string>();
  if (r.arbeitszeitVollzeit) out.add('full_time');
  if (
    r.arbeitszeitTeilzeitVormittag ||
    r.arbeitszeitTeilzeitNachmittag ||
    r.arbeitszeitTeilzeitAbend ||
    r.arbeitszeitTeilzeitFlexibel ||
    r.istGeringfuegigeBeschaeftigung
  )
    out.add('part_time');
  if (r.vertragsdauer === 'BEFRISTET') out.add('temporary');
  if (r.stellenangebotsart === 'AUSBILDUNG') out.add('apprenticeship');
  if (r.stellenangebotsart === 'PRAKTIKUM_TRAINEE') out.add('internship');
  if (r.stellenangebotsart === 'SELBSTAENDIGKEIT') out.add('freelance');
  return [...out];
}

function mapRemote(r: AaJob): RawJobInput['remote'] {
  if (r.homeofficetyp && /AUSSCHLIESSLICH|VOLLSTAENDIG|NUR_HOMEOFFICE/i.test(r.homeofficetyp)) return 'remote';
  if (r.homeofficemoeglich === true) return 'hybrid';
  return null; // false/absent: the posting does not say it is on-site, so leave it unknown
}

export function jobDetailUrl(refnr: string): string {
  return `https://www.arbeitsagentur.de/jobsuche/jobdetail/${encodeURIComponent(refnr)}`;
}

/** Map one Jobbörse vacancy (v6 list item or v4 details payload). */
export function mapAaJob(r: AaJob): RawJobInput | null {
  const refnr = r.referenznummer ?? r.refnr;
  const title = (r.stellenangebotsTitel ?? r.titel ?? '').trim();
  if (!refnr || !title) return null;

  const locs = r.stellenlokationen?.length
    ? r.stellenlokationen.map((l) => l.adresse).filter((a): a is AaAddress => !!a)
    : r.arbeitsort
      ? [r.arbeitsort]
      : [];
  const single = locs.length === 1 ? locs[0] : null;
  const allGermany = locs.length > 0 && locs.every((a) => a.land === 'DEUTSCHLAND');
  const posted = r.datumErsteVeroeffentlichung ?? null;
  const external = r.externeURL ?? r.externeUrl ?? null;
  const agency = r.istArbeitnehmerUeberlassung === true || r.istPrivateArbeitsvermittlung === true;

  return {
    externalId: refnr,
    title,
    company: (r.firma ?? '').trim(),
    url: jobDetailUrl(refnr),
    applyUrl: external && /^https?:\/\//i.test(external) ? external : null,
    locations: locs.map(addressText).filter(Boolean),
    countryCode: allGermany ? 'DE' : null,
    city: single?.ort ?? null,
    state: single ? stateName(single.region) : null,
    postalCode: single?.plz ?? null,
    remote: mapRemote(r),
    employmentTypes: mapEmploymentTypes(r),
    salary: mapSalary(r),
    postedAt: posted,
    updatedAt: r.aenderungsdatum ? zonedToIso(r.aenderungsdatum, 'Europe/Berlin') : null,
    descriptionHtml: r.stellenangebotsBeschreibung ? markdownToHtml(r.stellenangebotsBeschreibung) : null,
    tags: (r.alleBerufe ?? []).filter(Boolean),
    postedBy: agency ? 'agency' : null,
    metadata: {
      referenznummer: refnr,
      hauptberuf: r.hauptberuf ?? null,
      eintrittsdatum: r.eintrittszeitraum?.von ?? null,
      currentPublicationFrom: r.veroeffentlichungszeitraum?.von ?? null,
      quereinstiegGeeignet: r.quereinstiegGeeignet ?? null,
      chiffrenummer: r.chiffrenummer ?? null,
      ...(r.istArbeitnehmerUeberlassung !== undefined ? { arbeitnehmerUeberlassung: r.istArbeitnehmerUeberlassung } : {}),
      ...(r.allianzpartnerName ? { partner: r.allianzpartnerName, partnerUrl: r.allianzpartnerUrl ?? null } : {}),
    },
  };
}

/* ---------------- adapter ---------------- */

function buildUrl(term: string, q: LocationQuery | null, params: SourceSearchParams): string {
  const u = new URL(SEARCH_URL);
  if (term) u.searchParams.set('was', term);
  if (q?.place) {
    u.searchParams.set('wo', placeText(q.place));
    if (q.place.kind === 'city' || q.place.kind === 'postal') u.searchParams.set('umkreis', '25');
  }
  u.searchParams.set('angebotsart', '1'); // 1 = Arbeit (jobs); excludes apprenticeships/self-employment
  u.searchParams.set('size', String(PAGE_SIZE));
  u.searchParams.set('page', String(params.page));
  if (params.maxAgeDays) u.searchParams.set('veroeffentlichtseit', String(Math.min(100, Math.ceil(params.maxAgeDays))));
  return u.toString();
}

export const arbeitsagentur: SourceAdapter = {
  def: {
    id: 'arbeitsagentur',
    name: NAME,
    homepage: 'https://www.arbeitsagentur.de/jobsuche/',
    category: 'government',
    method: 'official_api',
    description: "Germany's federal employment agency job board (Jobbörse) — the largest German job database, including partner job boards.",
    countries: ['DE'],
    remoteOnly: false,
    jobTypes: ['all'],
    capabilities: { keywordSearch: true, locationSearch: true, pagination: true, details: true, salary: true, postedDate: true },
    rateLimit: 'Public API with a shared client key; no published quota. Up to 10 requests per search, 3 in parallel, cached 30 min.',
    cacheTtlSeconds: 1800,
    timeoutMs: 20000,
    requiresConfig: null,
    enabledByDefault: true,
    limitations: [
      'Germany only (plus a few listings abroad).',
      'Search results contain no description; the full text is loaded when a job is opened.',
      'Many postings mirror partner boards — the apply link then leads to that partner site.',
      'Salary only where the employer filled the structured salary field.',
    ],
    attribution: 'Data: Bundesagentur für Arbeit (Jobbörse).',
    tested: {
      date: '2026-12-18',
      ok: true,
      note: 'Live: v6 search (was/wo/umkreis/veroeffentlichtseit) and v4 jobdetails verified; v4 search now returns 403.',
    },
  },

  supports(params) {
    return countrySupport(params, ['DE'], 'The Bundesagentur für Arbeit only lists jobs in Germany.');
  },

  async search(params: SourceSearchParams, ctx: AdapterContext): Promise<AdapterSearchResult> {
    const terms = searchTerms(params, 8, ctx, NAME);
    const queries = locationQueries(params.locations, ['DE']);
    const places: (LocationQuery | null)[] = queries.length ? queries : [null];
    const combos = capList(
      (terms.length ? terms : ['']).flatMap((t) => places.map((p) => ({ t, p }))),
      MAX_REQUESTS,
      ctx,
      `${NAME}: request cap reached`,
    );

    const pages = await settleAll(
      ctx,
      combos.map(({ t, p }) => () => ctx.fetchJson<AaSearchResponse>(buildUrl(t, p, params), { headers: HEADERS, ttlSeconds: 900 })),
      NAME,
    );

    const jobs: RawJobInput[] = [];
    let hasMore = false;
    for (const page of pages) {
      const list = page.ergebnisliste ?? page.stellenangebote ?? [];
      for (const r of list) {
        const job = mapAaJob(r);
        if (job) jobs.push(job);
      }
      const max = Number(page.maxErgebnisse ?? 0);
      if (max > params.page * PAGE_SIZE) hasMore = true;
    }
    const total = pages.length === 1 && combos.length === 1 ? Number(pages[0].maxErgebnisse ?? NaN) : NaN;
    return {
      jobs: dedupeRaw(jobs),
      total: Number.isFinite(total) ? total : null,
      hasMore,
      nextPage: hasMore ? params.page + 1 : null,
    };
  },

  async details(externalId: string, ctx: AdapterContext): Promise<RawJobInput | null> {
    const id = Buffer.from(externalId, 'utf8').toString('base64');
    const r = await ctx.fetchJson<AaJob>(`${DETAILS_URL}${encodeURIComponent(id)}`, { headers: HEADERS, ttlSeconds: 3600 });
    // Note: `allianzpartnerUrl` is the partner board's homepage (e.g. "www.jobware.de"), never
    // used as an apply link; `externeURL` (the vacancy on the partner site) is mapped instead.
    return mapAaJob({ referenznummer: externalId, ...r });
  },
};
