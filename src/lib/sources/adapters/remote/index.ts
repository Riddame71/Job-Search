import type { SourceAdapter } from '@/lib/sources/types';
import { remotive } from './remotive';
import { remoteok } from './remoteok';
import { weworkremotely } from './weworkremotely';
import { workingnomads } from './workingnomads';
import { himalayas } from './himalayas';
import { jobicy } from './jobicy';
import { arbeitnow, arbeitnowUk } from './arbeitnow';
import { hnWhoIsHiring } from './hn-whoishiring';
import { hnJobs } from './hn-jobs';
import { dribbble, jobspresso, nodesk, realworkfromanywhere } from './rss-boards';

/**
 * Adapters in this group (remote, startup & community sources).
 * Each entry is a fully implemented source that passed a live test on 2026-12-18
 * (see each def.tested). Not integrated: see the S1 report (The Muse API is gone, …).
 */
export const remoteAdapters: SourceAdapter[] = [
  remotive,
  remoteok,
  weworkremotely,
  workingnomads,
  himalayas,
  jobicy,
  arbeitnow,
  arbeitnowUk,
  hnWhoIsHiring,
  hnJobs,
  jobspresso,
  realworkfromanywhere,
  nodesk,
  dribbble,
];
