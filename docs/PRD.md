# PRODUCT REQUIREMENTS DOCUMENT

# Global Job Search Engine

**Project type:** Personal-use web application
**Deployment:** Vercel
**Primary user:** Single user
**Authentication:** None
**Database:** None
**Persistent storage:** Browser IndexedDB / LocalStorage
**Design inspiration:** LinkedIn Jobs
**Primary objective:** Build a comprehensive global job discovery engine that aggregates vacancies from as many legitimate online sources as technically possible.

---

# 1. PRODUCT VISION

Build a modern, extremely fast, comprehensive job-search platform that allows the user to discover job opportunities from virtually anywhere in the world.

The platform should aggregate vacancies from:

- Major international job boards.
- Country-specific job boards.
- Regional job boards.
- Company career pages.
- Recruitment agencies.
- Remote-job websites.
- Technology and startup job boards.
- Government employment portals where accessible.
- Publicly accessible ATS platforms.
- Other legitimate sources that publish job vacancies.

The user should not need to visit 20 different websites to find opportunities.

Everything should be accessible through one search interface.

The application must be designed around three primary activities:

1. Discovering relevant job opportunities.
2. Filtering and evaluating opportunities.
3. Tracking which opportunities have already been applied to.

This is a personal application, not a public job marketplace.

There must be NO:

- Login.
- Registration.
- User accounts.
- Subscription system.
- Public profiles.
- Social features.
- Unnecessary onboarding.

Opening the website should immediately display the job-search interface.

# 2. CORE APPLICATION ARCHITECTURE

The application should use:

- Next.js.
- React.
- TypeScript.
- Tailwind CSS.
- Vercel deployment.
- IndexedDB for persistent application tracking.
- LocalStorage for lightweight preferences.
- Public APIs, RSS feeds, accessible career-page feeds and permitted scraping integrations for job discovery.

No traditional database is required.

Important architectural distinction:

The frontend must remain stateless from a server-database perspective.

If necessary, Vercel serverless functions may be used for:

- Fetching external job feeds.
- Handling APIs that cannot be called directly from the browser.
- Normalizing external job data.
- Managing source-specific request limitations.
- Caching public job results.

Do not introduce a conventional database, authentication system or paid infrastructure without explicit justification.

The application must be designed so additional job sources can be integrated without rewriting the entire application.

# 3. MAIN USER INTERFACE

The interface should closely follow the LinkedIn Jobs layout.

Desktop layout:

- Left section: Search results and job cards.
- Right section: Detailed job description for the selected job.

Suggested proportions:

- Left panel: 38%.
- Right panel: 62%.

The left panel should have its own vertical scrolling.

The right panel should independently scroll through the selected job description.

The search and filtering controls should remain accessible while browsing results.

The interface must be responsive:

- Desktop: Full two-column experience.
- Tablet: Adaptable split layout.
- Mobile: Job listing screen followed by a dedicated job-details screen.

The design should be polished, minimal, professional and information-dense without becoming visually cluttered.

# 4. GLOBAL JOB SEARCH

The search engine must support searching multiple job titles simultaneously.

Examples:

- Product Manager
- Business Analyst
- Senior Product Manager
- Program Manager
- Project Manager
- Product Owner

The user must be able to add multiple roles to a single search.

Search behavior:

- Multiple roles should operate as OR conditions by default.
- Results matching any selected role should appear.
- The user can remove individual roles.
- The user can add new roles without clearing existing selections.
- Search should support exact phrases and partial matches.
- Search should support synonyms and related titles where possible.

Example:

Searching for Product Manager should optionally discover:

- Product Manager.
- Senior Product Manager.
- Associate Product Manager.
- Technical Product Manager.
- Digital Product Manager.
- Product Lead.

Do not automatically broaden searches so aggressively that irrelevant vacancies overwhelm the results.

## 4.1 Search autocomplete

Implement intelligent autocomplete for job titles.

Requirements:

- Suggestions appear while typing.
- Suggestions should be displayed immediately.
- Support common international job titles.
- Support autocomplete from previously searched titles.
- Support title synonyms.
- Allow adding a suggestion with one click.
- Allow custom titles even if they are not in the suggestions.
- Keyboard navigation must work.
- Enter should add the selected suggestion.
- Escape should close suggestions.

