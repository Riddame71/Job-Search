/**
 * LocationSelection builders shared by the client (suggest-client) and the
 * server (suggest). Client-safe. OWNER: geo agent (L1a).
 *
 * Stable ids: country:XX, state:XX-CODE, city:<geonameid>, county:XX-<slug>,
 * postal:XX-<code>, region:<id>, place:<osm_type><osm_id>.
 */
import type { LocationKind, LocationSelection } from '@/lib/types';
import type { Country } from './countries';
import type { Region } from './regions';

/** "Berlin", "Berlin", "Germany" → "Berlin, Germany" (drops empty and repeated parts). */
export function joinLabel(parts: (string | null | undefined)[]): string {
  const out: string[] = [];
  for (const p of parts) {
    const t = p?.trim();
    if (!t) continue;
    if (out.length && out[out.length - 1].toLowerCase() === t.toLowerCase()) continue;
    out.push(t);
  }
  return out.join(', ');
}

/** Empty selection skeleton; callers fill what they know. */
export function baseSelection(id: string, kind: LocationKind, name: string, label: string): LocationSelection {
  return {
    id, kind, label, name, subtype: null, countryCode: null, countryName: null, stateCode: null, stateName: null,
    county: null, city: null, postalCode: null, regionId: null, countryCodes: [], lat: null, lon: null,
  };
}

export function countrySelection(c: Country): LocationSelection {
  return {
    ...baseSelection(`country:${c.code}`, 'country', c.name, c.name),
    subtype: 'Country',
    countryCode: c.code,
    countryName: c.name,
    countryCodes: [c.code],
  };
}

export function regionSelection(r: Region): LocationSelection {
  return {
    ...baseSelection(`region:${r.id}`, 'region', r.name, r.name),
    subtype: 'Region',
    regionId: r.id,
    countryCodes: [...r.countries],
  };
}
