'use client';
/** Salary filter (PRD §6.6): min/max, currency, period, disclosure. Original amounts are always shown on cards. */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Select, TextInput, cx } from '@/components/ui/primitives';
import { SALARY_PERIODS, type DatePosted, type ExchangeRates } from '@/lib/types';
import { PERIOD_LABELS, formatDate } from '@/lib/format';
import { FilterPopover } from './FilterPopover';
import { FacetRadio, NO_DATA_TITLE, PanelSection, type FilterPanelProps } from './facet';
import { COMMON_CURRENCIES, clearPatch, groupCounts, parseAmount } from './filter-utils';

const COMMIT_DELAY_MS = 600;

/** Amount input with a local draft: commits after typing pauses, on blur and on Enter. */
function AmountInput({ id, value, onCommit, disabled, label }: { id: string; value: number | null; onCommit: (v: number | null) => void; disabled?: boolean; label: string }) {
  const [draft, setDraft] = useState(value == null ? '' : String(value));
  const [synced, setSynced] = useState(value);
  if (value !== synced) {
    setSynced(value);
    setDraft(value == null ? '' : String(value));
  }
  const parsed = parseAmount(draft);
  const invalid = parsed === 'invalid';

  useEffect(() => {
    if (parsed === 'invalid' || parsed === value) return;
    const t = setTimeout(() => onCommit(parsed), COMMIT_DELAY_MS);
    return () => clearTimeout(t);
  }, [parsed, value, onCommit]);

  const commitNow = () => {
    if (parsed !== 'invalid' && parsed !== value) onCommit(parsed);
  };

  // Commit a pending amount if the panel closes during the debounce.
  const pendingRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    pendingRef.current = parsed !== 'invalid' && parsed !== value ? () => onCommit(parsed) : null;
  });
  useEffect(() => () => pendingRef.current?.(), []);

  return (
    <div className="min-w-0 flex-1">
      <label htmlFor={id} className="mb-0.5 block text-xs font-semibold text-ink-muted">
        {label}
      </label>
      <TextInput
        id={id}
        inputMode="decimal"
        autoComplete="off"
        placeholder="Any"
        value={draft}
        disabled={disabled}
        aria-invalid={invalid}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitNow}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitNow();
          }
        }}
        className={cx('h-8 disabled:opacity-50', invalid && 'border-danger focus:border-danger')}
      />
      {invalid && <p className="mt-0.5 text-[11px] text-danger">Enter a number, e.g. 85000 or 85k</p>}
    </div>
  );
}

function conversionNote(rates: ExchangeRates | null, currency: string): string {
  if (!rates) return 'Currency conversion unavailable: exchange rates could not be loaded, so salaries in other currencies cannot be converted for comparison. Cards always show the original advertised amount.';
  if (currency !== rates.base && !rates.rates[currency]) return `Currency conversion unavailable for ${currency}. Cards always show the original advertised amount.`;
  return `Salaries in other currencies are converted to ${currency} with live exchange rates (${rates.provider}, ${formatDate(rates.fetchedAt)}) for filtering and sorting. Cards always show the original advertised amount.`;
}

export function SalaryFilter({
  filters,
  setFilters,
  facets,
  facetsOn,
  resultCount,
  defaultDate,
  rates,
  defaultCurrency,
}: FilterPanelProps & { defaultDate: DatePosted; rates: ExchangeRates | null; defaultCurrency: string }) {
  const id = useId();
  const count = groupCounts(filters, defaultDate).salary;
  const noSalaryData = facetsOn && facets.salaryDisclosed === 0;
  const amountsDisabled = noSalaryData && filters.salaryMin == null && filters.salaryMax == null;
  const currencies = useMemo(
    () => [...new Set([filters.salaryCurrency, defaultCurrency, ...COMMON_CURRENCIES].filter(Boolean).map((c) => c.toUpperCase()))],
    [filters.salaryCurrency, defaultCurrency],
  );
  const rangeWarning = filters.salaryMin != null && filters.salaryMax != null && filters.salaryMin > filters.salaryMax;
  const name = `${id}-disclosure`;
  const undisclosed = Math.max(0, facets.total - facets.salaryDisclosed);

  return (
    <FilterPopover
      title="Salary"
      label="Salary"
      count={count}
      active={count > 0}
      onClear={() => setFilters(clearPatch('salary', defaultDate))}
      resultCount={resultCount}
      width={360}
    >
      <PanelSection note={rangeWarning ? <span className="text-warning">Minimum is higher than maximum.</span> : undefined}>
        <div className="flex gap-2" title={amountsDisabled ? NO_DATA_TITLE : undefined}>
          <AmountInput id={`${id}-min`} label="Minimum" value={filters.salaryMin} onCommit={(salaryMin) => setFilters({ salaryMin })} disabled={amountsDisabled} />
          <AmountInput id={`${id}-max`} label="Maximum" value={filters.salaryMax} onCommit={(salaryMax) => setFilters({ salaryMax })} disabled={amountsDisabled} />
        </div>
        <div className="mt-2 flex gap-2">
          <div className="flex-1">
            <label htmlFor={`${id}-cur`} className="mb-0.5 block text-xs font-semibold text-ink-muted">
              Currency
            </label>
            <Select id={`${id}-cur`} value={filters.salaryCurrency} onChange={(e) => setFilters({ salaryCurrency: e.target.value })} className="h-8 w-full">
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex-1">
            <label htmlFor={`${id}-period`} className="mb-0.5 block text-xs font-semibold text-ink-muted">
              Pay period
            </label>
            <Select
              id={`${id}-period`}
              value={filters.salaryPeriod}
              onChange={(e) => setFilters({ salaryPeriod: e.target.value as (typeof SALARY_PERIODS)[number] })}
              className="h-8 w-full"
            >
              {SALARY_PERIODS.map((p) => (
                <option key={p} value={p}>
                  {PERIOD_LABELS[p].replace(/^per /, 'Per ')}
                </option>
              ))}
            </Select>
          </div>
        </div>
        {noSalaryData && <p className="mt-1.5 text-xs italic text-ink-faint">No current results disclose a salary.</p>}
      </PanelSection>
      <PanelSection title="Salary disclosure">
        <FacetRadio name={name} checked={filters.salaryDisclosure === 'all'} onChange={() => setFilters({ salaryDisclosure: 'all' })} label="All jobs" facetsOn={facetsOn} />
        <FacetRadio
          name={name}
          checked={filters.salaryDisclosure === 'disclosed'}
          onChange={() => setFilters({ salaryDisclosure: 'disclosed' })}
          label="Salary disclosed only"
          count={facets.salaryDisclosed}
          facetsOn={facetsOn}
        />
        <FacetRadio
          name={name}
          checked={filters.salaryDisclosure === 'undisclosed'}
          onChange={() => setFilters({ salaryDisclosure: 'undisclosed' })}
          label="Salary not disclosed"
          count={undisclosed}
          facetsOn={facetsOn}
        />
      </PanelSection>
      <p className={cx('mt-2.5 border-t border-line pt-2 text-xs', rates ? 'text-ink-muted' : 'text-warning')}>{conversionNote(rates, filters.salaryCurrency)}</p>
    </FilterPopover>
  );
}
