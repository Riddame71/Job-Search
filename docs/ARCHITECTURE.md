# Architecture & build brief

Personal global job-search engine (see `docs/PRD.md`). Next.js 16.5 (App Router, `cacheComponents` on), React 19, TypeScript, Tailwind v4, zustand, IndexedDB (`idb`), deployed on Vercel. No database, no auth.

```
Browser (client SPA)                                   Vercel functions (server)
┌───────────────────────────────┐   GET /api/sources   ┌──────────────────────────────┐
│ AppShell / Search / Filters   │ ───────────────────▶ │ registry → SourceInfo[]      │
│ ResultsPanel / JobDetails     │   GET /api/search/:id│ run-source:                  │
│ zustand store (src/store)     │ ───────(parallel)──▶ │  adapter.search()            │
│  ├ orchestrator (progressive) │ ◀── SourceSearchResp │  → normalizeJob() (enrich)   │
│  ├ dedupe / filter / sort     │                      │  → prefilterJobs() (titles)  │
│  └ IndexedDB tracker + seen   │   GET /api/locations │  in-memory cache + CDN cache │
│    LocalStorage settings      │   GET /api/rates     │ geo suggest / exchange rates │
└───────────────────────────────┘   GET /api/job/:id   └──────────────────────────────┘
```

## Golden rules (PRD §18, §21)

1. **Never fabricate**: vacancies, dates, salaries, sponsorship, counts. Unknown → `null` / `[]` / `'unknown'`.
2. A source is "integrated" only after a **live test** against the real endpoint succeeded. Record it in `def.tested`.
   Sources needing secret keys that cannot be tested here get `tested: null` and the UI shows "requires configuration".
3. Original publication date only for `postedAt`. Last-updated dates go to `updatedAt`, never `postedAt`.
4. `applyUrl` must lead to the vacancy/application, never to a generic careers homepage.
5. Secrets only via server env vars (`process.env.X`) inside adapters. Never in client code.
6. Per-source error isolation: an adapter throws → that source reports `error`; others continue.

## Contract files — do NOT make breaking changes

- `src/lib/types.ts` — domain model (Job, RawJobInput, LocationSelection, SearchQuery, SearchFilters, Settings, TrackerRecord, Facets, API responses).
- `src/lib/sources/types.ts` — SourceDefinition / SourceAdapter / AdapterContext.
- `src/store/types.ts` — AppStore (UI codes against this).
- `src/lib/defaults.ts` — default query/filters/settings.

If you genuinely need a contract change, only ADD optional fields, and mention it in your final report.
Stub files marked `TEMPORARY STUB` keep their exported signatures — the owner replaces the bodies (and may add exports).

## Ownership (one owner per file — do not edit files you do not own)

| Agent | Owns |
|---|---|
| **S1** remote/startup/community sources | `src/lib/sources/adapters/remote/**` |
| **S2** ATS sources | `src/lib/sources/adapters/ats/**`, `src/data/ats/**`, `scripts/verify-ats.ts` |
| **S3** API/government/aggregator sources | `src/lib/sources/adapters/apis/**`, `src/lib/sources/unavailable.ts`, `.env.example` |
| **L1a** geo | `src/lib/geo/**`, `src/data/geo/**`, `scripts/build-geo.ts` |
| **L1b** normalization | `src/lib/normalize/**` |
| **L2** search engine, storage, store | `src/lib/search/**`, `src/lib/engine/**`, `src/lib/storage/**`, `src/store/app-store.ts`, `src/store/hooks.ts` |
| **U1** search/filters/results UI | `src/components/search/**`, `src/components/filters/**`, `src/components/results/**` |
| **U2** shell/details/tracker/sources/settings UI | `src/components/AppShell.tsx`, `src/components/details/**`, `src/components/tracker/**`, `src/components/sources/**`, `src/components/settings/**`, `src/components/layout/**` |
| lead (integration) | everything else: routes, `src/lib/server/**`, `src/lib/format.ts`, `src/components/ui/**`, configs |

Tests live next to code as `*.test.ts` inside your own folders.

## Working rules for build agents

