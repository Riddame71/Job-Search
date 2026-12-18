/**
 * Location matching used by the client filter engine (no large datasets —
 * relies on the structured fields produced server-side).  OWNER: geo agent (L1a).
 * TEMPORARY STUB.
 */
import type { Job, LocationSelection } from '@/lib/types';

export interface LocationMatchOptions {
  /** Keep remote roles whose eligibility covers a selected location (or worldwide). */
  includeRemote: boolean;
}

export interface LocationMatch {
  match: boolean;
  /** 0..1 strength: exact city/postal 1, state 0.85, country 0.7, region 0.6, remote-eligible 0.5. */
  score: number;
  /** Human-readable reason, e.g. "Remote (worldwide)", "In Bavaria, Germany". */
  reason: string | null;
}

export function matchLocation(
  job: Pick<Job, 'locations' | 'locationText' | 'remoteType' | 'remoteScope'>,
  include: LocationSelection[],
  exclude: LocationSelection[],
  opts: LocationMatchOptions,
): LocationMatch {
  void job; void exclude; void opts;
  return { match: true, score: include.length ? 0.5 : 1, reason: null };
}
