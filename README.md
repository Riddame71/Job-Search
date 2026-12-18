# Global Job Search

A personal, single-user job discovery engine that aggregates vacancies from public job APIs, applicant-tracking-system (ATS) company boards, RSS feeds and government portals, and presents them in a fast LinkedIn-Jobs-style interface. You can track what you applied to; the tracker lives in your browser (IndexedDB).

- **No login, no accounts, no database.** Open the site and search.
- **Many sources searched in parallel.** Results stream in as each source responds, and one failing source never blocks the others.
- **Honest data.** Nothing is fabricated: unknown dates, salaries and visa status stay unknown, and the Sources panel shows exactly which sources were searched and which failed.

> Product requirements: [`docs/PRD.md`](docs/PRD.md) · Architecture: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)

## Features

- Multi-title search (titles combine with OR), with related titles/synonyms, exact-title mode, include/exclude keywords, "search in" fields, and a Boolean query (`"Product Manager" AND SaaS NOT Internship`).
- Multi-location search across countries, states/provinces, cities, counties, postal codes and regions (Europe, GCC, APAC…), with exclusions. Remote roles stay visible when their eligibility covers your locations.
- Autocomplete for job titles (dictionary + your history) and locations (GeoNames dataset + Photon geocoder).
- Filters: date posted (past 1–14 days, any time, older than 14 days), workplace (remote/hybrid/on-site), visa sponsorship (offered / not offered / not mentioned), employment type, experience level, salary (with currency conversion for comparison), company include/exclude, recruitment agencies, education, languages, security clearance, equity, relocation, deadlines, newly discovered and more. Each filter shows how many current results have that information, so you are not offered filters the data cannot support.
- Sorting: most relevant, newest, oldest, highest/lowest salary, recently discovered.
- Duplicate detection across sources, keeping every source link and preferring the employer's own application link.
- Job details panel with the full available description, structured sections, visa and relocation evidence, and an **Apply on Original Website** button.
- Application tracker with statuses (Interested, Saved, Applied, Interviewing, Rejected, Offer received, Not interested), notes, JSON export/import and CSV export of applied jobs.
- Settings: defaults (7-day window, sort, workplace), preferred titles and locations, excluded keywords and companies, currency, density, dark/light theme, results per page, and custom company career boards.