- **Do not** run `npm install` / add dependencies, `next build`, `next dev`, or any git command that changes state. Installed: `zustand idb @tanstack/react-virtual sanitize-html fast-xml-parser he lucide-react clsx dompurify` + dev `vitest tsx`.
- Type-check: `npx tsc --noEmit -p . --incremental false 2>&1 | grep -E "<your folder>"` (other agents work concurrently, so ignore their errors).
- Unit tests: `npx vitest run <your folder>`.
- Live source test (runs adapter → normalize → prefilter exactly like the API): `npx tsx scripts/try-source.ts <sourceId> "product manager|business analyst" [countryCode] [maxAgeDays]`.
- Next 16 + cacheComponents: route files must NOT export `runtime`, `dynamic`, `revalidate`. `maxDuration` is fine. Route `params` is a Promise.
- Client components need `'use client'`. Never touch `window`/`localStorage`/`indexedDB` during render — only in effects/actions.
- Server-only modules (adapters, `geo/parse.ts`, `geo/suggest.ts`, normalize) must never be imported from client components.
- Styling: Tailwind v4 with design tokens from `src/app/globals.css`: `bg-canvas bg-surface bg-surface-2 bg-surface-3 border-line border-line-strong text-ink text-ink-muted text-ink-faint bg-brand text-brand bg-brand-soft text-brand-fg bg-selected border-selected-line bg-applied-soft text-applied border-applied-line text-danger bg-danger-soft text-warning bg-warning-soft shadow-card shadow-pop`. Dark mode = `.dark` on `<html>`; tokens switch automatically.
- Shared primitives in `src/components/ui/`: `primitives.tsx` (Button, IconButton, Badge, Chip, Checkbox, Radio, Switch, TextInput, Select, Segmented, Spinner, EmptyState, Kbd, Card, SectionTitle, cx), `popover.tsx` (Popover), `modal.tsx` (Modal, ConfirmDialog), `toast.tsx` (toast(), Toaster), `company-logo.tsx` (CompanyLogo). Labels/formatters: `src/lib/format.ts`.
- No `alert()/confirm()/prompt()`. Destructive actions use `ConfirmDialog`.

---

## Module specs

### Source adapters (S1, S2, S3)

Each adapter file exports one `SourceAdapter` (or a factory) and is listed in its group's `index.ts` array **only after a successful live test**. Shape:

```ts
export const remotive: SourceAdapter = {
  def: { id: 'remotive', name: 'Remotive', homepage: 'https://remotive.com', category: 'remote', method: 'official_api',
         description: '…', countries: 'global', remoteOnly: true, jobTypes: ['all'],
         capabilities: { keywordSearch: true, locationSearch: false, pagination: false, details: false, salary: true, postedDate: true },
         rateLimit: '…', cacheTtlSeconds: 3600, timeoutMs: 15000, requiresConfig: null, enabledByDefault: true,
         limitations: ['…'], attribution: '…', tested: { date: '2026-12-18', ok: true, note: '…' } },
  supports(params) { … },      // e.g. remote-only source when user selected only on-site → { ok:false, reason }
  async search(params, ctx) { … return { jobs: RawJobInput[], total?, hasMore?, nextPage? } },
  async details?(externalId, ctx) { … },
};
```

- Use `ctx.fetchJson/ctx.fetchText` (timeouts, retries, per-host concurrency, `ttlSeconds` memory cache) — never bare `fetch`. Cache raw upstream payloads that do not depend on the query (whole feeds, company boards) with `ttlSeconds` so different searches reuse them.
- Multi-title search: titles are OR. If the upstream supports keyword search, query each title (expandTitles from `@/lib/search/titles` when `params.relatedTitles`), with a sane cap and `ctx.warn()` when capped — no silent caps.
- When upstream has no keyword search, return the feed and let `prefilterJobs` filter — but for very large fan-outs (ATS boards) pre-filter yourself with `titleMatchScore()` from `@/lib/search/title-match` before returning, to avoid normalizing thousands of irrelevant jobs.
- `params.maxAgeDays`: pass upstream when supported; otherwise prefilter drops known-old jobs.
- `params.locations` (LocationSelection[]): pass to upstream location filters when supported (country codes, city names). Use `supports()` to say "not applicable" (e.g. Reed is UK-only and the user selected only Germany).
- `params.workplace` empty = all. A remote-only source is unsupported only when workplace is non-empty and excludes 'remote'.
- Put only real data in RawJobInput: `remote` only when the source states it; `salary` only when advertised (Adzuna `salary_is_predicted=1` is NOT advertised); `postedAt` only when it is the publication date.
- HTML descriptions → `descriptionHtml` (raw; normalizer sanitizes). Plain text → `descriptionText`. Snippets → set `descriptionTruncated: true`.
- Respect each source's terms: attribution text in `def.attribution`, rate limits via `cacheTtlSeconds`.

### Geo (L1a)

