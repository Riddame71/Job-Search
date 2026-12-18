'use client';
/**
 * Facet-aware filter controls (PRD §6.8 — never offer filters the data cannot
 * support): an option whose count is 0 in the current results is disabled
 * (unless selected) with an explanatory tooltip.
 */
import type { ReactNode } from 'react';
import { Checkbox, Radio } from '@/components/ui/primitives';
import type { Facets, SearchFilters } from '@/lib/types';

export const NO_DATA_TITLE = 'No current results include this information';

export interface FilterPanelProps {
  filters: SearchFilters;
  setFilters: (patch: Partial<SearchFilters>) => void;
  facets: Facets;
  /** Counts are meaningful: the current search has returned jobs. */
  facetsOn: boolean;
  /** Filtered result count for the "Show N results" button (null before the first search). */
  resultCount: number | null;
}

export function FacetCheckbox({
  checked,
  onChange,
  label,
  description,
  count,
  facetsOn,
  alwaysEnabled = false,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  count?: number;
  facetsOn: boolean;
  /** Fetch-affecting options (e.g. workplace) stay enabled: the next fetch may return matches. */
  alwaysEnabled?: boolean;
}) {
  const unavailable = facetsOn && !alwaysEnabled && !checked && count !== undefined && count === 0;
  return (
    <div title={unavailable ? NO_DATA_TITLE : undefined}>
      <Checkbox
        checked={checked}
        onChange={onChange}
        label={label}
        description={description}
        disabled={unavailable}
        count={facetsOn ? count : undefined}
      />
    </div>
  );
}

export function FacetRadio({
  checked,
  onChange,
  label,
  name,
  count,
  facetsOn,
}: {
  checked: boolean;
  onChange: () => void;
  label: ReactNode;
  name: string;
  count?: number;
  facetsOn: boolean;
}) {
  const unavailable = facetsOn && !checked && count !== undefined && count === 0;
  return (
    <div title={unavailable ? NO_DATA_TITLE : undefined}>
      <Radio checked={checked} onChange={onChange} label={label} name={name} disabled={unavailable} count={facetsOn ? count : undefined} />
    </div>
  );
}

export function PanelSection({ title, children, note }: { title?: string; children: ReactNode; note?: ReactNode }) {
  return (
    <fieldset className="mt-2.5 min-w-0 border-t border-line pt-2.5 first:mt-0 first:border-t-0 first:pt-0">
      {title && <legend className="float-left mb-1 w-full text-xs font-semibold uppercase tracking-wide text-ink-muted">{title}</legend>}
      <div className="clear-both">{children}</div>
      {note && <p className="mt-1 text-xs text-ink-muted">{note}</p>}
    </fieldset>
  );
}

export function UnavailableNote({ children = NO_DATA_TITLE }: { children?: ReactNode }) {
  return <p className="py-1 text-xs italic text-ink-faint">{children}</p>;
}
