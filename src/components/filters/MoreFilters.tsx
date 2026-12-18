'use client';
/** "More filters" (PRD §6.8): education, languages, clearance, perks, discovery, sources, tracker visibility. */
import { useId, useMemo } from 'react';
import { EDUCATION_LEVELS, type DatePosted } from '@/lib/types';
import { EDUCATION_LABELS } from '@/lib/format';
import { FilterPopover } from './FilterPopover';
import { FacetCheckbox, FacetRadio, PanelSection, UnavailableNote, type FilterPanelProps } from './facet';
import { clearPatch, facetEntries, groupCounts, toggleValue } from './filter-utils';

export function MoreFilters({
  filters,
  setFilters,
  facets,
  facetsOn,
  resultCount,
  defaultDate,
  sourceNames,
}: FilterPanelProps & { defaultDate: DatePosted; sourceNames: Record<string, string> }) {
  const clearanceName = useId();
  const count = groupCounts(filters, defaultDate).more;
  const languages = useMemo(() => facetEntries(facets.languages, filters.languages), [facets.languages, filters.languages]);
  const sources = useMemo(() => facetEntries(facets.sources, filters.sources), [facets.sources, filters.sources]);

  return (
    <FilterPopover
      title="More filters"
      label="More filters"
      count={count}
      active={count > 0}
      onClear={() => setFilters(clearPatch('more', defaultDate))}
      resultCount={resultCount}
      width={380}
    >
      <PanelSection title="Education">
        {EDUCATION_LEVELS.map((e) => (
          <FacetCheckbox
            key={e}
            checked={filters.education.includes(e)}
            onChange={(on) => setFilters({ education: toggleValue(filters.education, e, on) })}
            label={EDUCATION_LABELS[e]}
            count={facets.education[e]}
            facetsOn={facetsOn}
          />
        ))}
      </PanelSection>

      <PanelSection title="Language">
        <FacetCheckbox
          checked={filters.englishSpeaking}
          onChange={(englishSpeaking) => setFilters({ englishSpeaking })}
          label="English-speaking roles"
          description="Posting written in English or English named as the working language."
          count={facets.englishSpeaking}
          facetsOn={facetsOn}
        />
        {languages.length > 0 ? (
          <>
            <p className="mt-1 text-xs text-ink-muted">Requires one of these languages:</p>
            {languages.map(([lang, n]) => (
              <FacetCheckbox
                key={lang}
                checked={filters.languages.includes(lang)}
                onChange={(on) => setFilters({ languages: toggleValue(filters.languages, lang, on) })}
                label={lang}
                count={n}
                facetsOn={facetsOn}
              />
            ))}
          </>
        ) : (
          facetsOn && <UnavailableNote>No current results name a required language.</UnavailableNote>
        )}
      </PanelSection>

      <PanelSection title="Security clearance">
        <FacetRadio name={clearanceName} checked={filters.securityClearance === 'any'} onChange={() => setFilters({ securityClearance: 'any' })} label="Any" facetsOn={facetsOn} />
        <FacetRadio
          name={clearanceName}
          checked={filters.securityClearance === 'required'}
          onChange={() => setFilters({ securityClearance: 'required' })}
          label="Clearance required"
          count={facets.securityClearance}
          facetsOn={facetsOn}
        />
        <FacetRadio
          name={clearanceName}
          checked={filters.securityClearance === 'exclude'}
          onChange={() => setFilters({ securityClearance: 'exclude' })}
          label="Exclude roles requiring clearance"
          count={facets.securityClearance === 0 ? 0 : undefined}
          facetsOn={facetsOn}
        />
      </PanelSection>

      <PanelSection title="Benefits & details">
        <FacetCheckbox checked={filters.equity} onChange={(equity) => setFilters({ equity })} label="Equity offered" count={facets.equity} facetsOn={facetsOn} />
        <FacetCheckbox checked={filters.relocation} onChange={(relocation) => setFilters({ relocation })} label="Relocation assistance" count={facets.relocation} facetsOn={facetsOn} />
        <FacetCheckbox checked={filters.hasDeadline} onChange={(hasDeadline) => setFilters({ hasDeadline })} label="Has application deadline" count={facets.hasDeadline} facetsOn={facetsOn} />
        <FacetCheckbox checked={filters.easyApply} onChange={(easyApply) => setFilters({ easyApply })} label="Easy apply" count={facets.easyApply} facetsOn={facetsOn} />
        <FacetCheckbox
          checked={filters.newlyDiscovered}
          onChange={(newlyDiscovered) => setFilters({ newlyDiscovered })}
          label="Newly discovered (last 24 hours)"
          description="First seen by you in the last 24 hours."
          count={facets.newlyDiscovered}
          facetsOn={facetsOn}
        />
      </PanelSection>

      <PanelSection title="Sources" note={sources.length ? 'Only sources with results in this search are listed. Leave all unchecked for every source.' : undefined}>
        {sources.length ? (
          sources.map(([id, n]) => (
            <FacetCheckbox
              key={id}
              checked={filters.sources.includes(id)}
              onChange={(on) => setFilters({ sources: toggleValue(filters.sources, id, on) })}
              label={sourceNames[id] ?? id}
              count={n}
              facetsOn={facetsOn}
            />
          ))
        ) : (
          <UnavailableNote>{facetsOn ? 'No source information in the current results.' : 'Available after a search.'}</UnavailableNote>
        )}
      </PanelSection>

      <PanelSection title="Your tracker">
        <FacetCheckbox checked={filters.hideApplied} onChange={(hideApplied) => setFilters({ hideApplied })} label="Hide jobs I applied to" facetsOn={false} />
        <FacetCheckbox
          checked={filters.hideNotInterested}
          onChange={(hideNotInterested) => setFilters({ hideNotInterested })}
          label="Hide jobs marked “Not interested”"
          facetsOn={false}
        />
      </PanelSection>
    </FilterPopover>
  );
}
