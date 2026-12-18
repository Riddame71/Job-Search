/** Pure helpers for the filter bar (unit-tested in filter-utils.test.ts). */
import type { DatePosted, SearchFilters } from '@/lib/types';

export type FilterGroup = 'date' | 'workplace' | 'visa' | 'experience' | 'jobType' | 'salary' | 'company' | 'more';

/** Number of active (restricting) selections per filter pill. */
export function groupCounts(f: SearchFilters, defaultDate: DatePosted): Record<FilterGroup, number> {
  const b = (v: boolean) => (v ? 1 : 0);
  return {
    date: b(f.datePosted !== defaultDate) + b(f.includeUnknownDates),
    workplace: f.workplace.length + b(f.remoteScope !== 'any'),
    visa: f.visa.length,
    experience: f.experienceLevels.length + b(f.noExperienceRequired) + b(f.maxYearsExperience != null),
    jobType: f.employmentTypes.length,
    salary: b(f.salaryMin != null) + b(f.salaryMax != null) + b(f.salaryDisclosure !== 'all'),
    company:
      f.companies.length +
      f.excludedCompanies.length +
      f.industries.length +
      f.companySizes.length +
      b(f.excludeAgencies) +
      b(f.postedBy.length > 0),
    more:
      f.education.length +
      b(f.englishSpeaking) +
      f.languages.length +
      b(f.securityClearance !== 'any') +
      b(f.equity) +
      b(f.relocation) +
      b(f.hasDeadline) +
      b(f.newlyDiscovered) +
      b(f.easyApply) +
      f.sources.length +
      b(f.hideApplied),
  };
}

/** Patch that clears one pill's selections. */
export function clearPatch(group: FilterGroup, defaultDate: DatePosted): Partial<SearchFilters> {
  switch (group) {
    case 'date':
      return { datePosted: defaultDate, includeUnknownDates: false };
    case 'workplace':
      return { workplace: [], remoteScope: 'any' };
    case 'visa':
      return { visa: [] };
    case 'experience':
      return { experienceLevels: [], noExperienceRequired: false, maxYearsExperience: null };
    case 'jobType':
      return { employmentTypes: [] };
    case 'salary':
      return { salaryMin: null, salaryMax: null, salaryDisclosure: 'all' };
    case 'company':
      return { companies: [], excludedCompanies: [], industries: [], companySizes: [], excludeAgencies: false, postedBy: [] };
    case 'more':
      return {
        education: [],
        englishSpeaking: false,
        languages: [],
        securityClearance: 'any',
        equity: false,
        relocation: false,
        hasDeadline: false,
        newlyDiscovered: false,
        easyApply: false,
        sources: [],
        hideApplied: false,
      };
  }
}

/** Adds or removes `v` (keeps order, no duplicates). */
export function toggleValue<T>(list: readonly T[], v: T, on: boolean): T[] {
  const has = list.includes(v);
  if (on) return has ? [...list] : [...list, v];
  return list.filter((x) => x !== v);
}

/**
 * Parses a salary amount typed by the user: "120000", "120,000", "120k",
 * "1.2m", "85 000". Empty → null; anything else unparseable → 'invalid'.
 */
export function parseAmount(input: string): number | null | 'invalid' {
  const s = input.trim().toLowerCase().replace(/[\s,_']/g, '');
  if (!s) return null;
  const m = /^(\d+(?:\.\d+)?)([km])?$/.exec(s);
  if (!m) return 'invalid';
  const n = Number(m[1]) * (m[2] === 'k' ? 1_000 : m[2] === 'm' ? 1_000_000 : 1);
  if (!Number.isFinite(n) || n < 0 || n > 1e9) return 'invalid';
  return Math.round(n);
}

/** Sorted [name, count] entries of a facet record, keeping selected names even when absent. */
export function facetEntries(record: Record<string, number>, selected: string[]): [string, number][] {
  const map = new Map<string, number>(Object.entries(record).filter(([, n]) => n > 0));
  for (const s of selected) if (!map.has(s)) map.set(s, record[s] ?? 0);
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** ISO 4217 codes offered in the salary currency select. */
export const COMMON_CURRENCIES = [
  'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON',
  'AED', 'SAR', 'QAR', 'KWD', 'BHD', 'OMR', 'ILS', 'TRY', 'EGP', 'ZAR', 'NGN', 'KES',
  'INR', 'PKR', 'BDT', 'LKR', 'SGD', 'MYR', 'IDR', 'PHP', 'THB', 'VND', 'HKD', 'CNY', 'TWD', 'JPY', 'KRW',
  'BRL', 'MXN', 'ARS', 'CLP', 'COP', 'PEN',
] as const;