## Running locally

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # unit tests (vitest)
npm run build      # production build
```

Requires Node.js 20.9+.

## Deploying to Vercel

1. Import this GitHub repository in Vercel (framework preset: Next.js). No database or storage add-ons are needed.
2. (Optional) Add API keys as **Environment Variables** to unlock more sources (see below). Keys are only read by serverless functions and are never sent to the browser.
3. Deploy.

## Optional API keys

Sources that need a key are skipped (shown as "requires configuration" in the Sources panel) until you add it. See [`.env.example`](.env.example) for every variable and its signup link.

## Data sources

Open the **Sources** tab in the app to see the live status of every source: whether it worked in your last search, its coverage, rate limits and limitations. The tab also lists major job sites that are deliberately **not** integrated because they offer no permitted public access.

<!-- SOURCES_TABLE -->

### Work without configuration (27)

| Source | Method | Coverage | Status |
| --- | --- | --- | --- |
| [Bundesagentur für Arbeit](https://www.arbeitsagentur.de/jobsuche/) | Official API | DE | Live-tested 2026-12-18 |
| [Arbetsförmedlingen (JobTech)](https://arbetsformedlingen.se/platsbanken/) | Official API | SE | Live-tested 2026-12-18 |
| [Job Bank Canada](https://www.jobbank.gc.ca) | RSS | CA | Live-tested 2026-12-18 |
| [Greenhouse (202 company boards)](https://www.greenhouse.com) | Public ATS API | Global | Live-tested 2026-12-18 |
| [Lever (80 company boards)](https://www.lever.co) | Public ATS API | Global | Live-tested 2026-12-18 |
| [Ashby (240 company boards)](https://www.ashbyhq.com) | Public ATS API | Global | Live-tested 2026-12-18 |
| [Workable (193 company boards)](https://www.workable.com) | Public ATS API | Global | Live-tested 2026-12-18 |
| [SmartRecruiters (61 company boards)](https://www.smartrecruiters.com) | Public ATS API | Global | Live-tested 2026-12-18 |
| [Recruitee (10 company boards)](https://recruitee.com) | Public ATS API | Global | Live-tested 2026-12-18 |
| [Personio (17 company boards)](https://www.personio.com) | Public ATS API | Global | Live-tested 2026-12-18 |
| [Breezy HR (12 company boards)](https://breezy.hr) | Public ATS API | Global | Live-tested 2026-12-18 |
| [Teamtailor (30 company boards)](https://www.teamtailor.com) | Public ATS API | Global | Live-tested 2026-12-18 |
| [Workday (67 company boards)](https://www.workday.com) | Public ATS API | Global | Live-tested 2026-12-18 |
| [Remotive](https://remotive.com) | Official API | Global (remote only) | Live-tested 2026-12-18 |
| [Remote OK](https://remoteok.com) | Official API | Global (remote only) | Live-tested 2026-12-18 |
| [We Work Remotely](https://weworkremotely.com) | RSS | Global (remote only) | Live-tested 2026-12-18 |
| [Working Nomads](https://www.workingnomads.com) | Official API | Global (remote only) | Live-tested 2026-12-18 |
| [Himalayas](https://himalayas.app) | Official API | Global (remote only) | Live-tested 2026-12-18 |
| [Jobicy](https://jobicy.com) | Official API | Global (remote only) | Live-tested 2026-12-18 |
| [Arbeitnow](https://www.arbeitnow.com) | Official API | DE, AT, CH, NL | Live-tested 2026-12-18 |
| [Arbeitnow UK](https://www.arbeitnow.co.uk) | Official API | GB | Live-tested 2026-12-18 |
| [HN: Who is hiring?](https://news.ycombinator.com/submitted?id=whoishiring) | Official API | Global | Live-tested 2026-12-18 |
| [Hacker News Jobs (YC)](https://news.ycombinator.com/jobs) | Official API | Global | Live-tested 2026-12-18 |
| [Jobspresso](https://jobspresso.co) | RSS | Global (remote only) | Live-tested 2026-12-18 |
| [Real Work From Anywhere](https://www.realworkfromanywhere.com) | RSS | Global (remote only) | Live-tested 2026-12-18 |
| [NoDesk](https://nodesk.co/remote-jobs/) | RSS | Global (remote only) | Live-tested 2026-12-18 |
| [Dribbble Jobs](https://dribbble.com/jobs) | RSS | Global | Live-tested 2026-12-18 |

### Need an API key — free sign-up (9)

Add the variables to `.env.local` (local) or the Vercel project settings. They are read only on the server and never sent to the browser.

| Source | Coverage | Environment variables | Get a key |
| --- | --- | --- | --- |
| [Adzuna](https://www.adzuna.com) | GB, US, AT, AU, BE, BR +13 | `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | [Sign up](https://developer.adzuna.com/signup) |
| [Jooble](https://jooble.org) | Global | `JOOBLE_API_KEY` | [Sign up](https://jooble.org/api/about) |
| [Reed](https://www.reed.co.uk) | GB | `REED_API_KEY` | [Sign up](https://www.reed.co.uk/developers/jobseeker) |
| [USAJOBS](https://www.usajobs.gov) | US | `USAJOBS_API_KEY`, `USAJOBS_EMAIL` | [Sign up](https://developer.usajobs.gov/apirequest/) |
| [Careerjet](https://www.careerjet.com) | AE, AR, AT, AU, BD, BE +64 | `CAREERJET_API_KEY` | [Sign up](https://www.careerjet.com/partners/) |
| [JSearch (Google for Jobs)](https://www.openwebninja.com/api/jsearch) | Global | `RAPIDAPI_KEY` | [Sign up](https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch) |
| [Findwork](https://findwork.dev) | Global | `FINDWORK_API_KEY` | [Sign up](https://findwork.dev/developers/) |
| [France Travail](https://candidat.francetravail.fr/offres/emploi) | FR | `FRANCE_TRAVAIL_CLIENT_ID`, `FRANCE_TRAVAIL_CLIENT_SECRET` | [Sign up](https://francetravail.io/data/api/offres-emploi) |
| [CareerOneStop (US DOL)](https://www.careeronestop.org/Toolkit/Jobs/find-jobs.aspx) | US | `CAREERONESTOP_USER_ID`, `CAREERONESTOP_TOKEN` | [Sign up](https://www.careeronestop.org/Developers/WebAPI/registration.aspx) |

### Not integrated (53)

These sites are deliberately not searched. Each has a reason (no permitted public access, a discontinued API, or a technical block); the app lists them in the Sources tab.

<details><summary>Show the list</summary>

| Site | Reason |
| --- | --- |
| [Indeed](https://www.indeed.com) | The publisher job-search API was discontinued and the terms prohibit scraping. Some of its listings are reachable through the JSearch (Google for Jobs) source when that is configured. |
| [LinkedIn Jobs](https://www.linkedin.com/jobs) | No public job-search API; the User Agreement prohibits automated access. Some of its listings are reachable through the JSearch (Google for Jobs) source when that is configured. |
| [Glassdoor](https://www.glassdoor.com) | The public API was retired and automated access is not permitted. Some of its listings are reachable through the JSearch (Google for Jobs) source when that is configured. |
| [ZipRecruiter](https://www.ziprecruiter.com) | The job-search API is restricted to approved partners. Some of its listings are reachable through the JSearch (Google for Jobs) source when that is configured. |
| [Monster](https://www.monster.com) | No public job-search API. |
| [CareerBuilder](https://www.careerbuilder.com) | The public API was retired; access is partner-only. |
| [SimplyHired](https://www.simplyhired.com) | No public API (owned by Indeed). |
| [Talent.com](https://www.talent.com) | The publisher API requires a commercial partnership. |
| [EURES (European Job Mobility Portal)](https://eures.europa.eu) | No documented public search API. EURES republishes national employment-service vacancies — Germany (Bundesagentur für Arbeit), Sweden (Arbetsförmedlingen) and France (France Travail, when configured) are searched directly. |
| [Wellfound (AngelList Talent)](https://wellfound.com) | No public API; automated access is blocked. |
| [FlexJobs](https://www.flexjobs.com) | Paid subscription site with no public API. |
| [Dice](https://www.dice.com) | No public job-search API. |
| [Built In](https://builtin.com) | No public API. |
| [Welcome to the Jungle / Otta](https://www.welcometothejungle.com) | No public API (internal search endpoints are not licensed for third parties). |
| [Y Combinator — Work at a Startup](https://www.workatastartup.com) | Requires login; no public API. Job posts on Hacker News (including YC companies) are covered by the Hacker News sources. |
| [StepStone](https://www.stepstone.de) | No public job-search API (only a job-posting API for advertisers); automated access is not permitted. |
| [XING Jobs](https://www.xing.com/jobs) | The public XING API was discontinued for third parties; no permitted automated access. |
| [Totaljobs](https://www.totaljobs.com) | No public job-search API (part of the StepStone group). |
| [CV-Library](https://www.cv-library.co.uk) | Job-search API access is limited to approved partners. |
| [Jobindex](https://www.jobindex.dk) | No public job-search API. |
| [Pracuj.pl](https://www.pracuj.pl) | No public job-search API. |
| [NAV Arbeidsplassen (Norway)](https://arbeidsplassen.nav.no) | The official vacancy feed is built for full-mirror synchronisation and needs a registered token for production use (the public token is for experiments); it cannot be searched on demand without a database. |
| [SEEK](https://www.seek.com.au) | No public job-search API (SEEK APIs are for advertisers and ATS partners); the terms prohibit scraping. |
| [JobStreet / JobsDB](https://www.jobstreet.com) | No public job-search API (SEEK-owned; partner APIs only). |
| [Naukri.com](https://www.naukri.com) | No public job-search API; the terms prohibit automated access. |
| [Rozee.pk](https://www.rozee.pk) | No public job-search API. |
| [Bdjobs](https://www.bdjobs.com) | No public job-search API. |
| [MyCareersFuture (Singapore)](https://www.mycareersfuture.gov.sg) | No documented public API; the site’s internal endpoints are not licensed for third-party reuse. |
| [Hello Work (Japan)](https://www.hellowork.mhlw.go.jp) | Job data is only provided to approved partner organisations; no public search API. |
| [Workforce Australia](https://www.workforceaustralia.gov.au) | No public job-search API. |
| [Zhaopin / 51job / BOSS Zhipin](https://www.zhaopin.com) | No public job-search APIs for third parties. |
| [Bayt.com](https://www.bayt.com) | No public job-search API. |
| [GulfTalent](https://www.gulftalent.com) | No public job-search API. |
| [Naukrigulf](https://www.naukrigulf.com) | No public job-search API. |
| [Jobberman / BrighterMonday](https://www.jobberman.com) | No public job-search API. |
| [Wuzzuf](https://wuzzuf.net) | No public job-search API. |
| [PNet / Careers24](https://www.pnet.co.za) | No public job-search API. |
| [Computrabajo](https://www.computrabajo.com) | No public job-search API. |
| [OCC Mundial](https://www.occ.com.mx) | No public job-search API. |
| [The Muse](https://www.themuse.com) | Public API discontinued: every /api/public endpoint returns 404 (checked 2026-12-18). |
| [Landing.jobs](https://landing.jobs) | API returns only company ids without names; each listing would need extra lookups. |
| [Python.org Jobs](https://www.python.org/jobs/) | RSS feed has no publication dates, so posting dates would be unknown. |
| [Golang Projects](https://www.golangprojects.com) | RSS feed has no publication dates. |
| [Berlin Startup Jobs](https://berlinstartupjobs.com) | Feed only has short snippets without structured company or location fields. |
| [Authentic Jobs](https://authenticjobs.com) | The public feed contains blog posts, not job listings. |
| [DevITjobs / GermanTechJobs / SwissDevJobs](https://devitjobs.uk) | Job feed URLs return a sign-up page instead of XML. |
| [4 Day Week](https://4dayweek.io) | No public feed found (/rss returns 404). |
| [LaraJobs](https://larajobs.com) | Feed URL returns 404. |
| [EU Remote Jobs](https://euremotejobs.com) | Feed returned HTTP 520 (origin error) during testing. |
| [Remote.co](https://remote.co) | Feed timed out during testing; no documented API. |
| [Ruby on Remote](https://rubyonremote.com) | Returns 403 to programmatic requests. |
| [Django Jobs](https://djangojobs.net) | Feed URL returns 404. |
| [HeadHunter (hh.ru)](https://hh.ru) | Adapter implemented (official public API) but not enabled: it could not be live-tested from the development network. Enable it after a successful test. |

</details>

<!-- /SOURCES_TABLE -->

## Privacy

Everything you track (statuses, notes, applied dates) is stored only in your browser. Export it regularly from the Tracker, because there is no cloud backup.
