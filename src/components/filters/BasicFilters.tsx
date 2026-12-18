'use client';
/** Date posted, workplace, visa, experience and job-type filter pills (PRD §6.1–6.5). */
import { useId } from 'react';
import { Radio, TextInput } from '@/components/ui/primitives';
import { EMPLOYMENT_TYPES, EXPERIENCE_LEVELS, VISA_STATUSES, WORKPLACE_TYPES, type DatePosted, type VisaStatus } from '@/lib/types';
import { EMPLOYMENT_LABELS, EXPERIENCE_LABELS, WORKPLACE_LABELS, datePostedLabel } from '@/lib/format';
import { FilterPopover } from './FilterPopover';
import { FacetCheckbox, FacetRadio, NO_DATA_TITLE, PanelSection, type FilterPanelProps } from './facet';
import { clearPatch, groupCounts, toggleValue } from './filter-utils';

const DAY_OPTIONS = Array.from({ length: 14 }, (_, i) => i + 1);

/* ------------------------------ Date posted ------------------------------ */

export function DateFilter({ filters, setFilters, facets, facetsOn, resultCount, defaultDate }: FilterPanelProps & { defaultDate: DatePosted }) {
  const name = useId();
  const count = groupCounts(filters, defaultDate).date;
  const option = (d: DatePosted) => (
    <Radio
      key={String(d)}
      name={name}
      checked={filters.datePosted === d}
      onChange={() => setFilters({ datePosted: d })}
      label={
        <>
          {datePostedLabel(d)}
          {d === defaultDate && <span className="ml-1 text-xs text-ink-faint">(default)</span>}
        </>
      }
    />
  );
  return (
    <FilterPopover
      title="Date posted"
      label={datePostedLabel(filters.datePosted)}
      active={count > 0}
      onClear={() => setFilters(clearPatch('date', defaultDate))}
      resultCount={resultCount}
      width={360}
    >
      <PanelSection note="Rolling window by original publication date: “Past 24 hours” is the last 24 hours, “Past 3 days” the last 72 hours.">
        <div role="radiogroup" aria-label="Date posted" className="grid grid-cols-2 gap-x-3">
          {DAY_OPTIONS.map(option)}
          {option('any')}
          {option('older_than_14')}
        </div>
      </PanelSection>
      <PanelSection>
        <FacetCheckbox
          checked={filters.includeUnknownDates}
          onChange={(includeUnknownDates) => setFilters({ includeUnknownDates })}
          label="Include jobs with unknown posting date"
          description="Some sources don't publish a date, so these jobs can't be checked against the window."
          count={facets.unknownDate}
          facetsOn={facetsOn}
        />
      </PanelSection>
    </FilterPopover>
  );
}

/* ------------------------------- Workplace ------------------------------- */

export function WorkplaceFilter({ filters, setFilters, facets, facetsOn, resultCount, defaultDate }: FilterPanelProps & { defaultDate: DatePosted }) {
  const name = useId();
  const count = groupCounts(filters, defaultDate).workplace;
  const unknown = facets.workplace.unknown;
  return (
    <FilterPopover
      title="Workplace"
      label="Workplace"
      count={count}
      active={count > 0}
      onClear={() => setFilters(clearPatch('workplace', defaultDate))}
      resultCount={resultCount}
    >
      <PanelSection note="Leave all unchecked to include every workplace type.">
        {WORKPLACE_TYPES.map((w) => (
          <FacetCheckbox
            key={w}
            checked={filters.workplace.includes(w)}
            onChange={(on) => setFilters({ workplace: toggleValue(filters.workplace, w, on) })}
            label={WORKPLACE_LABELS[w]}
            count={facets.workplace[w]}
            facetsOn={facetsOn}
            alwaysEnabled
          />
        ))}
        {facetsOn && unknown > 0 && (
          <p className="mt-1 text-xs text-ink-faint">
            {unknown.toLocaleString()} result{unknown === 1 ? " doesn't" : "s don't"} state a workplace type.
          </p>
        )}
      </PanelSection>
      <PanelSection title="Remote eligibility" note="Applies to remote roles. “Restricted” means the posting limits where you can work from (e.g. US only, EMEA).">
        <FacetRadio name={name} checked={filters.remoteScope === 'any'} onChange={() => setFilters({ remoteScope: 'any' })} label="Any remote role" facetsOn={facetsOn} />
        <FacetRadio
          name={name}
          checked={filters.remoteScope === 'worldwide'}
          onChange={() => setFilters({ remoteScope: 'worldwide' })}
          label="Worldwide only"
          count={facets.remoteScope.worldwide}
          facetsOn={facetsOn}
        />
        <FacetRadio
          name={name}
          checked={filters.remoteScope === 'restricted'}
          onChange={() => setFilters({ remoteScope: 'restricted' })}
          label="Country- or region-restricted"
          count={facets.remoteScope.restricted}
          facetsOn={facetsOn}
        />
      </PanelSection>
    </FilterPopover>
  );
}

