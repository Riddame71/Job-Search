'use client';
/**
 * Horizontally scrollable row of LinkedIn-style filter pills (PRD §6). Every
 * option shows its facet count from the current results and is disabled when
 * no current result carries that information (§6.8).  OWNER: U1.
 */
import { useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { useAppStore } from '@/store/app-store';
import { useResults } from '@/store/hooks';
import { DateFilter, ExperienceFilter, JobTypeFilter, VisaFilter, WorkplaceFilter } from './BasicFilters';
import { SalaryFilter } from './SalaryFilter';
import { CompanyFilter } from './CompanyFilter';
import { MoreFilters } from './MoreFilters';
import { groupCounts } from './filter-utils';
import type { FilterPanelProps } from './facet';

export function FilterBar() {
  const filters = useAppStore((s) => s.filters);
  const setFilters = useAppStore((s) => s.setFilters);
  const resetFilters = useAppStore((s) => s.resetFilters);
  const defaultDate = useAppStore((s) => s.settings.defaultDatePosted);
  const defaultCurrency = useAppStore((s) => s.settings.defaultCurrency);
  const rates = useAppStore((s) => s.rates);
  const hasSearched = useAppStore((s) => s.hasSearched);
  const hasJobs = useAppStore((s) => s.jobs.length > 0);
  const sources = useAppStore((s) => s.sources);
  const storeJobs = useAppStore((s) => s.jobs);
  const { facets, jobs } = useResults();

  const sourceNames = useMemo(() => {
    const names: Record<string, string> = {};
    for (const j of storeJobs) if (!names[j.sourceId]) names[j.sourceId] = j.sourceName;
    for (const s of sources) names[s.id] = s.name;
    return names;
  }, [sources, storeJobs]);

  const counts = groupCounts(filters, defaultDate);
  const anyActive = Object.values(counts).some((n) => n > 0);

  const panel: FilterPanelProps = {
    filters,
    setFilters,
    facets,
    facetsOn: hasJobs,
    resultCount: hasSearched ? jobs.length : null,
  };

  return (
    <div role="group" aria-label="Job filters" className="scroll-thin flex items-center gap-2 overflow-x-auto py-0.5">
      <DateFilter {...panel} defaultDate={defaultDate} />
      <WorkplaceFilter {...panel} defaultDate={defaultDate} />
      <VisaFilter {...panel} defaultDate={defaultDate} />
      <ExperienceFilter {...panel} defaultDate={defaultDate} />
      <JobTypeFilter {...panel} defaultDate={defaultDate} />
      <SalaryFilter {...panel} defaultDate={defaultDate} rates={rates} defaultCurrency={defaultCurrency} />
      <CompanyFilter {...panel} defaultDate={defaultDate} />
      <MoreFilters {...panel} defaultDate={defaultDate} sourceNames={sourceNames} />
      {anyActive && (
        <>
          <span className="mx-0.5 h-5 w-px flex-none bg-line" aria-hidden />
          <Button variant="ghost" size="sm" className="flex-none" onClick={resetFilters}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            Reset filters
          </Button>
        </>
      )}
    </div>
  );
}
