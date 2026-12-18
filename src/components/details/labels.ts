/** Display helpers for the job details view (pure, client-safe). */
import type { Job, RemoteScope } from '@/lib/types';
import { getCountry } from '@/lib/geo/countries';
import { getRegion } from '@/lib/geo/regions';

let regionNames: Intl.DisplayNames | null | undefined;

/** ISO2 → English country name ("US" → "United States"). Falls back to the code. */
export function countryName(code: string): string {
  const known = getCountry(code)?.name;
  if (known) return known;
  if (regionNames === undefined) {
    try {
      regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
    } catch {
      regionNames = null;
    }
  }
  try {
    return regionNames?.of(code.toUpperCase()) ?? code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

const REGION_FALLBACK: Record<string, string> = {
  europe: 'Europe',
  eu: 'European Union',
  eea: 'EEA',
  dach: 'DACH',
  nordics: 'Nordics',
  benelux: 'Benelux',
  uk_ireland: 'UK & Ireland',
  emea: 'EMEA',
  middle_east: 'Middle East',
  gcc: 'GCC',
  mena: 'MENA',
  africa: 'Africa',
  sub_saharan_africa: 'Sub-Saharan Africa',
  north_america: 'North America',
  latam: 'Latin America',
  south_america: 'South America',
  central_america: 'Central America',
  caribbean: 'Caribbean',
  americas: 'Americas',
  apac: 'APAC',
  asia: 'Asia',
  south_asia: 'South Asia',
  southeast_asia: 'Southeast Asia',
  east_asia: 'East Asia',
  oceania: 'Oceania',
  anz: 'Australia & New Zealand',
};

export function regionName(id: string): string {
  return getRegion(id)?.name ?? REGION_FALLBACK[id] ?? id.replace(/_/g, ' ');
}

function listJoin(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} or ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}

/** Remote eligibility phrase, or null when the posting does not say. */
export function remoteScopeLabel(scope: RemoteScope): string | null {
  switch (scope.type) {
    case 'worldwide':
      return 'worldwide';
    case 'countries':
      return scope.countries.length ? `${listJoin(scope.countries.map(countryName))} only` : null;
    case 'regions':
      return scope.regions.length ? `${listJoin(scope.regions.map(regionName))} only` : null;
    default:
      return null;
  }
}

/** "Remote — United States only" / "Remote — worldwide" / "Remote" / "Hybrid" / "On-site" / null (unknown). */
export function workplaceLabel(job: Pick<Job, 'remoteType' | 'remoteScope'>): string | null {
  switch (job.remoteType) {
    case 'remote': {
      const scope = remoteScopeLabel(job.remoteScope);
      return scope ? `Remote — ${scope}` : 'Remote';
    }
    case 'hybrid':
      return 'Hybrid';
    case 'onsite':
      return 'On-site';
    default:
      return null;
  }
}

/** "3–5 years", "5+ years", "Up to 2 years", null. */
export function yearsLabel(min: number | null, max: number | null): string | null {
  const unit = (n: number) => (n === 1 ? 'year' : 'years');
  if (min != null && max != null && max !== min) return `${min}–${max} ${unit(max)}`;
  if (min != null) return `${min}+ ${unit(min)}`;
  if (max != null) return `Up to ${max} ${unit(max)}`;
  return null;
}

/** Description is missing or only a snippet. */
export function needsFullDescription(job: Pick<Job, 'descriptionHtml' | 'descriptionText' | 'descriptionTruncated'>): boolean {
  const empty = !job.descriptionHtml?.trim() && !job.descriptionText?.trim();
  return empty || job.descriptionTruncated;
}

/** Only http(s) links are rendered as links. */
export function safeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** The URL the apply button opens: the direct application URL, else the original posting (http(s) only). */
export function applyHref(job: Pick<Job, 'applyUrl' | 'url'>): string | null {
  return safeHttpUrl(job.applyUrl) ?? safeHttpUrl(job.url);
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parse ISO dates; date-only strings ("2027-01-15") are local calendar dates, not UTC midnight. */
export function parseCalendarDate(iso: string): Date | null {
  const m = DATE_ONLY.exec(iso.trim());
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function isDateOnly(iso: string): boolean {
  return DATE_ONLY.test(iso.trim());
}