- `scripts/build-geo.ts` downloads GeoNames (countryInfo.txt, admin1CodesASCII.txt, admin2Codes.txt, cities15000.zip — unzip with Node, no new deps; `tar`/PowerShell `Expand-Archive` acceptable) and writes compact JSON to `src/data/geo/` (commit the output; keep total < ~4 MB).
- `countries.ts` (client-safe): every ISO 3166-1 country + aliases (USA/US/U.S./America, UK/GB/Great Britain/England/Scotland/Wales/Northern Ireland, UAE/Emirates, KSA, Deutschland, etc.), `findCountry(text)`.
- `regions.ts` (client-safe): europe, eu, eea, dach, nordics, benelux, uk_ireland, emea, middle_east, gcc, mena, africa, sub_saharan_africa, north_america, latam, south_america, central_america, caribbean, americas, apac, asia, south_asia, southeast_asia, east_asia, oceania, anz — with aliases ("EMEA", "Europe", "European Union", "LATAM", "APAC", "Asia-Pacific", "GCC", "Gulf", "MENA", "Americas", "North America", "CET timezone"? no).
- `parse.ts` (server): `parseLocations(texts, hints)` handles "San Francisco, CA", "San Francisco, California, United States", "London, England, United Kingdom", "Berlin, DE", "US-CA-San Jose", "Toronto, ON", "Bengaluru, Karnataka, India", "Dubai - United Arab Emirates", "10115 Berlin", "SW1A 1AA London", "NYC", "Remote - US", "Remote (EMEA)", "Hybrid - New York, NY", multiple locations split by `;`, `|`, ` / `, ` or `, "Multiple locations", native names (München, Köln, Zürich). Resolve ambiguous cities by population unless a state/country hint says otherwise (Paris→FR; "Paris, TX"→US; London→GB; "London, ON"→CA). Fill county when the dataset knows it. Unknown parts stay null.
- `remote.ts`: `classifyRemote(input)` → workplace + scope. "Remote - US"/"US only"/"must reside in the US" → countries ['US'] (not worldwide). "Anywhere"/"Worldwide"/"Global"/"Work from anywhere" → worldwide. "Remote (EMEA)" → regions ['emea']. Hybrid/on-site detection from text with care (do not call a job remote because the description says "remote-friendly culture" once; require location/title/structured evidence or explicit "this is a fully remote role").
- `match.ts` (client-safe): `matchLocation(job, include, exclude, {includeRemote})` — country/state/city/county/postal/region semantics from PRD §5: city within selected state, city within country, postal → match its city/postal, region → member countries or remote region scope; remote jobs match when worldwide or their scope countries/regions intersect the selection (when includeRemote). Excluded locations remove jobs located only there (a job with multiple locations survives if any non-excluded location remains). No selection → everything matches.
- `suggest.ts` (server): `suggestLocations(q, limit, signal)` → local dataset (countries, admin1 states/provinces, cities ranked by population, regions) + Photon (`https://photon.komoot.io/api/?q=…&limit=…&lang=en`) for postal codes, counties and smaller places; merge, dedupe, stable ids. Photon failure → local results only. Postal-code queries (digits/UK format) go to Photon first.
- `suggest-client.ts` (client-safe): instant countries + regions suggestions (no network).
- Tests: `src/lib/geo/*.test.ts` with many real-world strings.

### Normalization (L1b)

`normalizeJob(raw, def, now)` composes: sanitize/convert description (`html.ts`: sanitize-html allowlist, decode escaped HTML like Greenhouse `content`, `htmlToText`, `textToHtml` for plain-text sources preserving bullets/paragraphs), dates (`dates.ts`: ISO, epoch s/ms, RFC 2822, dd/mm/yyyy, explicit relative "3 days ago"/"Posted today" relative to `now`; reject impossible future dates), locations (`parseLocations` from geo + `classifyRemote`), salary (`salary.ts`: structured + `parseSalaryText` from salaryText/description; currency symbols incl. C$/A$/S$/HK$/R$/₹/£/€/¥, k-suffix, ranges, periods; sanity bounds; `salaryToComparable(salary, currency, period, rates)`), visa (`visa.ts`: explicit positive/negative phrases with evidence sentences; negative or conflicting never becomes 'offered'), employment types, experience level (structured → mapped; else inferred from title: intern, junior/graduate/entry, associate, senior/staff/principal/lead, director/head of, VP/chief/C-level → executive; years "5+ years", "3–5 years"; "no experience required"), education (none_required, high_school, associate_degree, bachelor, master, phd), flags (`relocation`, `securityClearance`, `equity`, `languages` required, `englishSpeaking` via language heuristic, `applicationDeadline` from text, `postedBy` agency detection: known agencies + "on behalf of our client" phrases; ATS sources = employer unless agency signals), sections (`sections.ts`: responsibilities/requirements/preferred/benefits/about from headings), skills (`skills.ts`: ~300-term dictionary, word-boundary matching). Every detector returns evidence and is unit-tested. Performance: ~1–2 ms per job.

