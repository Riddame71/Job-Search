/**
 * Exchange rates (USD base) for salary comparison only. Original advertised
 * salaries are always preserved; conversion is used for filtering/sorting.
 * Providers: open.er-api.com (160+ currencies, daily), Frankfurter/ECB fallback.
 */
import type { ExchangeRates } from '@/lib/types';
import { fetchJson } from './http';

let cached: { value: ExchangeRates; expires: number } | null = null;

export async function getRates(): Promise<ExchangeRates | null> {
  if (cached && Date.now() < cached.expires) return cached.value;
  try {
    const r = await fetchJson<{ result: string; rates: Record<string, number>; time_last_update_utc?: string }>(
      'https://open.er-api.com/v6/latest/USD',
      { timeoutMs: 8000, retries: 1 },
    );
    if (r.result === 'success' && r.rates?.USD) {
      const value: ExchangeRates = { base: 'USD', rates: r.rates, fetchedAt: new Date().toISOString(), provider: 'ExchangeRate-API (open.er-api.com)' };
      cached = { value, expires: Date.now() + 12 * 3600_000 };
      return value;
    }
  } catch {
    /* fall through */
  }
  try {
    const r = await fetchJson<{ rates: Record<string, number> }>('https://api.frankfurter.app/latest?from=USD', { timeoutMs: 8000 });
    if (r.rates) {
      const value: ExchangeRates = { base: 'USD', rates: { USD: 1, ...r.rates }, fetchedAt: new Date().toISOString(), provider: 'Frankfurter (ECB reference rates)' };
      cached = { value, expires: Date.now() + 12 * 3600_000 };
      return value;
    }
  } catch {
    /* ignore */
  }
  return cached?.value ?? null;
}