Location autocomplete must also support:

- Countries.
- States.
- Provinces.
- Cities.
- Counties.
- Postal codes.
- Regions.

Use a reliable geographical dataset or geocoding provider rather than manually hardcoding a small collection of cities.

# 5. LOCATION FILTERING

Location filtering is one of the most important features.

The user must be able to search across multiple geographical locations simultaneously.

Supported location types:

1. Country.
2. State.
3. Province.
4. City.
5. County.
6. Postal code.
7. Region.

The system should support all countries, not just the US, UK or European countries.

Examples:

- United States.
- United Kingdom.
- Germany.
- Netherlands.
- Canada.
- Australia.
- United Arab Emirates.
- Saudi Arabia.
- Pakistan.
- Singapore.
- Japan.

Multiple locations must be stackable.

Example:

United States + United Kingdom + Germany + Netherlands + UAE.

The user should see selected locations as removable chips.

Location matching must consider:

- Exact location.
- City within selected state/province.
- City within selected country.
- Postal-code matches.
- Jobs explicitly marked remote.

Provide an option to exclude specific locations.

## 5.1 Remote location handling

Remote jobs must be searchable independently of physical location.

A remote position should not disappear simply because the user selected another country.

Where possible, distinguish:

- Fully remote worldwide.
- Fully remote within a specific country.
- Fully remote within a specific region.
- Hybrid.
- On-site.

Also identify geographical eligibility restrictions.

For example, a job advertised as remote in the United States should not automatically be classified as worldwide remote.

# 6. JOB FILTERS

All filters must work together.

## 6.1 Employment location type

Multi-select:

- Remote.
- Hybrid.
- On-site.
- All.

Remote and hybrid should be independently selectable.

## 6.2 Visa sponsorship

Options:

- Visa sponsorship available.
- Visa sponsorship not available.
- Sponsorship status unknown.
- All.

Important:

The system should distinguish between:

- Explicitly offers sponsorship.
- Explicitly does not offer sponsorship.
- No sponsorship information found.

Never assume sponsorship is available just because it is not mentioned.

Where possible, identify specific sponsorship-related language in the job description.

## 6.3 Date posted

This filter must support:

- Past 24 hours.
- Past 1 day.
- Past 2 days.
- Past 3 days.
- Past 4 days.
- Past 5 days.
- Past 6 days.
- Past 7 days.
- Past 8 days.
- Past 9 days.
- Past 10 days.
- Past 11 days.
- Past 12 days.
- Past 13 days.
- Past 14 days.
- All dates / older than 14 days.

Default selection: Past 7 days.

The user should be able to select any number of days between 1 and 14.

Implement this using a clean dropdown or segmented control.

Important: Past 24 hours and past 1 day should be treated consistently, with a clear rolling-time interpretation.

Date filtering must use the original publication date where available, not the date on which the aggregator discovered the job.

If the original date cannot be determined, mark it as unknown rather than inventing one.

## 6.4 Employment type

Multi-select:

- Full-time.
- Part-time.
- Contract.
- Temporary.
- Freelance.
- Internship.
- Apprenticeship.

## 6.5 Experience level

Multi-select:

- Internship.
- Entry level.
- Associate.
- Mid-Senior.
- Senior.
- Director.
- Executive.

Also support:

- No experience required.
- Years of experience where available.

## 6.6 Salary filter

Allow users to specify:

- Minimum salary.
- Maximum salary.
- Currency.
- Annual, monthly or hourly compensation.

Additional options:

- Salary disclosed only.
- Salary not disclosed.
- All.

Normalize currencies for comparison when an exchange-rate source is available, but preserve the original advertised salary.

Never invent salary information.

## 6.7 Company filters

Support:

- Company name.
- Exclude companies.
- Company industry.
- Company size, when available.
- Exclude recruitment agencies, optionally.

## 6.8 Additional useful filters

Implement these where source data supports them:

