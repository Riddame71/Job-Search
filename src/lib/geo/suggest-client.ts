/**
 * Instant, offline location suggestions for the browser (countries + regions)
 * shown while the network autocomplete loads.  OWNER: geo agent (L1a).
 * TEMPORARY STUB.
 */
import type { LocationSelection } from '@/lib/types';

export function suggestLocal(q: string, limit = 8): LocationSelection[] {
  void q; void limit;
  return [];
}
