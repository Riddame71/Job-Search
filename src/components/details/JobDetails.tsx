'use client';
/** OWNER: U2. TEMPORARY STUB. */
import type { Job } from '@/lib/types';
export function JobDetails({ job, onBack }: { job: Job | null; onBack?: () => void }) {
  void onBack;
  return <div className="p-4 text-sm text-ink-muted">{job ? job.title : 'Select a job'}</div>;
}
