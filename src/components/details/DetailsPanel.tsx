'use client';
/** Right-hand panel of the search view: details of the selected job (`useSelectedJob()`). */
import { useAppStore } from '@/store/app-store';
import { useSelectedJob } from '@/store/hooks';
import { JobDetails } from './JobDetails';

export function DetailsPanel() {
  const job = useSelectedJob();
  const setMobilePane = useAppStore((s) => s.setMobilePane);
  return <JobDetails job={job} onBack={() => setMobilePane('list')} backLabel="Back to results" />;
}
