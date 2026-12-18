/**
 * Salary parsing + comparison.  OWNER: normalization agent (L1b).  TEMPORARY STUB.
 * Never invent a salary. Conversions are for filtering/sorting only.
 */
import type { ExchangeRates, Salary, SalaryPeriod } from '@/lib/types';

/** Parse a salary from free text ("$120k–$150k/yr", "£45,000 - £55,000", "€30/hour"). */
export function parseSalaryText(text: string): Salary | null {
  void text;
  return null;
}

/**
 * Convert a salary to the target currency and period for comparisons.
 * Returns null when it cannot be converted (unknown currency/period or no rates for a foreign currency).
 */
export function salaryToComparable(
  salary: Salary,
  targetCurrency: string,
  targetPeriod: SalaryPeriod,
  rates: ExchangeRates | null,
): { min: number | null; max: number | null } | null {
  void salary; void targetCurrency; void targetPeriod; void rates;
  return null;
}
