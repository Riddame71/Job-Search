/**
 * Server-render smoke tests for U1 components (no DOM library is installed).
 * zustand serves its initial state during SSR, so store-driven states beyond the
 * initial one are covered through the presentational components' props.
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Job } from '@/lib/types';
import { SearchBar } from '@/components/search/SearchBar';
import { AdvancedSearch } from '@/components/search/AdvancedSearch';
import { FilterBar } from '@/components/filters/FilterBar';
import { ResultsPanel } from './ResultsPanel';
import { ResultsHeader } from './ResultsHeader';
import { JobCard } from './JobCard';
import { AllFailedState, NoResultsState, SkeletonCards, WelcomeState } from './ResultsStates';
import { summarizeSources } from './card-utils';

const NOW = Date.parse('2026-12-18T12:00:00Z');
const noop = () => {};

/** Test fixture (never shown in the app). */
function fixtureJob(patch: Partial<Job> = {}): Job {
  return {
    id: 'fixture:1',
    sourceId: 'fixture',
    sourceName: 'Fixture Board',
    externalId: '1',
    title: 'Senior Product Manager',
    company: 'Example Co',
    companyLogo: null,
    companyWebsite: null,
    companyDescription: null,
    companyIndustry: null,
    companySize: null,
    companyHeadquarters: null,
    department: null,
    locationText: 'Berlin, Germany',
    locations: [],
    remoteType: 'remote',
    remoteScope: { type: 'countries', countries: ['DE'], regions: [], raw: 'Remote (Germany)' },
    employmentTypes: ['full_time'],
    experienceLevel: 'senior',
    experienceLevelOrigin: 'inferred',
    yearsExperienceMin: null,
    yearsExperienceMax: null,
    noExperienceRequired: false,
    salary: { min: 90000, max: 110000, currency: 'EUR', period: 'year', raw: '€90k–€110k', origin: 'description' },
    postedAt: '2026-12-17T12:00:00Z',
    updatedAt: null,
    discoveredAt: '2026-12-18T11:00:00Z',
    applicationDeadline: null,
    visa: { status: 'offered', evidence: ['We sponsor visas.'], origin: 'description' },
    relocation: { value: null, evidence: null },
    securityClearance: { value: null, evidence: null },
    equity: { value: null, evidence: null },
    education: [],
    languages: [],
    englishSpeaking: null,
    descriptionHtml: null,
    descriptionText: '',
    descriptionTruncated: false,
    sections: { responsibilities: [], requirements: [], preferred: [], benefits: [], about: null },
    skills: [],
    tags: [],
    postedBy: 'employer',
    easyApply: null,
    jobStatus: 'open',
    url: 'https://example.com/jobs/1',
    applyUrl: null,
    sources: [
      { sourceId: 'fixture', sourceName: 'Fixture Board', jobId: 'fixture:1', externalId: '1', url: 'https://example.com/jobs/1', applyUrl: null, postedAt: null },
      { sourceId: 'other', sourceName: 'Other Board', jobId: 'other:9', externalId: '9', url: 'https://example.org/9', applyUrl: null, postedAt: null },
    ],
    allIds: ['fixture:1', 'other:9'],
    metadata: {},
    ...patch,
  };
}

