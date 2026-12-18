/**
 * Workplace + remote-eligibility classification.  OWNER: geo agent (L1a).
 * TEMPORARY STUB.
 * Rules: explicit structured flags win; "Remote - US" is remote scoped to US
 * (NOT worldwide); "Anywhere/Worldwide/Global" → worldwide; hybrid keywords →
 * hybrid; explicit on-site → onsite; otherwise 'unknown'.
 */
import type { JobLocation, RemoteScope, RemoteType } from '@/lib/types';

export interface RemoteInput {
  title: string;
  locations: JobLocation[];
  locationTexts: string[];
  descriptionText: string;
  /** Structured flag from source. */
  remote?: RemoteType | null;
  remoteScopeText?: string | null;
  /** The source only lists remote jobs. */
  remoteOnlySource?: boolean;
  tags?: string[];
}

export function classifyRemote(input: RemoteInput): { remoteType: RemoteType; remoteScope: RemoteScope } {
  return {
    remoteType: input.remote ?? (input.remoteOnlySource ? 'remote' : 'unknown'),
    remoteScope: { type: 'unknown', countries: [], regions: [], raw: input.remoteScopeText ?? null },
  };
}
