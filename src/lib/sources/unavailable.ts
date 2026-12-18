/**
 * Major job sites that are NOT integrated because they offer no permitted
 * public access (shown in the Sources panel for transparency).
 * OWNER: API-sources agent (S3) — keep accurate.
 */
export interface UnavailableSource {
  name: string;
  homepage: string;
  category: string;
  reason: string;
}

export const UNAVAILABLE_SOURCES: UnavailableSource[] = [
  { name: 'Indeed', homepage: 'https://www.indeed.com', category: 'international', reason: 'Publisher job-search API was discontinued; terms prohibit scraping. Partially reachable via the JSearch aggregator (Google for Jobs) when configured.' },
  { name: 'LinkedIn Jobs', homepage: 'https://www.linkedin.com/jobs', category: 'international', reason: 'No public job-search API; the User Agreement prohibits automated access. Partially reachable via the JSearch aggregator when configured.' },
  { name: 'Glassdoor', homepage: 'https://www.glassdoor.com', category: 'international', reason: 'Public API retired; automated access not permitted. Partially reachable via JSearch when configured.' },
  { name: 'ZipRecruiter', homepage: 'https://www.ziprecruiter.com', category: 'international', reason: 'Job-search API is restricted to approved partners.' },
  { name: 'Monster', homepage: 'https://www.monster.com', category: 'international', reason: 'No public job-search API.' },
  { name: 'CareerBuilder', homepage: 'https://www.careerbuilder.com', category: 'international', reason: 'Public API retired; partner-only access.' },
  { name: 'SimplyHired', homepage: 'https://www.simplyhired.com', category: 'international', reason: 'No public API (owned by Indeed).' },
  { name: 'Talent.com', homepage: 'https://www.talent.com', category: 'international', reason: 'Publisher API requires a commercial partnership.' },
  { name: 'Wellfound (AngelList Talent)', homepage: 'https://wellfound.com', category: 'tech', reason: 'No public API; automated access is blocked.' },
  { name: 'FlexJobs', homepage: 'https://www.flexjobs.com', category: 'remote', reason: 'Paid subscription site with no public API.' },
  { name: 'Dice', homepage: 'https://www.dice.com', category: 'tech', reason: 'No public job-search API.' },
  { name: 'Built In', homepage: 'https://builtin.com', category: 'tech', reason: 'No public API.' },
  { name: 'Welcome to the Jungle / Otta', homepage: 'https://www.welcometothejungle.com', category: 'tech', reason: 'No public API (internal search endpoints are not licensed for third parties).' },
  { name: 'Y Combinator — Work at a Startup', homepage: 'https://www.workatastartup.com', category: 'tech', reason: 'Requires login; no public API. YC company jobs posted on Hacker News are integrated instead.' },
];
