'use client';
/** OWNER: U2. TEMPORARY STUB. */
import { useSelectedJob } from '@/store/hooks';
import { JobDetails } from './JobDetails';
export function DetailsPanel() {
  const job = useSelectedJob();
  return <JobDetails job={job} />;
}