- Easy Apply.
- Direct employer posting.
- Recruitment agency posting.
- No degree required.
- Bachelor's degree.
- Master's degree.
- English-speaking roles.
- Jobs requiring a specific language.
- Security clearance required.
- Equity offered.
- Relocation assistance.
- Visa sponsorship explicitly offered.
- Newly discovered jobs.
- Jobs with disclosed salary.
- Jobs with application deadlines.

Do not display misleading filters when the necessary data is unavailable.

# 7. ADVANCED SEARCH OPTIONS

Add a collapsible Advanced Search section.

It should support:

### Include keywords

Find jobs containing specified keywords in the title or description.

Example:

- AI.
- SaaS.
- Product Strategy.
- Stakeholder Management.

### Exclude keywords

Exclude results containing specified terms.

Example:

- Commission only.
- Unpaid.
- Volunteer.
- Senior Director.

### Exact title matching

Optional setting to prioritize exact job-title matches.

### Search in

Allow the user to select:

- Job title.
- Job description.
- Company name.
- Skills.
- All.

### Boolean search

Where supported, enable:

- AND.
- OR.
- NOT.
- Exact phrases.

Example:

"Product Manager" AND SaaS NOT Internship.

# 8. JOB RESULTS PANEL

The left panel should display jobs in a LinkedIn-inspired stacked card layout.

Each job card should contain:

- Company logo.
- Job title.
- Company name.
- Location.
- Remote / Hybrid / On-site label.
- Salary, if available.
- Employment type.
- Date posted.
- Source website.
- Visa sponsorship indicator, when verified.
- Applied status.

Cards should be compact enough to display many vacancies without excessive scrolling.

## 8.1 Job card behavior

Clicking a job should:

- Select the job.
- Load its details in the right panel.
- Visually highlight the selected card.
- Preserve the results list position.
- Avoid unnecessarily reloading the entire application.

The selected job should remain selected until another job is clicked.

## 8.2 Results sorting

Provide sorting options:

- Most relevant.
- Newest first.
- Oldest first.
- Highest salary.
- Lowest salary.
- Recently discovered.

Default: Most relevant.

Relevance should consider:

- Job-title similarity.
- Selected locations.
- Selected filters.
- Keyword matches.

## 8.3 Pagination and loading

Do not load thousands of results into the DOM simultaneously.

Implement:

- Infinite scrolling or pagination.
- Lazy loading.
- Virtualized lists where appropriate.
- Loading skeletons.
- Clear loading states.
- Error states.
- Empty-result states.

Display the number of results when the source provides a reliable count.

Never display fabricated result counts.

# 9. JOB DETAILS PANEL

This is one of the most important parts of the application.

The right panel should resemble LinkedIn's job-detail interface.

When a user selects a job, display every available piece of relevant information.

Suggested structure:

### Header

- Company logo.
- Job title.
- Company name.
- Company website.
- Job location.
- Remote / Hybrid / On-site.
- Date posted.
- Employment type.
- Experience level.
- Salary.
- Source website.

### Application information

- Apply externally button.
- Original job posting URL.
- Application deadline, if available.
- Visa sponsorship information.
- Relocation assistance information.

### Job description

Display the full available job description.

Preserve:

- Headings.
- Paragraphs.
- Bullet points.
- Lists.
- Formatting where possible.

### Responsibilities

Where identifiable, display responsibilities.

### Requirements

Display:

- Required qualifications.
- Preferred qualifications.
- Experience requirements.
- Education requirements.
- Technical skills.
- Soft skills.
- Language requirements.

### Company information

Where available:

- Company description.
- Industry.
- Company website.
- Company size.
- Headquarters.

### Additional information

Include any other relevant information extracted from the original posting.

Do not fabricate missing details.

If information is unavailable, omit the field or clearly label it as unavailable.

## 9.1 Apply button

At the end of the job description, display a prominent button:

**Apply on Original Website**

This must open the original application URL.

Prefer opening in a new browser tab.

Also provide a copy-link action.

The application should never falsely imply that a user has applied simply because they clicked this button.

# 10. APPLICATION TRACKING

This is a core feature.

The user must be able to mark individual jobs as applied.

Display an Applied button or checkbox.

When selected:

- Mark the job as applied.
- Change its card appearance.
- Display a clear Applied indicator.
- Use a distinct background or border color.
- Preserve the status permanently across browser restarts.
- Maintain the status when the user changes search filters.
- Maintain the status when new results are loaded.
- Maintain the status when the website is reopened.

