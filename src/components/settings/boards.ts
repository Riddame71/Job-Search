/** Custom company career boards: per-ATS slug rules, URL parsing and board links. */
import type { AtsKind } from '@/lib/types';

export interface AtsInfo {
  label: string;
  /** Where to find the slug, shown as help text. */
  where: string;
  example: string;
  placeholder: string;
  /** URL patterns; capture groups form the slug (joined with "|" for Workday). */
  patterns: RegExp[];
  boardUrl: (slug: string) => string | null;
}

const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const WORKDAY_SLUG = /^([A-Za-z0-9][A-Za-z0-9-]*)\|(wd\d{1,3})\|([A-Za-z0-9][A-Za-z0-9_-]*)$/;

export const ATS_ORDER: AtsKind[] = ['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'personio', 'breezy', 'teamtailor', 'workday'];

export const ATS_INFO: Record<AtsKind, AtsInfo> = {
  greenhouse: {
    label: 'Greenhouse',
    where: 'The board token in the careers URL: boards.greenhouse.io/<slug> or job-boards.greenhouse.io/<slug>.',
    example: 'boards.greenhouse.io/stripe → stripe',
    placeholder: 'e.g. stripe',
    patterns: [/(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board\?for=)?([A-Za-z0-9._-]+)/i, /greenhouse\.io\/.*[?&]for=([A-Za-z0-9._-]+)/i],
    boardUrl: (s) => `https://boards.greenhouse.io/${encodeURIComponent(s)}`,
  },
  lever: {
    label: 'Lever',
    where: 'The company part of jobs.lever.co/<slug>.',
    example: 'jobs.lever.co/netflix → netflix',
    placeholder: 'e.g. netflix',
    patterns: [/jobs\.(?:eu\.)?lever\.co\/([A-Za-z0-9._-]+)/i],
    boardUrl: (s) => `https://jobs.lever.co/${encodeURIComponent(s)}`,
  },
  ashby: {
    label: 'Ashby',
    where: 'The company part of jobs.ashbyhq.com/<slug>.',
    example: 'jobs.ashbyhq.com/linear → linear',
    placeholder: 'e.g. linear',
    patterns: [/jobs\.ashbyhq\.com\/([A-Za-z0-9._%-]+)/i],
    boardUrl: (s) => `https://jobs.ashbyhq.com/${encodeURIComponent(s)}`,
  },
  workable: {
    label: 'Workable',
    where: 'The account name in apply.workable.com/<slug> (or <slug>.workable.com).',
    example: 'apply.workable.com/acme → acme',
    placeholder: 'e.g. acme',
    patterns: [/apply\.workable\.com\/([A-Za-z0-9._-]+)/i, /\/\/([A-Za-z0-9-]+)\.workable\.com/i],
    boardUrl: (s) => `https://apply.workable.com/${encodeURIComponent(s)}`,
  },
  smartrecruiters: {
    label: 'SmartRecruiters',
    where: 'The company identifier in careers.smartrecruiters.com/<slug> or jobs.smartrecruiters.com/<slug>.',
    example: 'careers.smartrecruiters.com/Visa → Visa',
    placeholder: 'e.g. Visa',
    patterns: [/(?:careers|jobs)\.smartrecruiters\.com\/([A-Za-z0-9._-]+)/i],
    boardUrl: (s) => `https://careers.smartrecruiters.com/${encodeURIComponent(s)}`,
  },
  recruitee: {
    label: 'Recruitee',
    where: 'The subdomain of <slug>.recruitee.com.',
    example: 'acme.recruitee.com → acme',
    placeholder: 'e.g. acme',
    patterns: [/\/\/([A-Za-z0-9-]+)\.recruitee\.com/i],
    boardUrl: (s) => `https://${s}.recruitee.com`,
  },
  personio: {
    label: 'Personio',
    where: 'The subdomain of <slug>.jobs.personio.de (or .com).',
    example: 'acme.jobs.personio.de → acme',
    placeholder: 'e.g. acme',
    patterns: [/\/\/([A-Za-z0-9-]+)\.jobs\.personio\.(?:de|com)/i],
    boardUrl: (s) => `https://${s}.jobs.personio.de`,
  },
  breezy: {
    label: 'Breezy HR',
    where: 'The subdomain of <slug>.breezy.hr.',
    example: 'acme.breezy.hr → acme',
    placeholder: 'e.g. acme',
    patterns: [/\/\/([A-Za-z0-9-]+)\.breezy\.hr/i],
    boardUrl: (s) => `https://${s}.breezy.hr`,
  },
  teamtailor: {
    label: 'Teamtailor',
    where: 'The subdomain of <slug>.teamtailor.com.',
    example: 'acme.teamtailor.com → acme',
    placeholder: 'e.g. acme',
    patterns: [/\/\/([A-Za-z0-9-]+)\.teamtailor\.com/i],
    boardUrl: (s) => `https://${s}.teamtailor.com`,
  },
  workday: {
    label: 'Workday',
    where: 'From <tenant>.wdN.myworkdayjobs.com/<site>, enter "tenant|wdN|site". Pasting the full careers URL also works.',
    example: 'nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite → nvidia|wd5|NVIDIAExternalCareerSite',
    placeholder: 'tenant|wd5|site',
    patterns: [/\/\/([A-Za-z0-9-]+)\.(wd\d{1,3})\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([A-Za-z0-9_-]+)/],
    boardUrl: (s) => {
      const m = WORKDAY_SLUG.exec(s);
      return m ? `https://${m[1]}.${m[2]}.myworkdayjobs.com/${m[3]}` : null;
    },
  },
};

function matchUrl(ats: AtsKind, input: string): string | null {
  for (const re of ATS_INFO[ats].patterns) {
    const m = re.exec(input);
    if (m) {
      const parts = m.slice(1).filter(Boolean);
      if (!parts.length) continue;
      return ats === 'workday' ? parts.join('|') : decodeURIComponent(parts[0]);
    }
  }
  return null;
}

export type ParsedBoard = { ok: true; ats: AtsKind; slug: string; detectedFromUrl: boolean } | { ok: false; error: string };

/** Accepts a plain slug or a careers-page URL (the ATS is auto-detected from URLs). */
export function parseBoardInput(selected: AtsKind, raw: string): ParsedBoard {
  const input = raw.trim();
  if (!input) return { ok: false, error: 'Enter the board slug or paste the careers page URL.' };
  const looksLikeUrl = /^https?:\/\//i.test(input) || /\.(?:io|co|com|de|hr)\b/i.test(input);
  if (looksLikeUrl) {
    const url = /^https?:\/\//i.test(input) ? input : `https://${input}`;
    const own = matchUrl(selected, url);
    if (own) return { ok: true, ats: selected, slug: own, detectedFromUrl: true };
    for (const ats of ATS_ORDER) {
      const slug = matchUrl(ats, url);
      if (slug) return { ok: true, ats, slug, detectedFromUrl: true };
    }
    return { ok: false, error: 'That URL does not look like a supported careers page. Enter the slug instead.' };
  }
  if (selected === 'workday') {
    return WORKDAY_SLUG.test(input)
      ? { ok: true, ats: selected, slug: input, detectedFromUrl: false }
      : { ok: false, error: 'Workday boards use the format tenant|wdN|site, e.g. nvidia|wd5|NVIDIAExternalCareerSite.' };
  }
  return SLUG.test(input)
    ? { ok: true, ats: selected, slug: input, detectedFromUrl: false }
    : { ok: false, error: 'Slugs contain only letters, numbers, dots, dashes and underscores.' };
}