/* --------------------------------- Visa ---------------------------------- */

const VISA_OPTION_LABELS: Record<VisaStatus, string> = {
  offered: 'Sponsorship offered',
  not_offered: 'Sponsorship not offered',
  unknown: 'Not mentioned',
};

export function VisaFilter({ filters, setFilters, facets, facetsOn, resultCount, defaultDate }: FilterPanelProps & { defaultDate: DatePosted }) {
  const count = groupCounts(filters, defaultDate).visa;
  return (
    <FilterPopover
      title="Visa sponsorship"
      label="Visa"
      count={count}
      active={count > 0}
      onClear={() => setFilters(clearPatch('visa', defaultDate))}
      resultCount={resultCount}
    >
      <PanelSection note="Based only on explicit statements in the posting. “Not mentioned” does not mean sponsorship is available.">
        {VISA_STATUSES.map((v) => (
          <FacetCheckbox
            key={v}
            checked={filters.visa.includes(v)}
            onChange={(on) => setFilters({ visa: toggleValue(filters.visa, v, on) })}
            label={VISA_OPTION_LABELS[v]}
            count={facets.visa[v]}
            facetsOn={facetsOn}
          />
        ))}
      </PanelSection>
    </FilterPopover>
  );
}

/* ------------------------------- Experience ------------------------------ */

export function ExperienceFilter({ filters, setFilters, facets, facetsOn, resultCount, defaultDate }: FilterPanelProps & { defaultDate: DatePosted }) {
  const yearsId = useId();
  const count = groupCounts(filters, defaultDate).experience;
  const yearsUnavailable = facetsOn && facets.withYearsExperience === 0 && filters.maxYearsExperience == null;
  return (
    <FilterPopover
      title="Experience level"
      label="Experience"
      count={count}
      active={count > 0}
      onClear={() => setFilters(clearPatch('experience', defaultDate))}
      resultCount={resultCount}
    >
      <PanelSection note="Taken from the posting when stated, otherwise inferred from the job title.">
        {EXPERIENCE_LEVELS.map((l) => (
          <FacetCheckbox
            key={l}
            checked={filters.experienceLevels.includes(l)}
            onChange={(on) => setFilters({ experienceLevels: toggleValue(filters.experienceLevels, l, on) })}
            label={EXPERIENCE_LABELS[l]}
            count={facets.experienceLevels[l]}
            facetsOn={facetsOn}
          />
        ))}
      </PanelSection>
      <PanelSection>
        <FacetCheckbox
          checked={filters.noExperienceRequired}
          onChange={(noExperienceRequired) => setFilters({ noExperienceRequired })}
          label="No experience required"
          count={facets.noExperienceRequired}
          facetsOn={facetsOn}
        />
        <div className="mt-1.5 flex items-center justify-between gap-3" title={yearsUnavailable ? NO_DATA_TITLE : undefined}>
          <label htmlFor={yearsId} className="text-sm text-ink">
            Max. years of experience required
          </label>
          <TextInput
            id={yearsId}
            type="number"
            inputMode="numeric"
            min={0}
            max={40}
            placeholder="Any"
            disabled={yearsUnavailable}
            value={filters.maxYearsExperience ?? ''}
            onChange={(e) => {
              const raw = e.target.value;
              const n = Math.floor(Number(raw));
              setFilters({ maxYearsExperience: raw === '' || !Number.isFinite(n) ? null : Math.max(0, Math.min(40, n)) });
            }}
            className="h-8 w-20 disabled:opacity-50"
          />
        </div>
        {facetsOn && (
          <p className="mt-1 text-xs text-ink-muted">
            {facets.withYearsExperience.toLocaleString()} current result{facets.withYearsExperience === 1 ? ' states' : 's state'} the years required.
          </p>
        )}
      </PanelSection>
    </FilterPopover>
  );
}

/* -------------------------------- Job type ------------------------------- */

export function JobTypeFilter({ filters, setFilters, facets, facetsOn, resultCount, defaultDate }: FilterPanelProps & { defaultDate: DatePosted }) {
  const count = groupCounts(filters, defaultDate).jobType;
  return (
    <FilterPopover
      title="Job type"
      label="Job type"
      count={count}
      active={count > 0}
      onClear={() => setFilters(clearPatch('jobType', defaultDate))}
      resultCount={resultCount}
      width={280}
    >
      <PanelSection>
        {EMPLOYMENT_TYPES.map((t) => (
          <FacetCheckbox
            key={t}
            checked={filters.employmentTypes.includes(t)}
            onChange={(on) => setFilters({ employmentTypes: toggleValue(filters.employmentTypes, t, on) })}
            label={EMPLOYMENT_LABELS[t]}
            count={facets.employmentTypes[t]}
            facetsOn={facetsOn}
          />
        ))}
      </PanelSection>
    </FilterPopover>
  );
}