Storage must use IndexedDB or another suitable persistent browser-storage solution.

No backend database is required.

## 10.1 Applied jobs

Provide an Applied Jobs filter/tab.

When selected, display previously marked jobs.

Each applied job should preserve:

- Job title.
- Company.
- Original URL.
- Location.
- Salary, if available.
- Original posting date.
- Date marked as applied.
- Source.
- Any other relevant information available when it was saved.

## 10.2 Application status

Allow changing a job's status:

- Interested.
- Saved.
- Applied.
- Interviewing.
- Rejected.
- Offer received.
- Not interested.

Applied should have its own visual treatment.

The user should also be able to add optional personal notes to a job.

Example:
"Followed up with recruiter."

## 10.3 Data portability

Provide:

- Export application tracker to JSON.
- Import previously exported JSON.
- Export applied jobs to CSV.
- Clear all application data with confirmation.

This is important because there is no cloud backup.

# 11. JOB SOURCE AGGREGATION ENGINE

This is the heart of the application.

The primary goal is maximum job coverage across the internet.

The architecture must support a modular source-integration system.

Do not hardcode job sources directly into individual UI components.

Create a central source registry.

Each source integration should be independently configurable.

## 11.1 Source categories

Explore and integrate sources from all the following categories.

### International job boards

- Indeed.
- LinkedIn Jobs, where permitted.
- Glassdoor.
- Monster.
- CareerBuilder.
- SimplyHired.
- Jooble.
- Talent.com.
- Adzuna.
- ZipRecruiter.

### Remote job boards

- Remote OK.
- We Work Remotely.
- Remotive.
- Working Nomads.
- Himalayas.
- Wellfound.
- FlexJobs, where access is permitted.

### Technology and startup jobs

- Wellfound.
- Y Combinator jobs.
- Welcome to the Jungle.
- Otta / Welcome to the Jungle.
- Dice.
- Built In.
- Authentic Jobs.
- Hacker News Who Is Hiring.

### ATS and company career pages

Integrate publicly accessible job feeds and APIs from platforms such as:

- Greenhouse.
- Lever.
- Ashby.
- Workable.
- SmartRecruiters.
- Recruitee.
- Personio.
- Workday, where accessible.
- iCIMS, where accessible.

Public ATS job-board endpoints should be prioritized because they can provide direct employer vacancies without relying exclusively on third-party aggregators.

### Regional job boards

Explore regional coverage across:

**North America**

- United States.
- Canada.
- Mexico.

**Europe**

- United Kingdom.
- Germany.
- France.
- Netherlands.
- Ireland.
- Spain.
- Italy.
- Portugal.
- Switzerland.
- Sweden.
- Norway.
- Denmark.
- Finland.
- Poland.
- Austria.
- Belgium.
- Other European countries.

**Middle East**

- UAE.
- Saudi Arabia.
- Qatar.
- Kuwait.
- Bahrain.
- Oman.
- Other Middle Eastern markets.

**Asia**

- Pakistan.
- India.
- Bangladesh.
- Singapore.
- Malaysia.
- Indonesia.
- Philippines.
- Japan.
- South Korea.
- China.
- Hong Kong.

**Oceania**

- Australia.
- New Zealand.

**Africa**

- South Africa.
- Nigeria.
- Kenya.
- Egypt.
- Other African markets.

This is an initial discovery list, not a restriction on supported countries.

The source registry should allow additional sources to be added later.

## 11.2 Source integration methods

Use the most reliable available integration method for each source.

Priority order:

1. Official public APIs.
2. Public ATS endpoints.
3. Public RSS feeds.
4. Official job-board feeds.
5. HTML extraction.
6. Third-party job aggregation APIs.
7. Other publicly accessible methods that comply with the source's terms.

automated scraping.

## 11.3 Source registry

Each integration must expose a consistent interface.

Every source should have:

- Source identifier.
- Source name.
- Source category.
- Supported countries.
- Supported job types.
- Integration method.
- Request status.
- Last successful fetch.
- Error information.
- Pagination support.
- Rate-limit information.

