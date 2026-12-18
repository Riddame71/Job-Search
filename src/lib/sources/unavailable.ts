/**
 * Major job sites that are NOT integrated because they offer no permitted
 * public access (shown in the Sources panel for transparency).
 * OWNER: API-sources agent (S3) — keep accurate.
 *
 * Rules for entries: only sites we deliberately do not search; the reason must
 * say what access exists (none / partner-only / discontinued) and, where it
 * applies, which integrated source partially covers the site's listings.
 */
export interface UnavailableSource {
  name: string;
  homepage: string;
  category: string;
  reason: string;
}

const VIA_JSEARCH = 'Some of its listings are reachable through the JSearch (Google for Jobs) source when that is configured.';

export const UNAVAILABLE_SOURCES: UnavailableSource[] = [
  /* ---------------- International ---------------- */
  { name: 'Indeed', homepage: 'https://www.indeed.com', category: 'international', reason: `The publisher job-search API was discontinued and the terms prohibit scraping. ${VIA_JSEARCH}` },
  { name: 'LinkedIn Jobs', homepage: 'https://www.linkedin.com/jobs', category: 'international', reason: `No public job-search API; the User Agreement prohibits automated access. ${VIA_JSEARCH}` },
  { name: 'Glassdoor', homepage: 'https://www.glassdoor.com', category: 'international', reason: `The public API was retired and automated access is not permitted. ${VIA_JSEARCH}` },
  { name: 'ZipRecruiter', homepage: 'https://www.ziprecruiter.com', category: 'international', reason: `The job-search API is restricted to approved partners. ${VIA_JSEARCH}` },
  { name: 'Monster', homepage: 'https://www.monster.com', category: 'international', reason: 'No public job-search API.' },
  { name: 'CareerBuilder', homepage: 'https://www.careerbuilder.com', category: 'international', reason: 'The public API was retired; access is partner-only.' },
  { name: 'SimplyHired', homepage: 'https://www.simplyhired.com', category: 'international', reason: 'No public API (owned by Indeed).' },
  { name: 'Talent.com', homepage: 'https://www.talent.com', category: 'international', reason: 'The publisher API requires a commercial partnership.' },
  { name: 'EURES (European Job Mobility Portal)', homepage: 'https://eures.europa.eu', category: 'government', reason: 'No documented public search API. EURES republishes national employment-service vacancies — Germany (Bundesagentur für Arbeit), Sweden (Arbetsförmedlingen) and France (France Travail, when configured) are searched directly.' },

  /* ---------------- Remote / tech ---------------- */
  { name: 'Wellfound (AngelList Talent)', homepage: 'https://wellfound.com', category: 'tech', reason: 'No public API; automated access is blocked.' },
  { name: 'FlexJobs', homepage: 'https://www.flexjobs.com', category: 'remote', reason: 'Paid subscription site with no public API.' },
  { name: 'Dice', homepage: 'https://www.dice.com', category: 'tech', reason: 'No public job-search API.' },
  { name: 'Built In', homepage: 'https://builtin.com', category: 'tech', reason: 'No public API.' },
  { name: 'Welcome to the Jungle / Otta', homepage: 'https://www.welcometothejungle.com', category: 'tech', reason: 'No public API (internal search endpoints are not licensed for third parties).' },
  { name: 'Y Combinator — Work at a Startup', homepage: 'https://www.workatastartup.com', category: 'tech', reason: 'Requires login; no public API. Job posts on Hacker News (including YC companies) are covered by the Hacker News sources.' },

  /* ---------------- Europe ---------------- */
  { name: 'StepStone', homepage: 'https://www.stepstone.de', category: 'regional', reason: 'No public job-search API (only a job-posting API for advertisers); automated access is not permitted.' },
  { name: 'XING Jobs', homepage: 'https://www.xing.com/jobs', category: 'regional', reason: 'The public XING API was discontinued for third parties; no permitted automated access.' },
  { name: 'Totaljobs', homepage: 'https://www.totaljobs.com', category: 'regional', reason: 'No public job-search API (part of the StepStone group).' },
  { name: 'CV-Library', homepage: 'https://www.cv-library.co.uk', category: 'regional', reason: 'Job-search API access is limited to approved partners.' },
  { name: 'Jobindex', homepage: 'https://www.jobindex.dk', category: 'regional', reason: 'No public job-search API.' },
  { name: 'Pracuj.pl', homepage: 'https://www.pracuj.pl', category: 'regional', reason: 'No public job-search API.' },
  { name: 'NAV Arbeidsplassen (Norway)', homepage: 'https://arbeidsplassen.nav.no', category: 'government', reason: 'The official vacancy feed is built for full-mirror synchronisation and needs a registered token for production use (the public token is for experiments); it cannot be searched on demand without a database.' },

  /* ---------------- Asia-Pacific ---------------- */
  { name: 'SEEK', homepage: 'https://www.seek.com.au', category: 'regional', reason: 'No public job-search API (SEEK APIs are for advertisers and ATS partners); the terms prohibit scraping.' },
  { name: 'JobStreet / JobsDB', homepage: 'https://www.jobstreet.com', category: 'regional', reason: 'No public job-search API (SEEK-owned; partner APIs only).' },
  { name: 'Naukri.com', homepage: 'https://www.naukri.com', category: 'regional', reason: 'No public job-search API; the terms prohibit automated access.' },
  { name: 'Rozee.pk', homepage: 'https://www.rozee.pk', category: 'regional', reason: 'No public job-search API.' },
  { name: 'Bdjobs', homepage: 'https://www.bdjobs.com', category: 'regional', reason: 'No public job-search API.' },
  { name: 'MyCareersFuture (Singapore)', homepage: 'https://www.mycareersfuture.gov.sg', category: 'government', reason: 'No documented public API; the site’s internal endpoints are not licensed for third-party reuse.' },
  { name: 'Hello Work (Japan)', homepage: 'https://www.hellowork.mhlw.go.jp', category: 'government', reason: 'Job data is only provided to approved partner organisations; no public search API.' },
  { name: 'Workforce Australia', homepage: 'https://www.workforceaustralia.gov.au', category: 'government', reason: 'No public job-search API.' },
  { name: 'Zhaopin / 51job / BOSS Zhipin', homepage: 'https://www.zhaopin.com', category: 'regional', reason: 'No public job-search APIs for third parties.' },

  /* ---------------- Middle East & Africa ---------------- */
  { name: 'Bayt.com', homepage: 'https://www.bayt.com', category: 'regional', reason: 'No public job-search API.' },
  { name: 'GulfTalent', homepage: 'https://www.gulftalent.com', category: 'regional', reason: 'No public job-search API.' },
  { name: 'Naukrigulf', homepage: 'https://www.naukrigulf.com', category: 'regional', reason: 'No public job-search API.' },
  { name: 'Jobberman / BrighterMonday', homepage: 'https://www.jobberman.com', category: 'regional', reason: 'No public job-search API.' },
  { name: 'Wuzzuf', homepage: 'https://wuzzuf.net', category: 'regional', reason: 'No public job-search API.' },
  { name: 'PNet / Careers24', homepage: 'https://www.pnet.co.za', category: 'regional', reason: 'No public job-search API.' },

  /* ---------------- Latin America ---------------- */
  { name: 'Computrabajo', homepage: 'https://www.computrabajo.com', category: 'regional', reason: 'No public job-search API.' },
  { name: 'OCC Mundial', homepage: 'https://www.occ.com.mx', category: 'regional', reason: 'No public job-search API.' },
  /* ---------------- Remote & community boards evaluated but not integrated ---------------- */
  { name: 'The Muse', homepage: 'https://www.themuse.com', category: 'international', reason: 'Public API discontinued: every /api/public endpoint returns 404 (checked 2026-12-18).' },
  { name: 'Landing.jobs', homepage: 'https://landing.jobs', category: 'tech', reason: 'API returns only company ids without names; each listing would need extra lookups.' },
  { name: 'Python.org Jobs', homepage: 'https://www.python.org/jobs/', category: 'tech', reason: 'RSS feed has no publication dates, so posting dates would be unknown.' },
  { name: 'Golang Projects', homepage: 'https://www.golangprojects.com', category: 'tech', reason: 'RSS feed has no publication dates.' },
  { name: 'Berlin Startup Jobs', homepage: 'https://berlinstartupjobs.com', category: 'tech', reason: 'Feed only has short snippets without structured company or location fields.' },
  { name: 'Authentic Jobs', homepage: 'https://authenticjobs.com', category: 'tech', reason: 'The public feed contains blog posts, not job listings.' },
  { name: 'DevITjobs / GermanTechJobs / SwissDevJobs', homepage: 'https://devitjobs.uk', category: 'tech', reason: 'Job feed URLs return a sign-up page instead of XML.' },
  { name: '4 Day Week', homepage: 'https://4dayweek.io', category: 'remote', reason: 'No public feed found (/rss returns 404).' },
  { name: 'LaraJobs', homepage: 'https://larajobs.com', category: 'tech', reason: 'Feed URL returns 404.' },
  { name: 'EU Remote Jobs', homepage: 'https://euremotejobs.com', category: 'remote', reason: 'Feed returned HTTP 520 (origin error) during testing.' },
  { name: 'Remote.co', homepage: 'https://remote.co', category: 'remote', reason: 'Feed timed out during testing; no documented API.' },
  { name: 'Ruby on Remote', homepage: 'https://rubyonremote.com', category: 'remote', reason: 'Returns 403 to programmatic requests.' },
  { name: 'Django Jobs', homepage: 'https://djangojobs.net', category: 'tech', reason: 'Feed URL returns 404.' },
  { name: 'HeadHunter (hh.ru)', homepage: 'https://hh.ru', category: 'regional', reason: 'Adapter implemented (official public API) but not enabled: it could not be live-tested from the development network. Enable it after a successful test.' },
];
