/**
 * Server-side location autocomplete.  OWNER: geo agent (L1a).
 * TEMPORARY STUB.
 * Contract: merge results from the local GeoNames-derived dataset (countries,
 * states/provinces, cities, regions) and a geocoder (Photon) for postal codes,
 * counties and smaller places. Rank exact/prefix matches and larger places first.
 */
import type { LocationSuggestResponse } from '@/lib/types';

export async function suggestLocations(q: string, limit: number, signal?: AbortSignal): Promise<LocationSuggestResponse> {
  void q; void limit; void signal;
  return { results: [], providers: [] };
}
