import type { SourceAdapter } from '@/lib/sources/types';
import { greenhouse } from './greenhouse';
import { lever } from './lever';
import { ashby } from './ashby';
import { workable } from './workable';
import { smartrecruiters } from './smartrecruiters';
import { recruitee } from './recruitee';
import { personio } from './personio';
import { breezy } from './breezy';
import { teamtailor } from './teamtailor';
import { workday } from './workday';

export { parseBoardInput } from './shared';

/**
 * Adapters in this group. Each entry is a fully implemented + live-tested source
 * (see each adapter's `def.tested`). ATS sources fan out over the built-in
 * company lists in `src/data/ats/*.json` plus the user's custom boards.
 */
export const atsAdapters: SourceAdapter[] = [greenhouse, lever, ashby, workable, smartrecruiters, recruitee, personio, breezy, teamtailor, workday];
