/** Tracker status helpers shared by StatusControl, TrackerView and the app header. */
import { APPLICATION_STATUSES, type ApplicationStatus, type TrackerRecord } from '@/lib/types';

/** Statuses that imply the user has applied (Applied and the stages after it). */
export const APPLIED_STAGES: ReadonlySet<ApplicationStatus> = new Set<ApplicationStatus>(['applied', 'interviewing', 'offer', 'rejected']);

/** Order of options in the status menu (PRD §10.2). */
export const STATUS_MENU_ORDER: readonly ApplicationStatus[] = APPLICATION_STATUSES;

/**
 * "Applied jobs" (PRD §10.1): in an applied stage (applied / interviewing /
 * offer / rejected) or carrying an applied date (e.g. withdrawn later).
 * Same rule as the applied-jobs CSV export in `@/lib/storage/tracker`.
 */
export function isAppliedRecord(r: Pick<TrackerRecord, 'status' | 'appliedAt'>): boolean {
  return APPLIED_STAGES.has(r.status) || !!r.appliedAt;
}

export type TrackerTab = 'applied' | 'all' | Exclude<ApplicationStatus, 'applied'>;

export const TRACKER_TABS: { id: TrackerTab; label: string }[] = [
  { id: 'applied', label: 'Applied' },
  { id: 'all', label: 'All' },
  { id: 'interested', label: 'Interested' },
  { id: 'saved', label: 'Saved' },
  { id: 'interviewing', label: 'Interviewing' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'offer', label: 'Offer received' },
  { id: 'not_interested', label: 'Not interested' },
];

export function recordInTab(r: TrackerRecord, tab: TrackerTab): boolean {
  if (tab === 'all') return true;
  if (tab === 'applied') return isAppliedRecord(r);
  return r.status === tab;
}

export function countByTab(records: TrackerRecord[]): Record<TrackerTab, number> {
  const counts = Object.fromEntries(TRACKER_TABS.map((t) => [t.id, 0])) as Record<TrackerTab, number>;
  for (const r of records) {
    for (const t of TRACKER_TABS) if (recordInTab(r, t.id)) counts[t.id]++;
  }
  return counts;
}
