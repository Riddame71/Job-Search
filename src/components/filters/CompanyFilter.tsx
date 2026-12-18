'use client';
/** Company filters (PRD §6.7): include/exclude companies, industries, sizes, agencies, direct employers. */
import { useMemo } from 'react';
import type { DatePosted } from '@/lib/types';
import { KeywordInput, type KeywordSuggestion } from '@/components/search/KeywordInput';
import { FilterPopover } from './FilterPopover';
import { FacetCheckbox, PanelSection, UnavailableNote, type FilterPanelProps } from './facet';
import { clearPatch, facetEntries, groupCounts, toggleValue } from './filter-utils';

export function CompanyFilter({ filters, setFilters, facets, facetsOn, resultCount, defaultDate }: FilterPanelProps & { defaultDate: DatePosted }) {
  const count = groupCounts(filters, defaultDate).company;
  const suggestions = useMemo<KeywordSuggestion[]>(() => facets.companies.map((c) => ({ value: c.name, count: c.count })), [facets.companies]);
  const industries = useMemo(() => facetEntries(facets.industries, filters.industries), [facets.industries, filters.industries]);
  const sizes = useMemo(() => facetEntries(facets.companySizes, filters.companySizes), [facets.companySizes, filters.companySizes]);
  const directOnly = filters.postedBy.length === 1 && filters.postedBy[0] === 'employer';

  return (
    <FilterPopover
      title="Company"
      label="Company"
      count={count}
      active={count > 0}
      onClear={() => setFilters(clearPatch('company', defaultDate))}
      resultCount={resultCount}
      width={360}
    >
      <PanelSection title="Companies">
        <div className="flex flex-col gap-2">
          <KeywordInput
            label="Only these companies"
            values={filters.companies}
            onChange={(companies) => setFilters({ companies })}
            placeholder="Only these companies…"
            suggestions={suggestions}
            commitOnComma={false}
          />
          <KeywordInput
            label="Exclude companies"
            tone="danger"
            values={filters.excludedCompanies}
            onChange={(excludedCompanies) => setFilters({ excludedCompanies })}
            placeholder="Exclude companies…"
            suggestions={suggestions}
            commitOnComma={false}
          />
        </div>
      </PanelSection>

      <PanelSection title="Posted by" note="Agencies are detected from known agency names and phrases such as “on behalf of our client”.">
        <FacetCheckbox
          checked={directOnly}
          onChange={(on) => setFilters({ postedBy: on ? ['employer'] : [] })}
          label="Direct employer postings only"
          count={facets.postedBy.employer}
          facetsOn={facetsOn}
        />
        <FacetCheckbox
          checked={filters.excludeAgencies}
          onChange={(excludeAgencies) => setFilters({ excludeAgencies })}
          label="Exclude recruitment agencies"
          count={facets.postedBy.agency}
          facetsOn={facetsOn}
        />
      </PanelSection>

      <PanelSection title="Industry">
        {industries.length ? (
          industries.map(([name, n]) => (
            <FacetCheckbox
              key={name}
              checked={filters.industries.includes(name)}
              onChange={(on) => setFilters({ industries: toggleValue(filters.industries, name, on) })}
              label={name}
              count={n}
              facetsOn={facetsOn}
            />
          ))
        ) : (
          <UnavailableNote>{facetsOn ? 'No current results include industry information.' : 'Available after a search when sources provide it.'}</UnavailableNote>
        )}
      </PanelSection>

      <PanelSection title="Company size">
        {sizes.length ? (
          sizes.map(([name, n]) => (
            <FacetCheckbox
              key={name}
              checked={filters.companySizes.includes(name)}
              onChange={(on) => setFilters({ companySizes: toggleValue(filters.companySizes, name, on) })}
              label={name}
              count={n}
              facetsOn={facetsOn}
            />
          ))
        ) : (
          <UnavailableNote>{facetsOn ? 'No current results include company-size information.' : 'Available after a search when sources provide it.'}</UnavailableNote>
        )}
      </PanelSection>
    </FilterPopover>
  );
}