The source registry should make it easy to add, disable or update integrations.

## 11.4 Source coverage transparency

Create a Sources section showing:

- Total configured sources.
- Active sources.
- Sources currently working.
- Sources temporarily unavailable.
- Last successful synchronization.
- Sources that require configuration.
- Sources that do not support the current search.

Do not claim that every internet job board is being searched.

Show actual source coverage and distinguish between successfully searched sources and sources that could not be accessed.

# 12. JOB NORMALIZATION

Different job sources return different data structures.

Create a unified job data model.

Every job should be normalized into the following structure:

- Unique internal ID.
- Original source ID.
- Source name.
- Job title.
- Company name.
- Company logo.
- Company website.
- Job location.
- Country.
- State/province.
- City.
- Postal code.
- Remote classification.
- Employment type.
- Experience level.
- Salary minimum.
- Salary maximum.
- Salary currency.
- Salary frequency.
- Original publication date.
- Discovery date.
- Application deadline.
- Visa sponsorship classification.
- Job description.
- Responsibilities.
- Qualifications.
- Skills.
- Education requirements.
- Original job URL.
- Application URL.
- Job status.
- Additional metadata.

Fields may be null when unavailable.

Never generate false information to fill missing fields.

# 13. DUPLICATE JOB DETECTION

The same job can appear on multiple websites.

Implement duplicate detection.

Use combinations of:

- Normalized job title.
- Company name.
- Location.
- Original application URL.
- External job ID.
- Description similarity.

If two sources advertise the same vacancy:

- Display one consolidated result where confidence is high.
- Preserve all source references.
- Prefer the original employer application link.
- Preserve the earliest known publication date.
- Show alternative source links when useful.

Do not accidentally merge two separate vacancies simply because their titles are similar.

# 14. SEARCH PERFORMANCE AND CACHING

The application must be responsive even when many sources are configured.

Implement:

- Parallel source fetching.
- Request timeouts.
- Per-source error isolation.
- Caching.
- Lazy loading.
- Pagination.
- Deduplication.
- Search cancellation.
- Request throttling.

Do not block the entire results panel while waiting for the slowest source.

Results should appear progressively as sources respond.

Display a subtle indication that additional sources are still being searched.

Use caching to reduce unnecessary external requests.

Cache expiry should be configurable per source.

Never serve expired cached jobs as newly posted vacancies.

# 15. PERSONAL SETTINGS

Provide a settings panel.

Settings should include:

- Default job search period: 7 days.
- Default sorting preference.
- Default remote preference.
- Preferred countries.
- Preferred job titles.
- Excluded keywords.
- Excluded companies.
- Default currency.
- Display density.
- Dark/light mode.
- Results per page.

Persist settings locally.

On subsequent visits, restore the previous settings and applied-job information.

# 16. USER EXPERIENCE REQUIREMENTS

The application must feel like a professional job-search product.

Important details:

- Fast initial loading.
- No unnecessary animations.
- Smooth panel transitions.
- Clear selected-job states.
- Consistent spacing.
- Readable typography.
- Responsive layout.
- Good keyboard accessibility.
- Proper loading skeletons.
- Helpful empty states.
- Error handling.
- No browser alert popups for routine interactions.
- Confirmation before destructive actions.

Use a clean visual system inspired by LinkedIn, but do not copy its branding or exact assets.

The interface should prioritize information density and speed.

# 17. TECHNICAL REQUIREMENTS

Recommended architecture:

**Frontend**

- Next.js.
- TypeScript.
- React.
- Tailwind CSS.

**UI**

- Reusable components.
- Consistent design tokens.
- Accessible controls.
- Responsive layouts.

**Storage**

- IndexedDB for application records.
- LocalStorage for settings.

**Deployment**

- Vercel.

**External data**

- Official APIs.
- Public ATS endpoints.
- RSS.
- Permitted scraping.
- Other accessible job feeds.

**Optional serverless infrastructure**

- Vercel Functions for external data retrieval.
- Caching layer where useful.
- No traditional database.

Do not expose secret API keys in client-side code.

Any integration requiring a secret key must use an appropriate server-side environment variable and serverless function.

# 18. IMPORTANT LIMITATIONS AND FALLBACKS