### Search engine, storage, store (L2)

- `search/titles.ts`: 600+ international job titles, RELATED_TITLES families (product, project/program, business analysis, software/data/ML/devops/security engineering, design/UX, marketing, sales, customer success, operations, finance/accounting, HR/people, consulting, legal, healthcare, education, supply chain…), `expandTitles`, `suggestTitles(q, history)`.
- `search/title-match.ts`: tokenize + light stemming + abbreviations (Sr, Jr, Mgr, Eng, VP, SVP, Dir, Assoc, PM only inside known contexts), exact-phrase mode, related titles; scores per contract. "Product Manager" must match "Senior Product Manager", "Product Manager, Payments", "Manager, Product" (all tokens) but not "Production Manager"/"Product Marketing Manager" (unless related).
- `search/prefilter.ts` (server, lenient, see stub contract).
- `search/boolean.ts`: AND/OR/NOT, quotes, parentheses, implicit AND, `-term` as NOT; precedence NOT > AND > OR; errors reported, not thrown.
- `engine/dedupe.ts`: `mergeJobs(existing, incoming)`; same source+externalId → replace; cross-source merge only with high confidence (same normalized company AND same normalized title AND (same canonical apply/original URL OR external id OR compatible location + description similarity ≥ 0.5)); keep all `sources`, `allIds`; prefer employer/ATS apply URL; earliest `postedAt`; richest description; never merge two vacancies just because titles are similar.
- `engine/orchestrator.ts`: progressive parallel fetching of `/api/search/:id?q=` with client concurrency (~6), per-source timeout, AbortController cancellation, callbacks per result; never blocks on the slowest source.
- `engine/results.ts`: `computeResults()` — every filter in `SearchFilters` must work (PRD §6), keywords/boolean over `searchIn` fields, settings exclusions, date window (rolling N×24h; unknown dates only when `includeUnknownDates`; 'older_than_14'), relevance (title score, location score, keyword hits, recency, completeness), sorting (salary via `salaryToComparable` in settings currency per year; unknown last), facets (counts over query matches before facet filters).
- `storage/`: IndexedDB `gjs` (stores `tracker` keyPath `id`, `seen` jobId→firstSeenAt, pruned >120 days), LocalStorage keys `gjs:settings` (the theme script in `layout.tsx` reads `theme`/`density` from it), `gjs:titleHistory`, `gjs:sourceHealth`, `gjs:lastSearch` (restore last query/filters/sort on reopen). Export/import JSON (`TrackerExport`, validate + merge), CSV of applied jobs (title, company, location, salary, posted, applied date, status, source, URL, notes; RFC 4180 quoting, BOM for Excel), clear all.
- `store/app-store.ts`: full AppStore. Fetch-affecting changes (`datePosted`, `workplace`, source toggles, custom boards) re-run the search automatically when one has already run; titles/locations mark `isStale` until the user searches. Results merge progressively; `seen` stamps first discovery (overrides `discoveredAt`); `sourceHealth` updated per result. `setStatus('applied')` stamps `appliedAt`; status history kept; tracker records store a full job snapshot.

### UI (U1, U2)

LinkedIn-Jobs-inspired, own branding. Desktop: search + filter bar on top; left results panel 38% / right details 62%, each scrolling independently; tablet adaptive split; mobile list → dedicated details screen with back. Compact, information-dense, accessible (keyboard nav, focus states, aria). No unnecessary animation.

Component contract (U2's AppShell renders U1's components):
- `@/components/search/SearchBar` → `export function SearchBar()` (titles + locations chip autocompletes, Search button, Advanced toggle + `AdvancedSearch` panel inside).
- `@/components/filters/FilterBar` → `export function FilterBar()`.
- `@/components/results/ResultsPanel` → `export function ResultsPanel()` (calls `selectJob(id)` and `setMobilePane('details')`).
- `@/components/details/JobDetails` → `export function JobDetails({ job, onBack }: { job: Job | null; onBack?: () => void })` and `@/components/details/DetailsPanel` → `export function DetailsPanel()` (selected job via `useSelectedJob()`).
- `@/components/tracker/StatusControl` → `export function StatusControl({ job, compact }: { job: Job; compact?: boolean })` (Mark as applied toggle + status menu + notes). U1 may import it for cards only via this export.