describe('U1 components render', () => {
  it('SearchBar, AdvancedSearch and FilterBar render with the initial store', () => {
    const bar = renderToStaticMarkup(<SearchBar />);
    expect(bar).toContain('role="search"');
    expect(bar).toContain('Job titles — e.g. Product Manager');
    expect(bar).toContain('City, state, country, postal code or region');
    expect(bar).toContain('role="combobox"');
    expect(renderToStaticMarkup(<AdvancedSearch />)).toContain('Keep remote roles open to your selected locations');
    const filters = renderToStaticMarkup(<FilterBar />);
    for (const pill of ['Past 7 days', 'Workplace', 'Visa', 'Experience', 'Job type', 'Salary', 'Company', 'More filters']) {
      expect(filters).toContain(pill);
    }
    expect(filters).not.toContain('Reset filters');
  });

  it('ResultsPanel shows the welcome state before the first search', () => {
    const html = renderToStaticMarkup(<ResultsPanel />);
    expect(html).toContain('Find your next role');
    expect(html).not.toContain('Sort results');
    expect(html).not.toContain('role="listbox"');
  });

  it('JobCard renders real fields only, with remote scope, salary origin, visa and merged sources', () => {
    const html = renderToStaticMarkup(
      <JobCard job={fixtureJob()} selected={false} compact={false} now={NOW} index={0} setSize={1} domId="c1" onSelect={noop} />,
    );
    expect(html).toContain('Senior Product Manager');
    expect(html).toContain('Remote · DE only');
    expect(html).toContain('from description');
    expect(html).toContain('Visa sponsorship');
    expect(html).toContain('+1');
    expect(html).toContain('1d ago');
    expect(html).toContain('New');
    expect(html).toContain('aria-selected="false"');
  });

  it('JobCard labels unknown dates and omits unknown salary/visa', () => {
    const html = renderToStaticMarkup(
      <JobCard
        job={fixtureJob({ postedAt: null, salary: null, visa: { status: 'unknown', evidence: [], origin: null }, discoveredAt: '2026-12-01T00:00:00Z', sources: [] })}
        selected
        compact
        now={NOW}
        index={2}
        setSize={3}
        domId="c2"
        onSelect={noop}
      />,
    );
    expect(html).toContain('Date unknown');
    expect(html).not.toContain('Visa sponsorship');
    expect(html).not.toContain('New<');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('border-l-selected-line');
  });

  it('JobCard shows "No sponsorship" only for explicit not_offered', () => {
    const html = renderToStaticMarkup(
      <JobCard job={fixtureJob({ visa: { status: 'not_offered', evidence: [], origin: 'description' } })} selected={false} compact={false} now={NOW} index={0} setSize={1} domId="c3" onSelect={noop} />,
    );
    expect(html).toContain('No sponsorship');
  });

  it('header shows real counts and source progress', () => {
    const progress = summarizeSources({
      a: { sourceId: 'a', state: 'ok', count: 3, total: null, error: null, warnings: [], durationMs: 10, cached: false, fetchedAt: null, hasMore: false, nextPage: null },
      b: { sourceId: 'b', state: 'loading', count: 0, total: null, error: null, warnings: [], durationMs: null, cached: false, fetchedAt: null, hasMore: false, nextPage: null },
    });
    const html = renderToStaticMarkup(
      <ResultsHeader count={3} hiddenByFilters={2} searching hasSearched progress={progress} sort="relevance" onSort={noop} onViewSources={noop} isStale={false} onSearch={noop} booleanError="Unbalanced parenthesis" />,
    );
    expect(html).toContain('3 results');
    expect(html).toContain('so far');
    expect(html).toContain('2 hidden by filters');
    expect(html).toContain('Searching 1 of 2 sources…');
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('Unbalanced parenthesis');
  });

  it('state components render', () => {
    expect(renderToStaticMarkup(<SkeletonCards compact={false} />).match(/class="skeleton/g)?.length).toBeGreaterThanOrEqual(6);
    const none = renderToStaticMarkup(<NoResultsState hiddenByFilters={0} datePosted={7} onWiden={noop} onResetFilters={noop} filtersActive />);
    expect(none).toContain('Past 14 days');
    expect(none).toContain('Any time');
    expect(none).toContain('Reset filters');
    expect(renderToStaticMarkup(<AllFailedState errors={['HTTP 500']} onRetry={noop} onViewSources={noop} />)).toContain('Retry search');
    const welcome = renderToStaticMarkup(
      <WelcomeState preferredTitles={['Product Manager', 'Business Analyst']} sourceCount={12} onQuickSearch={noop} onOpenSettings={noop} onViewSources={noop} />,
    );
    expect(welcome).toContain('Product Manager');
    expect(welcome).toContain('Search all 2 preferred titles');
  });
});