The application must be designed around real-world data availability.

Some major job platforms do not offer unrestricted public search APIs.

Some sites block automated requests.

Some sources require authentication or paid API access.

Some job descriptions may disappear after vacancies expire.

Therefore:

- Never assume all sources can be accessed.
- Never fabricate vacancies.
- Never fabricate publication dates.
- Never fabricate sponsorship status.
- Never present a company careers homepage as an actual application URL unless it genuinely leads to the vacancy or application.
- Preserve the original source URL.
- Display source-specific limitations.
- Allow new integrations without major architectural changes.

The objective is maximum legitimate coverage, not an unrealistic promise of scraping every website.

# 19. TESTING AND ACCEPTANCE CRITERIA

The application is not complete until the following work.

### Search

- Multiple job titles work simultaneously.
- Multiple countries and cities work simultaneously.
- Location autocomplete works.
- Job-title autocomplete works.
- All filters can be combined.
- Seven-day default is applied.
- Date ranges up to 14 days work correctly.
- Older-than-14-days results can be requested.

### Results

- Results load progressively.
- Job cards display the correct metadata.
- Selecting a job opens its details.
- Selected job remains highlighted.
- Duplicate jobs are handled correctly.
- Sorting works.

### Job details

- Full available job descriptions are displayed.
- Original application URLs work.
- Apply buttons open the correct vacancy.
- Missing information is handled properly.

### Tracking

- Jobs can be marked as applied.
- Applied jobs remain highlighted after refreshing.
- Applied jobs remain highlighted after closing and reopening the browser.
- Status changes persist.
- Notes persist.
- Export/import works.

### Sources

- Each source operates independently.
- One failed source does not break the search.
- Source status is visible.
- New sources can be added modularly.
- API keys are not exposed.

### Deployment

- Application builds successfully.
- Application deploys on Vercel.
- No database is required.
- No authentication is required.
- No unnecessary paid dependencies are introduced.

# 20. DEVELOPMENT STRATEGY

Build the application in phases.

### Phase 1: Complete UI and core functionality

Build:

- Main layout.
- Search interface.
- Multiple job titles.
- Multiple locations.
- Autocomplete.
- Filters.
- Job cards.
- Job details panel.
- Application tracking.
- Local persistence.
- Settings.

Use clearly labeled mock data temporarily for UI development.

Do not mistake mock data for working job integrations.

### Phase 2: Search aggregation infrastructure

Build:

- Unified job data model.
- Source registry.
- Integration interface.
- Parallel fetching.
- Normalization.
- Deduplication.
- Caching.
- Error handling.

### Phase 3: Job source integrations

Integrate sources in priority order.

Start with sources that offer reliable public APIs or accessible ATS feeds.

Then expand internationally.

Maintain a source coverage report.

### Phase 4: Optimization

Improve:

- Search speed.
- Result relevance.
- Duplicate detection.
- Location matching.
- Salary normalization.
- Visa sponsorship detection.
- Mobile experience.

### Phase 5: Final deployment

Deploy on Vercel.

Verify all features on the production URL.

Test persistence after closing and reopening the website.

Test real job searches across multiple countries and multiple job titles.

---

# 21. FINAL DEVELOPMENT INSTRUCTIONS

The most important objective is to build a genuinely useful job discovery engine, not simply a beautiful frontend with a search bar.

Prioritize working functionality over visual gimmicks.

Do not create fake integrations.

Do not hardcode a small collection of sample jobs and call the application complete.

Do not claim a source is integrated until it has actually been tested.

Keep the code modular, clean and maintainable.

Make the UI fully functional at every stage.

Every filter must actually affect search results.

Every button must perform its intended action.

Every application status must persist.

The source integration system must be extensible.

The application should be designed to support hundreds of job sources over time without requiring a complete rewrite.

**Definition of success:**

I open the website, enter multiple job titles, select multiple countries, choose remote and visa sponsorship preferences, select the past seven days, and immediately begin receiving relevant job vacancies from the largest practical collection of accessible job sources.

I can inspect every vacancy in a LinkedIn-style interface, open the original application page, mark the vacancy as applied, and find it already highlighted when I return to the website.

That is the product we are building.
