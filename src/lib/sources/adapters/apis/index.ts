import type { SourceAdapter } from '@/lib/sources/types';
import { arbeitsagentur } from './arbeitsagentur';
import { jobtech } from './jobtech';
import { jobbank } from './jobbank';
import { adzuna } from './adzuna';
import { jooble } from './jooble';
import { reed } from './reed';
import { usajobs } from './usajobs';
import { careerjet } from './careerjet';
import { jsearch } from './jsearch';
import { findwork } from './findwork';
import { franceTravail } from './france-travail';
import { careeronestop } from './careeronestop';

/**
 * Official job-search APIs, government portals and third-party aggregators (S3).
 *
 * - Keyless adapters are listed only after a successful live test (def.tested).
 * - Keyed adapters are always listed: they report "requires configuration" until their
 *   env vars exist (see .env.example), and their mapping is unit-tested against
 *   documentation-based fixtures (tested: null until verified with a real key).
 * - Implemented but NOT listed: `hh` (./hh.ts) — HeadHunter's public API could not be
 *   reached from the development network; add it here after a live test.
 */
export const apisAdapters: SourceAdapter[] = [
  // Keyless, live-tested
  arbeitsagentur,
  jobtech,
  jobbank,
  // Keyed (skipped until configured)
  adzuna,
  jooble,
  reed,
  usajobs,
  careerjet,
  jsearch,
  findwork,
  franceTravail,
  careeronestop,
];
